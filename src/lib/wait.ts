import { createOperationsClient } from '../api/operations.js';
import { CliError, resolveAuth } from './auth.js';
import { fromApiError } from './error.js';
import { print, type OutputFormat } from './output.js';

import type { Command } from 'commander';

export interface WaitOptions {
  wait?: boolean;
  intervalMs?: number;
  timeoutMs?: number;
}

const TERMINAL = new Set(['succeeded', 'failed', 'cancelled']);
const TRANSIENT_POLL_STATUSES = new Set([408, 429, 500, 502, 503, 504]);
const MAX_CONSECUTIVE_TRANSIENT_ERRORS = 3;
const DEFAULT_POLL_REQUEST_TIMEOUT_MS = 30_000;
const TRANSIENT_BACKOFF_BASE_MS = 300;
const TRANSIENT_BACKOFF_MAX_MS = 5_000;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryAfterMs(
  headerValue: string | null | undefined,
): number | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  if (!trimmed) return null;
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return Number.isFinite(seconds) && seconds >= 0
      ? Math.ceil(seconds * 1_000)
      : null;
  }
  const parsedDate = Date.parse(trimmed);
  return Number.isNaN(parsedDate) ? null : Math.max(0, parsedDate - Date.now());
}

function computeTransientBackoffMs(
  consecutiveErrors: number,
  retryAfterHeader?: string | null,
): number {
  const cappedExp = Math.min(
    TRANSIENT_BACKOFF_MAX_MS,
    TRANSIENT_BACKOFF_BASE_MS * 2 ** Math.max(0, consecutiveErrors - 1),
  );
  const jittered = Math.floor(cappedExp * (0.5 + 0.5 * Math.random()));
  const retryAfterMs = parseRetryAfterMs(retryAfterHeader);
  if (
    typeof retryAfterMs === 'number' &&
    Number.isFinite(retryAfterMs) &&
    retryAfterMs > 0
  ) {
    return Math.max(
      jittered,
      Math.min(
        TRANSIENT_BACKOFF_MAX_MS,
        Math.max(100, Math.floor(retryAfterMs)),
      ),
    );
  }
  return jittered;
}

async function withRequestTimeout<T>(
  work: Promise<T>,
  timeoutMs: number,
  operationId: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          const err = new Error(
            `Operation ${operationId} poll timed out after ${timeoutMs}ms`,
          );
          err.name = 'TimeoutError';
          reject(err);
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

function parseIntArg(flag: string, min: number, max: number) {
  return (raw: string): number => {
    const n = Number(raw);
    if (!Number.isInteger(n)) {
      console.error(`${flag}: expected an integer, got ${raw}`);
      process.exit(2);
    }
    if (n < min || n > max) {
      console.error(
        `${flag}: expected an integer from ${min} to ${max}, got ${raw}`,
      );
      process.exit(2);
    }
    return n;
  };
}

export function withWaitOption<T extends Command>(command: T): T {
  command
    .option(
      '--wait',
      'Poll the returned operation until it reaches a terminal state',
    )
    .option(
      '--interval-ms <n>',
      'Poll interval in milliseconds (default 2000)',
      parseIntArg('--interval-ms', 100, 600_000),
    )
    .option(
      '--timeout-ms <n>',
      'Give up after this many milliseconds (default 3600000)',
      parseIntArg('--timeout-ms', 1000, 86_400_000),
    );
  return command;
}

interface WaitClient {
  get(id: string): Promise<{
    data?: unknown;
    error?: unknown;
    response: { status: number; headers: Headers };
  }>;
}

export function operationsClientFrom(parent: Command): WaitClient {
  const opts = parent.optsWithGlobals<{ apiUrl?: string }>();
  const auth = resolveAuth({ apiUrl: opts.apiUrl });
  return createOperationsClient({
    apiKey: auth.apiKey,
    baseUrl: auth.baseUrl,
  });
}

/**
 * Standard tail for async-initiator commands: with `--wait`, poll
 * the returned 202 operation to a terminal state and print that envelope;
 * without it, print the 202 envelope immediately.
 */
export async function printOrWait(
  parent: Command,
  r: { data?: unknown },
  opts: WaitOptions,
): Promise<void> {
  const format =
    parent.optsWithGlobals<{ format?: OutputFormat }>().format ?? 'json';
  if (opts.wait) {
    await waitForOperation({
      client: operationsClientFrom(parent),
      id: (r.data as { id: string }).id,
      format,
      intervalMs: opts.intervalMs,
      timeoutMs: opts.timeoutMs,
    });
    return;
  }
  print(r.data, format);
}

export async function waitForOperation(params: {
  client: WaitClient;
  id: string;
  format: OutputFormat;
  intervalMs?: number;
  timeoutMs?: number;
}): Promise<void> {
  const { client, id, format } = params;
  const intervalMs = params.intervalMs ?? 2000;
  const timeoutMs = params.timeoutMs ?? 3_600_000;
  const deadline = Date.now() + timeoutMs;
  let consecutiveTransientErrors = 0;
  let lastData: unknown = undefined;

  const throwDeadlineExceeded = (): never => {
    if (lastData !== undefined) {
      print(lastData, format);
    }
    throw new CliError(
      `operation ${id} did not reach a terminal state within ${timeoutMs}ms`,
      11,
    );
  };

  const handleTransientFailure = async (
    retryAfterHeader: string | null | undefined,
    rethrow: () => never,
  ): Promise<void> => {
    if (Date.now() >= deadline) {
      throwDeadlineExceeded();
    }
    consecutiveTransientErrors += 1;
    if (consecutiveTransientErrors > MAX_CONSECUTIVE_TRANSIENT_ERRORS) {
      rethrow();
    }
    const backoffMs = computeTransientBackoffMs(
      consecutiveTransientErrors,
      retryAfterHeader,
    );
    const waitMs = Math.min(backoffMs, Math.max(0, deadline - Date.now()));
    if (waitMs > 0) {
      await sleep(waitMs);
    }
    if (Date.now() >= deadline) {
      throwDeadlineExceeded();
    }
  };

  for (;;) {
    const remainingBeforeCall = deadline - Date.now();
    const requestTimeoutMs = Math.min(
      DEFAULT_POLL_REQUEST_TIMEOUT_MS,
      Math.max(1, remainingBeforeCall),
    );

    let r: Awaited<ReturnType<WaitClient['get']>>;
    try {
      r = await withRequestTimeout(client.get(id), requestTimeoutMs, id);
    } catch (error) {
      await handleTransientFailure(null, () => {
        throw error;
      });
      continue;
    }

    if (r.error) {
      if (TRANSIENT_POLL_STATUSES.has(r.response.status)) {
        await handleTransientFailure(
          r.response.headers?.get?.('retry-after'),
          () => {
            throw fromApiError(r.error, r.response);
          },
        );
        continue;
      }
      throw fromApiError(r.error, r.response);
    }

    consecutiveTransientErrors = 0;
    lastData = r.data;
    const op = r.data as { state?: string } | undefined;
    const state = op?.state;
    if (state && TERMINAL.has(state)) {
      print(r.data, format);
      if (state === 'succeeded') return;
      throw new CliError(`operation ended in state ${state}`, 7);
    }
    if (Date.now() >= deadline) {
      print(r.data, format);
      throw new CliError(
        `operation ${id} did not reach a terminal state within ${timeoutMs}ms`,
        11,
      );
    }
    const sleepMs = Math.min(intervalMs, Math.max(0, deadline - Date.now()));
    if (sleepMs > 0) {
      await sleep(sleepMs);
    }
  }
}

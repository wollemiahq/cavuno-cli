import { Command } from 'commander';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../api/index.js', () => ({
  formatApiError: vi.fn(() => 'api error'),
}));

vi.mock('../api/operations.js', () => ({
  createOperationsClient: vi.fn(() => ({ get: vi.fn() })),
}));

import { waitForOperation, withWaitOption } from '../lib/wait.js';

const ok = (data: unknown) => ({
  data,
  error: undefined,
  response: new Response(null, { status: 200 }),
});

describe('withWaitOption', () => {
  it('adds --wait, --interval-ms, and --timeout-ms', () => {
    const command = withWaitOption(new Command('verify'));
    const longs = command.options.map((o) => o.long).sort();
    expect(longs).toEqual(['--interval-ms', '--timeout-ms', '--wait']);
  });
});

describe('waitForOperation', () => {
  let logSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.clearAllMocks();
  });

  afterEach(() => {
    logSpy.mockRestore();
  });

  it('polls until a terminal succeeded state, then prints the envelope', async () => {
    const get = vi
      .fn()
      .mockResolvedValueOnce(ok({ id: 'op_1', state: 'running' }))
      .mockResolvedValueOnce(ok({ id: 'op_1', state: 'succeeded' }));

    await expect(
      waitForOperation({
        client: { get },
        id: 'op_1',
        format: 'json',
        intervalMs: 1,
        timeoutMs: 60_000,
      }),
    ).resolves.toBeUndefined();

    expect(get).toHaveBeenCalledTimes(2);
    expect(logSpy).toHaveBeenCalledWith(
      JSON.stringify({ id: 'op_1', state: 'succeeded' }, null, 2),
    );
  });

  it('throws exit 7 when the operation ends failed', async () => {
    const get = vi.fn().mockResolvedValue(ok({ id: 'op_1', state: 'failed' }));
    await expect(
      waitForOperation({
        client: { get },
        id: 'op_1',
        format: 'json',
        intervalMs: 1,
        timeoutMs: 60_000,
      }),
    ).rejects.toMatchObject({ exitCode: 7 });
    expect(logSpy).toHaveBeenCalledWith(
      JSON.stringify({ id: 'op_1', state: 'failed' }, null, 2),
    );
  });

  it('throws exit 11 when it does not reach a terminal state before the timeout', async () => {
    const get = vi.fn().mockResolvedValue(ok({ id: 'op_1', state: 'running' }));
    await expect(
      waitForOperation({
        client: { get },
        id: 'op_1',
        format: 'json',
        intervalMs: 1,
        timeoutMs: 0,
      }),
    ).rejects.toMatchObject({ exitCode: 11 });
  });

  it('tolerates up to 3 consecutive transient errors with backoff before succeeding', async () => {
    vi.useFakeTimers();
    try {
      const get = vi
        .fn()
        .mockResolvedValueOnce({
          data: undefined,
          error: { error: { code: 'internal_error' } },
          response: new Response(null, { status: 503 }),
        })
        .mockRejectedValueOnce(new TypeError('network reset'))
        .mockResolvedValueOnce({
          data: undefined,
          error: { error: { code: 'rate_limited' } },
          response: new Response(null, { status: 429 }),
        })
        .mockResolvedValueOnce(ok({ id: 'op_1', state: 'succeeded' }));

      const promise = waitForOperation({
        client: { get },
        id: 'op_1',
        format: 'json',
        intervalMs: 100,
        timeoutMs: 60_000,
      });
      await vi.runAllTimersAsync();
      await expect(promise).resolves.toBeUndefined();
      expect(get).toHaveBeenCalledTimes(4);
    } finally {
      vi.useRealTimers();
    }
  });

  it('aborts on the 4th consecutive transient error', async () => {
    vi.useFakeTimers();
    try {
      const get = vi.fn().mockResolvedValue({
        data: undefined,
        error: { error: { code: 'internal_error' } },
        response: new Response(null, { status: 503 }),
      });

      const promise = waitForOperation({
        client: { get },
        id: 'op_1',
        format: 'json',
        intervalMs: 100,
        timeoutMs: 60_000,
      });
      const assertion = expect(promise).rejects.toThrow();
      await vi.runAllTimersAsync();
      await assertion;
      expect(get).toHaveBeenCalledTimes(4);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not retry non-transient 404 errors', async () => {
    const get = vi.fn().mockResolvedValue({
      data: undefined,
      error: { error: { code: 'operations_not_found' } },
      response: new Response(null, { status: 404 }),
    });

    await expect(
      waitForOperation({
        client: { get },
        id: 'op_1',
        format: 'json',
        intervalMs: 100,
        timeoutMs: 60_000,
      }),
    ).rejects.toThrow();
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('bounds a stalled poll request by remaining timeoutMs', async () => {
    vi.useFakeTimers();
    try {
      const get = vi.fn(() => new Promise<never>(() => undefined));
      const promise = waitForOperation({
        client: { get },
        id: 'op_1',
        format: 'json',
        intervalMs: 100,
        timeoutMs: 250,
      });
      const assertion = expect(promise).rejects.toMatchObject({ exitCode: 11 });
      await vi.advanceTimersByTimeAsync(250);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });
});

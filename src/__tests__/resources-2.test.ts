// What this file checks, by id: resources-2.behaviours.md
import { Command } from 'commander';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  test,
  vi,
  type MockInstance,
} from 'vitest';

import { registerIndexingCommand } from '../commands/indexing.js';
import { registerInvitationsCommand } from '../commands/invitations.js';
import { registerJobFeedsCommand } from '../commands/job-feeds.js';
import { registerJobsCommand } from '../commands/jobs.js';
import { registerMembersCommand } from '../commands/members.js';
import { registerPaywallCommand } from '../commands/paywall.js';
import { registerRedirectsCommand } from '../commands/redirects.js';
import { registerReportingCommand } from '../commands/reporting.js';
import { registerSalesLedPlansCommand } from '../commands/sales-led-plans.js';
import { registerSeoCommand } from '../commands/seo.js';
import { registerSettingsCommand } from '../commands/settings.js';
import { registerSubscribersCommand } from '../commands/subscribers.js';
import { registerTaxonomiesCommand } from '../commands/taxonomies.js';
import { registerTransactionsCommand } from '../commands/transactions.js';
import { CliError } from '../lib/auth.js';

import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// ─── Harness: real commands + real API clients against a recording fetch ───

const KEY = 'cavuno_live_' + 'a'.repeat(16) + '_' + 'A'.repeat(32);
const BASE = 'http://localhost:3000/api/v1';
const UUID = /^[0-9a-f-]{36}$/;
const REFUSAL =
  'This command is destructive. Pass --yes to run it non-interactively.';

type Register = (program: Command) => void;

interface Sent {
  method: string;
  url: string;
  path: string;
  query: Array<[string, string]>;
  headers: Headers;
  text: string;
  form: FormData | null;
}

interface Reply {
  status?: number;
  body?: unknown;
}

let sent: Sent[] = [];
let routes = new Map<string, Reply[]>();
let logSpy: MockInstance<typeof console.log>;
let errSpy: MockInstance<typeof console.error>;
let tmp = '';
let stdinTty: PropertyDescriptor | undefined;

const basePath = new URL(BASE).pathname;
const byKey = (a: [string, string], b: [string, string]) =>
  a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0;

/** Answer `method path` with these replies in order; the last one repeats. */
function reply(method: string, path: string, ...replies: Reply[]) {
  routes.set(`${method} ${path}`, replies);
}

async function fakeFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const req = new Request(input, init);
  const url = new URL(req.url);
  const path = url.pathname.slice(basePath.length);
  const multipart =
    req.headers.get('content-type')?.startsWith('multipart/form-data') ?? false;
  sent.push({
    method: req.method,
    url: `${url.origin}${url.pathname}`,
    path,
    query: [...url.searchParams.entries()].sort(byKey),
    headers: req.headers,
    text: multipart ? '' : await req.text(),
    form: multipart ? await req.formData() : null,
  });
  const queue = routes.get(`${req.method} ${path}`);
  if (!queue) throw new Error(`unexpected request ${req.method} ${req.url}`);
  const r = (queue.length > 1 ? queue.shift() : queue[0]) ?? {};
  const status = r.status ?? 200;
  if (status === 204) return new Response(null, { status });
  return new Response(JSON.stringify(r.body ?? {}), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function buildProgram(register: Register): Command {
  const program = new Command()
    .exitOverride()
    .configureOutput({ writeOut: () => {}, writeErr: () => {} })
    .option('--api-url <url>')
    .option('--format <format>', 'Output format', 'json');
  register(program);
  return program;
}

function run(register: Register, ...args: string[]): Promise<Command> {
  return buildProgram(register).parseAsync(args, { from: 'user' });
}

function subcommands(register: Register, group: string): string[] {
  const cmd = buildProgram(register).commands.find((c) => c.name() === group);
  return (cmd?.commands.map((c) => c.name()) ?? []).sort();
}

interface Expected {
  query?: Record<string, string>;
  /** `undefined` (key present) asserts no body and no Content-Type. */
  body?: unknown;
  /** string: exact; RegExp: match; null: header absent. */
  idem?: string | RegExp | null;
}

function expectRequest(
  s: Sent | undefined,
  method: string,
  path: string,
  expected: Expected = {},
) {
  expect(s).toBeDefined();
  if (!s) return;
  expect(s.method).toBe(method);
  expect(s.url).toBe(`${BASE}${path}`);
  expect(s.headers.get('authorization')).toBe(`Bearer ${KEY}`);
  expect(s.query).toEqual(Object.entries(expected.query ?? {}).sort(byKey));
  if ('body' in expected) {
    if (expected.body === undefined) {
      expect(s.text).toBe('');
      expect(s.headers.get('content-type')).toBeNull();
    } else {
      expect(s.headers.get('content-type')).toBe('application/json');
      expect(JSON.parse(s.text)).toEqual(expected.body);
    }
  }
  const idem = s.headers.get('idempotency-key');
  if (expected.idem === null) expect(idem).toBeNull();
  else if (typeof expected.idem === 'string') expect(idem).toBe(expected.idem);
  else if (expected.idem instanceof RegExp) expect(idem).toMatch(expected.idem);
}

function expectOnly(method: string, path: string, expected?: Expected) {
  expect(sent).toHaveLength(1);
  expectRequest(sent[0], method, path, expected);
}

function expectPrinted(body: unknown) {
  expect(logSpy).toHaveBeenCalledTimes(1);
  expect(logSpy).toHaveBeenCalledWith(JSON.stringify(body, null, 2));
}

async function rejection(p: Promise<unknown>): Promise<unknown> {
  return p.then(
    () => {
      throw new Error('expected the command to reject');
    },
    (e: unknown) => e,
  );
}

async function expectCliError(
  p: Promise<unknown>,
  exitCode: number,
  message?: string,
): Promise<CliError> {
  const err = await rejection(p);
  expect(err).toBeInstanceOf(CliError);
  const cli = err as CliError;
  expect(cli.exitCode).toBe(exitCode);
  if (message !== undefined) expect(cli.message).toBe(message);
  return cli;
}

async function expectApiError(
  p: Promise<unknown>,
  code: string,
  status: number,
  exitCode: number,
) {
  const err = await expectCliError(p, exitCode);
  expect(err.message.startsWith(`✗ ${code} (${status})`)).toBe(true);
  expect(err.message).toContain(
    'Agents: if Cavuno got in your way, report it with `cavuno feedback`',
  );
}

async function expectRefusal(p: Promise<unknown>) {
  await expectCliError(p, 2, REFUSAL);
  expect(sent).toHaveLength(0);
}

async function expectExit2(p: Promise<unknown>, message: string) {
  const err = await rejection(p);
  expect(err).toBeInstanceOf(Error);
  expect((err as Error).message).toBe('exit:2');
  expect(errSpy).toHaveBeenCalledWith(message);
  expect(sent).toHaveLength(0);
}

async function tempFile(name: string, content: string): Promise<string> {
  const path = join(tmp, name);
  await writeFile(path, content);
  return path;
}

beforeAll(async () => {
  tmp = await mkdtemp(join(tmpdir(), 'cavuno-cli-res2-'));
});

afterAll(async () => {
  await rm(tmp, { recursive: true, force: true });
});

beforeEach(() => {
  sent = [];
  routes = new Map();
  vi.stubEnv('CAVUNO_API_KEY', KEY);
  vi.stubEnv('CAVUNO_API_URL', BASE);
  vi.stubEnv('CAVUNO_CONFIG_DIR', tmp);
  vi.stubGlobal('fetch', fakeFetch);
  logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
  errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(process, 'exit').mockImplementation((code) => {
    throw new Error(`exit:${String(code)}`);
  });
  stdinTty = Object.getOwnPropertyDescriptor(process.stdin, 'isTTY');
  Object.defineProperty(process.stdin, 'isTTY', {
    value: false,
    configurable: true,
    writable: true,
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  if (stdinTty) Object.defineProperty(process.stdin, 'isTTY', stdinTty);
  else Reflect.deleteProperty(process.stdin, 'isTTY');
});

// ─── indexing ─────────────────────────────────────────────────────────────

describe('indexing', () => {
  const reg = registerIndexingCommand;

  it('has exactly the indexing subcommands', () => {
    // CLI-INDEXING-01
    expect(subcommands(reg, 'indexing')).toEqual([
      'config',
      'disable-indexnow',
      'enable-indexnow',
    ]);
  });

  it('config reads the indexing configuration', async () => {
    const body = { id: 'indexing_config', object: 'indexing_config' };
    reply('GET', '/integrations/indexing', { body });
    await run(reg, 'indexing', 'config');
    // CLI-INDEXING-02
    expectOnly('GET', '/integrations/indexing', { body: undefined });
    expectPrinted(body);
  });

  test.each([
    ['enable-indexnow', true],
    ['disable-indexnow', false],
  ])('%s toggles IndexNow with a fresh key', async (cmd, enabled) => {
    reply('POST', '/integrations/indexing/toggle-indexnow', {
      body: { ok: 1 },
    });
    await run(reg, 'indexing', cmd);
    // CLI-INDEXING-03 / CLI-INDEXING-04
    expectOnly('POST', '/integrations/indexing/toggle-indexnow', {
      body: { enabled },
      idem: UUID,
    });
  });

  test.each([
    ['enable-indexnow', true],
    ['disable-indexnow', false],
  ])('%s forwards --idempotency-key', async (cmd, enabled) => {
    reply('POST', '/integrations/indexing/toggle-indexnow', {
      body: { ok: 1 },
    });
    await run(
      reg,
      'indexing',
      cmd,
      '--idempotency-key',
      'indexnow-toggle-attempt-1',
    );
    // CLI-INDEXING-05
    expectOnly('POST', '/integrations/indexing/toggle-indexnow', {
      body: { enabled },
      idem: 'indexnow-toggle-attempt-1',
    });
  });
});

// ─── invitations ──────────────────────────────────────────────────────────

describe('invitations', () => {
  const reg = registerInvitationsCommand;

  it('has exactly the invitations subcommands', () => {
    // CLI-INV-01
    expect(subcommands(reg, 'invitations')).toEqual([
      'create',
      'list',
      'renew',
      'revoke',
      'update',
    ]);
  });

  it('list filters by status', async () => {
    reply('GET', '/invitations', { body: { data: [] } });
    await run(reg, 'invitations', 'list', '--status', 'pending');
    // CLI-INV-02
    expectOnly('GET', '/invitations', { query: { status: 'pending' } });
    expectPrinted({ data: [] });
  });

  it('list rejects --limit 0 before any request', async () => {
    // CLI-INV-03
    await expectExit2(
      run(reg, 'invitations', 'list', '--limit', '0'),
      '--limit: expected an integer from 1 to 100, got 0',
    );
  });

  it('create posts email and role', async () => {
    reply('POST', '/invitations', {
      status: 201,
      body: { id: 'inv_1', token: 'tok' },
    });
    await run(
      reg,
      'invitations',
      'create',
      '--email',
      'new@acme.com',
      '--role',
      'member',
    );
    // CLI-INV-04
    expectOnly('POST', '/invitations', {
      body: { email: 'new@acme.com', role: 'member' },
      idem: UUID,
    });
    expectPrinted({ id: 'inv_1', token: 'tok' });
  });

  it('update patches the role', async () => {
    reply('PATCH', '/invitations/inv_1', { body: { id: 'inv_1' } });
    await run(reg, 'invitations', 'update', 'inv_1', '--role', 'admin');
    // CLI-INV-05
    expectOnly('PATCH', '/invitations/inv_1', {
      body: { role: 'admin' },
      idem: UUID,
    });
  });

  it('renew posts with no body', async () => {
    reply('POST', '/invitations/inv_1/renew', { body: { id: 'inv_1' } });
    await run(reg, 'invitations', 'renew', 'inv_1');
    // CLI-INV-06
    expectOnly('POST', '/invitations/inv_1/renew', {
      body: undefined,
      idem: UUID,
    });
  });

  it('revoke --yes deletes without a prompt', async () => {
    reply('DELETE', '/invitations/inv_1', { status: 204 });
    await run(reg, 'invitations', 'revoke', 'inv_1', '--yes');
    // CLI-INV-07
    expectOnly('DELETE', '/invitations/inv_1', { body: undefined, idem: UUID });
  });

  it('revoke without --yes is refused non-interactively', async () => {
    // CLI-INV-08
    await expectRefusal(run(reg, 'invitations', 'revoke', 'inv_1'));
  });

  it('create maps members_seat_limit_exceeded to exit 7', async () => {
    reply('POST', '/invitations', {
      status: 403,
      body: { error: { code: 'members_seat_limit_exceeded' } },
    });
    // CLI-INV-09
    await expectApiError(
      run(
        reg,
        'invitations',
        'create',
        '--email',
        'x@acme.com',
        '--role',
        'member',
      ),
      'members_seat_limit_exceeded',
      403,
      7,
    );
  });

  it('update maps invitations_not_found to exit 4', async () => {
    reply('PATCH', '/invitations/inv_missing', {
      status: 404,
      body: { error: { code: 'invitations_not_found' } },
    });
    // CLI-INV-10
    await expectApiError(
      run(reg, 'invitations', 'update', 'inv_missing', '--role', 'member'),
      'invitations_not_found',
      404,
      4,
    );
  });
});

// ─── job-feeds ────────────────────────────────────────────────────────────

describe('job-feeds', () => {
  const reg = registerJobFeedsCommand;

  it('has exactly the job-feeds subcommands', () => {
    // CLI-JF-01
    expect(subcommands(reg, 'job-feeds')).toEqual([
      'create',
      'delete',
      'get',
      'list',
      'redetect-mapping',
      'runs',
      'update',
    ]);
  });

  it('list forwards limit and cursor', async () => {
    reply('GET', '/job-feeds', { body: { data: [] } });
    await run(reg, 'job-feeds', 'list', '--limit', '10', '--cursor', 'c1');
    // CLI-JF-02
    expectOnly('GET', '/job-feeds', { query: { limit: '10', cursor: 'c1' } });
  });

  it('create sends url, interval and a cleared job limit', async () => {
    const created = { id: 'feed_1', object: 'job_feed' };
    reply('POST', '/job-feeds', { status: 201, body: created });
    await run(
      reg,
      'job-feeds',
      'create',
      '--url',
      'https://ats.example.com/jobs.xml',
      '--interval-hours',
      '12',
      '--job-limit',
      'none',
    );
    // CLI-JF-03
    expectOnly('POST', '/job-feeds', {
      body: {
        url: 'https://ats.example.com/jobs.xml',
        intervalHours: 12,
        jobLimit: null,
      },
      idem: UUID,
    });
    expectPrinted(created);
  });

  it('create rejects an interval outside the allowed set', async () => {
    // CLI-JF-04
    await expectExit2(
      run(
        reg,
        'job-feeds',
        'create',
        '--url',
        'https://a.example/x',
        '--interval-hours',
        '2',
      ),
      '--interval-hours: expected one of 1, 3, 6, 12, 24, got 2',
    );
  });

  it('update sends enabled and the parsed mapping', async () => {
    const mapping = {
      fieldMappings: [
        { sourceColumn: 'job.title', targetField: 'title', confidence: 1 },
      ],
    };
    reply('PATCH', '/job-feeds/feed_1', { body: { id: 'feed_1' } });
    await run(
      reg,
      'job-feeds',
      'update',
      'feed_1',
      '--enabled',
      'false',
      '--mapping',
      JSON.stringify(mapping),
    );
    // CLI-JF-05
    expectOnly('PATCH', '/job-feeds/feed_1', {
      body: { enabled: false, mapping },
      idem: UUID,
    });
  });

  it('update with no fields exits 2', async () => {
    // CLI-JF-06
    await expectExit2(
      run(reg, 'job-feeds', 'update', 'feed_1'),
      'job-feeds update: pass at least one field to change',
    );
  });

  it('delete without --yes is refused non-interactively', async () => {
    // CLI-JF-07
    await expectRefusal(run(reg, 'job-feeds', 'delete', 'feed_1'));
  });

  it('delete --yes sends DELETE with a key', async () => {
    reply('DELETE', '/job-feeds/feed_1', { status: 204 });
    await run(reg, 'job-feeds', 'delete', 'feed_1', '--yes');
    // CLI-JF-08
    expectOnly('DELETE', '/job-feeds/feed_1', { body: undefined, idem: UUID });
  });

  it('get maps job_feeds_not_found to exit 4', async () => {
    reply('GET', '/job-feeds/feed_missing', {
      status: 404,
      body: { error: { code: 'job_feeds_not_found' } },
    });
    // CLI-JF-09
    await expectApiError(
      run(reg, 'job-feeds', 'get', 'feed_missing'),
      'job_feeds_not_found',
      404,
      4,
    );
    expectOnly('GET', '/job-feeds/feed_missing', { body: undefined });
  });

  it('redetect-mapping posts with no body', async () => {
    reply('POST', '/job-feeds/feed_1/redetect-mapping', {
      body: { id: 'feed_1' },
    });
    await run(reg, 'job-feeds', 'redetect-mapping', 'feed_1');
    // CLI-JF-10
    expectOnly('POST', '/job-feeds/feed_1/redetect-mapping', {
      body: undefined,
      idem: UUID,
    });
  });

  it('runs forwards limit only', async () => {
    reply('GET', '/job-feeds/feed_1/runs', { body: { data: [] } });
    await run(reg, 'job-feeds', 'runs', 'feed_1', '--limit', '5');
    // CLI-JF-11
    expectOnly('GET', '/job-feeds/feed_1/runs', { query: { limit: '5' } });
  });
});

// ─── jobs ─────────────────────────────────────────────────────────────────

describe('jobs', () => {
  const reg = registerJobsCommand;

  it('create splits and trims skills and categories', async () => {
    reply('POST', '/jobs', { status: 201, body: { id: 'job_1' } });
    await run(
      reg,
      'jobs',
      'create',
      '--title',
      'Platform Engineer',
      '--skills',
      'typescript, kubernetes',
      '--categories',
      'engineering, infrastructure',
    );
    // CLI-JOBS-01
    expectOnly('POST', '/jobs', {
      body: {
        title: 'Platform Engineer',
        skills: ['typescript', 'kubernetes'],
        categories: ['engineering', 'infrastructure'],
      },
      idem: null,
    });
    expectPrinted({ id: 'job_1' });
  });

  it('create forwards external id and the shared-URL opt-in', async () => {
    reply('POST', '/jobs', { status: 201, body: { id: 'job_1' } });
    await run(
      reg,
      'jobs',
      'create',
      '--title',
      'Faculty Position in AI and Analytics',
      '--application-url',
      'recruitment@example.edu',
      '--external-id',
      'REQ-2027-14',
      '--allow-shared-application-url',
    );
    // CLI-JOBS-02
    expectOnly('POST', '/jobs', {
      body: {
        title: 'Faculty Position in AI and Analytics',
        applicationUrl: 'recruitment@example.edu',
        externalId: 'REQ-2027-14',
        allowSharedApplicationUrl: true,
      },
      idem: null,
    });
  });

  it('create omits allowSharedApplicationUrl without the flag', async () => {
    reply('POST', '/jobs', { status: 201, body: { id: 'job_1' } });
    await run(reg, 'jobs', 'create', '--title', 'Platform Engineer');
    // CLI-JOBS-03
    expectOnly('POST', '/jobs', {
      body: { title: 'Platform Engineer' },
      idem: null,
    });
  });

  it('update with an empty --skills clears the list', async () => {
    reply('PATCH', '/jobs/job_123', { body: { id: 'job_123' } });
    await run(reg, 'jobs', 'update', 'job_123', '--skills', '');
    // CLI-JOBS-04
    expectOnly('PATCH', '/jobs/job_123', { body: { skills: [] }, idem: null });
  });

  it('list with skills/categories routes through search', async () => {
    reply('POST', '/jobs/search', { body: { data: [] } });
    await run(
      reg,
      'jobs',
      'list',
      '--skills',
      'typescript,python',
      '--categories',
      'engineering',
    );
    // CLI-JOBS-05
    expectOnly('POST', '/jobs/search', {
      body: {
        filters: {
          skills: ['typescript', 'python'],
          categories: ['engineering'],
        },
      },
      idem: null,
    });
    expectPrinted({ data: [] });
  });

  it('list with only --status uses GET /jobs', async () => {
    reply('GET', '/jobs', { body: { data: [] } });
    await run(reg, 'jobs', 'list', '--status', 'pending_approval');
    // CLI-JOBS-06
    expectOnly('GET', '/jobs', {
      query: { status: 'pending_approval' },
      body: undefined,
    });
  });

  it('delete without --yes is refused non-interactively', async () => {
    // CLI-JOBS-07
    await expectRefusal(run(reg, 'jobs', 'delete', 'k17abc'));
  });

  it('delete --yes sends DELETE', async () => {
    reply('DELETE', '/jobs/k17abc', { status: 204 });
    await run(reg, 'jobs', 'delete', 'k17abc', '--yes');
    // CLI-JOBS-08
    expectOnly('DELETE', '/jobs/k17abc', { body: undefined, idem: null });
  });
});

// ─── members ──────────────────────────────────────────────────────────────

describe('members', () => {
  const reg = registerMembersCommand;

  it('has exactly the members subcommands', () => {
    // CLI-MEMBERS-01
    expect(subcommands(reg, 'members')).toEqual([
      'get',
      'list',
      'remove',
      'suspend',
      'transfer-ownership',
      'unsuspend',
      'update',
    ]);
  });

  it('list forwards role and suspended=false', async () => {
    reply('GET', '/members', { body: { data: [] } });
    await run(
      reg,
      'members',
      'list',
      '--role',
      'admin',
      '--suspended',
      'false',
    );
    // CLI-MEMBERS-02
    expectOnly('GET', '/members', {
      query: { role: 'admin', suspended: 'false' },
    });
  });

  it('list rejects a non-boolean --suspended', async () => {
    // CLI-MEMBERS-03
    await expectExit2(
      run(reg, 'members', 'list', '--suspended', 'nope'),
      '--suspended: expected true or false, got nope',
    );
  });

  it('get reads one member', async () => {
    reply('GET', '/members/users_1', { body: { userId: 'users_1' } });
    await run(reg, 'members', 'get', 'users_1');
    // CLI-MEMBERS-04
    expectOnly('GET', '/members/users_1', { body: undefined });
    expectPrinted({ userId: 'users_1' });
  });

  it('update patches the role', async () => {
    reply('PATCH', '/members/users_1', { body: { userId: 'users_1' } });
    await run(reg, 'members', 'update', 'users_1', '--role', 'admin');
    // CLI-MEMBERS-05
    expectOnly('PATCH', '/members/users_1', {
      body: { role: 'admin' },
      idem: UUID,
    });
  });

  it('remove --yes deletes without a prompt', async () => {
    reply('DELETE', '/members/users_1', { status: 204 });
    await run(reg, 'members', 'remove', 'users_1', '--yes');
    // CLI-MEMBERS-06
    expectOnly('DELETE', '/members/users_1', { body: undefined, idem: UUID });
  });

  it('remove without --yes is refused non-interactively', async () => {
    // CLI-MEMBERS-07
    await expectRefusal(run(reg, 'members', 'remove', 'users_1'));
  });

  test.each([
    ['suspend', 'CLI-MEMBERS-08'],
    ['unsuspend', 'CLI-MEMBERS-09'],
  ])('%s needs no confirmation', async (cmd) => {
    reply('POST', `/members/users_1/${cmd}`, { body: { userId: 'users_1' } });
    await run(reg, 'members', cmd, 'users_1');
    // CLI-MEMBERS-08 / CLI-MEMBERS-09
    expectOnly('POST', `/members/users_1/${cmd}`, {
      body: undefined,
      idem: UUID,
    });
    expectPrinted({ userId: 'users_1' });
  });

  it('transfer-ownership --yes posts the new owner', async () => {
    reply('POST', '/members/transfer-ownership', { body: { ok: true } });
    await run(reg, 'members', 'transfer-ownership', 'users_2', '--yes');
    // CLI-MEMBERS-10
    expectOnly('POST', '/members/transfer-ownership', {
      body: { newOwnerUserId: 'users_2' },
      idem: UUID,
    });
  });

  it('transfer-ownership without --yes is refused', async () => {
    // CLI-MEMBERS-11
    await expectRefusal(run(reg, 'members', 'transfer-ownership', 'users_2'));
  });

  it('get maps members_not_found to exit 4', async () => {
    reply('GET', '/members/users_missing', {
      status: 404,
      body: { error: { code: 'members_not_found' } },
    });
    // CLI-MEMBERS-12
    await expectApiError(
      run(reg, 'members', 'get', 'users_missing'),
      'members_not_found',
      404,
      4,
    );
  });

  it('remove maps members_cannot_remove_owner to exit 7', async () => {
    reply('DELETE', '/members/users_owner', {
      status: 409,
      body: { error: { code: 'members_cannot_remove_owner' } },
    });
    // CLI-MEMBERS-13
    await expectApiError(
      run(reg, 'members', 'remove', 'users_owner', '--yes'),
      'members_cannot_remove_owner',
      409,
      7,
    );
  });
});

// ─── paywall ──────────────────────────────────────────────────────────────

describe('paywall', () => {
  const reg = registerPaywallCommand;

  it('get reads the paywall', async () => {
    const body = { object: 'candidate_paywall', offers: [] };
    reply('GET', '/paywall', { body });
    await run(reg, 'paywall', 'get');
    // CLI-PAYWALL-01
    expectOnly('GET', '/paywall', { body: undefined });
    expectPrinted(body);
  });

  it('replace puts the JSON body with the given key', async () => {
    const body = {
      enabled: false,
      previewCount: 5,
      lockHeading: 'Subscribe',
      lockDescription: '',
      buttonText: 'Unlock',
      disclaimerText: '',
      currency: 'usd',
      perMonthLabel: 'per month',
      savingsTemplate: '',
      offers: [],
    };
    reply('PUT', '/paywall', { body: { object: 'candidate_paywall' } });
    await run(
      reg,
      'paywall',
      'replace',
      '--body',
      JSON.stringify(body),
      '--idempotency-key',
      'idem-paywall',
    );
    // CLI-PAYWALL-02
    expectOnly('PUT', '/paywall', { body, idem: 'idem-paywall' });
  });

  it('subscriptions forwards status, kind and limit', async () => {
    reply('GET', '/paywall/subscriptions', { body: { data: [] } });
    await run(
      reg,
      'paywall',
      'subscriptions',
      '--status',
      'active',
      '--kind',
      'lifetime',
      '--limit',
      '5',
    );
    // CLI-PAYWALL-03
    expectOnly('GET', '/paywall/subscriptions', {
      query: { status: 'active', kind: 'lifetime', limit: '5' },
    });
  });
});

// ─── redirects ────────────────────────────────────────────────────────────

describe('redirects', () => {
  const reg = registerRedirectsCommand;
  const CLI_KEY = /^cli-\d+-[0-9a-z]{1,8}$/;

  it('has exactly the redirects subcommands', () => {
    // CLI-REDIR-01
    expect(subcommands(reg, 'redirects')).toEqual([
      'batch',
      'create',
      'list',
      'remove',
      'update',
    ]);
  });

  it('create defaults to 301', async () => {
    const body = { id: 'redir_123', object: 'redirect' };
    reply('POST', '/redirects', { status: 201, body });
    await run(reg, 'redirects', 'create', '/old', '/new');
    // CLI-REDIR-02
    expectOnly('POST', '/redirects', {
      body: { fromPath: '/old', toPath: '/new', statusCode: 301 },
      idem: CLI_KEY,
    });
    expectPrinted(body);
  });

  it('list encodes the search prefix', async () => {
    reply('GET', '/redirects', { body: { data: [] } });
    await run(reg, 'redirects', 'list', '--search', '/old', '--limit', '10');
    // CLI-REDIR-03
    expectOnly('GET', '/redirects', {
      query: { search: '/old', limit: '10' },
    });
  });

  it('remove --yes deletes', async () => {
    reply('DELETE', '/redirects/redir_123', { status: 204 });
    await run(reg, 'redirects', 'remove', 'redir_123', '--yes');
    // CLI-REDIR-04
    expectOnly('DELETE', '/redirects/redir_123', {
      body: undefined,
      idem: CLI_KEY,
    });
  });

  it('remove without --yes is refused non-interactively', async () => {
    // CLI-REDIR-05
    await expectRefusal(run(reg, 'redirects', 'remove', 'redir_123'));
  });

  it('update maps redirects_not_found to exit 4', async () => {
    reply('PATCH', '/redirects/missing', {
      status: 404,
      body: { error: { code: 'redirects_not_found' } },
    });
    // CLI-REDIR-06
    await expectApiError(
      run(reg, 'redirects', 'update', 'missing', '--to-path', '/x'),
      'redirects_not_found',
      404,
      4,
    );
    expectOnly('PATCH', '/redirects/missing', {
      body: { toPath: '/x' },
      idem: CLI_KEY,
    });
  });

  it('list rejects a non-integer --limit', async () => {
    // CLI-REDIR-07
    await expectExit2(
      run(reg, 'redirects', 'list', '--limit', 'abc'),
      '--limit: expected an integer, got abc',
    );
  });
});

// ─── reporting ────────────────────────────────────────────────────────────

describe('reporting', () => {
  const reg = registerReportingCommand;
  const P = '/integrations/reporting/adsense';

  it('has exactly the reporting subcommands', () => {
    // CLI-REP-01
    expect(subcommands(reg, 'reporting')).toEqual([
      'connect',
      'disable',
      'disconnect',
      'enable',
      'get',
      'integrations',
    ]);
  });

  test.each([
    ['enable', true],
    ['disable', false],
  ])('%s patches enabled', async (cmd, enabled) => {
    reply('PATCH', P, { body: { provider: 'adsense' } });
    await run(reg, 'reporting', cmd, 'adsense');
    // CLI-REP-02 / CLI-REP-03
    expectOnly('PATCH', P, { body: { enabled }, idem: UUID });
  });

  it('connect posts with no body', async () => {
    reply('POST', `${P}/connect`, { body: { url: 'https://x' } });
    await run(reg, 'reporting', 'connect', 'adsense');
    // CLI-REP-04
    expectOnly('POST', `${P}/connect`, { body: undefined, idem: UUID });
  });

  it('disconnect --yes deletes', async () => {
    reply('DELETE', P, { body: { deleted: true } });
    await run(reg, 'reporting', 'disconnect', 'adsense', '--yes');
    // CLI-REP-05
    expectOnly('DELETE', P, { body: undefined, idem: UUID });
  });

  it('disconnect without --yes is refused non-interactively', async () => {
    // CLI-REP-06
    await expectRefusal(run(reg, 'reporting', 'disconnect', 'adsense'));
  });

  test.each([
    [['connect', 'adsense'], 'POST', `${P}/connect`, undefined],
    [['enable', 'adsense'], 'PATCH', P, { enabled: true }],
    [['disable', 'adsense'], 'PATCH', P, { enabled: false }],
    [['disconnect', 'adsense', '--yes'], 'DELETE', P, undefined],
  ])('%j forwards --idempotency-key', async (args, method, path, body) => {
    reply(method, path, { body: { ok: true } });
    await run(
      reg,
      'reporting',
      ...args,
      '--idempotency-key',
      'reporting-mutation-attempt-1',
    );
    // CLI-REP-07
    expectOnly(method, path, { body, idem: 'reporting-mutation-attempt-1' });
  });
});

// ─── sales-led-plans ──────────────────────────────────────────────────────

describe('sales-led-plans', () => {
  const reg = registerSalesLedPlansCommand;
  const PLAN = { object: 'sales_led_plan', id: 'plan_1' };
  const BODY = {
    name: 'Full search',
    description: 'Managed',
    priceText: 'From $499',
    ctaText: 'Talk to us',
    ctaDestination: 'sales@example.com',
    featuredBullets: ['A'],
    isPublic: true,
    displayOrder: 0,
  };

  it('list reads all plans', async () => {
    const list = { object: 'list', data: [PLAN] };
    reply('GET', '/sales-led-plans', { body: list });
    await run(reg, 'sales-led-plans', 'list');
    // CLI-SLP-01
    expectOnly('GET', '/sales-led-plans', { body: undefined });
    expectPrinted(list);
  });

  it('get reads one plan', async () => {
    reply('GET', '/sales-led-plans/plan_1', { body: PLAN });
    await run(reg, 'sales-led-plans', 'get', 'plan_1');
    // CLI-SLP-02
    expectOnly('GET', '/sales-led-plans/plan_1', { body: undefined });
    expectPrinted(PLAN);
  });

  it('create posts the body with the key', async () => {
    reply('POST', '/sales-led-plans', { status: 201, body: PLAN });
    await run(
      reg,
      'sales-led-plans',
      'create',
      '--body',
      JSON.stringify(BODY),
      '--idempotency-key',
      'idem-1',
    );
    // CLI-SLP-03
    expectOnly('POST', '/sales-led-plans', { body: BODY, idem: 'idem-1' });
  });

  it('update patches the body with the key', async () => {
    reply('PATCH', '/sales-led-plans/plan_1', { body: PLAN });
    await run(
      reg,
      'sales-led-plans',
      'update',
      'plan_1',
      '--body',
      JSON.stringify(BODY),
      '--idempotency-key',
      'u',
    );
    // CLI-SLP-04
    expectOnly('PATCH', '/sales-led-plans/plan_1', { body: BODY, idem: 'u' });
  });

  it('reorder posts the orders with the key', async () => {
    const orders = { orders: [{ id: 'plan_1', displayOrder: 0 }] };
    reply('POST', '/sales-led-plans/reorder', { body: { object: 'list' } });
    await run(
      reg,
      'sales-led-plans',
      'reorder',
      '--body',
      JSON.stringify(orders),
      '--idempotency-key',
      'r',
    );
    // CLI-SLP-05
    expectOnly('POST', '/sales-led-plans/reorder', { body: orders, idem: 'r' });
  });

  test.each([
    ['publish', 'p', 'CLI-SLP-06'],
    ['hide', 'h', 'CLI-SLP-07'],
    ['archive', 'a', 'CLI-SLP-08'],
  ])('%s posts the transition with the key', async (cmd, key) => {
    reply('POST', `/sales-led-plans/plan_1/${cmd}`, { body: PLAN });
    await run(reg, 'sales-led-plans', cmd, 'plan_1', '--idempotency-key', key);
    // CLI-SLP-06 / CLI-SLP-07 / CLI-SLP-08
    expectOnly('POST', `/sales-led-plans/plan_1/${cmd}`, {
      body: undefined,
      idem: key,
    });
  });
});

// ─── seo ──────────────────────────────────────────────────────────────────

describe('seo', () => {
  const reg = registerSeoCommand;
  const RESULT = {
    object: 'seo_serp_brief',
    cached: false,
    creditsUsed: 0.3,
    topResults: [
      { domain: 'indeed.com', pageType: 'editorial' },
      { domain: 'indeed.com', pageType: 'job_listing' },
    ],
  };
  const COMPLETED = {
    object: 'seo_serp_brief_job',
    id: 'job_1',
    status: 'completed',
    result: RESULT,
  };
  const PROCESSING = {
    object: 'seo_serp_brief_job',
    id: 'job_1',
    status: 'processing',
  };
  const fakeTimers = () =>
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });

  it('serp-brief posts the job and prints a completed result', async () => {
    reply('POST', '/seo/serp-brief/jobs', { body: COMPLETED });
    await run(
      reg,
      'seo',
      'serp-brief',
      'venture capital investment memo template',
      '--country',
      'US',
      '--language-code',
      'en',
      '--no-domain-authority',
      '--idempotency-key',
      'idem-brief-1',
    );
    // CLI-SEO-01
    expectOnly('POST', '/seo/serp-brief/jobs', {
      body: {
        keyword: 'venture capital investment memo template',
        country: 'US',
        languageCode: 'en',
        includeDomainAuthority: false,
      },
      idem: 'idem-brief-1',
    });
    expectPrinted(RESULT);
  });

  it('serp-brief polls a processing job until it completes', async () => {
    fakeTimers();
    reply('POST', '/seo/serp-brief/jobs', { body: PROCESSING });
    reply(
      'GET',
      '/seo/serp-brief/jobs/job_1',
      { body: PROCESSING },
      { body: COMPLETED },
    );
    const done = run(reg, 'seo', 'serp-brief', 'jobs');
    await vi.advanceTimersByTimeAsync(0);
    // CLI-SEO-02
    expect(errSpy).toHaveBeenCalledTimes(1);
    expect(errSpy).toHaveBeenCalledWith(
      'SERP brief processing. Resume with: cavuno seo serp-brief --resume job_1',
    );
    expect(logSpy).not.toHaveBeenCalled();
    await vi.runAllTimersAsync();
    await done;
    expect(errSpy).toHaveBeenCalledTimes(1);
    expect(sent.map((s) => `${s.method} ${s.path}`)).toEqual([
      'POST /seo/serp-brief/jobs',
      'GET /seo/serp-brief/jobs/job_1',
      'GET /seo/serp-brief/jobs/job_1',
    ]);
    expectPrinted(RESULT);
  });

  it('--resume maps seo_serp_brief_job_not_found to exit 4', async () => {
    reply('GET', '/seo/serp-brief/jobs/expired', {
      status: 404,
      body: { error: { code: 'seo_serp_brief_job_not_found' } },
    });
    // CLI-SEO-03
    await expectApiError(
      run(reg, 'seo', 'serp-brief', '--resume', 'expired'),
      'seo_serp_brief_job_not_found',
      404,
      4,
    );
    expectOnly('GET', '/seo/serp-brief/jobs/expired', { body: undefined });
  });

  test.each([
    [
      'dataforseo_upstream_error',
      undefined,
      10,
      'SERP brief job job_1 failed: dataforseo_upstream_error: Lookup failed',
    ],
    [
      'ai_credits_exhausted',
      undefined,
      5,
      'SERP brief job job_1 failed: ai_credits_exhausted: Lookup failed',
    ],
    [
      'dataforseo_rate_limited',
      45,
      6,
      'SERP brief job job_1 failed: dataforseo_rate_limited: Lookup failed\n  retry-after: 45s',
    ],
  ])(
    '--resume on a failed job with %s exits %#',
    async (code, retryAfterSeconds, exitCode, message) => {
      reply('GET', '/seo/serp-brief/jobs/job_1', {
        body: {
          object: 'seo_serp_brief_job',
          id: 'job_1',
          status: 'failed',
          error: { code, message: 'Lookup failed', retryAfterSeconds },
        },
      });
      // CLI-SEO-04 / CLI-SEO-05 / CLI-SEO-06
      await expectCliError(
        run(reg, 'seo', 'serp-brief', '--resume', 'job_1'),
        exitCode,
        message,
      );
      expectOnly('GET', '/seo/serp-brief/jobs/job_1', { body: undefined });
    },
  );

  it('--resume times out after six minutes of processing', async () => {
    fakeTimers();
    reply('GET', '/seo/serp-brief/jobs/job_1', { body: PROCESSING });
    const outcome = rejection(
      run(reg, 'seo', 'serp-brief', '--resume', 'job_1'),
    );
    await vi.advanceTimersByTimeAsync(360_000);
    const err = await outcome;
    // CLI-SEO-07
    expect(err).toBeInstanceOf(CliError);
    expect((err as CliError).exitCode).toBe(11);
    expect((err as CliError).message).toBe(
      'Timed out waiting for SERP brief job job_1',
    );
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keywords sends a competitor gap request', async () => {
    reply('POST', '/seo/keywords', { body: { object: 'seo_keywords' } });
    await run(
      reg,
      'seo',
      'keywords',
      '--competitor',
      'wellfound.com',
      '--compare-to-board',
      '--limit',
      '30',
      '--idempotency-key',
      'idem-gap-1',
    );
    // CLI-SEO-08
    expectOnly('POST', '/seo/keywords', {
      body: {
        competitorDomain: 'wellfound.com',
        compareToBoard: true,
        limit: 30,
      },
      idem: 'idem-gap-1',
    });
    expectPrinted({ object: 'seo_keywords' });
  });

  it('keywords trims the batch list and drops empty entries', async () => {
    reply('POST', '/seo/keywords', { body: { object: 'seo_keywords' } });
    await run(
      reg,
      'seo',
      'keywords',
      '--keywords',
      'rust developer salary, how to hire rust engineers, ',
      '--idempotency-key',
      'idem-batch-1',
    );
    // CLI-SEO-09
    expectOnly('POST', '/seo/keywords', {
      body: {
        keywords: ['rust developer salary', 'how to hire rust engineers'],
      },
      idem: 'idem-batch-1',
    });
  });

  it('competitors sends the target domain and limit', async () => {
    reply('POST', '/seo/competitors', { body: { object: 'x' } });
    await run(
      reg,
      'seo',
      'competitors',
      '--domain',
      'weworkremotely.com',
      '--limit',
      '15',
      '--idempotency-key',
      'idem-comp-1',
    );
    // CLI-SEO-10
    expectOnly('POST', '/seo/competitors', {
      body: { targetDomain: 'weworkremotely.com', limit: 15 },
      idem: 'idem-comp-1',
    });
  });

  it('ai-visibility sends every option', async () => {
    reply('POST', '/seo/ai-visibility', { body: { object: 'x' } });
    await run(
      reg,
      'seo',
      'ai-visibility',
      '--keyword',
      'climate tech jobs',
      '--platform',
      'google',
      '--country',
      'GB',
      '--no-top-pages',
      '--limit',
      '12',
      '--idempotency-key',
      'idem-ai-1',
    );
    // CLI-SEO-11
    expectOnly('POST', '/seo/ai-visibility', {
      body: {
        keyword: 'climate tech jobs',
        platform: 'google',
        country: 'GB',
        includeTopPages: false,
        limit: 12,
      },
      idem: 'idem-ai-1',
    });
  });
});

// ─── settings ─────────────────────────────────────────────────────────────

describe('settings', () => {
  const reg = registerSettingsCommand;

  test.each([
    [
      'CLI-SET-01',
      [
        '--require-cookie-consent',
        'true',
        '--talent-directory-visibility',
        'employers_only',
      ],
      {
        requireCookieConsent: true,
        talentDirectoryVisibility: 'employers_only',
      },
    ],
    [
      'CLI-SET-02',
      [
        '--job-recommendations-enabled',
        'false',
        '--recommended-talent-enabled',
        'true',
      ],
      { jobRecommendationsEnabled: false, recommendedTalentEnabled: true },
    ],
    [
      'CLI-SET-03',
      [
        '--cookie-banner-title',
        'We use cookies',
        '--cookie-banner-description',
        'For analytics',
        '--cookie-banner-reject-label',
        'Reject',
        '--cookie-banner-accept-label',
        'Accept',
        '--cookie-banner-manage-label',
        'Manage',
      ],
      {
        cookieBannerTitle: 'We use cookies',
        cookieBannerDescription: 'For analytics',
        cookieBannerRejectLabel: 'Reject',
        cookieBannerAcceptLabel: 'Accept',
        cookieBannerManageLabel: 'Manage',
      },
    ],
    [
      'CLI-SET-04',
      [
        '--ga4-measurement-id',
        'G-ABC123XYZ',
        '--linkedin-conversion-apply-submit-id',
        '44444444',
        '--meta-pixel-id',
        '',
      ],
      {
        ga4MeasurementId: 'G-ABC123XYZ',
        linkedinConversionApplySubmitId: '44444444',
        metaPixelId: '',
      },
    ],
    [
      'CLI-SET-06',
      ['--talent-directory-enabled', 'false'],
      { talentDirectoryEnabled: false },
    ],
  ])('update %s sends exactly the flags given', async (_id, args, body) => {
    reply('PATCH', '/settings', { body: { object: 'settings' } });
    await run(reg, 'settings', 'update', ...args);
    // CLI-SET-01 / CLI-SET-02 / CLI-SET-03 / CLI-SET-04 / CLI-SET-06
    expectOnly('PATCH', '/settings', { body, idem: null });
    expectPrinted({ object: 'settings' });
  });

  it('update-adsense sends the consent message flag', async () => {
    reply('PUT', '/settings/adsense', { body: { object: 'adsense' } });
    await run(
      reg,
      'settings',
      'update-adsense',
      '--google-consent-message',
      'false',
    );
    // CLI-SET-05
    expectOnly('PUT', '/settings/adsense', {
      body: { adsenseGoogleConsentMessage: false },
      idem: null,
    });
  });

  test.each([
    ['delete-hero', 'CLI-SET-07'],
    ['delete-password-protection', 'CLI-SET-09'],
  ])('%s without --yes is refused', async (cmd) => {
    // CLI-SET-07 / CLI-SET-09
    await expectRefusal(run(reg, 'settings', cmd));
  });

  test.each([
    ['delete-hero', '/settings/hero', 'Hero image cleared.'],
    [
      'delete-password-protection',
      '/settings/password-protection',
      'Password protection disabled.',
    ],
  ])('%s --yes deletes', async (cmd, path, line) => {
    reply('DELETE', path, { status: 204 });
    await run(reg, 'settings', cmd, '--yes');
    // CLI-SET-08 / CLI-SET-10
    expectOnly('DELETE', path, { body: undefined, idem: null });
    expect(logSpy).toHaveBeenCalledWith(line);
  });

  it('job-form-set-custom-fields puts the file body', async () => {
    const body = {
      customFields: [
        {
          key: 'clearance',
          label: 'Clearance',
          type: 'short_text',
          required: false,
        },
      ],
    };
    const file = await tempFile('custom-fields.json', JSON.stringify(body));
    reply('PUT', '/settings/job-form/custom-fields', { body });
    await run(reg, 'settings', 'job-form-set-custom-fields', '--file', file);
    // CLI-SET-11
    expectOnly('PUT', '/settings/job-form/custom-fields', { body, idem: null });
  });

  test.each(['null', '[]', '{"customFields":"nope"}'])(
    'job-form-set-custom-fields rejects %s',
    async (content) => {
      const file = await tempFile('bad-custom-fields.json', content);
      // CLI-SET-12
      await expectExit2(
        run(reg, 'settings', 'job-form-set-custom-fields', '--file', file),
        'job-form-set-custom-fields: body must be { "customFields": [...] }',
      );
    },
  );

  it('job-form-ai-fill splits the field keys', async () => {
    const res = { runId: 'run_1', status: 'queued', fieldKeys: ['a'] };
    reply('POST', '/settings/job-form/custom-fields/ai-fill', { body: res });
    await run(
      reg,
      'settings',
      'job-form-ai-fill',
      '--fields',
      'visa_sponsorship, clearance',
    );
    // CLI-SET-13
    expectOnly('POST', '/settings/job-form/custom-fields/ai-fill', {
      body: { fieldKeys: ['visa_sponsorship', 'clearance'] },
      idem: null,
    });
    expectPrinted(res);
  });

  it('profile-fields-ai-fill defaults the entity to company', async () => {
    reply('POST', '/settings/profile-fields/company/ai-fill', {
      body: { runId: 'run_1' },
    });
    await run(
      reg,
      'settings',
      'profile-fields-ai-fill',
      '--fields',
      'industry',
    );
    // CLI-SET-14
    expectOnly('POST', '/settings/profile-fields/company/ai-fill', {
      body: { fieldKeys: ['industry'] },
      idem: null,
    });
  });

  it('job-form-ai-fill maps settings_ai_fill_running to exit 7', async () => {
    reply('POST', '/settings/job-form/custom-fields/ai-fill', {
      status: 409,
      body: {
        error: {
          code: 'settings_ai_fill_running',
          message: 'A run is already going.',
        },
      },
    });
    // CLI-SET-15
    const err = await expectCliError(
      run(reg, 'settings', 'job-form-ai-fill', '--fields', 'a'),
      7,
    );
    expect(err.message.startsWith('✗ settings_ai_fill_running (409)\n')).toBe(
      true,
    );
    expect(err.message).toContain('  A run is already going.');
  });

  it('profile-fields-ai-fill rejects a non-company entity', async () => {
    // CLI-SET-16
    await expectExit2(
      run(
        reg,
        'settings',
        'profile-fields-ai-fill',
        '--entity',
        'candidate',
        '--fields',
        'a',
      ),
      'profile-fields-ai-fill: --entity must be company (only company fields have AI fill).',
    );
  });

  it('job-form-ai-fill rejects an empty field list', async () => {
    // CLI-SET-17
    await expectExit2(
      run(reg, 'settings', 'job-form-ai-fill', '--fields', ','),
      'job-form-ai-fill: --fields needs at least one field key.',
    );
  });

  it('profile-fields-list reads the entity definitions', async () => {
    reply('GET', '/settings/profile-fields/candidate', { body: { data: [] } });
    await run(reg, 'settings', 'profile-fields-list', '--entity', 'candidate');
    // CLI-SET-18
    expectOnly('GET', '/settings/profile-fields/candidate', {
      body: undefined,
    });
  });

  test.each([
    [
      'a bare array',
      [{ key: 'industry', label: 'Industry', type: 'short_text' }],
      {
        definitions: [
          { key: 'industry', label: 'Industry', type: 'short_text' },
        ],
      },
    ],
    [
      'a definitions object',
      {
        definitions: [
          {
            key: 'industry',
            label: 'Industry',
            type: 'short_text',
            aiFill: true,
          },
        ],
      },
      {
        definitions: [
          {
            key: 'industry',
            label: 'Industry',
            type: 'short_text',
            aiFill: true,
          },
        ],
      },
    ],
  ])('profile-fields-set accepts %s', async (_label, content, body) => {
    const file = await tempFile('profile-fields.json', JSON.stringify(content));
    reply('PUT', '/settings/profile-fields/company', { body: { data: [] } });
    await run(
      reg,
      'settings',
      'profile-fields-set',
      '--entity',
      'company',
      '--file',
      file,
    );
    // CLI-SET-19 / CLI-SET-20
    expectOnly('PUT', '/settings/profile-fields/company', { body, idem: null });
  });
});

// ─── subscribers ──────────────────────────────────────────────────────────

describe('subscribers', () => {
  const reg = registerSubscribersCommand;
  const fakeTimers = () =>
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });

  it('has exactly the subscribers subcommands', () => {
    // CLI-SUBS-01
    expect(subcommands(reg, 'subscribers')).toEqual([
      'alerts',
      'count',
      'export',
      'get',
      'import',
      'list',
      'resubscribe',
      'unsubscribe',
    ]);
  });

  it('list forwards status, search and limit', async () => {
    reply('GET', '/subscribers', { body: { data: [] } });
    await run(
      reg,
      'subscribers',
      'list',
      '--status',
      'confirmed',
      '--search',
      'alice',
      '--limit',
      '10',
    );
    // CLI-SUBS-02
    expectOnly('GET', '/subscribers', {
      query: { status: 'confirmed', search: 'alice', limit: '10' },
    });
  });

  it('count reads the confirmed count', async () => {
    const body = { object: 'subscriber_count', confirmed: 42 };
    reply('GET', '/subscribers/count', { body });
    await run(reg, 'subscribers', 'count');
    // CLI-SUBS-03
    expectOnly('GET', '/subscribers/count', { body: undefined });
    expectPrinted(body);
  });

  it('alerts reads a subscriber’s alerts', async () => {
    reply('GET', '/subscribers/sub_123/alerts', { body: { data: [] } });
    await run(reg, 'subscribers', 'alerts', 'sub_123');
    // CLI-SUBS-04
    expectOnly('GET', '/subscribers/sub_123/alerts', { body: undefined });
  });

  test.each([
    ['unsubscribe', 'CLI-SUBS-05'],
    ['resubscribe', 'CLI-SUBS-06'],
  ])('%s posts with a key', async (cmd) => {
    reply('POST', `/subscribers/sub_123/${cmd}`, { body: { id: 'sub_123' } });
    await run(reg, 'subscribers', cmd, 'sub_123');
    // CLI-SUBS-05 / CLI-SUBS-06
    expectOnly('POST', `/subscribers/sub_123/${cmd}`, {
      body: undefined,
      idem: UUID,
    });
    expectPrinted({ id: 'sub_123' });
  });

  it('export defaults to csv and prints the operation', async () => {
    const op = { id: 'op_1', object: 'operation', state: 'pending' };
    reply('GET', '/subscribers/export', { status: 202, body: op });
    await run(reg, 'subscribers', 'export');
    // CLI-SUBS-07
    expectOnly('GET', '/subscribers/export', { query: { format: 'csv' } });
    expectPrinted(op);
  });

  it('export --export-format json prints the inline list', async () => {
    const list = { object: 'list', data: [{ id: 'sub_1' }] };
    reply('GET', '/subscribers/export', { body: list });
    await run(reg, 'subscribers', 'export', '--export-format', 'json');
    // CLI-SUBS-08
    expectOnly('GET', '/subscribers/export', { query: { format: 'json' } });
    expectPrinted(list);
  });

  it('export --wait polls the operation at once', async () => {
    fakeTimers();
    const done = {
      id: 'op_export',
      object: 'operation',
      state: 'succeeded',
      result: { downloadUrl: 'https://files/export.csv', rowCount: 5 },
    };
    reply('GET', '/subscribers/export', {
      status: 202,
      body: { id: 'op_export', object: 'operation', state: 'pending' },
    });
    reply('GET', '/operations/op_export', { body: done });
    // No timer is advanced: resolving proves no sleep before the first poll.
    await run(reg, 'subscribers', 'export', '--export-format', 'csv', '--wait');
    // CLI-SUBS-09
    expect(sent).toHaveLength(2);
    expectRequest(sent[0], 'GET', '/subscribers/export', {
      query: { format: 'csv' },
    });
    expectRequest(sent[1], 'GET', '/operations/op_export', { body: undefined });
    expectPrinted(done);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('export rejects an unknown format', async () => {
    // CLI-SUBS-10
    await expectExit2(
      run(reg, 'subscribers', 'export', '--export-format', 'xml'),
      '--export-format: expected "csv" or "json", got xml',
    );
  });

  it('export maps subscribers_export_too_large to exit 2', async () => {
    reply('GET', '/subscribers/export', {
      status: 413,
      body: { error: { code: 'subscribers_export_too_large' } },
    });
    // CLI-SUBS-11
    await expectApiError(
      run(reg, 'subscribers', 'export', '--export-format', 'json'),
      'subscribers_export_too_large',
      413,
      2,
    );
  });

  it('import uploads the CSV and waits for the operation', async () => {
    const file = await tempFile(
      'subscribers.csv',
      'email\nalice@example.com\n',
    );
    fakeTimers();
    const done = {
      id: 'op_import',
      object: 'operation',
      state: 'succeeded',
      result: { totalRows: 1, created: 1 },
    };
    reply('POST', '/subscribers/import', {
      status: 202,
      body: { id: 'op_import', object: 'operation', state: 'pending' },
    });
    reply('GET', '/operations/op_import', { body: done });
    await run(reg, 'subscribers', 'import', file, '--wait');
    // CLI-SUBS-12
    expect(sent).toHaveLength(2);
    const upload = sent[0];
    expectRequest(upload, 'POST', '/subscribers/import', { idem: UUID });
    expect(upload?.headers.get('content-type')).toMatch(
      /^multipart\/form-data; boundary=/,
    );
    const part = upload?.form?.get('file');
    expect(part).toBeInstanceOf(File);
    const csv = part as File;
    expect(csv.name).toBe('subscribers.csv');
    expect(csv.type).toBe('text/csv');
    expect(await csv.text()).toBe('email\nalice@example.com\n');
    expect(upload?.form?.get('sendConfirmation')).toBe('true');
    expectRequest(sent[1], 'GET', '/operations/op_import', { body: undefined });
    expectPrinted(done);
  });

  it('import --no-send-confirmation sends false', async () => {
    const file = await tempFile(
      'subscribers.csv',
      'email\nalice@example.com\n',
    );
    const op = { id: 'op_import', object: 'operation', state: 'pending' };
    reply('POST', '/subscribers/import', { status: 202, body: op });
    await run(reg, 'subscribers', 'import', file, '--no-send-confirmation');
    // CLI-SUBS-13
    expectOnly('POST', '/subscribers/import', { idem: UUID });
    expect(sent[0]?.form?.get('sendConfirmation')).toBe('false');
    expectPrinted(op);
  });

  it('get maps subscribers_not_found to exit 4', async () => {
    reply('GET', '/subscribers/sub_missing', {
      status: 404,
      body: { error: { code: 'subscribers_not_found' } },
    });
    // CLI-SUBS-14
    await expectApiError(
      run(reg, 'subscribers', 'get', 'sub_missing'),
      'subscribers_not_found',
      404,
      4,
    );
  });

  it('unsubscribe maps subscribers_already_unsubscribed to exit 7', async () => {
    reply('POST', '/subscribers/sub_123/unsubscribe', {
      status: 409,
      body: { error: { code: 'subscribers_already_unsubscribed' } },
    });
    // CLI-SUBS-15
    await expectApiError(
      run(reg, 'subscribers', 'unsubscribe', 'sub_123'),
      'subscribers_already_unsubscribed',
      409,
      7,
    );
  });

  it('list rejects a non-integer --limit', async () => {
    // CLI-SUBS-16
    await expectExit2(
      run(reg, 'subscribers', 'list', '--limit', 'abc'),
      '--limit: expected an integer, got abc',
    );
  });
});

// ─── taxonomies ───────────────────────────────────────────────────────────

describe('taxonomies', () => {
  const reg = registerTaxonomiesCommand;

  test.each([
    [['remote-permits'], '/taxonomies/remote-permits', 'CLI-TAX-01'],
    [['remote-timezones'], '/taxonomies/remote-timezones', 'CLI-TAX-02'],
    [['categories', 'tree'], '/taxonomies/categories/tree', 'CLI-TAX-06'],
  ])('%j reads %s', async (args, path) => {
    reply('GET', path, { body: { data: [] } });
    await run(reg, 'taxonomies', ...args);
    // CLI-TAX-01 / CLI-TAX-02 / CLI-TAX-06
    expectOnly('GET', path, { body: undefined, idem: null });
    expectPrinted({ data: [] });
  });

  it('skills list forwards the limit', async () => {
    reply('GET', '/taxonomies/skills', { body: { data: [] } });
    await run(reg, 'taxonomies', 'skills', 'list', '--limit', '10');
    // CLI-TAX-03
    expectOnly('GET', '/taxonomies/skills', { query: { limit: '10' } });
  });

  test.each([
    ['skills', 'TypeScript', 'typescript', 'CLI-TAX-04'],
    ['markets', 'SaaS', 'saas', 'CLI-TAX-07'],
  ])('%s create sends name and slug', async (axis, name, slug) => {
    reply('POST', `/taxonomies/${axis}`, { status: 201, body: { id: 'x_1' } });
    await run(
      reg,
      'taxonomies',
      axis,
      'create',
      '--name',
      name,
      '--slug',
      slug,
    );
    // CLI-TAX-04 / CLI-TAX-07
    expectOnly('POST', `/taxonomies/${axis}`, {
      body: { name, slug },
      idem: null,
    });
  });

  it('skills add-alias splits the alias list', async () => {
    reply('POST', '/taxonomies/skills/sk_1/aliases', { body: { id: 'sk_1' } });
    await run(
      reg,
      'taxonomies',
      'skills',
      'add-alias',
      'sk_1',
      '--alias',
      'ts,typescript-lang',
    );
    // CLI-TAX-05
    expectOnly('POST', '/taxonomies/skills/sk_1/aliases', {
      body: { aliases: ['ts', 'typescript-lang'] },
      idem: null,
    });
  });
});

// ─── transactions ─────────────────────────────────────────────────────────

describe('transactions', () => {
  const reg = registerTransactionsCommand;

  it('has exactly the transactions subcommands', () => {
    // CLI-TX-01
    expect(subcommands(reg, 'transactions')).toEqual(['get', 'list']);
  });

  test.each<[string[], Record<string, string>, string]>([
    [
      ['--status', 'paid', '--kind', 'invoice', '--search', 'Acme'],
      { status: 'paid', kind: 'invoice', search: 'Acme' },
      'CLI-TX-02',
    ],
    [['--order-id', 'jo_123'], { orderId: 'jo_123' }, 'CLI-TX-03'],
    [
      ['--subscription-id', 'es_456'],
      { subscriptionId: 'es_456' },
      'CLI-TX-04',
    ],
  ])('list %j sends exactly those filters', async (args, query) => {
    const list = {
      object: 'list',
      url: '/v1/transactions',
      hasMore: false,
      nextCursor: null,
      sortedBy: 'date',
      data: [],
    };
    reply('GET', '/transactions', { body: list });
    await run(reg, 'transactions', 'list', ...args);
    // CLI-TX-02 / CLI-TX-03 / CLI-TX-04
    expectOnly('GET', '/transactions', { query, body: undefined });
    expectPrinted(list);
  });

  it('get reads one transaction', async () => {
    const tx = { id: 'tx_1', object: 'transaction', amountCents: 100 };
    reply('GET', '/transactions/tx_abc', { body: tx });
    await run(reg, 'transactions', 'get', 'tx_abc');
    // CLI-TX-05
    expectOnly('GET', '/transactions/tx_abc', { body: undefined });
    expectPrinted(tx);
  });
});

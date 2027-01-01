// What this file checks, by id: cli-core.behaviours.md
import { Command } from 'commander';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { refreshStoredSession } from '../commands/auth.js';
import { registerUsageCommand } from '../commands/jobs.js';
import { registerMeCommand } from '../commands/me.js';
import { registerOperationsCommand } from '../commands/operations.js';
import { annotate } from '../lib/annotate.js';
import { CliError, resolveAuth, resolveBaseUrl } from '../lib/auth.js';
import { readBatchBody } from '../lib/batch-body.js';
import { confirmOrAbort, withYesOption } from '../lib/confirm.js';
import { readSession, saveSession } from '../lib/credentials.js';
import { fromApiError } from '../lib/error.js';
import { buildManifest } from '../lib/manifest.js';
import { login } from '../lib/oauth.js';
import { waitForOperation, withWaitOption } from '../lib/wait.js';
import { createCliProgram, PUBLIC_GROUPS } from '../program.js';

import type { StoredSession } from '../lib/credentials.js';
import { createHash } from 'node:crypto';
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Writable } from 'node:stream';
import { stripVTControlCharacters } from 'node:util';
import type { MockInstance } from 'vitest';

const KEY = `cavuno_live_${'a'.repeat(16)}_${'s'.repeat(32)}`;
const LOCAL_API = 'http://localhost:3000/api/v1';
const realFetch = globalThis.fetch;
/** A file of this package, read the same way inside the  and in the public cavuno-cli repository. */
const packageFile = (path: string) =>
  readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

type Call = {
  url: string;
  method: string;
  authorization: string | null;
  body: string | null;
};
let calls: Call[] = [];

function json(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

/** Fake fetch that records both string+init calls and openapi-fetch `Request` calls. */
function serve(answer: (call: Call) => Response): void {
  calls = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    let call: Call;
    if (input instanceof Request) {
      call = {
        url: input.url,
        method: input.method,
        authorization: input.headers.get('authorization'),
        body: input.body === null ? null : await input.text(),
      };
    } else {
      const headers = new Headers(init?.headers);
      call = {
        url: input instanceof URL ? input.href : input,
        method: init?.method ?? 'GET',
        authorization: headers.get('authorization'),
        body: typeof init?.body === 'string' ? init.body : null,
      };
    }
    calls.push(call);
    return answer(call);
  });
}

let root: string;
let n = 0;
let log: MockInstance<typeof console.log>;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'cavuno-core-test-'));
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

beforeEach(() => {
  vi.stubEnv('CAVUNO_CONFIG_DIR', join(root, `config${++n}`));
  vi.stubEnv('CAVUNO_API_KEY', undefined);
  vi.stubEnv('CAVUNO_API_URL', undefined);
  vi.stubEnv('CAVUNO_OAUTH_CLIENT_ID', undefined);
  vi.stubEnv('CAVUNO_BUILDER_KEY', undefined);
  log = vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

/** Fire each pending fake timer once the code under test is waiting on it. */
async function drive(run: Promise<unknown>): Promise<void> {
  let settled = false;
  run.then(
    () => (settled = true),
    () => (settled = true),
  );
  for (let i = 0; i < 200 && !settled; i++) {
    await new Promise<void>((done) => setImmediate(done));
    if (!settled && vi.getTimerCount() > 0) vi.advanceTimersToNextTimer();
  }
}

describe('resolveAuth and resolveBaseUrl', () => {
  it('needs a key or a session', () => {
    let error: unknown;
    try {
      resolveAuth();
    } catch (e) {
      error = e;
    }
    // CLI-AUTH-01
    expect(error).toBeInstanceOf(CliError);
    expect(error).toMatchObject({ exitCode: 1 });
    expect((error as CliError).message).toContain('CAVUNO_API_KEY');

    vi.stubEnv('CAVUNO_API_KEY', 'not-a-real-key');
    error = undefined;
    try {
      resolveAuth();
    } catch (e) {
      error = e;
    }
    // CLI-AUTH-02
    expect(error).toBeInstanceOf(CliError);
    expect(error).toMatchObject({ exitCode: 1 });
    expect((error as CliError).message).toContain('cavuno_live_');
  });

  it('resolves the key and base URL from the flag, env or default', () => {
    vi.stubEnv('CAVUNO_API_KEY', KEY);
    expect(resolveAuth()).toStrictEqual({
      apiKey: KEY,
      baseUrl: 'https://api.cavuno.com/v1',
    }); // CLI-AUTH-03
    vi.stubEnv('CAVUNO_API_URL', 'https://api.example.com/v1');
    expect(resolveAuth().baseUrl).toBe('https://api.example.com/v1'); // CLI-AUTH-04
    vi.stubEnv('CAVUNO_API_URL', 'https://env.example.com/v1');
    expect(resolveAuth({ apiUrl: 'https://flag.example.com/v1' }).baseUrl).toBe(
      'https://flag.example.com/v1',
    ); // CLI-AUTH-05
    expect(resolveBaseUrl({ apiUrl: 'https://api.cavuno.com/v1/' })).toBe(
      'https://api.cavuno.com/v1',
    ); // CLI-AUTH-06
  });

  it('prefers CAVUNO_API_KEY over a stored session', () => {
    const base = 'https://session.example.test/v1';
    saveSession(base, {
      clientId: 'c',
      tokenEndpoint: 'https://session.example.test/oauth/token',
      resource: 'r',
      accessToken: 'T',
      refreshToken: 'R',
      expiresAt: Date.now() + 3_600_000,
    });
    const key = `cavuno_live_${'a'.repeat(16)}_${'B'.repeat(32)}`;
    vi.stubEnv('CAVUNO_API_KEY', key);
    expect(resolveAuth({ apiUrl: base }).apiKey).toBe(key); // CLI-AUTH-07
    vi.stubEnv('CAVUNO_API_KEY', undefined);
    expect(resolveAuth({ apiUrl: base }).apiKey).toBe('T'); // CLI-AUTH-07
  });
});

describe('browser login and session refresh', () => {
  const ORIGIN = 'https://cavuno.example.test';
  const BASE = `${ORIGIN}/v1`;
  let issued = 0;
  let challenge = '';
  let tokenRequests: URLSearchParams[] = [];

  beforeEach(() => {
    issued = 0;
    challenge = '';
    tokenRequests = [];
    serve((call) => {
      const { pathname } = new URL(call.url);
      if (pathname === '/.well-known/oauth-protected-resource')
        return json(200, {
          resource: `${ORIGIN}/api-audience`,
          authorization_servers: [`${ORIGIN}/oauth`],
          authorization_server_metadata: `${ORIGIN}/.well-known/oauth-authorization-server`,
        });
      if (pathname === '/.well-known/oauth-authorization-server')
        return json(200, {
          issuer: `${ORIGIN}/oauth`,
          authorization_endpoint: `${ORIGIN}/oauth/authorize`,
          token_endpoint: `${ORIGIN}/oauth/token`,
          registration_endpoint: `${ORIGIN}/oauth/register`,
          revocation_endpoint: `${ORIGIN}/oauth/revoke`,
        });
      if (pathname === '/oauth/register' && call.method === 'POST')
        return json(201, { client_id: 'dcr_client' });
      if (pathname === '/oauth/token' && call.method === 'POST') {
        const form = new URLSearchParams(call.body ?? '');
        tokenRequests.push(form);
        const verifier = form.get('code_verifier') ?? '';
        const ok =
          form.get('grant_type') === 'authorization_code'
            ? form.get('code') === 'auth_code' &&
              createHash('sha256').update(verifier).digest('base64url') ===
                challenge
            : form.get('grant_type') === 'refresh_token' &&
              form.get('refresh_token') === `refresh_${issued}`;
        if (!ok) return json(400, { error: 'invalid_grant' });
        issued += 1;
        return json(200, {
          access_token: `header.payload${issued}.signature`,
          refresh_token: `refresh_${issued}`,
          token_type: 'Bearer',
          expires_in: 3600,
        });
      }
      if (call.url === `${BASE}/me` && call.method === 'GET')
        return json(200, {
          object: 'operator',
          board: { id: 'acc_1', slug: 'acme-jobs', name: 'Acme Jobs' },
          actor: {},
        });
      return json(404, {});
    });
  });

  /** The browser: follows the authorize URL back to the loopback callback over real HTTP. */
  const browser =
    (forgeState = false) =>
    (url: string): void => {
      const params = new URL(url).searchParams;
      challenge = params.get('code_challenge') ?? '';
      const callback = new URL(params.get('redirect_uri') ?? '');
      callback.search = new URLSearchParams({
        code: 'auth_code',
        state: forgeState ? 'forged' : (params.get('state') ?? ''),
        iss: `${ORIGIN}/oauth`,
      }).toString();
      void realFetch(callback)
        .then((response) => response.text())
        .catch(() => undefined);
    };
  const signIn = () =>
    login({ baseUrl: BASE, openUrl: browser(), log: () => {} });
  const expire = (session: StoredSession) =>
    saveSession(BASE, { ...session, expiresAt: Date.now() - 1 });

  it('signs in with PKCE through the loopback callback', async () => {
    const session = await signIn();
    // CLI-LOGIN-01
    expect(tokenRequests).toHaveLength(1);
    const form = tokenRequests[0]!;
    expect(form.get('grant_type')).toBe('authorization_code');
    expect(form.get('client_id')).toBe('dcr_client');
    expect(form.get('resource')).toMatch(/\/api-audience$/);
    expect(form.get('redirect_uri')).toMatch(
      /^http:\/\/127\.0\.0\.1:\d+\/callback$/,
    );
    expect(
      createHash('sha256')
        .update(form.get('code_verifier') ?? '')
        .digest('base64url'),
    ).toBe(challenge);
    expect(session).toMatchObject({
      accessToken: 'header.payload1.signature',
      refreshToken: 'refresh_1',
    });
  });

  it('rejects a callback whose state does not match', async () => {
    // CLI-LOGIN-02
    await expect(
      login({ baseUrl: BASE, openUrl: browser(true), log: () => {} }),
    ).rejects.toMatchObject({
      message: expect.stringMatching(/did not match/),
      exitCode: 1,
    });
    expect(tokenRequests).toHaveLength(0);
  });

  it('refreshes an expired session before a command runs', async () => {
    expire(await signIn());
    await createCliProgram('0.0.0').parseAsync(
      ['me', 'get', '--api-url', BASE],
      {
        from: 'user',
      },
    );
    // CLI-LOGIN-03
    const me = calls.filter((call) => call.url === `${BASE}/me`);
    expect(me).toHaveLength(1);
    expect(me[0]!.authorization).toBe('Bearer header.payload2.signature');
    const stored = readSession(BASE);
    expect(stored?.refreshToken).toBe('refresh_2');
    expect(stored!.expiresAt).toBeGreaterThan(Date.now());
    const configDir = process.env.CAVUNO_CONFIG_DIR ?? '';
    expect(statSync(join(configDir, 'credentials.json')).mode & 0o777).toBe(
      0o600,
    );
  });

  it('refreshes once when two commands refresh at the same time', async () => {
    expire(await signIn());
    tokenRequests = [];
    await Promise.all([
      refreshStoredSession({ apiUrl: BASE }),
      refreshStoredSession({ apiUrl: BASE }),
    ]);
    // CLI-LOGIN-04
    expect(tokenRequests.map((form) => form.get('grant_type'))).toStrictEqual([
      'refresh_token',
    ]);
    expect(readSession(BASE)?.refreshToken).toBe('refresh_2');
  });
});

describe('confirmOrAbort and withYesOption', () => {
  function terminal(tty: boolean) {
    const input = Object.assign(new PassThrough(), {
      isTTY: tty ? true : undefined,
    });
    const written: string[] = [];
    const output = Object.assign(
      new Writable({
        write(chunk: Buffer, _encoding, done) {
          written.push(chunk.toString());
          done();
        },
      }),
      { isTTY: tty ? true : undefined, columns: 80 },
    );
    const stdin = vi
      .spyOn(process, 'stdin', 'get')
      .mockReturnValue(input as unknown as typeof process.stdin);
    vi.spyOn(process, 'stdout', 'get').mockReturnValue(
      output as unknown as typeof process.stdout,
    );
    const prompt = () =>
      written.map((text) => stripVTControlCharacters(text)).filter(Boolean)[0];
    return { input, written, stdin, prompt };
  }
  const ask = () => confirmOrAbort({ message: 'Delete it?', yes: false });

  it('adds -y/--yes', () => {
    const command = withYesOption(new Command('delete'));
    // CLI-CONFIRM-01
    expect(
      command.options.map((option) => [option.long, option.short]),
    ).toStrictEqual([['--yes', '-y']]);
    expect(command.opts()).toStrictEqual({});
  });

  it('skips the prompt with --yes and refuses without a terminal', async () => {
    const { written, stdin } = terminal(false);
    // CLI-CONFIRM-02
    await expect(
      confirmOrAbort({ message: 'Delete it?', yes: true }),
    ).resolves.toBeUndefined();
    expect(stdin).not.toHaveBeenCalled();
    expect(written).toStrictEqual([]);
    // CLI-CONFIRM-03
    await expect(ask()).rejects.toMatchObject({
      message:
        'This command is destructive. Pass --yes to run it non-interactively.',
      exitCode: 2,
    });
    expect(written).toStrictEqual([]);
  });

  it('accepts y and yes in any case', async () => {
    for (const answer of ['y', 'Y', 'yes', 'YES']) {
      const { input, prompt } = terminal(true);
      const run = ask();
      input.write(`${answer}\r`);
      await expect(run).resolves.toBeUndefined(); // CLI-CONFIRM-04
      expect(prompt()).toBe('Delete it? (y/N) '); // CLI-CONFIRM-04
      vi.restoreAllMocks();
    }
  });

  it('aborts on an empty answer or n', async () => {
    for (const answer of ['', 'n']) {
      const { input } = terminal(true);
      const run = ask();
      input.write(`${answer}\r`);
      // CLI-CONFIRM-05
      await expect(run).rejects.toMatchObject({
        message: 'Aborted.',
        exitCode: 2,
      });
      vi.restoreAllMocks();
    }
  });
});

describe('fromApiError', () => {
  const error = (
    envelope: unknown,
    status: number,
    headers: Record<string, string> = {},
  ) => fromApiError(envelope, { status, headers: new Headers(headers) });
  const HINT =
    '\n  Agents: if Cavuno got in your way, report it with `cavuno feedback` (see --help).';

  it('maps error codes to exit codes and formats the message', () => {
    const notFound = error(
      { error: { code: 'jobs_not_found', message: 'Job not found' } },
      404,
    );
    // CLI-ERROR-01
    expect(notFound).toBeInstanceOf(CliError);
    expect(notFound.exitCode).toBe(4);
    expect(notFound.message).toBe(
      `✗ jobs_not_found (404)\n  Job not found${HINT}`,
    );
    // CLI-ERROR-02
    expect(
      error(
        {
          error: {
            code: 'marketing_permissions_not_found',
            message: 'Marketing permission resource not found',
          },
        },
        404,
      ).exitCode,
    ).toBe(4);
    // CLI-ERROR-03
    expect(
      error(
        { error: { code: 'jobs_quota_exceeded', message: 'Limit reached' } },
        409,
      ).exitCode,
    ).toBe(5);
    const invalid = error(
      {
        error: {
          code: 'validation_bad_request',
          message: 'failed',
          details: {
            issues: [
              { path: ['title'], message: 'Required' },
              { path: ['filters', 'placeIds'], message: 'Too many values' },
            ],
          },
        },
      },
      400,
    );
    // CLI-ERROR-04
    expect(invalid.exitCode).toBe(2);
    expect(invalid.message).toContain('title: Required');
    expect(invalid.message).toContain('filters.placeIds: Too many values');
    const limited = error(
      { error: { code: 'rate_limited', message: 'Slow down' } },
      429,
      {
        'retry-after': '30',
      },
    );
    // CLI-ERROR-05
    expect(limited.exitCode).toBe(6);
    expect(limited.message).toContain('retry-after: 30s');
    // CLI-ERROR-06
    expect(
      error({ error: { code: 'totally_unknown', message: 'huh' } }, 500)
        .exitCode,
    ).toBe(10);
    const bare = error({}, 500);
    // CLI-ERROR-07
    expect(bare.exitCode).toBe(10);
    expect(bare.message).toContain('http_500');
    // CLI-ERROR-08
    expect(
      error(
        {
          error: {
            code: 'jobs_not_found',
            message: 'gone',
            requestId: 'req_abc123',
          },
        },
        404,
      ).message,
    ).toContain('req_abc123');
  });
});

describe('waitForOperation and withWaitOption', () => {
  type Answer = {
    data?: unknown;
    error?: unknown;
    response: { status: number; headers: Headers };
  };
  const ok = (data: unknown): Answer => ({
    data,
    error: undefined,
    response: new Response(null, { status: 200 }),
  });
  const failure = (code: string, status: number): Answer => ({
    error: { error: { code } },
    response: new Response(null, { status }),
  });
  const waitWith = (
    get: (id: string) => Promise<Answer>,
    intervalMs: number,
    timeoutMs: number,
  ) =>
    waitForOperation({
      client: { get },
      id: 'op_1',
      format: 'json',
      intervalMs,
      timeoutMs,
    });

  it('adds --wait, --interval-ms and --timeout-ms', () => {
    const longs = withWaitOption(new Command('verify')).options.map(
      (option) => option.long,
    );
    expect(longs.sort()).toStrictEqual([
      '--interval-ms',
      '--timeout-ms',
      '--wait',
    ]); // CLI-WAIT-01
  });

  it('polls to a terminal state and prints it', async () => {
    const get = vi
      .fn<(id: string) => Promise<Answer>>()
      .mockResolvedValueOnce(ok({ id: 'op_1', state: 'running' }))
      .mockResolvedValue(ok({ id: 'op_1', state: 'succeeded' }));
    // CLI-WAIT-02
    await expect(waitWith(get, 1, 60_000)).resolves.toBeUndefined();
    expect(get).toHaveBeenCalledTimes(2);
    expect(get).toHaveBeenCalledWith('op_1');
    expect(log).toHaveBeenCalledWith(
      JSON.stringify({ id: 'op_1', state: 'succeeded' }, null, 2),
    );
  });

  it('fails on a failed operation and at the deadline', async () => {
    // CLI-WAIT-03
    await expect(
      waitWith(async () => ok({ id: 'op_1', state: 'failed' }), 1, 60_000),
    ).rejects.toMatchObject({
      message: 'operation ended in state failed',
      exitCode: 7,
    });
    expect(log).toHaveBeenCalledWith(
      JSON.stringify({ id: 'op_1', state: 'failed' }, null, 2),
    );
    // CLI-WAIT-04
    await expect(
      waitWith(async () => ok({ id: 'op_1', state: 'running' }), 1, 0),
    ).rejects.toMatchObject({
      message: 'operation op_1 did not reach a terminal state within 0ms',
      exitCode: 11,
    });
  });

  it('retries transient errors with backoff', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const get = vi
      .fn<(id: string) => Promise<Answer>>()
      .mockResolvedValueOnce(failure('internal_error', 503))
      .mockRejectedValueOnce(new TypeError('network reset'))
      .mockResolvedValueOnce(failure('rate_limited', 429))
      .mockResolvedValue(ok({ id: 'op_1', state: 'succeeded' }));
    const run = waitWith(get, 100, 60_000);
    await drive(run);
    // CLI-WAIT-05
    await expect(run).resolves.toBeUndefined();
    expect(get).toHaveBeenCalledTimes(4);
  });

  it('rethrows the fourth consecutive transient error', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const get = vi
      .fn<(id: string) => Promise<Answer>>()
      .mockResolvedValue(failure('internal_error', 503));
    const run = waitWith(get, 100, 60_000);
    await drive(run);
    // CLI-WAIT-06
    await expect(run).rejects.toMatchObject({ exitCode: 10 });
    expect(get).toHaveBeenCalledTimes(4);
  });

  it('fails at once on a non-transient error', async () => {
    const get = vi
      .fn<(id: string) => Promise<Answer>>()
      .mockResolvedValue(failure('operations_not_found', 404));
    // CLI-WAIT-07
    await expect(waitWith(get, 100, 60_000)).rejects.toMatchObject({
      exitCode: 4,
    });
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('times out a poll that never answers', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    let settled = false;
    const run = waitWith(() => new Promise<Answer>(() => {}), 100, 250);
    run.then(
      () => (settled = true),
      () => (settled = true),
    );
    await vi.advanceTimersByTimeAsync(249);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    // CLI-WAIT-08
    await expect(run).rejects.toMatchObject({
      message: 'operation op_1 did not reach a terminal state within 250ms',
      exitCode: 11,
    });
  });
});

describe('readBatchBody', () => {
  let error: MockInstance<typeof console.error>;
  beforeEach(() => {
    error = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(process, 'exit').mockImplementation((code) => {
      throw new Error(`process.exit(${String(code)})`);
    });
  });
  const file = (contents: string) => {
    const path = join(root, `batch${++n}.json`);
    writeFileSync(path, contents);
    return path;
  };

  it('reads a JSON body from a file', async () => {
    // CLI-BATCH-01
    await expect(
      readBatchBody(file('{"operations":[{"id":"a","method":"DELETE"}]}')),
    ).resolves.toStrictEqual({ operations: [{ id: 'a', method: 'DELETE' }] });
  });

  it('exits 2 on a missing file, invalid JSON or an empty body', async () => {
    const missing = join(root, 'missing.json');
    // CLI-BATCH-02
    await expect(readBatchBody(missing)).rejects.toThrow('process.exit(2)');
    expect(error).toHaveBeenCalledWith(
      expect.stringContaining(`batch: could not read --file ${missing}: `),
    );
    // CLI-BATCH-03
    await expect(readBatchBody(file('not json'))).rejects.toThrow(
      'process.exit(2)',
    );
    expect(error).toHaveBeenLastCalledWith('batch: body is not valid JSON');
    // CLI-BATCH-04
    await expect(readBatchBody(file('   \n'))).rejects.toThrow(
      'process.exit(2)',
    );
    expect(error).toHaveBeenLastCalledWith(
      expect.stringContaining('expected JSON body'),
    );
  });
});

describe('buildManifest', () => {
  function fixtureProgram(withUsage = false): Command {
    const P = new Command()
      .name('cavuno')
      .version('1.2.3')
      .option('--api-url <url>', 'Override the API base URL')
      .option('--format <format>', 'Output format', 'json');
    const jobs = P.command('jobs').description(
      'Manage jobs in the authenticated account.',
    );
    annotate(
      jobs
        .command('list')
        .description('List jobs (paginated).')
        .option(
          '--status <status>',
          'Filter by status (draft|pending_approval|published|expired|archived)',
        )
        .option('--limit <n>', 'Page size'),
      {
        examples: ['cavuno jobs list --status published'],
        mapsTo: 'GET /v1/jobs',
      },
    );
    annotate(
      jobs
        .command('get')
        .description('Fetch a single job by ID.')
        .argument('<id>', 'Job ID'),
      { examples: ['cavuno jobs get k17abc...'], mapsTo: 'GET /v1/jobs/:id' },
    );
    jobs
      .command('create')
      .description('Create a draft job.')
      .requiredOption('--title <title>', 'Job title (required)');
    P.command('settings').command('get');
    const posts = P.command('blog').command('posts');
    annotate(
      posts
        .command('create')
        .requiredOption('--title <title>', 'Post title')
        .option('--seo-title <text>', 'SEO meta title'),
      {
        examples: ['cavuno blog posts create --title "Hello"'],
        mapsTo: 'POST /v1/blog/posts',
      },
    );
    posts.command('list');
    if (withUsage) P.command('usage').command('get');
    return P;
  }

  it('describes the jobs group', () => {
    const manifest = buildManifest(fixtureProgram(), { groups: ['jobs'] });
    const jobs = manifest.groups[0]!;
    const command = (name: string) =>
      jobs.commands.find((c) => c.name === name)!;
    expect(manifest.groups.map((g) => g.name)).toStrictEqual(['jobs']); // CLI-MANIFEST-01
    expect(jobs.commands.map((c) => c.name).sort()).toStrictEqual([
      'create',
      'get',
      'list',
    ]); // CLI-MANIFEST-01
    expect(jobs.description).toBe('Manage jobs in the authenticated account.'); // CLI-MANIFEST-02
    expect(command('list').description).toBe('List jobs (paginated).'); // CLI-MANIFEST-03
    expect(command('get').arguments).toStrictEqual([
      { name: 'id', description: 'Job ID', required: true, variadic: false },
    ]); // CLI-MANIFEST-04
    const status = command('list').options.find(
      (o) => o.flags === '--status <status>',
    );
    // CLI-MANIFEST-05
    expect(status?.description).toContain('Filter by status');
    expect(status?.required).toBe(false);
    expect(
      command('create').options.find((o) => o.flags === '--title <title>')
        ?.required,
    ).toBe(true); // CLI-MANIFEST-06
    // CLI-MANIFEST-07
    expect(command('get').examples).toStrictEqual([
      'cavuno jobs get k17abc...',
    ]);
    expect(command('get').mapsTo).toBe('GET /v1/jobs/:id');
    // CLI-MANIFEST-08
    expect(command('list').synopsis).toBe('cavuno jobs list [options]');
    expect(command('get').synopsis).toBe('cavuno jobs get <id>');
    expect(manifest.version).toBe('1.2.3'); // CLI-MANIFEST-09
  });

  it('flattens nested groups and keeps the requested group order', () => {
    const blog = buildManifest(fixtureProgram(), { groups: ['blog'] })
      .groups[0]!;
    expect(blog.commands.map((c) => c.name).sort()).toStrictEqual([
      'posts create',
      'posts list',
    ]); // CLI-MANIFEST-10
    const create = blog.commands.find((c) => c.name === 'posts create')!;
    // CLI-MANIFEST-11
    expect(create.options.map((o) => o.flags).sort()).toStrictEqual([
      '--seo-title <text>',
      '--title <title>',
    ]);
    expect(create.mapsTo).toBe('POST /v1/blog/posts');
    expect(create.examples).toStrictEqual([
      'cavuno blog posts create --title "Hello"',
    ]);
    expect(create.synopsis).toBe('cavuno blog posts create [options]'); // CLI-MANIFEST-12
    expect(
      buildManifest(fixtureProgram(true), {
        groups: ['usage', 'jobs'],
      }).groups.map((g) => g.name),
    ).toStrictEqual(['usage', 'jobs']); // CLI-MANIFEST-13
  });
});

describe('the real program and the committed manifest', () => {
  const version = (
    JSON.parse(packageFile('package.json')) as { version: string }
  ).version;

  it('matches the committed manifest.json', () => {
    const program = createCliProgram(version);
    expect(program.description()).toBe(
      'Manage your Cavuno job board from the command line.',
    ); // CLI-PROGRAM-01
    // CLI-PROGRAM-02
    expect(program.commands.map((c) => c.name()).sort()).toStrictEqual(
      [...PUBLIC_GROUPS].sort(),
    );
    const committed = JSON.parse(packageFile('manifest.json')) as {
      generatedAt: string;
    };
    expect(committed).toStrictEqual(
      JSON.parse(
        JSON.stringify(
          buildManifest(program, {
            groups: PUBLIC_GROUPS,
            generatedAt: committed.generatedAt,
          }),
        ),
      ),
    );
  });
});

describe('operations, usage and me commands', () => {
  beforeEach(() => {
    vi.stubEnv('CAVUNO_API_KEY', KEY);
    vi.stubEnv('CAVUNO_API_URL', LOCAL_API);
  });

  function program(register: (root: Command) => void): Command {
    const root = new Command()
      .exitOverride()
      .option('--api-url <url>')
      .option('--format <format>', 'Output format', 'json')
      .configureOutput({ writeOut: () => {}, writeErr: () => {} });
    register(root);
    return root;
  }
  const operations = (...args: string[]) =>
    program(registerOperationsCommand).parseAsync(
      ['node', 'cavuno', 'operations', ...args],
      {
        from: 'node',
      },
    );
  const subcommands = (register: (root: Command) => void, name: string) =>
    program(register)
      .commands.find((c) => c.name() === name)
      ?.commands.map((c) => c.name());

  it('registers operations get, cancel and wait', () => {
    expect(
      subcommands(registerOperationsCommand, 'operations')?.sort(),
    ).toStrictEqual(['cancel', 'get', 'wait']); // CLI-OPS-01
  });

  it('gets, cancels and waits for operations', async () => {
    serve(() => json(200, { id: 'op_1', state: 'running' }));
    await operations('get', 'op_1');
    // CLI-OPS-02
    expect(calls).toStrictEqual([
      {
        url: `${LOCAL_API}/operations/op_1`,
        method: 'GET',
        authorization: `Bearer ${KEY}`,
        body: null,
      },
    ]);

    serve(() => json(200, { id: 'op_1', cancelRequested: true }));
    await operations('cancel', 'op_1');
    // CLI-OPS-03
    expect(calls).toMatchObject([
      {
        url: `${LOCAL_API}/operations/op_1/cancel`,
        method: 'POST',
        body: null,
      },
    ]);

    serve(() => json(200, { id: 'op_1', state: 'succeeded' }));
    await operations(
      'wait',
      'op_1',
      '--interval-ms',
      '100',
      '--timeout-ms',
      '1000',
    );
    // CLI-OPS-04
    expect(calls).toMatchObject([
      { url: `${LOCAL_API}/operations/op_1`, method: 'GET' },
    ]);

    serve(() => json(200, { id: 'op_1', state: 'failed' }));
    // CLI-OPS-05
    await expect(
      operations(
        'wait',
        'op_1',
        '--interval-ms',
        '100',
        '--timeout-ms',
        '1000',
      ),
    ).rejects.toMatchObject({ exitCode: 7 });

    serve(() => json(404, { error: { code: 'operations_not_found' } }));
    // CLI-OPS-06
    await expect(operations('get', 'op_missing')).rejects.toMatchObject({
      exitCode: 4,
    });
    expect(calls[0]!.url).toBe(`${LOCAL_API}/operations/op_missing`);
  });

  it('gets usage', async () => {
    serve(() =>
      json(200, {
        object: 'usage',
        capacities: [
          { key: 'active_jobs', used: 47, limit: 100, remaining: 53 },
          {
            key: 'confirmed_subscribers',
            used: 420,
            limit: 1000,
            remaining: 580,
          },
          { key: 'team_seats', used: 3, limit: 5, remaining: 2 },
        ],
      }),
    );
    const root = new Command().exitOverride();
    registerUsageCommand(root);
    await root.parseAsync(['usage', 'get'], { from: 'user' });
    // CLI-USAGE-01
    expect(calls).toMatchObject([{ url: `${LOCAL_API}/usage`, method: 'GET' }]);
    const stdout = log.mock.calls.map((args) => args.join(' ')).join('\n');
    for (const key of ['active_jobs', 'confirmed_subscribers', 'team_seats'])
      expect(stdout).toContain(key);
  });

  it('gets the operator identity', async () => {
    expect(subcommands(registerMeCommand, 'me')).toStrictEqual(['get']); // CLI-ME-01
    const P = {
      object: 'operator',
      board: { id: 'acc_1', slug: 'acme', name: 'Acme' },
      actor: {
        type: 'api_key',
        role: null,
        permissions: ['members.self'],
        scopes: ['members.self'],
      },
    };
    serve(() => json(200, P));
    await program(registerMeCommand).parseAsync(
      ['node', 'cavuno', 'me', 'get'],
      { from: 'node' },
    );
    // CLI-ME-02
    expect(calls).toMatchObject([{ url: `${LOCAL_API}/me`, method: 'GET' }]);
    expect(log).toHaveBeenCalledWith(JSON.stringify(P, null, 2));
  });
});

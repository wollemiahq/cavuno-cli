// What this file checks, by id: resources-1.behaviours.md
import { Command } from 'commander';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
  vi,
  type MockInstance,
} from 'vitest';

import { registerAnalyticsCommand } from '../commands/analytics.js';
import { registerBackfillCommand } from '../commands/backfill.js';
import { registerBillingCommand } from '../commands/billing.js';
import { registerBlogCommand } from '../commands/blog.js';
import { registerCandidatesCommand } from '../commands/candidates.js';
import { registerCompaniesCommand } from '../commands/companies.js';
import { registerContactsCommand } from '../commands/contacts.js';
import { registerDistributionCommand } from '../commands/distribution.js';
import { registerDomainsCommand } from '../commands/domains.js';
import { registerEmailDomainsCommand } from '../commands/email-domains.js';
import { registerEmployersCommand } from '../commands/employers.js';
import { registerImportsCommand } from '../commands/imports.js';
import { CliError } from '../lib/auth.js';
import { FEEDBACK_HINT, fromApiError } from '../lib/error.js';
import { createCliProgram } from '../program.js';

import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// ── Harness ────────────────────────────────────────────────────────────────

const KEY = `cavuno_live_${'a'.repeat(16)}_${'A'.repeat(32)}`;
const BASE = 'http://localhost:3000/api/v1';
const BASE_PATH = '/api/v1';
const UUID = /^[0-9a-f-]{36}$/;
const DIST_KEY = /^cli-\d+-[0-9a-z]+$/;

interface Call {
  method: string;
  path: string;
  url: URL;
  headers: Headers;
  request: Request;
}

let calls: Call[] = [];
let routes = new Map<string, () => Response>();
let tmp = '';
let logSpy: MockInstance<typeof console.log>;
let errSpy: MockInstance<typeof console.error>;
let exitSpy: MockInstance<typeof process.exit>;
const savedTty: Array<
  [NodeJS.ReadStream | NodeJS.WriteStream, PropertyDescriptor | undefined]
> = [];

class ExitCalled extends Error {
  constructor(readonly code: string | number | null | undefined) {
    super(`process.exit(${String(code)})`);
  }
}

/** Answer `method path` (relative to the API base) with `status` and a JSON body (none for 204). */
function on(method: string, path: string, status: number, body?: unknown) {
  routes.set(`${method} ${path}`, () =>
    body === undefined
      ? new Response(null, { status })
      : new Response(JSON.stringify(body), {
          status,
          headers: { 'Content-Type': 'application/json' },
        }),
  );
}

function onBytes(method: string, path: string, bytes: number[]) {
  routes.set(
    `${method} ${path}`,
    () => new Response(new Uint8Array(bytes), { status: 200 }),
  );
}

async function fakeFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const request = new Request(input, init);
  const url = new URL(request.url);
  const path = url.pathname.startsWith(BASE_PATH)
    ? url.pathname.slice(BASE_PATH.length)
    : url.pathname;
  calls.push({
    method: request.method,
    path,
    url,
    headers: request.headers,
    request,
  });
  const handler = routes.get(`${request.method} ${path}`);
  return handler
    ? handler()
    : new Response(JSON.stringify({ object: 'ok' }), { status: 200 });
}

function run(register: (program: Command) => void, ...args: string[]) {
  const program = new Command()
    .option('--api-url <url>')
    .option('--format <format>', '', 'json');
  register(program);
  return program.parseAsync(args, { from: 'user' });
}

function only(): Call {
  expect(calls).toHaveLength(1);
  return calls[0]!;
}

function logs(): unknown[] {
  return logSpy.mock.calls.map((c) => c[0]);
}

function query(call: Call): Record<string, string> {
  return Object.fromEntries(call.url.searchParams);
}

async function body(call: Call): Promise<unknown> {
  expect(call.headers.get('content-type')).toBe('application/json');
  return JSON.parse(await call.request.text()) as unknown;
}

async function expectNoBody(call: Call) {
  expect(await call.request.text()).toBe('');
  expect(call.headers.get('content-type')).toBeNull();
}

async function cliError(promise: Promise<unknown>): Promise<CliError> {
  const err = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(CliError);
  return err as CliError;
}

async function expectExit2(promise: Promise<unknown>, stderr: string) {
  await expect(promise).rejects.toBeInstanceOf(ExitCalled);
  expect(exitSpy).toHaveBeenCalledWith(2);
  expect(errSpy).toHaveBeenCalledWith(stderr);
  expect(calls).toHaveLength(0);
}

function subcommands(
  register: (program: Command) => void,
  ...path: string[]
): string[] {
  const program = new Command();
  register(program);
  let cmd: Command = program;
  for (const name of path) {
    cmd = cmd.commands.find((c) => c.name() === name)!;
  }
  return cmd.commands.map((c) => c.name()).sort();
}

function setTty(stream: NodeJS.ReadStream | NodeJS.WriteStream) {
  savedTty.push([stream, Object.getOwnPropertyDescriptor(stream, 'isTTY')]);
  Object.defineProperty(stream, 'isTTY', {
    value: false,
    configurable: true,
    writable: true,
  });
}

beforeEach(() => {
  calls = [];
  routes = new Map();
  tmp = mkdtempSync(join(tmpdir(), 'cavuno-res1-'));
  vi.stubEnv('CAVUNO_API_KEY', KEY);
  vi.stubEnv('CAVUNO_API_URL', BASE);
  vi.stubEnv('CAVUNO_CONFIG_DIR', join(tmp, 'config'));
  vi.stubGlobal('fetch', fakeFetch);
  logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  errSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  exitSpy = vi.spyOn(process, 'exit').mockImplementation((code): never => {
    throw new ExitCalled(code);
  });
  setTty(process.stdin);
  setTty(process.stdout);
});

afterEach(() => {
  for (const [stream, descriptor] of savedTty.splice(0).reverse()) {
    if (descriptor) Object.defineProperty(stream, 'isTTY', descriptor);
    else Reflect.deleteProperty(stream, 'isTTY');
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  rmSync(tmp, { recursive: true, force: true });
});

// ── analytics ──────────────────────────────────────────────────────────────

describe('analytics', () => {
  test.each([
    // CLI-ANALYTICS-01
    {
      args: ['overview', '--start', '2026-01-01', '--end', '2026-01-30'],
      path: '/analytics/overview',
      q: { start: '2026-01-01', end: '2026-01-30' },
    },
    // CLI-ANALYTICS-02
    {
      args: ['traffic', '--start', '2026-01-01', '--end', '2026-01-07'].concat([
        '--limit',
        '5',
      ]),
      path: '/analytics/traffic',
      q: { start: '2026-01-01', end: '2026-01-07', limit: '5' },
    },
    // CLI-ANALYTICS-03
    {
      args: [
        'apply-clicks',
        '--start',
        '2026-01-01',
        '--end',
        '2026-01-30',
      ].concat(['--limit', '100', '--cursor', '100']),
      path: '/analytics/apply-clicks',
      q: {
        start: '2026-01-01',
        end: '2026-01-30',
        limit: '100',
        cursor: '100',
      },
    },
    // CLI-ANALYTICS-04
    {
      args: ['job-visitors', '--start', '2026-01-01', '--end', '2026-01-30'],
      path: '/analytics/job-visitors',
      q: { start: '2026-01-01', end: '2026-01-30' },
    },
  ])(
    'analytics $args.0 sends GET $path with exactly its query',
    async (row) => {
      await run(registerAnalyticsCommand, 'analytics', ...row.args);
      const call = only();
      expect(call.method).toBe('GET'); // CLI-ANALYTICS-01..04
      expect(call.path).toBe(row.path);
      expect(query(call)).toStrictEqual(row.q);
    },
  );
});

// ── backfill ───────────────────────────────────────────────────────────────

describe('backfill', () => {
  const bf = (...args: string[]) =>
    run(registerBackfillCommand, 'backfill', ...args);

  test('rules list sends one GET with no query', async () => {
    await bf('rules', 'list');
    const call = only(); // CLI-BF-01
    expect(call.method).toBe('GET');
    expect(call.path).toBe('/backfill/rules');
    expect(call.url.search).toBe('');
  });

  test('rules get sends GET /backfill/rules/r1', async () => {
    await bf('rules', 'get', 'r1');
    const call = only();
    expect([call.method, call.path]).toEqual(['GET', '/backfill/rules/r1']); // CLI-BF-02
  });

  test('rules create posts name and parsed rules with the key', async () => {
    const rules = [
      {
        match: 'any',
        conditions: [
          { field: 'title', operator: 'contains_any', terms: ['engineer'] },
        ],
      },
    ];
    await bf(
      'rules',
      'create',
      '--name',
      'Engineering',
      '--rules',
      JSON.stringify(rules),
      '--idempotency-key',
      'k1',
    );
    const call = only();
    // CLI-BF-03
    expect([call.method, call.path]).toEqual(['POST', '/backfill/rules']);
    expect(call.headers.get('idempotency-key')).toBe('k1');
    expect(await body(call)).toStrictEqual({ name: 'Engineering', rules });
  });

  test('rules remove --yes sends DELETE with the key and prints nothing', async () => {
    on('DELETE', '/backfill/rules/r1', 204);
    await bf('rules', 'remove', 'r1', '--yes', '--idempotency-key', 'k2');
    const call = only();
    // CLI-BF-04
    expect([call.method, call.path]).toEqual(['DELETE', '/backfill/rules/r1']);
    expect(call.headers.get('idempotency-key')).toBe('k2');
    expect(logs()).toEqual([]);
  });

  test('companies list --state available sends the state query', async () => {
    await bf('companies', 'list', '--state', 'available');
    const call = only();
    // CLI-BF-05
    expect([call.method, call.path]).toEqual(['GET', '/backfill/companies']);
    expect(query(call)).toStrictEqual({ state: 'available' });
  });

  test.each([
    { verb: 'start', key: 's1' }, // CLI-BF-06
    { verb: 'stop', key: 's2' }, // CLI-BF-07
    { verb: 'mark-no-match', key: 'm2' }, // CLI-BF-10
  ])('companies $verb co1 posts with no body', async ({ verb, key }) => {
    await bf('companies', verb, 'co1', '--idempotency-key', key);
    const call = only();
    // CLI-BF-06 / CLI-BF-07 / CLI-BF-10
    expect(call.method).toBe('POST');
    expect(call.path).toBe(`/backfill/companies/co1/${verb}`);
    expect(call.headers.get('idempotency-key')).toBe(key);
    await expectNoBody(call);
  });

  test('companies bulk-start splits the ids', async () => {
    await bf(
      'companies',
      'bulk-start',
      '--company-ids',
      'co1,co2',
      '--idempotency-key',
      'b1',
    );
    const call = only();
    // CLI-BF-08
    expect([call.method, call.path]).toEqual([
      'POST',
      '/backfill/companies/bulk-start',
    ]);
    expect(call.headers.get('idempotency-key')).toBe('b1');
    expect(await body(call)).toStrictEqual({ companyIds: ['co1', 'co2'] });
  });

  test('companies match sends the candidate index and start flag', async () => {
    await bf(
      'companies',
      'match',
      'co1',
      '--candidate-index',
      '0',
      '--start',
      '--idempotency-key',
      'm1',
    );
    const call = only();
    // CLI-BF-09
    expect([call.method, call.path]).toEqual([
      'POST',
      '/backfill/companies/co1/match',
    ]);
    expect(call.headers.get('idempotency-key')).toBe('m1');
    expect(await body(call)).toStrictEqual({ candidateIndex: 0, start: true });
  });

  test.each([
    { args: ['progress'], path: '/backfill/progress' }, // CLI-BF-11
    { args: ['settings', 'get'], path: '/backfill/settings' }, // CLI-BF-12
  ])('$args sends exactly one GET $path', async ({ args, path }) => {
    await bf(...args);
    const call = only(); // CLI-BF-11 / CLI-BF-12
    expect([call.method, call.path]).toEqual(['GET', path]);
  });

  test('settings update sends only the given settings', async () => {
    await bf(
      'settings',
      'update',
      '--job-limit',
      '2000',
      '--no-sponsored-jobs',
      '--idempotency-key',
      'u1',
    );
    const call = only();
    // CLI-BF-13
    expect([call.method, call.path]).toEqual(['PATCH', '/backfill/settings']);
    expect(call.headers.get('idempotency-key')).toBe('u1');
    expect(await body(call)).toStrictEqual({
      jobLimit: 2000,
      sponsoredJobsEnabled: false,
    });
  });

  test('settings update clears a setting with an empty string', async () => {
    await bf(
      'settings',
      'update',
      '--max-job-age-days',
      '',
      '--exclude-worldwide-remote',
      '--sponsored-jobs',
      '--idempotency-key',
      'u2',
    );
    const call = only();
    // CLI-BF-14
    expect([call.method, call.path]).toEqual(['PATCH', '/backfill/settings']);
    expect(call.headers.get('idempotency-key')).toBe('u2');
    expect(await body(call)).toStrictEqual({
      maxJobAgeDays: null,
      excludeWorldwideRemote: true,
      sponsoredJobsEnabled: true,
    });
  });

  test('settings update with no flags exits 2 without a request', async () => {
    // CLI-BF-15
    await expectExit2(
      bf('settings', 'update'),
      'Pass at least one of --job-limit, --max-job-age-days, --[no-]exclude-worldwide-remote, --[no-]sponsored-jobs',
    );
  });

  test('blocked-jobs unblock-all posts with no body', async () => {
    await bf('blocked-jobs', 'unblock-all', '--yes', '--idempotency-key', 'b9');
    const call = only();
    // CLI-BF-16
    expect([call.method, call.path]).toEqual([
      'POST',
      '/backfill/blocked-jobs/unblock-all',
    ]);
    expect(call.headers.get('idempotency-key')).toBe('b9');
    await expectNoBody(call);
  });
});

// ── billing ────────────────────────────────────────────────────────────────

describe('billing', () => {
  test.each([
    { cmd: 'subscription', path: '/billing/subscription' }, // CLI-BILLING-01
    { cmd: 'connect', path: '/billing/connect' }, // CLI-BILLING-02
  ])('billing $cmd sends exactly one GET $path', async ({ cmd, path }) => {
    await run(registerBillingCommand, 'billing', cmd);
    const call = only(); // CLI-BILLING-01 / CLI-BILLING-02
    expect([call.method, call.path]).toEqual(['GET', path]);
    expect(call.headers.get('idempotency-key')).toBeNull();
  });

  test('billing connect-link posts with no body and prints the url', async () => {
    on('POST', '/billing/connect/onboarding-link', 200, {
      object: 'billing_connect_onboarding_link',
      url: 'https://connect.stripe.com/setup/s/abc',
      expiresAt: '2024-01-01T00:05:00.000Z',
    });
    await run(registerBillingCommand, 'billing', 'connect-link');
    const call = only();
    // CLI-BILLING-03
    expect([call.method, call.path]).toEqual([
      'POST',
      '/billing/connect/onboarding-link',
    ]);
    await expectNoBody(call);
    expect(String(logs()[0])).toContain(
      'https://connect.stripe.com/setup/s/abc',
    );
  });
});

// ── blog ───────────────────────────────────────────────────────────────────

describe('blog', () => {
  const blog = (...args: string[]) => run(registerBlogCommand, 'blog', ...args);

  test('has exactly the posts, authors and tags groups', () => {
    // CLI-BLOG-01
    expect(subcommands(registerBlogCommand, 'blog')).toEqual([
      'authors',
      'posts',
      'tags',
    ]);
    expect(subcommands(registerBlogCommand, 'blog', 'posts')).toEqual([
      'batch',
      'create',
      'delete',
      'get',
      'list',
      'publish',
      'search',
      'toggle-featured',
      'unpublish',
      'update',
    ]);
    const crud = ['create', 'delete', 'get', 'list', 'update'];
    expect(subcommands(registerBlogCommand, 'blog', 'authors')).toEqual(crud);
    expect(subcommands(registerBlogCommand, 'blog', 'tags')).toEqual(crud);
  });

  test('posts list --status draft', async () => {
    await blog('posts', 'list', '--status', 'draft');
    const call = only();
    // CLI-BLOG-02
    expect([call.method, call.path]).toEqual(['GET', '/blog/posts']);
    expect(query(call)).toStrictEqual({ status: 'draft' });
  });

  test('posts create splits and trims author ids', async () => {
    await blog(
      'posts',
      'create',
      '--title',
      'Hiring trends',
      '--author-ids',
      'k_a, k_b',
    );
    const call = only();
    // CLI-BLOG-03
    expect([call.method, call.path]).toEqual(['POST', '/blog/posts']);
    expect(await body(call)).toStrictEqual({
      title: 'Hiring trends',
      authorIds: ['k_a', 'k_b'],
    });
    expect(call.headers.get('idempotency-key')).toBeNull();
  });

  test('posts create sends SEO and feature-image fields', async () => {
    await blog(
      'posts',
      'create',
      '--title',
      'Hiring trends',
      '--seo-title',
      'Hiring trends in 2026',
      '--seo-description',
      'What the data says',
      '--canonical-url',
      'https://example.com/canonical',
      '--feature-image-alt',
      'A team collaborating',
      '--feature-image-caption',
      'Photo by Cavuno',
    );
    const call = only();
    // CLI-BLOG-04
    expect([call.method, call.path]).toEqual(['POST', '/blog/posts']);
    expect(await body(call)).toStrictEqual({
      title: 'Hiring trends',
      seoTitle: 'Hiring trends in 2026',
      seoDescription: 'What the data says',
      canonicalUrl: 'https://example.com/canonical',
      featureImageAlt: 'A team collaborating',
      featureImageCaption: 'Photo by Cavuno',
    });
  });

  test('posts update sends only the given fields', async () => {
    await blog(
      'posts',
      'update',
      'k1updateme',
      '--seo-title',
      'Updated SEO title',
      '--canonical-url',
      'https://example.com/new',
      '--feature-image-caption',
      'New caption',
    );
    const call = only();
    // CLI-BLOG-05
    expect([call.method, call.path]).toEqual([
      'PATCH',
      '/blog/posts/k1updateme',
    ]);
    expect(await body(call)).toStrictEqual({
      seoTitle: 'Updated SEO title',
      canonicalUrl: 'https://example.com/new',
      featureImageCaption: 'New caption',
    });
  });

  test('posts publish posts to /publish only', async () => {
    await blog('posts', 'publish', 'k1publishme');
    const call = only();
    // CLI-BLOG-06
    expect([call.method, call.path]).toEqual([
      'POST',
      '/blog/posts/k1publishme/publish',
    ]);
    await expectNoBody(call);
  });

  test('authors create', async () => {
    await blog('authors', 'create', '--name', 'Alex Chen');
    const call = only();
    // CLI-BLOG-07
    expect([call.method, call.path]).toEqual(['POST', '/blog/authors']);
    expect(await body(call)).toStrictEqual({ name: 'Alex Chen' });
  });

  test('tags create', async () => {
    await blog(
      'tags',
      'create',
      '--name',
      'Hiring',
      '--visibility',
      'internal',
    );
    const call = only();
    // CLI-BLOG-08
    expect([call.method, call.path]).toEqual(['POST', '/blog/tags']);
    expect(await body(call)).toStrictEqual({
      name: 'Hiring',
      visibility: 'internal',
    });
  });

  test('posts get 404 exits 4', async () => {
    on('GET', '/blog/posts/k_missing', 404, {
      error: { code: 'blog_post_not_found' },
    });
    const err = await cliError(blog('posts', 'get', 'k_missing'));
    expect(only().path).toBe('/blog/posts/k_missing'); // CLI-BLOG-09
    expect(err.exitCode).toBe(4);
    expect(err.message.startsWith('✗ blog_post_not_found (404)')).toBe(true);
  });

  test.each(['posts', 'authors', 'tags'])(
    '%s delete without --yes refuses with exit 2',
    async (group) => {
      const err = await cliError(blog(group, 'delete', 'k97'));
      expect(err.exitCode).toBe(2); // CLI-BLOG-10
      expect(calls).toHaveLength(0);
    },
  );

  test.each(['posts', 'authors', 'tags'])(
    '%s delete --yes sends DELETE',
    async (group) => {
      on('DELETE', `/blog/${group}/k97`, 204);
      await blog(group, 'delete', 'k97', '--yes');
      const call = only();
      // CLI-BLOG-11
      expect([call.method, call.path]).toEqual([
        'DELETE',
        `/blog/${group}/k97`,
      ]);
      expect(logs()).toEqual([]);
    },
  );
});

// ── candidates ─────────────────────────────────────────────────────────────

describe('candidates', () => {
  const cand = (...args: string[]) =>
    run(registerCandidatesCommand, 'candidates', ...args);
  const op = { id: 'ops_1', object: 'operation', kind: 'candidates.remove' };

  test('has exactly delete, get, list, resume', () => {
    // CLI-CANDIDATES-01
    expect(subcommands(registerCandidatesCommand, 'candidates')).toEqual([
      'delete',
      'get',
      'list',
      'resume',
    ]);
  });

  test('list sends hasResume as the string true, last', async () => {
    await cand('list', '--search', 'alice', '--has-resume', '--limit', '10');
    const call = only();
    // CLI-CANDIDATES-02
    expect([call.method, call.path]).toEqual(['GET', '/candidates']);
    expect([...call.url.searchParams]).toEqual([
      ['search', 'alice'],
      ['limit', '10'],
      ['hasResume', 'true'],
    ]);
  });

  test('delete --yes sends DELETE with a generated key', async () => {
    on('DELETE', '/candidates/nh7abc', 202, op);
    await cand('delete', 'nh7abc', '--yes');
    const call = only();
    // CLI-CANDIDATES-03
    expect([call.method, call.path]).toEqual(['DELETE', '/candidates/nh7abc']);
    expect(call.headers.get('idempotency-key')).toMatch(UUID);
    expect(logs()).toEqual([JSON.stringify(op, null, 2)]);
  });

  test('resume writes the downloaded bytes to --output', async () => {
    onBytes('GET', '/candidates/nh7abc/resume', [1, 2, 3]);
    const out = join(tmp, 'resume.pdf');
    await cand('resume', 'nh7abc', '--output', out);
    const call = only();
    // CLI-CANDIDATES-04
    expect([call.method, call.path]).toEqual([
      'GET',
      '/candidates/nh7abc/resume',
    ]);
    expect([...readFileSync(out)]).toEqual([1, 2, 3]);
  });

  test('delete without --yes refuses with exit 2', async () => {
    const err = await cliError(cand('delete', 'nh7abc'));
    expect(err.exitCode).toBe(2); // CLI-CANDIDATES-05
    expect(calls).toHaveLength(0);
  });

  test('delete --idempotency-key is sent as given', async () => {
    on('DELETE', '/candidates/nh7abc', 202, op);
    await cand(
      'delete',
      'nh7abc',
      '--yes',
      '--idempotency-key',
      'candidate-delete-attempt-1',
    );
    const call = only();
    // CLI-CANDIDATES-06
    expect([call.method, call.path]).toEqual(['DELETE', '/candidates/nh7abc']);
    expect(call.headers.get('idempotency-key')).toBe(
      'candidate-delete-attempt-1',
    );
  });

  test('delete --wait polls the operation and prints the terminal state', async () => {
    const done = { id: 'ops_1', object: 'operation', state: 'succeeded' };
    on('DELETE', '/candidates/nh7abc', 202, op);
    on('GET', '/operations/ops_1', 200, done);
    await cand('delete', 'nh7abc', '--yes', '--wait');
    // CLI-CANDIDATES-07
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      'DELETE /candidates/nh7abc',
      'GET /operations/ops_1',
    ]);
    expect(logs()).toEqual([JSON.stringify(done, null, 2)]);
  });
});

// ── companies ──────────────────────────────────────────────────────────────

describe('companies', () => {
  const co = (...args: string[]) =>
    run(registerCompaniesCommand, 'companies', ...args);

  test('includes upload-logo and delete-logo', () => {
    const names = subcommands(registerCompaniesCommand, 'companies');
    expect(names).toContain('upload-logo'); // CLI-COMPANIES-01
    expect(names).toContain('delete-logo');
  });

  test('upload-logo posts multipart form data with the file bytes', async () => {
    const file = join(tmp, 'logo.png');
    writeFileSync(file, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    on('POST', '/companies/k18company/logo', 201, {
      id: 'k18company',
      object: 'company',
      logoUrl: 'https://logo',
    });
    await co('upload-logo', 'k18company', file);
    const call = only();
    // CLI-COMPANIES-02
    expect([call.method, call.path]).toEqual([
      'POST',
      '/companies/k18company/logo',
    ]);
    expect(call.headers.get('authorization')).toBe(`Bearer ${KEY}`);
    expect(call.headers.get('content-type')).toMatch(/^multipart\/form-data/);
    const part = (await call.request.formData()).get('file');
    expect(part).toBeInstanceOf(Blob);
    expect([...new Uint8Array(await (part as Blob).arrayBuffer())]).toEqual([
      0x89, 0x50, 0x4e, 0x47,
    ]);
  });

  test('delete-logo --yes sends DELETE', async () => {
    on('DELETE', '/companies/k18company/logo', 204);
    await co('delete-logo', 'k18company', '--yes');
    const call = only();
    // CLI-COMPANIES-03
    expect([call.method, call.path]).toEqual([
      'DELETE',
      '/companies/k18company/logo',
    ]);
    expect(logs()).toEqual([]);
  });

  test('delete-logo without --yes refuses with exit 2', async () => {
    const err = await cliError(co('delete-logo', 'k18company'));
    expect(err.exitCode).toBe(2); // CLI-COMPANIES-04
    expect(calls).toHaveLength(0);
  });

  test.each([
    {
      id: 'CLI-COMPANIES-05',
      args: ['create', '--name', 'Acme', '--markets', 'fintech, saas'],
      method: 'POST',
      path: '/companies',
      expected: { name: 'Acme', markets: ['fintech', 'saas'] },
    },
    {
      id: 'CLI-COMPANIES-06',
      args: ['update', 'k18company', '--markets', ''],
      method: 'PATCH',
      path: '/companies/k18company',
      expected: { markets: [] },
    },
    {
      id: 'CLI-COMPANIES-07',
      args: ['search', '--markets', 'fintech,saas'],
      method: 'POST',
      path: '/companies/search',
      expected: { filters: { markets: ['fintech', 'saas'] } },
    },
    {
      id: 'CLI-COMPANIES-08',
      args: ['list', '--markets', 'fintech', '--limit', '10'],
      method: 'POST',
      path: '/companies/search',
      expected: { limit: 10, filters: { markets: ['fintech'] } },
    },
  ])('$id: $args.0 sends the exact body', async (row) => {
    await co(...row.args);
    const call = only(); // CLI-COMPANIES-05..08 (id per row; 08 also proves no GET /companies)
    expect([call.method, call.path]).toEqual([row.method, row.path]);
    expect(await body(call)).toStrictEqual(row.expected);
  });

  test.each([
    {
      id: 'CLI-COMPANIES-09',
      args: ['list-plan-assignments', 'k18co', '--status', 'active'],
      path: '/companies/k18co/plan-assignments',
      q: { status: 'active' },
    },
    {
      id: 'CLI-COMPANIES-12',
      args: ['list-plan-invoices', 'k18co', '--limit', '10'],
      path: '/companies/k18co/plan-invoices',
      q: { limit: '10' },
    },
  ])('$id: $args.0 sends GET with its query', async (row) => {
    await co(...row.args);
    const call = only(); // CLI-COMPANIES-09 / CLI-COMPANIES-12
    expect([call.method, call.path]).toEqual(['GET', row.path]);
    expect(query(call)).toStrictEqual(row.q);
  });

  test('assign-plan posts the plan with a generated key', async () => {
    await co(
      'assign-plan',
      'k18co',
      '--plan',
      'k22gold',
      '--expires-at',
      '2027-01-01T00:00:00Z',
    );
    const call = only();
    // CLI-COMPANIES-10
    expect([call.method, call.path]).toEqual([
      'POST',
      '/companies/k18co/plan-assignments',
    ]);
    expect(call.headers.get('idempotency-key')).toMatch(UUID);
    expect(await body(call)).toStrictEqual({
      planId: 'k22gold',
      expiresAt: '2027-01-01T00:00:00Z',
    });
  });

  test.each([
    {
      id: 'CLI-COMPANIES-11',
      args: ['revoke-plan', 'k18co', 'k33assign', '--yes'],
      path: '/companies/k18co/plan-assignments/k33assign/revoke',
    },
    {
      id: 'CLI-COMPANIES-14',
      args: ['cancel-plan-invoice', 'k18co', 'k44inv', '--yes'],
      path: '/companies/k18co/plan-invoices/k44inv/cancel',
    },
  ])('$id: $args.0 posts {} with a generated key', async (row) => {
    await co(...row.args);
    const call = only(); // CLI-COMPANIES-11 / CLI-COMPANIES-14
    expect([call.method, call.path]).toEqual(['POST', row.path]);
    expect(call.headers.get('idempotency-key')).toMatch(UUID);
    expect(await call.request.text()).toBe('{}');
  });

  test('invoice-plan sends every field and the given key', async () => {
    await co(
      'invoice-plan',
      'k18co',
      '--plan',
      'k22silver',
      '--email',
      'billing@acme.test',
      '--amount-cents',
      '49900',
      '--currency',
      'usd',
      '--interval',
      'month',
      '--interval-count',
      '3',
      '--idempotency-key',
      'retry-1',
    );
    const call = only();
    // CLI-COMPANIES-13
    expect([call.method, call.path]).toEqual([
      'POST',
      '/companies/k18co/plan-invoices',
    ]);
    expect(call.headers.get('idempotency-key')).toBe('retry-1');
    expect(await body(call)).toStrictEqual({
      planId: 'k22silver',
      contactEmail: 'billing@acme.test',
      amountCents: 49900,
      currency: 'usd',
      billingInterval: 'month',
      billingIntervalCount: 3,
    });
  });
});

// ── contacts ───────────────────────────────────────────────────────────────

describe('contacts', () => {
  const ct = (...args: string[]) =>
    run(registerContactsCommand, 'contacts', ...args);

  test('list sends exactly the given filters', async () => {
    await ct(
      'list',
      '--status',
      'suppressed',
      '--subscription',
      'marketing',
      '--limit',
      '20',
    );
    const call = only();
    // CLI-CONTACTS-01
    expect([call.method, call.path]).toEqual(['GET', '/contacts']);
    expect(query(call)).toStrictEqual({
      status: 'suppressed',
      subscription: 'marketing',
      limit: '20',
    });
  });

  test('get prints the contact', async () => {
    on('GET', '/contacts/c1', 200, { id: 'c1', status: 'subscribed' });
    await ct('get', 'c1');
    const call = only();
    // CLI-CONTACTS-02
    expect([call.method, call.path]).toEqual(['GET', '/contacts/c1']);
    expect(String(logs()[0])).toContain('"status": "subscribed"');
  });

  const NO_BODY = 'no body';
  test.each([
    { args: 'get c1', req: 'GET /contacts/c1', key: false },
    { args: 'emails c1', req: 'GET /contacts/c1/emails', key: false },
    { args: 'activity c1', req: 'GET /contacts/c1/activity', key: false },
    { args: 'job-alerts c1', req: 'GET /contacts/c1/job-alerts', key: false },
    {
      args: 'job-alert c1 a1',
      req: 'GET /contacts/c1/job-alerts/a1',
      key: false,
    },
    {
      args: 'subscription c1 marketing',
      req: 'GET /contacts/c1/subscriptions/marketing',
      key: false,
    },
    { args: 'delete c1 --yes', req: 'DELETE /contacts/c1', key: true },
    {
      args: 'unsubscribe c1 --yes',
      req: 'POST /contacts/c1/unsubscribe',
      key: true,
      body: NO_BODY,
    },
    {
      args: 'resubscribe c1 --yes',
      req: 'POST /contacts/c1/resubscribe',
      key: true,
      body: NO_BODY,
    },
    {
      args: 'remove-subscription c1 job_matches --yes',
      req: 'DELETE /contacts/c1/subscriptions/job_matches',
      key: true,
    },
    {
      args: 'remove-job-alert c1 a1 --yes',
      req: 'DELETE /contacts/c1/job-alerts/a1',
      key: true,
    },
    {
      args: 'topic c1 weekly',
      req: 'GET /contacts/c1/topics/weekly',
      key: false,
    },
    {
      args: 'add-topic c1 weekly',
      req: 'POST /contacts/c1/topics',
      key: true,
      body: { key: 'weekly' },
    },
    {
      args: 'remove-topic c1 weekly --yes',
      req: 'DELETE /contacts/c1/topics/weekly',
      key: true,
    },
  ])('contacts $args sends $req', async (row) => {
    const [method = '', path = ''] = row.req.split(' ');
    on(method, path, 200, { data: [] });
    await ct(...row.args.split(' '));
    const call = only();
    // CLI-CONTACTS-03
    expect(`${call.method} ${call.path}`).toBe(row.req);
    if (row.key) expect(call.headers.get('idempotency-key')).toMatch(UUID);
    else expect(call.headers.get('idempotency-key')).toBeNull();
    if (row.body === NO_BODY) await expectNoBody(call);
    else if (row.body) expect(await body(call)).toStrictEqual(row.body);
  });

  test.each([
    'unsubscribe c1',
    'remove-subscription c1 marketing',
    'remove-job-alert c1 a1',
    'resubscribe c1',
    'remove-topic c1 weekly',
  ])('contacts %s without --yes refuses', async (args) => {
    await expect(ct(...args.split(' '))).rejects.toThrow('--yes'); // CLI-CONTACTS-04
    expect(calls).toHaveLength(0);
  });

  test('remove-subscription 204 prints nothing', async () => {
    on('DELETE', '/contacts/c1/subscriptions/job_matches', 204);
    await ct('remove-subscription', 'c1', 'job_matches', '--yes');
    const call = only();
    // CLI-CONTACTS-05
    expect([call.method, call.path]).toEqual([
      'DELETE',
      '/contacts/c1/subscriptions/job_matches',
    ]);
    expect(call.headers.get('idempotency-key')).toMatch(UUID);
    expect(logs()).toEqual([]);
  });

  test('resubscribe 409 with an unknown code exits 10', async () => {
    on('POST', '/contacts/c1/resubscribe', 409, {
      error: { code: 'not_resubscribable', message: 'No.' },
    });
    const err = await cliError(ct('resubscribe', 'c1', '--yes'));
    // CLI-CONTACTS-06
    expect(err.exitCode).toBe(10);
    expect(err.message.startsWith('✗ not_resubscribable (409)\n  No.')).toBe(
      true,
    );
  });
});

// ── distribution ───────────────────────────────────────────────────────────

describe('distribution', () => {
  const dist = (...args: string[]) =>
    run(registerDistributionCommand, 'distribution', ...args);

  test('has the feeds, origin and settings subcommands', () => {
    // CLI-DISTRIBUTION-01
    const sub = (group: string) =>
      subcommands(registerDistributionCommand, 'distribution', group);
    expect(sub('feeds')).toEqual(['create', 'get', 'list', 'remove', 'update']);
    expect(sub('origin')).toEqual(['acknowledge', 'get']);
    expect(sub('settings')).toEqual(['get', 'update']);
  });

  test('feeds create sends name, template and filter', async () => {
    await dist(
      'feeds',
      'create',
      'Remote jobs',
      '--template',
      'jooble',
      '--filter',
      '{"remoteOptions":["remote"]}',
    );
    const call = only();
    // CLI-DISTRIBUTION-02
    expect([call.method, call.path]).toEqual(['POST', '/distribution/feeds']);
    expect(call.headers.get('idempotency-key')).toMatch(DIST_KEY);
    expect(await body(call)).toStrictEqual({
      name: 'Remote jobs',
      template: 'jooble',
      filter: { remoteOptions: ['remote'] },
    });
  });

  test('feeds update clears the filter and contact email', async () => {
    await dist(
      'feeds',
      'update',
      'feed_1',
      '--filter',
      'null',
      '--clear-contact-email',
    );
    const call = only();
    // CLI-DISTRIBUTION-03
    expect([call.method, call.path]).toEqual([
      'PATCH',
      '/distribution/feeds/feed_1',
    ]);
    expect(call.headers.get('idempotency-key')).toMatch(DIST_KEY);
    expect(await body(call)).toStrictEqual({
      filter: null,
      contactEmail: null,
    });
  });

  test('feeds create with an unknown template exits 2', async () => {
    // CLI-DISTRIBUTION-04
    await expectExit2(
      dist('feeds', 'create', 'X', '--template', 'monster'),
      '--template: expected one of indeed, jooble, careerjet, jora, jobrapido, custom',
    );
  });

  test('feeds remove without --yes refuses with exit 2', async () => {
    const err = await cliError(dist('feeds', 'remove', 'feed_1'));
    expect(err.exitCode).toBe(2); // CLI-DISTRIBUTION-05
    expect(calls).toHaveLength(0);
  });

  test('feeds remove --yes sends DELETE with a key', async () => {
    on('DELETE', '/distribution/feeds/feed_1', 204);
    await dist('feeds', 'remove', 'feed_1', '--yes');
    const call = only();
    // CLI-DISTRIBUTION-06
    expect([call.method, call.path]).toEqual([
      'DELETE',
      '/distribution/feeds/feed_1',
    ]);
    expect(call.headers.get('idempotency-key')).toMatch(DIST_KEY);
  });

  test('feeds remove of a prebuilt feed exits 7', async () => {
    on('DELETE', '/distribution/feeds/feed_1', 409, {
      error: { code: 'distribution_feed_prebuilt' },
    });
    const err = await cliError(dist('feeds', 'remove', 'feed_1', '--yes'));
    expect(err.exitCode).toBe(7); // CLI-DISTRIBUTION-07
  });

  test('origin acknowledge posts with no body', async () => {
    on('POST', '/distribution/feed-origin/acknowledge', 200, {
      changed: false,
    });
    await dist('origin', 'acknowledge');
    const call = only();
    // CLI-DISTRIBUTION-08
    expect([call.method, call.path]).toEqual([
      'POST',
      '/distribution/feed-origin/acknowledge',
    ]);
    await expectNoBody(call);
  });

  test('settings update --cavuno-distribution off', async () => {
    await dist('settings', 'update', '--cavuno-distribution', 'off');
    const call = only();
    // CLI-DISTRIBUTION-09
    expect([call.method, call.path]).toEqual([
      'PATCH',
      '/distribution/settings',
    ]);
    expect(call.headers.get('idempotency-key')).toMatch(DIST_KEY);
    expect(await body(call)).toStrictEqual({
      cavunoDistributionEnabled: false,
    });
  });
});

// ── domains ────────────────────────────────────────────────────────────────

describe('domains', () => {
  const dom = (...args: string[]) =>
    run(registerDomainsCommand, 'domains', ...args);
  const op = { id: 'op_123', object: 'operation', kind: 'domains.verify' };

  test('has exactly add, get, list, remove, verify', () => {
    // CLI-DOMAINS-01
    expect(subcommands(registerDomainsCommand, 'domains')).toEqual([
      'add',
      'get',
      'list',
      'remove',
      'verify',
    ]);
  });

  test('add posts the hostname', async () => {
    on('POST', '/domains', 201, { id: 'domain_123', object: 'domain' });
    await dom('add', 'jobs.example.com');
    const call = only();
    // CLI-DOMAINS-02
    expect([call.method, call.path]).toEqual(['POST', '/domains']);
    expect(await body(call)).toStrictEqual({ domain: 'jobs.example.com' });
  });

  test('verify posts with no body', async () => {
    on('POST', '/domains/domain_123/verify', 202, op);
    await dom('verify', 'domain_123');
    const call = only();
    // CLI-DOMAINS-03
    expect([call.method, call.path]).toEqual([
      'POST',
      '/domains/domain_123/verify',
    ]);
    await expectNoBody(call);
    expect(logs()).toEqual([JSON.stringify(op, null, 2)]);
  });

  test('remove --yes sends DELETE', async () => {
    on('DELETE', '/domains/domain_123', 204);
    await dom('remove', 'domain_123', '--yes');
    const call = only();
    // CLI-DOMAINS-04
    expect([call.method, call.path]).toEqual(['DELETE', '/domains/domain_123']);
    expect(logs()).toEqual([]);
  });

  test('remove without --yes refuses with exit 2', async () => {
    const err = await cliError(dom('remove', 'domain_123'));
    expect(err.exitCode).toBe(2); // CLI-DOMAINS-05
    expect(calls).toHaveLength(0);
  });

  test('verify --wait polls once and prints the terminal state', async () => {
    const done = { id: 'op_123', object: 'operation', state: 'succeeded' };
    on('POST', '/domains/domain_123/verify', 202, op);
    on('GET', '/operations/op_123', 200, done);
    await dom('verify', 'domain_123', '--wait');
    // CLI-DOMAINS-06
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      'POST /domains/domain_123/verify',
      'GET /operations/op_123',
    ]);
    expect(logs()).toEqual([JSON.stringify(done, null, 2)]);
  });

  test('get 404 exits 4', async () => {
    on('GET', '/domains/domain_missing', 404, {
      error: { code: 'domains_not_found' },
    });
    const err = await cliError(dom('get', 'domain_missing'));
    expect(only().path).toBe('/domains/domain_missing'); // CLI-DOMAINS-07
    expect(err.exitCode).toBe(4);
  });

  test('list --limit abc exits 2', async () => {
    // CLI-DOMAINS-08
    await expectExit2(
      dom('list', '--limit', 'abc'),
      '--limit: expected an integer, got abc',
    );
  });

  test.each(['0', '51'])('list --limit %s exits 2', async (n) => {
    // CLI-DOMAINS-09
    await expectExit2(
      dom('list', '--limit', n),
      `--limit: expected an integer from 1 to 50, got ${n}`,
    );
  });
});

// ── email-domains ──────────────────────────────────────────────────────────

describe('email-domains', () => {
  const ed = (...args: string[]) =>
    run(registerEmailDomainsCommand, 'email-domains', ...args);

  test('has exactly add, get, list, remove, update, verify', () => {
    // CLI-EMAILDOMAINS-01
    expect(subcommands(registerEmailDomainsCommand, 'email-domains')).toEqual([
      'add',
      'get',
      'list',
      'remove',
      'update',
      'verify',
    ]);
  });

  test.each([
    {
      id: 'CLI-EMAILDOMAINS-02',
      args: [
        'add',
        'notifications.example.com',
        '--sender-name',
        'Acme Jobs',
        '--sender-local-part',
        'hello',
      ],
      method: 'POST',
      path: '/email-domains',
      expected: {
        domain: 'notifications.example.com',
        senderName: 'Acme Jobs',
        senderLocalPart: 'hello',
      },
    },
    {
      id: 'CLI-EMAILDOMAINS-03',
      args: ['add', 'notifications.example.com'],
      method: 'POST',
      path: '/email-domains',
      expected: { domain: 'notifications.example.com' },
    },
    {
      id: 'CLI-EMAILDOMAINS-04',
      args: ['update', 'ed_123', '--sender-name', 'Acme Careers'],
      method: 'PATCH',
      path: '/email-domains/ed_123',
      expected: { senderName: 'Acme Careers' },
    },
  ])('$id: $args.0 sends the exact body', async (row) => {
    await ed(...row.args);
    const call = only(); // CLI-EMAILDOMAINS-02 / 03 / 04 (id per row)
    expect([call.method, call.path]).toEqual([row.method, row.path]);
    expect(await body(call)).toStrictEqual(row.expected);
  });

  test('verify posts with no body', async () => {
    await ed('verify', 'ed_123');
    const call = only();
    // CLI-EMAILDOMAINS-05
    expect([call.method, call.path]).toEqual([
      'POST',
      '/email-domains/ed_123/verify',
    ]);
    await expectNoBody(call);
  });

  test('remove --yes sends DELETE', async () => {
    on('DELETE', '/email-domains/ed_123', 204);
    await ed('remove', 'ed_123', '--yes');
    const call = only();
    // CLI-EMAILDOMAINS-06
    expect([call.method, call.path]).toEqual([
      'DELETE',
      '/email-domains/ed_123',
    ]);
    expect(logs()).toEqual([]);
  });

  test('remove without --yes refuses with exit 2', async () => {
    const err = await cliError(ed('remove', 'ed_123'));
    expect(err.exitCode).toBe(2); // CLI-EMAILDOMAINS-07
    expect(calls).toHaveLength(0);
  });
});

// ── employers ──────────────────────────────────────────────────────────────

describe('employers', () => {
  const emp = (...args: string[]) =>
    run(registerEmployersCommand, 'employers', ...args);

  test('has exactly its subcommands', () => {
    // CLI-EMPLOYERS-01
    expect(subcommands(registerEmployersCommand, 'employers')).toEqual([
      'approve-claim',
      'claims',
      'delete',
      'get',
      'list',
      'membership',
      'memberships',
      'reject-claim',
    ]);
  });

  test('membership sends GET /employers/memberships/pd7abc', async () => {
    await emp('membership', 'pd7abc');
    const call = only();
    expect([call.method, call.path]).toEqual([
      'GET',
      '/employers/memberships/pd7abc',
    ]); // CLI-EMPLOYERS-02
  });

  test('claims --status approved', async () => {
    await emp('claims', '--status', 'approved');
    const call = only();
    // CLI-EMPLOYERS-03
    expect([call.method, call.path]).toEqual(['GET', '/employers/claims']);
    expect(query(call)).toStrictEqual({ status: 'approved' });
  });

  test.each([
    { verb: 'approve-claim', id: 'CLI-EMPLOYERS-04' },
    { verb: 'reject-claim', id: 'CLI-EMPLOYERS-05' },
  ])('$id: $verb posts with a generated key and no body', async ({ verb }) => {
    await emp(verb, 'pd7abc');
    const call = only();
    // CLI-EMPLOYERS-04 (approve, no --yes, not a TTY) / CLI-EMPLOYERS-05 (reject)
    expect(call.method).toBe('POST');
    expect(call.path).toBe(`/employers/claims/pd7abc/${verb.split('-')[0]}`);
    expect(call.headers.get('idempotency-key')).toMatch(UUID);
    await expectNoBody(call);
  });

  test('delete --yes sends DELETE with a generated key', async () => {
    on('DELETE', '/employers/nh7abc', 202, {
      id: 'ops_1',
      object: 'operation',
      kind: 'employers.remove',
    });
    await emp('delete', 'nh7abc', '--yes');
    const call = only();
    // CLI-EMPLOYERS-06
    expect([call.method, call.path]).toEqual(['DELETE', '/employers/nh7abc']);
    expect(call.headers.get('idempotency-key')).toMatch(UUID);
  });

  test('delete without --yes refuses with exit 2', async () => {
    const err = await cliError(emp('delete', 'nh7abc'));
    expect(err.exitCode).toBe(2); // CLI-EMPLOYERS-07
    expect(calls).toHaveLength(0);
  });

  test.each([
    { args: ['delete', 'nh7abc', '--yes'], req: 'DELETE /employers/nh7abc' },
    {
      args: ['approve-claim', 'nh7abc'],
      req: 'POST /employers/claims/nh7abc/approve',
    },
    {
      args: ['reject-claim', 'nh7abc'],
      req: 'POST /employers/claims/nh7abc/reject',
    },
  ])('$args.0 sends --idempotency-key as given', async ({ args, req }) => {
    await emp(...args, '--idempotency-key', 'idem-test');
    const call = only();
    // CLI-EMPLOYERS-08
    expect(`${call.method} ${call.path}`).toBe(req);
    expect(call.headers.get('idempotency-key')).toBe('idem-test');
  });
});

// ── feedback ───────────────────────────────────────────────────────────────

describe('feedback', () => {
  const fb = (...args: string[]) =>
    createCliProgram('9.9.9').parseAsync(['feedback', ...args], {
      from: 'user',
    });
  const threeFlags = [
    '--type',
    'missing_capability',
    '--goal',
    'List jobs by salary',
    '--message',
    'GET /v1/jobs has no salary filter',
  ];

  test('sends an anonymous report and prints the receipt', async () => {
    vi.stubEnv('CAVUNO_API_KEY', undefined);
    on('POST', '/feedback', 202, {
      id: 'fb_abc',
      status: 'accepted',
      received_at: '2026-10-17T00:00:00.000Z',
    });
    await fb(...threeFlags, '--outcome', 'blocked', '--agent-name', 'agent');
    const call = only();
    // CLI-FEEDBACK-01
    expect(call.method).toBe('POST');
    expect(call.request.url).toBe(`${BASE}/feedback`);
    expect(call.headers.get('authorization')).toBeNull();
    expect(call.headers.get('x-agent-feedback-source')).toBe('cli');
    expect(await body(call)).toStrictEqual({
      type: 'missing_capability',
      goal: 'List jobs by salary',
      message: 'GET /v1/jobs has no salary filter',
      outcome: 'blocked',
      agent: { name: 'agent' },
      metadata: { cli_version: '9.9.9' },
    });
    const first = String(logs()[0]);
    expect((JSON.parse(first) as { id: string }).id).toBe('fb_abc');
  });

  test('send with a key and --workaround attributes and describes it', async () => {
    await fb('send', ...threeFlags, '--workaround', 'Filtered client-side');
    const call = only();
    // CLI-FEEDBACK-02
    expect(call.headers.get('authorization')).toBe(`Bearer ${KEY}`);
    expect(await body(call)).toMatchObject({
      workaround: true,
      workaround_description: 'Filtered client-side',
    });
  });

  test('missing required fields exits 2 without a request', async () => {
    const err = await cliError(fb('--type', 'bug'));
    // CLI-FEEDBACK-03
    expect(err.message).toMatch(/missing --goal, --message/);
    expect(err.message).toBe(
      'feedback: missing --goal, --message (or pass them in --json)',
    );
    expect(err.exitCode).toBe(2);
    expect(calls).toHaveLength(0);
  });

  test('a 400 lists the details and tells the agent to continue', async () => {
    on('POST', '/feedback', 400, {
      error: {
        code: 'invalid_feedback',
        message: 'goal: must not be empty',
        details: [{ path: 'goal', message: 'must not be empty' }],
      },
    });
    const err = await cliError(fb(...threeFlags));
    // CLI-FEEDBACK-04
    expect(err.exitCode).toBe(2);
    expect(err.message).toContain('- goal: must not be empty');
    expect(err.message).toContain('Continue with your task.');
  });

  test('skips the session refresh hook for an expired session', async () => {
    vi.stubEnv('CAVUNO_API_KEY', undefined);
    const dir = join(tmp, 'config');
    const session = {
      clientId: 'client',
      tokenEndpoint: 'https://unreachable.invalid/oauth/token',
      resource: BASE,
      accessToken: 'expired',
      refreshToken: 'refresh',
      expiresAt: 1,
    };
    mkdirSync(dir);
    writeFileSync(
      join(dir, 'credentials.json'),
      JSON.stringify({ version: 1, sessions: { [BASE]: session } }),
    );
    await fb('--type', 'bug', '--goal', 'g', '--message', 'm');
    // CLI-FEEDBACK-05
    expect(calls.map((c) => c.request.url)).toEqual([`${BASE}/feedback`]);
  });

  test('fromApiError ends its message with the feedback hint', () => {
    const err = fromApiError(
      { error: { code: 'jobs_not_found', message: 'Job not found' } },
      { status: 404, headers: new Headers() },
    );
    expect(err.message.split('\n').at(-1)).toBe(FEEDBACK_HINT); // CLI-FEEDBACK-06
  });
});

// ── imports ────────────────────────────────────────────────────────────────

describe('imports', () => {
  const imp = (...args: string[]) =>
    run(registerImportsCommand, 'imports', ...args);
  const MAPPING = {
    schemaFingerprint: 'fp',
    sourceFormat: 'csv',
    fieldMappings: [
      { sourceColumn: 'Title', targetField: 'title', confidence: 1 },
    ],
  };

  function csvFile(): string {
    const file = join(tmp, 'jobs.csv');
    writeFileSync(file, 'title,url\nEngineer,https://x');
    return file;
  }

  test('has exactly cancel, confirm, create, get, list, quota', () => {
    // CLI-IMPORTS-01
    expect(subcommands(registerImportsCommand, 'imports')).toEqual([
      'cancel',
      'confirm',
      'create',
      'get',
      'list',
      'quota',
    ]);
  });

  test('list sends status, from and limit', async () => {
    await imp(
      'list',
      '--status',
      'completed',
      '--from',
      '2026-04-01T00:00:00.000Z',
      '--limit',
      '10',
    );
    const call = only();
    // CLI-IMPORTS-02
    expect([call.method, call.path]).toEqual(['GET', '/imports']);
    expect(query(call)).toStrictEqual({
      status: 'completed',
      from: '2026-04-01T00:00:00.000Z',
      limit: '10',
    });
    expect(call.url.search).toContain('from=2026-04-01T00%3A00%3A00.000Z');
  });

  test('list --limit 51 exits 2', async () => {
    // CLI-IMPORTS-03
    await expectExit2(
      imp('list', '--limit', '51'),
      '--limit: expected an integer from 1 to 50, got 51',
    );
  });

  test('get 404 exits 4', async () => {
    on('GET', '/imports/imports_missing', 404, {
      error: { code: 'imports_not_found' },
    });
    const err = await cliError(imp('get', 'imports_missing'));
    expect(only().path).toBe('/imports/imports_missing'); // CLI-IMPORTS-04
    expect(err.exitCode).toBe(4);
  });

  test('create uploads the csv as multipart form data', async () => {
    on('POST', '/imports', 202, { id: 'op_imp', object: 'operation' });
    await imp('create', csvFile());
    const call = only();
    // CLI-IMPORTS-05
    expect([call.method, call.path]).toEqual(['POST', '/imports']);
    expect(call.headers.get('idempotency-key')).toMatch(UUID);
    expect(call.headers.get('content-type')).toMatch(/^multipart\/form-data/);
    const form = await call.request.formData();
    const file = form.get('file');
    expect(file).toBeInstanceOf(File);
    expect((file as File).name).toBe('jobs.csv');
    expect(await (file as File).text()).toBe('title,url\nEngineer,https://x');
    expect(form.get('sourceFormat')).toBe('csv');
  });

  test('create --wait polls the operation', async () => {
    const done = { id: 'op_imp', object: 'operation', state: 'succeeded' };
    on('POST', '/imports', 202, { id: 'op_imp', object: 'operation' });
    on('GET', '/operations/op_imp', 200, done);
    await imp('create', csvFile(), '--wait');
    // CLI-IMPORTS-06
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      'POST /imports',
      'GET /operations/op_imp',
    ]);
    expect(logs()).toEqual([JSON.stringify(done, null, 2)]);
  });

  test('confirm --inline-mapping sends the parsed mapping', async () => {
    await imp(
      'confirm',
      'imports_k25',
      '--inline-mapping',
      JSON.stringify(MAPPING),
    );
    const call = only();
    // CLI-IMPORTS-07
    expect([call.method, call.path]).toEqual([
      'POST',
      '/imports/imports_k25/confirm',
    ]);
    expect(call.headers.get('idempotency-key')).toMatch(UUID);
    expect(await body(call)).toStrictEqual({ inlineMapping: MAPPING });
  });

  test('confirm without a mapping sends {}', async () => {
    await imp('confirm', 'imports_k25');
    const call = only();
    // CLI-IMPORTS-08
    expect([call.method, call.path]).toEqual([
      'POST',
      '/imports/imports_k25/confirm',
    ]);
    expect(call.headers.get('idempotency-key')).toMatch(UUID);
    expect(await call.request.text()).toBe('{}');
    expect(call.headers.get('content-type')).toBe('application/json');
  });

  test('confirm with invalid JSON exits 2', async () => {
    // CLI-IMPORTS-09
    await expectExit2(
      imp('confirm', 'imports_k25', '--inline-mapping', '{not json'),
      '--inline-mapping: value is not valid JSON',
    );
  });

  test('cancel runs without a prompt and posts with no body', async () => {
    await imp('cancel', 'imports_k25');
    const call = only();
    // CLI-IMPORTS-10
    expect([call.method, call.path]).toEqual([
      'POST',
      '/imports/imports_k25/cancel',
    ]);
    expect(call.headers.get('idempotency-key')).toMatch(UUID);
    await expectNoBody(call);
  });

  test('quota sends GET /imports/quota', async () => {
    await imp('quota');
    const call = only();
    expect([call.method, call.path]).toEqual(['GET', '/imports/quota']); // CLI-IMPORTS-11
  });
});

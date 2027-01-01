// What this file checks, by id: builder-submit.behaviours.md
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

import { builderGit } from '../commands/builder-git.js';
import { isSafeBuilderConfig } from '../commands/builder-source-policy.js';
import { packageBuilderSource } from '../commands/builder-submit.js';
import { registerBuilderCommand } from '../commands/builder.js';
import { CliError } from '../lib/auth.js';

import { createHash } from 'node:crypto';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { MockInstance } from 'vitest';

const KEY = `cavuno_live_${'a'.repeat(16)}_${'s'.repeat(32)}`;
const API = 'https://example.test/api/v1';
const STAGED = `${API}/builder/boards/board_1/drafts/draft_1/submissions/staged`;
const MANIFEST = JSON.stringify({
  boardId: 'board_1',
  draftId: 'draft_1',
  baseVersionId: 'version_1',
});
const ACCEPTED = {
  kind: 'accepted',
  versionId: 'version_2',
  candidateQueued: true,
};

type Call = { url: string; init: RequestInit };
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

function serve(
  answer: (url: string, index: number) => Response | Promise<Response>,
): void {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    calls.push({ url, init: init ?? {} });
    return answer(url, calls.length - 1);
  });
}

/** The default fake fetch, with optional overrides for the complete call. */
function serveDefault(
  complete: () => Response = () => json(200, ACCEPTED),
  operationId = 'operation_1',
): void {
  serve((url) =>
    url.endsWith('/staged')
      ? json(201, { operationId, status: 'created' })
      : url.endsWith('/payload')
        ? json(200, { operationId, status: 'uploaded' })
        : complete(),
  );
}

async function submit(directory: string): Promise<void> {
  const program = new Command()
    .name('cavuno')
    .exitOverride()
    .configureOutput({ writeOut: () => {}, writeErr: () => {} })
    .option('--api-url <url>')
    .option('--format <format>', 'Output format', 'json');
  registerBuilderCommand(program);
  await program.parseAsync(
    ['--api-url', API, 'builder', 'submit', '--directory', directory],
    { from: 'user' },
  );
}

const bodyOf = (call: Call | undefined): Record<string, unknown> =>
  JSON.parse(String(call?.init.body));
const payloadPaths = (call: Call | undefined): string[] =>
  (bodyOf(call).source as { files: Array<{ path: string }> }).files.map(
    (file) => file.path,
  );
const manifestOf = (dir: string): Record<string, unknown> =>
  JSON.parse(readFileSync(join(dir, '.git', 'cavuno-builder.json'), 'utf8'));
function write(dir: string, path: string, contents: string): void {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), contents);
}
const errorOf = (promise: Promise<unknown>) =>
  promise.then(
    () => undefined,
    (e: unknown) => e,
  );

let root: string;
let baseD: string;
let n = 0;
/** A copy of fixture D, at its own temp path. */
function D(): string {
  const dir = join(root, `d${++n}`, 'D');
  cpSync(baseD, dir, { recursive: true });
  return dir;
}
let log: MockInstance<typeof console.log>;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'cavuno-submit-test-'));
  baseD = join(root, 'base', 'D');
  mkdirSync(baseD, { recursive: true });
  builderGit(baseD, ['init', '--quiet']);
  writeFileSync(join(baseD, '.git', 'cavuno-builder.json'), MANIFEST);
  writeFileSync(join(baseD, 'package.json'), '{"name":"site"}\n');
  writeFileSync(join(baseD, 'pnpm-lock.yaml'), 'lockfileVersion: 9.0\n');
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

beforeEach(() => {
  calls = [];
  vi.stubEnv('CAVUNO_API_KEY', KEY);
  vi.stubEnv('CAVUNO_CONFIG_DIR', join(root, 'config-never-created'));
  vi.stubEnv('CAVUNO_API_URL', undefined);
  vi.stubEnv('CAVUNO_BUILDER_KEY', undefined);
  log = vi.spyOn(console, 'log').mockImplementation(() => {});
  // Fixture D has no commit, so submit warns that it cannot record the base.
  vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('builder submit', () => {
  it('stages, uploads and completes a submission, then reuses nothing on the next one', async () => {
    const dir = D();
    write(dir, 'src/new.ts', 'export const edited = true;\n');
    write(dir, '.env.local', 'SECRET=private');
    write(dir, '.pnpmfile.mjs', 'export const hooks = {};');
    write(dir, 'node_modules/ignored.js', 'ignored');
    serveDefault();
    await submit(dir);

    // CLI-SUBMIT-01
    expect(calls.map((c) => [c.init.method, c.url])).toStrictEqual([
      ['POST', STAGED],
      ['PUT', `${STAGED}/operation_1/payload`],
      ['POST', `${STAGED}/operation_1/complete`],
    ]);
    expect(calls[0]!.init.headers).toMatchObject({
      Authorization: `Bearer ${KEY}`,
      'Content-Type': 'application/json',
    });
    const created = bodyOf(calls[0]);
    expect(created).toMatchObject({
      baseVersionId: 'version_1',
      idempotencyKey: expect.stringMatching(/^[0-9a-f]{64}$/),
      payloadDigest: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
    const payloadText = String(calls[1]!.init.body);
    expect(created.payloadDigest).toBe(
      createHash('sha256').update(payloadText).digest('hex'),
    );
    const payload = bodyOf(calls[1]) as {
      baseVersionId: string;
      source: {
        format: string;
        files: Array<{ path: string; contentsBase64: string }>;
      };
    };
    expect(payload.baseVersionId).toBe('version_1');
    expect(payload.source.format).toBe('cavuno-builder-source-v1');
    expect(payloadPaths(calls[1])).toStrictEqual([
      'package.json',
      'pnpm-lock.yaml',
      'src/new.ts',
    ]);
    expect(
      Buffer.from(payload.source.files[2]!.contentsBase64, 'base64').toString(),
    ).toBe('export const edited = true;\n');
    expect(log).toHaveBeenCalledWith(JSON.stringify(ACCEPTED, null, 2));
    expect(manifestOf(dir).baseVersionId).toBe('version_2');

    write(dir, 'new-file.ts', 'export {};\n');
    serveDefault(() => json(200, { kind: 'no_changes' }), 'operation_2');
    await submit(dir);
    // CLI-SUBMIT-02
    expect(calls).toHaveLength(6);
    const second = bodyOf(calls[3]);
    expect(calls[3]!.url).toBe(STAGED);
    expect(second.baseVersionId).toBe('version_2');
    expect(second.idempotencyKey).not.toBe(created.idempotencyKey);
    expect(log).toHaveBeenLastCalledWith(
      JSON.stringify({ kind: 'no_changes' }, null, 2),
    );
  });

  it('retries with the same idempotency key after a lost connection', async () => {
    const dir = D();
    serve(() => Promise.reject(new Error('connection lost')));
    // CLI-SUBMIT-03
    await expect(submit(dir)).rejects.toThrow(/^connection lost$/);
    const firstKey = bodyOf(calls[0]).idempotencyKey;
    serveDefault();
    await submit(dir);
    expect(calls[1]!.url).toBe(STAGED);
    expect(bodyOf(calls[1]).idempotencyKey).toBe(firstKey);
  });

  it('refuses symbolic links without fetching', async () => {
    const dir = D();
    symlinkSync(join(dir, 'package.json'), join(dir, 'linked.json'));
    serveDefault();
    // CLI-SUBMIT-04
    await expect(submit(dir)).rejects.toMatchObject({
      message:
        'Builder source contains a symbolic link, submodule or special file: linked.json',
      exitCode: 2,
    });
    expect(calls).toHaveLength(0);
  });

  it('leaves out generated output at the root only', async () => {
    const dir = D();
    write(dir, 'src/build/page.ts', 'export {}\n');
    write(dir, 'public/dist/logo.svg', '<svg/>\n');
    write(dir, 'dist/generated.js', 'generated\n');
    serveDefault();
    await submit(dir);
    // CLI-SUBMIT-05
    expect(payloadPaths(calls[1])).toStrictEqual([
      'package.json',
      'pnpm-lock.yaml',
      'public/dist/logo.svg',
      'src/build/page.ts',
    ]);
  });

  it('needs the checkout manifest and credentials before fetching', async () => {
    const dir = D();
    serveDefault();
    rmSync(join(dir, '.git', 'cavuno-builder.json'));
    // CLI-SUBMIT-06
    await expect(submit(dir)).rejects.toMatchObject({
      message: 'Builder checkout manifest is missing or invalid.',
      exitCode: 2,
    });
    writeFileSync(join(dir, '.git', 'cavuno-builder.json'), MANIFEST);
    vi.stubEnv('CAVUNO_API_KEY', undefined);
    const error = await errorOf(submit(dir));
    // CLI-SUBMIT-06
    expect(error).toBeInstanceOf(CliError);
    expect(error).toMatchObject({ exitCode: 1 });
    expect((error as CliError).message).toContain('CAVUNO_API_KEY');
    expect(calls).toHaveLength(0);
  });

  describe('polling /complete', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    });

    /** Fire each poll sleep as soon as submit is waiting on it. */
    async function drive(run: Promise<unknown>): Promise<void> {
      let settled = false;
      run.then(
        () => (settled = true),
        () => (settled = true),
      );
      for (let i = 0; i < 500 && !settled; i++) {
        await new Promise<void>((done) => setImmediate(done));
        if (!settled && vi.getTimerCount() > 0) vi.advanceTimersToNextTimer();
      }
    }

    it('keeps polling through gateway errors and 202s', async () => {
      const dir = D();
      const answers = [
        () => json(201, { operationId: 'operation_1', status: 'created' }),
        () => json(200, { operationId: 'operation_1', status: 'uploaded' }),
        () => new Response('Gateway Timeout', { status: 504 }),
        () => json(202, { kind: 'in_progress' }, { 'Retry-After': '5' }),
      ];
      serve((_url, index) => (answers[index] ?? (() => json(200, ACCEPTED)))());
      const started = Date.now();
      const run = submit(dir);
      await drive(run);
      await run;
      // CLI-SUBMIT-07
      expect(calls).toHaveLength(5);
      for (const call of calls.slice(2)) {
        expect(call.url).toBe(`${STAGED}/operation_1/complete`);
        expect(call.init.headers).toMatchObject({ Prefer: 'respond-async' });
      }
      expect(Date.now() - started).toBe(10_000);
      expect(manifestOf(dir).baseVersionId).toBe('version_2');
    });

    it('gives up after 10 minutes', async () => {
      const dir = D();
      serve((url) =>
        url.endsWith('/staged')
          ? json(201, { operationId: 'operation_1', status: 'uploaded' })
          : json(202, { kind: 'in_progress' }, { 'Retry-After': '30' }),
      );
      const run = submit(dir);
      await drive(run);
      // CLI-SUBMIT-08
      await expect(run).rejects.toMatchObject({
        message:
          'Builder submit did not finish within 10 minutes; run `npx cavuno@latest builder submit` again to get the stored result.',
        exitCode: 11,
      });
      expect(calls.some((call) => call.url.endsWith('/payload'))).toBe(false);
      expect(manifestOf(dir).baseVersionId).toBe('version_1');
    });
  });

  it('reports a conflicting in-progress submission without resubmitting', async () => {
    const dir = D();
    serve((url) =>
      url.endsWith('/staged')
        ? json(200, { operationId: 'operation_1', status: 'uploaded' })
        : json(409, { kind: 'in_progress' }),
    );
    // CLI-SUBMIT-09
    await expect(submit(dir)).rejects.toMatchObject({
      message: 'Builder submit in_progress',
      exitCode: 7,
    });
    expect(calls).toHaveLength(2);
  });

  it('tells the agent to pull on stale_base', async () => {
    const dir = D();
    serveDefault(() =>
      json(409, { kind: 'stale_base', currentVersionId: 'version_2' }),
    );
    // CLI-SUBMIT-10
    await expect(submit(dir)).rejects.toMatchObject({
      message:
        'Builder submit stale_base: version_2. Run `npx cavuno@latest builder pull`, resolve any conflicts and commit, then submit again.',
      exitCode: 7,
    });
    serve((url) =>
      url.endsWith('/staged')
        ? json(409, {
            error: { code: 'stale_base', message: 'Draft base changed' },
          })
        : json(200, ACCEPTED),
    );
    // CLI-SUBMIT-12
    await expect(submit(dir)).rejects.toMatchObject({
      message:
        'Builder submit create failed (409): Draft base changed. Run `npx cavuno@latest builder pull`, resolve any conflicts and commit, then submit again.',
      exitCode: 7,
    });
    expect(manifestOf(dir).baseVersionId).toBe('version_1');
  });

  it('maps the daily build limit to exit 5', async () => {
    const dir = D();
    const M =
      'Daily build limit reached: 100 agent builds per board per UTC day. Resets at 2026-10-08T00:00:00.000Z.';
    serveDefault(() =>
      json(
        429,
        {
          error: {
            code: 'daily_build_limit',
            message: M,
            details: { limit: 100, resetsAtMs: 1791417600000 },
          },
        },
        { 'Retry-After': '3600' },
      ),
    );
    // CLI-SUBMIT-11
    await expect(submit(dir)).rejects.toMatchObject({
      message: `Builder submit failed (429): ${M}`,
      exitCode: 5,
    });
  });

  it('sends what Git sees: tracked and unignored untracked files, minus deletions', async () => {
    const dir = D();
    write(dir, '.gitignore', '.wrangler\nsrc/paraglide\n');
    write(dir, 'src/old.ts', 'old\n');
    write(dir, 'src/paraglide/en.js', 'generated');
    builderGit(dir, ['add', '--all', '--force', '--', '.']);
    builderGit(dir, ['commit', '--quiet', '-m', 'checkout']);
    write(dir, 'src/kept.ts', 'untracked\n');
    rmSync(join(dir, 'src/old.ts'));
    write(dir, '.wrangler/state/v3/d1/db.sqlite-wal', 'dev server state');
    serveDefault();
    await submit(dir);
    // CLI-SUBMIT-13
    expect(payloadPaths(calls[1])).toStrictEqual([
      '.gitignore',
      'package.json',
      'pnpm-lock.yaml',
      'src/kept.ts',
      'src/paraglide/en.js',
    ]);
  });

  it('refuses a tracked file reached through a symlinked directory', async () => {
    const dir = D();
    write(dir, '.gitignore', 'src\n');
    write(dir, 'src/x.ts', 'inside\n');
    builderGit(dir, ['add', '--all', '--force', '--', '.']);
    builderGit(dir, ['commit', '--quiet', '-m', 'checkout']);
    const outside = join(dirname(dir), 'outside');
    write(outside, 'x.ts', 'outside secret\n');
    rmSync(join(dir, 'src'), { recursive: true });
    symlinkSync(outside, join(dir, 'src'));
    serveDefault();
    // CLI-SUBMIT-14
    await expect(submit(dir)).rejects.toMatchObject({
      message:
        'Builder source contains a symbolic link, submodule or special file: src/x.ts',
      exitCode: 2,
    });
    expect(calls).toHaveLength(0);
  });

  it('needs a Git repository', async () => {
    const dir = D();
    rmSync(join(dir, '.git'), { recursive: true });
    mkdirSync(join(dir, '.git'));
    writeFileSync(join(dir, '.git', 'cavuno-builder.json'), MANIFEST);
    serveDefault();
    const error = await errorOf(submit(dir));
    // CLI-SUBMIT-15
    expect(error).toMatchObject({ exitCode: 2 });
    expect((error as CliError).message).toMatch(
      /^Builder submit needs Git and a Builder checkout repository:/,
    );
    expect(calls).toHaveLength(0);
  });
});

describe('Builder source policy', () => {
  it('accepts the approved starter config', () => {
    for (const [path, contents] of [
      ['.npmrc', 'min-release-age=1440\n'],
      ['.dev.vars.example', "CAVUNO_API_URL='http://localhost:3000/v1'\n"],
      ['.dev.vars.example', 'CAVUNO_API_URL=http://127.0.0.1:3000/v1\n'],
      ['.dev.vars.example', 'CAVUNO_BOARD=pk_example\nCAVUNO_DEV_TOOLS=0\n'],
    ] as const) {
      expect(isSafeBuilderConfig(path, Buffer.from(contents))).toBe(true); // CLI-POLICY-01
    }
  });

  it('refuses unsafe config when packaging source', () => {
    const dir = join(root, `policy${++n}`, 'D');
    mkdirSync(dir, { recursive: true });
    builderGit(dir, ['init', '--quiet']);
    const cases: Array<[string, string]> = [
      ['.npmrc', 'registry=https://example.com'],
      ['.npmrc', 'MIN-RELEASE-AGE=0'],
      ['.npmrc', 'min-release-age=${AGE}'],
      ['.npmrc', '# empty'],
      ['.dev.vars.example', '# empty'],
      ['.dev.vars.example', 'CAVUNO_API_URL=http://example.com'],
      ['.dev.vars.example', 'CAVUNO_API_URL=http://127.1'],
      ['.dev.vars.example', 'CAVUNO_API_URL=https://example.com/#'],
      ['.dev.vars.example', 'CAVUNO_DEV_TOOLS=yes'],
      ['.dev.vars.example', `CAVUNO_BOARD="pk_example'`],
      ['.dev.vars.example', 'CAVUNO_BOARD=pk_example\u0000'],
      ['.dev.vars.example', 'CAVUNO_BOARD=pk_example\rSECRET=secret'],
    ];
    for (const [path, contents] of cases) {
      expect(isSafeBuilderConfig(path, Buffer.from(contents))).toBe(false); // CLI-POLICY-02
      rmSync(join(dir, '.npmrc'), { force: true });
      rmSync(join(dir, '.dev.vars.example'), { force: true });
      writeFileSync(join(dir, path), contents);
      let error: unknown;
      try {
        packageBuilderSource(dir);
      } catch (e) {
        error = e;
      }
      // CLI-POLICY-02
      expect(error).toBeInstanceOf(CliError);
      expect(error).toMatchObject({
        message: `Unsafe Builder source configuration: ${path}`,
        exitCode: 2,
      });
    }
  });

  it('refuses oversized and non-UTF-8 config', () => {
    for (const path of ['.npmrc', '.dev.vars.example']) {
      expect(isSafeBuilderConfig(path, Buffer.alloc(4097, 35))).toBe(false); // CLI-POLICY-03
      expect(isSafeBuilderConfig(path, Buffer.from([0xff]))).toBe(false); // CLI-POLICY-03
    }
  });
});

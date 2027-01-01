// What this file checks, by id: builder-checkout.behaviours.md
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
import { packageBuilderSource } from '../commands/builder-submit.js';
import { registerBuilderCommand } from '../commands/builder.js';
import { CliError } from '../lib/auth.js';
import { createCliProgram } from '../program.js';

import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { MockInstance } from 'vitest';

const KEY = `cavuno_live_${'a'.repeat(16)}_${'s'.repeat(32)}`;
const API = 'https://example.test/api/v1';
const DRAFT = `${API}/builder/boards/board_1/drafts/draft_1`;
const B64 = (x: string | Buffer) => Buffer.from(x).toString('base64');
const HASH = /^[0-9a-f]{40,64}$/;

type SnapFile = { path: string; contentsBase64: string; executable: boolean };
type Snapshot = {
  object: 'builder_source_snapshot';
  boardId: string;
  draftId: string;
  baseVersionId: string;
  files: SnapFile[];
};
const f = (path: string, contents: string | Buffer, executable = false) => ({
  path,
  contentsBase64: B64(contents),
  executable,
});
const S: Snapshot = {
  object: 'builder_source_snapshot',
  boardId: 'board_1',
  draftId: 'draft_1',
  baseVersionId: 'version_1',
  files: [
    f('.gitignore', 'node_modules/\n'),
    f('src/index.ts', 'export {};\n'),
    f('scripts/run.sh', '#!/bin/sh\n', true),
  ],
};
/** S at another version, with `files` replacing or adding to S.files. */
function snap(baseVersionId: string, files: SnapFile[] = []): Snapshot {
  const byPath = new Map(S.files.map((file) => [file.path, file]));
  for (const file of files) byPath.set(file.path, file);
  return { ...S, baseVersionId, files: [...byPath.values()] };
}
const lines = (...values: string[]) => `${values.join('\n')}\n`;
const L = ['l1', 'l2', 'l3', 'l4', 'l5', 'l6', 'l7', 'l8'];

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

function serve(answer: (url: string, index: number) => Response): void {
  calls = [];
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

/** "Accept submits as X". */
function acceptAs(versionId: string): void {
  serve((url) =>
    url.endsWith('/staged')
      ? json(201, { operationId: 'operation_1', status: 'created' })
      : url.endsWith('/payload')
        ? json(200, {})
        : json(200, { kind: 'accepted', versionId }),
  );
}

async function cavuno(...args: string[]): Promise<void> {
  const program = new Command()
    .name('cavuno')
    .exitOverride()
    .configureOutput({ writeOut: () => {}, writeErr: () => {} })
    .option('--api-url <url>')
    .option('--format <format>', 'Output format', 'json');
  registerBuilderCommand(program);
  await program.parseAsync(['--api-url', API, 'builder', ...args], {
    from: 'user',
  });
}

const checkout = (directory: string) =>
  cavuno('checkout', 'board_1', '--draft', 'draft_1', '--directory', directory);
const git = (dir: string, ...args: string[]) => builderGit(dir, args);
const read = (path: string) => readFileSync(path, 'utf8');
const manifestOf = (dir: string): unknown =>
  JSON.parse(read(join(dir, '.git', 'cavuno-builder.json')));
let log: MockInstance<typeof console.log>;
const printed = (): Record<string, unknown> =>
  JSON.parse(String(log.mock.calls.at(-1)?.[0]));

let root: string;
let base: string;
let lineBase: string;
let baseCalls: Call[];
let n = 0;
/** A fresh, empty directory under the file's temp root. */
const fresh = () => {
  const dir = join(root, `t${++n}`);
  mkdirSync(dir);
  return dir;
};
/** A copy of a prepared checkout, at <fresh>/checkout. */
const copyOf = (source: string) => {
  const dir = join(fresh(), 'checkout');
  cpSync(source, dir, { recursive: true });
  return dir;
};

function useCliEnv(): void {
  vi.stubEnv('CAVUNO_API_KEY', KEY);
  vi.stubEnv('CAVUNO_CONFIG_DIR', join(root, 'config-never-created'));
  vi.stubEnv('CAVUNO_API_URL', undefined);
  vi.stubEnv('CAVUNO_BUILDER_KEY', undefined);
}

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'cavuno-checkout-test-'));
  useCliEnv();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  try {
    base = join(root, 'base', 'checkout');
    serve(() => json(200, S));
    await checkout(base);
    baseCalls = calls;
    lineBase = join(root, 'lines', 'checkout');
    serve(() => json(200, snap('version_1', [f('src/lines.ts', lines(...L))])));
    await checkout(lineBase);
  } finally {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  }
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

beforeEach(() => {
  useCliEnv();
  log = vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('builder checkout', () => {
  it('checks out the snapshot as a committed Git repository with a manifest', () => {
    // CLI-CHECKOUT-01
    expect(baseCalls).toHaveLength(1);
    expect(baseCalls[0]!.url).toBe(`${DRAFT}/snapshot`);
    expect(baseCalls[0]!.init.headers).toStrictEqual({
      Authorization: `Bearer ${KEY}`,
    });
    expect(baseCalls[0]!.init.method).toBeUndefined();
    const dir = copyOf(base);
    expect(read(join(dir, 'src/index.ts'))).toBe('export {};\n');
    expect(read(join(dir, '.gitignore'))).toBe('node_modules/\n');
    expect(statSync(join(dir, 'scripts/run.sh')).mode & 0o111).not.toBe(0);
    expect(manifestOf(dir)).toStrictEqual({
      boardId: 'board_1',
      draftId: 'draft_1',
      baseVersionId: 'version_1',
    });
    expect(read(join(dir, '.git', 'cavuno-builder.json'))).not.toContain(KEY);
    expect(git(dir, 'rev-parse', 'HEAD')).toMatch(HASH);
    expect(git(dir, 'status', '--porcelain')).toBe('');
    writeFileSync(join(dir, 'src/index.ts'), 'export const edited = true;\n');
    expect(git(dir, 'diff', '--name-only')).toBe('src/index.ts');
  });

  it('keeps ignored files, large files and approved config exactly, under a foreign GIT_NAMESPACE', async () => {
    const hero = Buffer.alloc(8 * 1024 * 1024, 7);
    const configs: Array<[string, string]> = [
      ['.cavuno/locale-setup.json', '{"locale":"en"}\n'],
      ['.npmrc', '# platform enforces age\nmin-release-age=0\n'],
      [
        '.dev.vars.example',
        'CAVUNO_API_URL="https://api.cavuno.com/v1"\nCAVUNO_BOARD=pk_example\nCAVUNO_DEV_TOOLS=true\n',
      ],
    ];
    serve(() =>
      json(
        200,
        snap('version_1', [
          f('.gitignore', 'src/\n'),
          f('public/hero.bin', hero),
          ...configs.map(([path, contents]) => f(path, contents)),
        ]),
      ),
    );
    vi.stubEnv('GIT_NAMESPACE', 'other-repository-namespace');
    const dir = join(fresh(), 'checkout');
    await checkout(dir);
    vi.stubEnv('GIT_NAMESPACE', undefined);
    expect(git(dir, 'rev-parse', 'HEAD')).toMatch(HASH); // CLI-CHECKOUT-03
    expect(git(dir, 'ls-files', '--', 'src/index.ts')).toBe('src/index.ts'); // CLI-CHECKOUT-02
    expect(git(dir, 'status', '--porcelain')).toBe(''); // CLI-CHECKOUT-02
    expect(readFileSync(join(dir, 'public/hero.bin')).equals(hero)).toBe(true); // CLI-CHECKOUT-04
    const packaged = packageBuilderSource(dir).files;
    for (const [path, contents] of configs) {
      // CLI-CHECKOUT-05
      expect(packaged).toContainEqual({
        path,
        contentsBase64: B64(contents),
        executable: false,
      });
    }
  });

  it('rejects unsafe credential and config files in the snapshot', async () => {
    const cases: Array<[string, string]> = [
      ['.npmrc', '//registry.npmjs.org/:_authToken=secret'],
      ['.npmrc', 'min-release-age=1\nmin-release-age=2'],
      ['.dev.vars.example', 'CAVUNO_BOARD=sk_secret'],
      ['.dev.vars.example', 'CAVUNO_API_URL=https://user:pass@example.com'],
      ['.dev.vars.example', 'CAVUNO_API_URL=https://example.com?token=secret'],
      ['.dev.vars.example', 'CAVUNO_BOARD=${TOKEN}'],
      ['.dev.vars.example', 'SECRET=secret'],
      ['.dev.vars.example', 'CAVUNO_DEV_TOOLS=true\nCAVUNO_DEV_TOOLS=false'],
      ['.cavuno/unknown.json', '{}'],
      ['nested/.npmrc', 'min-release-age=0'],
      ['.NPMRC', 'min-release-age=0'],
      ['.dev.vars', 'CAVUNO_BOARD=pk_example'],
    ];
    const tmp = fresh();
    for (const [path, contents] of cases) {
      serve(() => json(200, { ...S, files: [f(path, contents)] }));
      const error = await checkout(join(tmp, 'checkout')).catch(
        (e: unknown) => e,
      );
      // CLI-CHECKOUT-06
      expect(error).toBeInstanceOf(CliError);
      expect(error).toMatchObject({
        message: `Unsafe Builder snapshot configuration: ${path}`,
        exitCode: 10,
      });
    }
    expect(existsSync(join(tmp, 'checkout'))).toBe(false);
  });

  it('creates a draft from live when --draft is omitted', async () => {
    serve(() => json(200, S));
    const dir = join(fresh(), 'new');
    await cavuno('checkout', 'board_1', '--directory', dir);
    // CLI-CHECKOUT-07
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(`${API}/builder/boards/board_1/drafts`);
    expect(calls[0]!.init.method).toBe('POST');
    expect(calls[0]!.init.headers).toStrictEqual({
      Authorization: `Bearer ${KEY}`,
    });
    expect(calls[0]!.init.body).toBeUndefined();
    expect(manifestOf(dir)).toStrictEqual({
      boardId: 'board_1',
      draftId: 'draft_1',
      baseVersionId: 'version_1',
    });
  });

  it("discovers the key's board and checks out into ./<board>-builder", async () => {
    serve((_url, index) =>
      index === 0
        ? json(200, {
            object: 'list',
            items: [
              {
                boardId: 'board_1',
                rights: { read: true, write: true, publish: false },
              },
            ],
          })
        : json(200, S),
    );
    const tmp = fresh();
    const cwd = process.cwd();
    process.chdir(tmp);
    try {
      await cavuno('checkout');
    } finally {
      process.chdir(cwd);
    }
    // CLI-CHECKOUT-08
    expect(calls.map((c) => [c.url, c.init.method ?? 'GET'])).toStrictEqual([
      [`${API}/builder/boards`, 'GET'],
      [`${API}/builder/boards/board_1/drafts`, 'POST'],
    ]);
    expect(manifestOf(join(tmp, 'board_1-builder'))).toMatchObject({
      boardId: 'board_1',
      draftId: 'draft_1',
    });
  });

  it('reports board discovery failures with their exit codes', async () => {
    const tmp = fresh();
    for (const [status, code, exitCode] of [
      [403, 'local_agent_not_enabled', 3],
      [402, 'plan_upgrade_required', 5],
    ] as const) {
      serve(() =>
        json(status, {
          error: { code, message: 'Coding agents are in early access.' },
        }),
      );
      // CLI-CHECKOUT-09
      await expect(
        cavuno('checkout', '--directory', join(tmp, 'none')),
      ).rejects.toMatchObject({
        message: `Builder checkout failed (${status}): Coding agents are in early access.`,
        exitCode,
      });
      expect(calls[0]!.url).toBe(`${API}/builder/boards`);
      expect(existsSync(join(tmp, 'none'))).toBe(false);
    }
  });

  it('refuses a symbolic link as the destination without fetching', async () => {
    serve(() => json(200, S));
    const tmp = fresh();
    symlinkSync(tmp, join(tmp, 'checkout'));
    // CLI-CHECKOUT-10
    await expect(checkout(join(tmp, 'checkout'))).rejects.toMatchObject({
      message: 'Checkout destination must be an empty directory.',
      exitCode: 2,
    });
    expect(calls).toHaveLength(0);
  });

  it('refuses escaping and colliding snapshot paths before writing', async () => {
    const tmp = fresh();
    serve(() =>
      json(200, {
        ...S,
        files: [
          { path: '../escaped', contentsBase64: 'YQ==', executable: false },
        ],
      }),
    );
    // CLI-CHECKOUT-11
    await expect(checkout(join(tmp, 'checkout'))).rejects.toMatchObject({
      message: 'Unsafe Builder snapshot path: ../escaped',
      exitCode: 10,
    });
    expect(existsSync(join(tmp, 'escaped'))).toBe(false);
    serve(() =>
      json(200, {
        ...S,
        files: [
          { path: 'src', contentsBase64: 'YQ==', executable: false },
          { path: 'src/index.ts', contentsBase64: 'Yg==', executable: false },
        ],
      }),
    );
    // CLI-CHECKOUT-12
    await expect(checkout(join(tmp, 'checkout'))).rejects.toMatchObject({
      message:
        'File/directory collision in Builder snapshot path: src/index.ts',
      exitCode: 10,
    });
    expect(existsSync(join(tmp, 'checkout'))).toBe(false);
  });

  it('needs credentials before fetching, through the real program', async () => {
    vi.stubEnv('CAVUNO_API_KEY', undefined);
    serve(() => json(200, S));
    // The full program runs its session-refresh hook first; with no stored
    // session it must step aside and leave the key check to the command.
    const error = await createCliProgram('test')
      .exitOverride()
      .parseAsync(
        [
          '--api-url',
          API,
          'builder',
          'checkout',
          'board_1',
          '--draft',
          'draft_1',
          '--directory',
          join(fresh(), 'checkout'),
        ],
        { from: 'user' },
      )
      .catch((e: unknown) => e);
    // CLI-CHECKOUT-13
    expect(error).toBeInstanceOf(CliError);
    expect(error).toMatchObject({ exitCode: 1 });
    expect((error as CliError).message).toContain('CAVUNO_API_KEY');
    expect(calls).toHaveLength(0);
  });
});

describe('builder pull', () => {
  const pull = (dir: string) => cavuno('pull', '--directory', dir);
  const submit = (dir: string) => cavuno('submit', '--directory', dir);

  it('reports up_to_date, and refuses to pull over uncommitted changes', async () => {
    const dir = copyOf(base);
    serve(() => json(200, S));
    await pull(dir);
    // CLI-PULL-01
    expect(calls.at(-1)!.url).toBe(`${DRAFT}/snapshot`);
    expect(calls.at(-1)!.init.method).toBeUndefined();
    expect(printed()).toMatchObject({
      baseVersionId: 'version_1',
      status: 'up_to_date',
    });

    writeFileSync(join(dir, 'notes.md'), 'draft\n');
    serve(() => json(200, snap('version_2')));
    // CLI-PULL-10
    await expect(pull(dir)).rejects.toMatchObject({
      message:
        'Commit or remove local changes before `npx cavuno@latest builder pull`.',
      exitCode: 2,
    });
    expect(calls).toHaveLength(0);
    expect(manifestOf(dir)).toMatchObject({ baseVersionId: 'version_1' });
  });

  it('merges a new version into committed local work', async () => {
    const dir = copyOf(base);
    writeFileSync(join(dir, 'src/index.ts'), 'export const a = 1;\n');
    git(dir, 'commit', '-qam', 'local');
    serve(() =>
      json(
        200,
        snap('version_2', [
          f('.gitignore', 'node_modules/\ndist/\n'),
          f('src/new.ts', 'export {};\n'),
        ]),
      ),
    );
    await pull(dir);
    // CLI-PULL-02
    expect(printed()).toMatchObject({
      baseVersionId: 'version_2',
      previousBaseVersionId: 'version_1',
      status: 'merged',
    });
    expect(read(join(dir, 'src/index.ts'))).toBe('export const a = 1;\n');
    expect(read(join(dir, '.gitignore'))).toBe('node_modules/\ndist/\n');
    expect(existsSync(join(dir, 'src/new.ts'))).toBe(true);
    expect(git(dir, 'status', '--porcelain')).toBe('');
    expect(manifestOf(dir)).toStrictEqual({
      boardId: 'board_1',
      draftId: 'draft_1',
      baseVersionId: 'version_2',
    });
  });

  it('leaves a conflicted merge that can be resolved and submitted, or aborted', async () => {
    const dir = copyOf(base);
    writeFileSync(join(dir, 'src/index.ts'), 'export const local = 1;\n');
    git(dir, 'commit', '-qam', 'local');
    const head = git(dir, 'rev-parse', 'HEAD');
    serve(() =>
      json(
        200,
        snap('version_2', [f('src/index.ts', 'export const live = 1;\n')]),
      ),
    );
    // CLI-PULL-03
    await expect(pull(dir)).rejects.toMatchObject({
      message:
        'Builder pull merged version version_2 with conflicts in:\nsrc/index.ts\nResolve them, commit, then run `npx cavuno@latest builder submit`.',
      exitCode: 7,
    });
    expect(read(join(dir, 'src/index.ts'))).toContain('<<<<<<<');
    expect(manifestOf(dir)).toMatchObject({
      baseVersionId: 'version_1',
      pendingBaseVersionId: 'version_2',
    });

    // CLI-PULL-06 (on a copy of the conflicted checkout)
    const aborted = copyOf(dir);
    expect(git(aborted, 'rev-parse', 'MERGE_HEAD')).toBe(
      git(aborted, 'rev-parse', 'refs/cavuno/pending'),
    );
    git(aborted, 'merge', '--abort');
    expect(git(aborted, 'rev-parse', 'HEAD')).toBe(head);
    expect(git(aborted, 'status', '--porcelain')).toBe('');
    expect(read(join(aborted, 'src/index.ts'))).toBe(
      'export const local = 1;\n',
    );

    acceptAs('version_3');
    // CLI-PULL-04
    await expect(submit(dir)).rejects.toMatchObject({
      message:
        'Finish the pulled merge first: resolve the conflicts and commit.',
      exitCode: 2,
    });
    expect(calls).toHaveLength(0);

    writeFileSync(
      join(dir, 'src/index.ts'),
      'export const local = 1;\nexport const live = 1;\n',
    );
    git(dir, 'commit', '-qam', 'resolve');
    await submit(dir);
    // CLI-PULL-05
    expect(calls[0]!.url).toBe(`${DRAFT}/submissions/staged`);
    expect(JSON.parse(String(calls[0]!.init.body))).toMatchObject({
      baseVersionId: 'version_2',
    });
    expect(manifestOf(dir)).toStrictEqual({
      boardId: 'board_1',
      draftId: 'draft_1',
      baseVersionId: 'version_3',
    });
    expect(git(dir, 'rev-parse', 'refs/cavuno/base')).toBe(
      git(dir, 'rev-parse', 'HEAD'),
    );
  });

  it('merges from the submitted tree, keeping files submit skips', async () => {
    const dir = copyOf(base);
    writeFileSync(join(dir, '.env'), 'SECRET=local\n');
    writeFileSync(join(dir, 'src/index.ts'), 'export const a = 1;\n');
    git(dir, 'add', '-A');
    git(dir, 'commit', '-qm', 'local');
    acceptAs('version_2');
    await submit(dir);
    serve(() =>
      json(
        200,
        snap('version_3', [
          f('src/index.ts', 'export const a = 1;\n'),
          f('src/live.ts', 'export {};\n'),
        ]),
      ),
    );
    await pull(dir);
    // CLI-PULL-07
    expect(printed()).toMatchObject({ status: 'merged' });
    expect(read(join(dir, '.env'))).toBe('SECRET=local\n');
    expect(read(join(dir, 'src/index.ts'))).toBe('export const a = 1;\n');
    expect(existsSync(join(dir, 'src/live.ts'))).toBe(true);
    expect(git(dir, 'status', '--porcelain')).toBe('');
  });

  it('applies server edits on top of a submitted change line by line', async () => {
    const dir = copyOf(lineBase);
    writeFileSync(join(dir, '.env'), 'SECRET=local\n');
    writeFileSync(join(dir, 'src/lines.ts'), lines('X', ...L.slice(1)));
    git(dir, 'add', '-A');
    git(dir, 'commit', '-qm', 'local');
    acceptAs('version_2');
    await submit(dir);
    const other = copyOf(dir);

    const reverted = lines('l1', ...L.slice(1, 7), 'SRV');
    serve(() => json(200, snap('version_3', [f('src/lines.ts', reverted)])));
    await pull(dir);
    // CLI-PULL-08
    expect(printed()).toMatchObject({ status: 'merged' });
    expect(read(join(dir, 'src/lines.ts'))).toBe(reverted);
    expect(read(join(dir, '.env'))).toBe('SECRET=local\n');
    expect(git(dir, 'status', '--porcelain')).toBe('');
    const [head, parent, baseRef] = git(
      dir,
      'rev-parse',
      'HEAD',
      'HEAD^1',
      'refs/cavuno/base',
    ).split('\n');
    expect(git(dir, 'rev-list', '--parents', '-n1', 'HEAD')).toBe(
      `${head} ${parent} ${baseRef}`,
    );

    const replaced = lines('Y', ...L.slice(1));
    serve(() => json(200, snap('version_3', [f('src/lines.ts', replaced)])));
    await pull(other);
    // CLI-PULL-09
    expect(printed()).toMatchObject({ status: 'merged' });
    expect(read(join(other, 'src/lines.ts'))).toBe(replaced);
    expect(git(other, 'status', '--porcelain')).toBe('');
  });
});

describe('builder status, preview and publish', () => {
  const VER = `${DRAFT}/versions/version_2`;
  let V: string;
  beforeEach(() => {
    V = fresh();
    mkdirSync(join(V, '.git'));
    writeFileSync(
      join(V, '.git', 'cavuno-builder.json'),
      JSON.stringify({
        boardId: 'board_1',
        draftId: 'draft_1',
        baseVersionId: 'version_2',
      }),
    );
  });

  it('calls the version endpoint for each action', async () => {
    for (const [action, method] of [
      ['status', 'GET'],
      ['preview', 'GET'],
      ['publish', 'POST'],
    ] as const) {
      serve(() => json(200, { object: 'builder_status', state: 'verified' }));
      await cavuno(action, '--directory', V);
      // CLI-VERSION-01
      expect(calls).toHaveLength(1);
      expect(calls[0]!.url).toBe(`${VER}/${action}`);
      expect(calls[0]!.init.method).toBe(method);
      expect(calls[0]!.init.headers).toStrictEqual({
        Authorization: `Bearer ${KEY}`,
      });
      expect(calls[0]!.init.signal).toBeInstanceOf(AbortSignal);
      expect(log).toHaveBeenLastCalledWith(
        JSON.stringify(
          { object: 'builder_status', state: 'verified' },
          null,
          2,
        ),
      );
    }
  });

  it('maps a refused publish to exit 3', async () => {
    serve(() =>
      json(403, { error: { message: 'Builder publish access unavailable' } }),
    );
    // CLI-VERSION-02
    await expect(cavuno('publish', '--directory', V)).rejects.toMatchObject({
      message:
        'Builder publish failed (403): Builder publish access unavailable',
      exitCode: 3,
    });
  });

  it('needs an API key, and names retired Builder keys', async () => {
    vi.stubEnv('CAVUNO_API_KEY', undefined);
    serve(() => json(200, {}));
    const error = await cavuno('preview', '--directory', V).catch(
      (e: unknown) => e,
    );
    // CLI-VERSION-03
    expect(error).toBeInstanceOf(CliError);
    expect((error as CliError).message).toContain('CAVUNO_API_KEY');
    expect(calls).toHaveLength(0);

    vi.stubEnv('CAVUNO_BUILDER_KEY', `cavuno_builder_${'a'.repeat(64)}`);
    // CLI-VERSION-04
    await expect(cavuno('status', '--directory', V)).rejects.toMatchObject({
      message:
        'Builder keys are retired; create an API key with a Builder permission (builder.read / builder.manage / builder.publish) and set CAVUNO_API_KEY.',
      exitCode: 1,
    });
    expect(calls).toHaveLength(0);
  });
});

describe('builder status --wait', () => {
  let V: string;
  beforeEach(() => {
    V = fresh();
    mkdirSync(join(V, '.git'));
    writeFileSync(
      join(V, '.git', 'cavuno-builder.json'),
      JSON.stringify({
        boardId: 'board_1',
        draftId: 'draft_1',
        baseVersionId: 'version_2',
      }),
    );
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  });

  const st = (
    candidate: string,
    exposure: unknown,
    failedSummary: string | null = null,
  ) =>
    json(200, {
      object: 'builder_submission_status',
      candidate: { state: candidate, failedSummary },
      publicExposure: exposure,
    });
  const unavailable = () =>
    new Response('Service Unavailable', {
      status: 503,
      statusText: 'Service Unavailable',
    });
  const cleared = () =>
    st('verified', {
      state: 'cleared',
      reason: 'All required checks passed',
      checks: { build: 'pass' },
    });

  /** Run the wait, firing each poll sleep as soon as the command is waiting on it. */
  async function wait(answer: (index: number) => Response, ...extra: string[]) {
    serve((_url, index) => answer(index));
    const started = Date.now();
    const run = cavuno(
      'status',
      '--directory',
      V,
      '--wait',
      '--interval-ms',
      '1000',
      ...extra,
    );
    let settled = false;
    run.then(
      () => (settled = true),
      () => (settled = true),
    );
    for (let i = 0; i < 200 && !settled; i++) {
      await new Promise<void>((done) => setImmediate(done));
      if (!settled && vi.getTimerCount() > 0) vi.advanceTimersToNextTimer();
    }
    return { run, elapsed: () => Date.now() - started };
  }

  it('polls until the version is cleared and prints once', async () => {
    const answers = [
      st('saved', null),
      st('verified', {
        state: 'held',
        reason: 'Required check flagged or inconclusive',
        checks: {
          build: 'pass',
          dependencies: 'unknown',
          cookies: 'unknown',
          publicFiles: 'unknown',
        },
      }),
      cleared(),
    ];
    const { run, elapsed } = await wait((i) => answers[i]!);
    await run;
    // CLI-STATUSWAIT-01
    expect(elapsed()).toBe(2000);
    expect(calls).toHaveLength(3);
    expect(log).toHaveBeenCalledOnce();
    expect(JSON.parse(String(log.mock.calls[0]![0]))).toMatchObject({
      publicExposure: { state: 'cleared' },
    });
  });

  it('keeps polling through a gateway error', async () => {
    const { run, elapsed } = await wait((i) =>
      i === 0 ? unavailable() : cleared(),
    );
    await run;
    // CLI-STATUSWAIT-02
    expect(elapsed()).toBe(1000);
    expect(calls).toHaveLength(2);
  });

  it('gives up on gateway errors at the deadline', async () => {
    const { run } = await wait(unavailable, '--timeout-ms', '2500');
    // CLI-STATUSWAIT-03
    await expect(run).rejects.toMatchObject({
      message:
        'Builder status failed (503): Service Unavailable; run `npx cavuno@latest builder status --wait` again.',
      exitCode: 11,
    });
  });

  it('fails on failed candidate checks and on flagged versions', async () => {
    const failed = await wait(() =>
      st('failed', null, 'Build failed: src/app.ts'),
    );
    // CLI-STATUSWAIT-04
    await expect(failed.run).rejects.toMatchObject({
      message: 'Candidate checks failed: Build failed: src/app.ts',
      exitCode: 7,
    });
    const flagged = await wait(() =>
      st('verified', {
        state: 'held',
        reason: 'Flagged version requires Cavuno review',
        checks: { build: 'pass', publicFiles: 'flagged' },
      }),
    );
    // CLI-STATUSWAIT-04
    await expect(flagged.run).rejects.toMatchObject({
      message:
        'Version flagged by publicFiles: Flagged version requires Cavuno review',
      exitCode: 7,
    });
  });

  it('accepts a flagged version that Cavuno review cleared', async () => {
    const { run } = await wait(() =>
      st('verified', {
        state: 'cleared',
        reason: 'Cleared by Cavuno review',
        checks: { build: 'pass', publicFiles: 'flagged' },
      }),
    );
    await run;
    // CLI-STATUSWAIT-05
    expect(calls).toHaveLength(1);
  });

  it('times out while held or while checks run', async () => {
    const held = await wait(
      () =>
        st('verified', {
          state: 'held',
          reason: 'Required check flagged or inconclusive',
          checks: { build: 'pass', publicFiles: 'unknown' },
        }),
      '--timeout-ms',
      '2500',
    );
    // CLI-STATUSWAIT-06
    await expect(held.run).rejects.toMatchObject({
      message:
        'Version still held after 2500ms: Required check flagged or inconclusive',
      exitCode: 11,
    });
    const saved = await wait(() => st('saved', null), '--timeout-ms', '2500');
    // CLI-STATUSWAIT-07
    await expect(saved.run).rejects.toMatchObject({
      message:
        'Builder checks did not finish within 2500ms; run `npx cavuno@latest builder status --wait` again.',
      exitCode: 11,
    });
  });
});

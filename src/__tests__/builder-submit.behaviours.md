# builder-submit: behaviours

What `builder-submit.test.ts` checks, one id per behaviour. Each id appears in a comment
beside the assertions that cover it.

## builder submit (src/commands/builder.ts, src/commands/builder-submit.ts)
Fixture `D`: a temp directory where `builderGit(D, ['init', '--quiet'])` was run (no commit), with
`D/.git/cavuno-builder.json` = `JSON.stringify({ boardId: 'board_1', draftId: 'draft_1', baseVersionId: 'version_1' })`,
`D/package.json` = `{"name":"site"}\n` and `D/pnpm-lock.yaml` = `lockfileVersion: 9.0\n` (both untracked).
Default fake fetch: URL ending `/staged` → 201 `{ operationId: 'operation_1', status: 'created' }`; ending `/payload` →
200 `{ operationId: 'operation_1', status: 'uploaded' }`; anything else → 200
`{ kind: 'accepted', versionId: 'version_2', candidateQueued: true }`.
Command: `cavuno --api-url API builder submit --directory D` with `CAVUNO_API_KEY=KEY`.
`STAGED` = `https://example.test/api/v1/builder/boards/board_1/drafts/draft_1/submissions/staged`.
All need real git.
- **CLI-SUBMIT-01** (feature).
  Add `D/src/new.ts` = `export const edited = true;\n`, `D/.env.local` = `SECRET=private`,
  `D/.pnpmfile.mjs` = `export const hooks = {};`, `D/node_modules/ignored.js` = `ignored`, then submit. The requests are:
  1. `POST STAGED` with `init.method === 'POST'`, headers including `Authorization: Bearer KEY` and
     `Content-Type: application/json`, and a JSON body with `baseVersionId`, `idempotencyKey` and `payloadDigest`, where
     `payloadDigest` matches `/^[0-9a-f]{64}$/`.
  2. `PUT STAGED/operation_1/payload` whose JSON body has `baseVersionId: 'version_1'`,
     `source.format: 'cavuno-builder-source-v1'`, and `source.files` paths exactly
     `['package.json', 'pnpm-lock.yaml', 'src/new.ts']` (sorted; `.env.local`, `.pnpmfile.mjs` and `node_modules/` are left out).
     The third file's `contentsBase64` decodes to `export const edited = true;\n`.
  3. `POST STAGED/operation_1/complete`.
  `console.log` is called with `JSON.stringify({ kind: 'accepted', versionId: 'version_2', candidateQueued: true }, null, 2)`,
  and the manifest's `baseVersionId` becomes `version_2`.
- **CLI-SUBMIT-02** (feature).
  After one accepted submit (as in CLI-SUBMIT-01, or with only the fixture files), optionally add `D/new-file.ts` =
  `export {};\n`, then submit again with fetch answering `/staged` → 201 `{ operationId: 'operation_2', status: 'created' }`,
  `/payload` → 200 `{ operationId: 'operation_2', status: 'uploaded' }`, complete → 200 `{ kind: 'no_changes' }`.
  The two runs make 6 requests in total. The second create body has `baseVersionId: 'version_2'` and an
  `idempotencyKey` different from the first create's. The last `console.log` call is
  `JSON.stringify({ kind: 'no_changes' }, null, 2)`.
- **CLI-SUBMIT-03** (feature).
  The first fetch rejects with `new Error('connection lost')`: the submit rejects with an error whose message is
  `connection lost`. Rerunning the submit unchanged (default fetch) sends a create body whose `idempotencyKey` equals
  the first attempt's.
- **CLI-SUBMIT-04** (feature).
  `D/linked.json` is a symbolic link to `D/package.json`. Submit rejects with
  `Builder source contains a symbolic link, submodule or special file: linked.json` (exitCode 2)
  and no fetch is made.
- **CLI-SUBMIT-05** (feature).
  Add `D/src/build/page.ts` = `export {}\n`, `D/public/dist/logo.svg` = `<svg/>\n`, `D/dist/generated.js` = `generated\n`.
  The payload's `source.files` paths are exactly `['package.json', 'pnpm-lock.yaml', 'public/dist/logo.svg', 'src/build/page.ts']`
  (root `dist/` is left out; nested `build`/`dist` are kept).
- **CLI-SUBMIT-06** (feature).
  With `D/.git/cavuno-builder.json` deleted, submit rejects with `Builder checkout manifest is missing or invalid.`
  (exitCode 2) and no fetch is made. With the manifest restored and `CAVUNO_API_KEY` unset (no
  stored session), submit rejects with a message containing `CAVUNO_API_KEY` (exitCode 1) and no fetch is made.
- **CLI-SUBMIT-07** (feature; fake `setTimeout` and `Date`).
  Fetch answers in order: `/staged` 201 `{ operationId: 'operation_1', status: 'created' }`; `/payload` 200
  `{ operationId: 'operation_1', status: 'uploaded' }`; complete 504 with text body `Gateway Timeout`; complete 202
  `{ kind: 'in_progress' }` with header `Retry-After: 5`; then the default accepted answer. The submit resolves after
  5 requests. Requests 3–5 go to a URL ending `/operation_1/complete` and carry header `Prefer: respond-async`.
  The manifest's `baseVersionId` becomes `version_2`.
- **CLI-SUBMIT-08** (feature; fake `setTimeout` and `Date`).
  `/staged` always answers 201 `{ operationId: 'operation_1', status: 'uploaded' }` (so no payload upload), and every other
  request answers 202 `{ kind: 'in_progress' }` with `Retry-After: 30`. Submit rejects with exitCode 11 and message
  ``Builder submit did not finish within 10 minutes; run `npx cavuno@latest builder submit` again to get the stored result.`` The manifest's
  `baseVersionId` stays `version_1`.
- **CLI-SUBMIT-09** (feature).
  `/staged` answers 200 `{ operationId: 'operation_1', status: 'uploaded' }` and complete answers 409 `{ kind: 'in_progress' }`.
  Submit rejects with message `Builder submit in_progress` (exitCode 7) after exactly 2 requests (no resubmission).
- **CLI-SUBMIT-10** (feature).
  Complete answers 409 `{ kind: 'stale_base', currentVersionId: 'version_2' }`. Submit rejects with
  ``Builder submit stale_base: version_2. Run `npx cavuno@latest builder pull`, resolve any conflicts and commit, then submit again.``
  (exitCode 7).
- **CLI-SUBMIT-11** (feature).
  Complete answers 429 with header `Retry-After: 3600` and body `{ error: { code: 'daily_build_limit', message: M,
  details: { limit: 100, resetsAtMs: 1791417600000 } } }`, where
  M = `Daily build limit reached: 100 agent builds per board per UTC day. Resets at 2026-10-08T00:00:00.000Z.`
  Submit rejects with message `Builder submit failed (429): ` + M and exitCode 5.
- **CLI-SUBMIT-12** (feature).
  `/staged` answers 409 `{ error: { code: 'stale_base', message: 'Draft base changed' } }`. Submit rejects with exitCode 7
  and message
  ``Builder submit create failed (409): Draft base changed. Run `npx cavuno@latest builder pull`, resolve any conflicts and commit, then submit again.``
- **CLI-SUBMIT-13** (feature).
  Write `D/.gitignore` = `.wrangler\nsrc/paraglide\n`, `D/src/old.ts` = `old\n`, `D/src/paraglide/en.js` = `generated`;
  `builderGit(D, ['add', '--all', '--force', '--', '.'])` and `builderGit(D, ['commit', '--quiet', '-m', 'checkout'])`.
  Then add untracked `D/src/kept.ts` = `untracked\n`, delete `D/src/old.ts`, and write
  `D/.wrangler/state/v3/d1/db.sqlite-wal` = `dev server state`. The payload's `source.files` paths are exactly
  `['.gitignore', 'package.json', 'pnpm-lock.yaml', 'src/kept.ts', 'src/paraglide/en.js']`.
- **CLI-SUBMIT-14** (feature).
  `D/.gitignore` = `src\n`, `D/src/x.ts` = `inside\n`, force-add and commit as in CLI-SUBMIT-13. Then replace `D/src` with a
  symbolic link to another temp dir that holds `x.ts` = `outside secret\n`. Submit rejects with a message matching
  `/symbolic link/i` (exitCode 2) and no fetch is made.
- **CLI-SUBMIT-15** (feature).
  Replace `D/.git` with a plain directory holding only the manifest (not a Git repository). Submit rejects with a message
  starting `Builder submit needs Git and a Builder checkout repository:` (exitCode 2) and no fetch is made.

## Builder source policy (src/commands/builder-source-policy.ts)
- **CLI-POLICY-01** (unit).
  `isSafeBuilderConfig(path, Buffer.from(contents))` returns `true` for: `.npmrc` / `min-release-age=1440\n`;
  `.dev.vars.example` / `CAVUNO_API_URL='http://localhost:3000/v1'\n`; `.dev.vars.example` /
  `CAVUNO_API_URL=http://127.0.0.1:3000/v1\n`; `.dev.vars.example` / `CAVUNO_BOARD=pk_example\nCAVUNO_DEV_TOOLS=0\n`.
- **CLI-POLICY-02** (feature; real git, temp dir).
  In a temp dir initialised with `builderGit(dir, ['init', '--quiet'])`, write one untracked file `path` with `contents`;
  `packageBuilderSource(dir)` throws a CliError `Unsafe Builder source configuration: <path>` (exitCode 2)
  for each of: `.npmrc` / `registry=https://example.com`; `.npmrc` / `MIN-RELEASE-AGE=0`;
  `.npmrc` / `min-release-age=${AGE}` (literal); `.npmrc` / `# empty`; `.dev.vars.example` / `# empty`;
  `.dev.vars.example` / `CAVUNO_API_URL=http://example.com`; `.dev.vars.example` / `CAVUNO_API_URL=http://127.1`;
  `.dev.vars.example` / `CAVUNO_API_URL=https://example.com/#`; `.dev.vars.example` / `CAVUNO_DEV_TOOLS=yes`;
  `.dev.vars.example` / `CAVUNO_BOARD="pk_example'` (mismatched quotes); `.dev.vars.example` / `CAVUNO_BOARD=pk_example\u0000`;
  `.dev.vars.example` / `CAVUNO_BOARD=pk_example\rSECRET=secret`.
  For each of these, `isSafeBuilderConfig` also returns `false`.
- **CLI-POLICY-03** (unit).
  For both `.npmrc` and `.dev.vars.example`, `isSafeBuilderConfig` returns `false` for `Buffer.alloc(4097, 35)` (4097 × `#`)
  and for `Buffer.from([0xff])` (invalid UTF-8).

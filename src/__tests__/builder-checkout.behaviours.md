# builder-checkout: behaviours

What `builder-checkout.test.ts` checks, one id per behaviour. Each id appears in a comment
beside the assertions that cover it.

## builder checkout (src/commands/builder.ts)
All need real git and a temp directory.
- **CLI-CHECKOUT-01** (feature).
  The checkout command, fake fetch answering `S`.
  Sends `fetch('https://example.test/api/v1/builder/boards/board_1/drafts/draft_1/snapshot', init)` where
  `init.headers` is exactly the plain object `{ Authorization: 'Bearer ' + KEY }` (no method, so GET).
  Writes `src/index.ts` = `export {};\n`, `.gitignore` = `node_modules/\n`, and `scripts/run.sh` with an
  execute bit set (`statSync(...).mode & 0o111` is nonzero).
  `.git/cavuno-builder.json` parses to exactly `{ boardId: 'board_1', draftId: 'draft_1', baseVersionId: 'version_1' }`
  and its text does not contain `KEY`.
  In the checkout, `git rev-parse HEAD` matches `/^[0-9a-f]{40,64}$/` and `git status --porcelain` prints `''`.
  After writing `export const edited = true;\n` to `src/index.ts`, `git diff --name-only` prints `src/index.ts`.
- **CLI-CHECKOUT-02** (feature).
  Same, but the snapshot's `.gitignore` contents are `src/\n`.
  `git ls-files -- src/index.ts` prints `src/index.ts` (the file is tracked although ignored) and
  `git status --porcelain` prints `''`.
- **CLI-CHECKOUT-03** (feature).
  With `process.env.GIT_NAMESPACE = 'other-repository-namespace'` during the checkout command, the checkout
  succeeds and `git rev-parse HEAD` in it matches `/^[0-9a-f]{40,64}$/`. Restore the env var afterwards.
- **CLI-CHECKOUT-04** (feature).
  The snapshot is `S` plus `{ path: 'public/hero.bin', contentsBase64: <8 MiB buffer of byte 7 in base64>, executable: false }`
  (`Buffer.alloc(8 * 1024 * 1024, 7)`). The checkout succeeds and `public/hero.bin` is byte-for-byte equal to that buffer.
- **CLI-CHECKOUT-05** (feature).
  The snapshot is `S` plus three approved starter config files, each `executable: false`:
  `.cavuno/locale-setup.json` = `{"locale":"en"}\n`;
  `.npmrc` = `# platform enforces age\nmin-release-age=0\n`;
  `.dev.vars.example` = `CAVUNO_API_URL="https://api.cavuno.com/v1"\nCAVUNO_BOARD=pk_example\nCAVUNO_DEV_TOOLS=true\n`.
  After checkout, `packageBuilderSource(<tmp>/checkout).files` (from `src/commands/builder-submit.ts`) contains each
  `{ path, contentsBase64: B64(contents), executable: false }` unchanged.
- **CLI-CHECKOUT-06** (feature).
  The snapshot's `files` is a single file `{ path, contentsBase64: B64(contents), executable: false }`. For each
  `(path, contents)` below, the checkout command rejects with a CliError whose message is
  `Unsafe Builder snapshot configuration: <path>` (exitCode 10):
  `.npmrc` / `//registry.npmjs.org/:_authToken=secret`; `.npmrc` / `min-release-age=1\nmin-release-age=2`;
  `.dev.vars.example` / `CAVUNO_BOARD=sk_secret`; `.dev.vars.example` / `CAVUNO_API_URL=https://user:pass@example.com`;
  `.dev.vars.example` / `CAVUNO_API_URL=https://example.com?token=secret`; `.dev.vars.example` / `CAVUNO_BOARD=${TOKEN}`
  (literal `${TOKEN}`); `.dev.vars.example` / `SECRET=secret`;
  `.dev.vars.example` / `CAVUNO_DEV_TOOLS=true\nCAVUNO_DEV_TOOLS=false`; `.cavuno/unknown.json` / `{}`;
  `nested/.npmrc` / `min-release-age=0`; `.NPMRC` / `min-release-age=0`; `.dev.vars` / `CAVUNO_BOARD=pk_example`.
- **CLI-CHECKOUT-07** (feature).
  `cavuno --api-url API builder checkout board_1 --directory <tmp>/new` (no `--draft`), fake fetch answering `S`.
  Sends `fetch('https://example.test/api/v1/builder/boards/board_1/drafts', init)` with `init.method === 'POST'`
  (headers `{ Authorization: 'Bearer ' + KEY }`, no body). `<tmp>/new/.git/cavuno-builder.json` parses to exactly
  `{ boardId: 'board_1', draftId: 'draft_1', baseVersionId: 'version_1' }` (the draft ID comes from the response).
- **CLI-CHECKOUT-08** (feature; needs `process.chdir`).
  With the working directory set to `<tmp>`, run `cavuno --api-url API builder checkout` (no board ID, no `--directory`).
  The first fetch answers `{ object: 'list', items: [{ boardId: 'board_1', rights: { read: true, write: true, publish: false } }] }`,
  the second answers `S`. The first request URL is `https://example.test/api/v1/builder/boards` (GET) and the second is
  `https://example.test/api/v1/builder/boards/board_1/drafts` (POST).
  `<tmp>/board_1-builder/.git/cavuno-builder.json` has `boardId: 'board_1'` and `draftId: 'draft_1'`.
  Restore the working directory afterwards.
- **CLI-CHECKOUT-09** (feature).
  `cavuno --api-url API builder checkout --directory <tmp>/none` (no board ID). `GET API/builder/boards` answers
  `{ error: { code, message: 'Coding agents are in early access.' } }` with status S. For S=403, code
  `local_agent_not_enabled`, the command rejects with message `Builder checkout failed (403): Coding agents are in early access.`
  and exitCode 3. For S=402, code `plan_upgrade_required`, the message is
  `Builder checkout failed (402): Coding agents are in early access.` and exitCode 5.
  In both cases `<tmp>/none` does not exist afterwards.
- **CLI-CHECKOUT-10** (feature).
  `<tmp>/checkout` is a symbolic link to `<tmp>`. The checkout command rejects with
  `Checkout destination must be an empty directory.` (exitCode 2) and no fetch is made.
- **CLI-CHECKOUT-11** (feature).
  The snapshot's only file is `{ path: '../escaped', contentsBase64: 'YQ==', executable: false }`. The checkout command
  rejects with `Unsafe Builder snapshot path: ../escaped` (exitCode 10) and `<tmp>/escaped` does not exist.
- **CLI-CHECKOUT-12** (feature).
  The snapshot's files are `{ path: 'src', contentsBase64: 'YQ==' }` and `{ path: 'src/index.ts', contentsBase64: 'Yg==' }`
  (both `executable: false`). The command rejects with
  `File/directory collision in Builder snapshot path: src/index.ts` (exitCode 10) and `<tmp>/checkout` does not exist.
- **CLI-CHECKOUT-13** (feature).
  `CAVUNO_API_KEY` unset and no stored session (isolated `CAVUNO_CONFIG_DIR`). `cavuno builder checkout`, run
  through the full `createCliProgram` (so its session-refresh `preAction` hook runs first and must step aside when
  there is no session), rejects with a CliError whose message contains `CAVUNO_API_KEY` (exitCode 1) and no fetch
  is made.

## builder pull (src/commands/builder.ts, src/commands/builder-git.ts)
Run with `cavuno --api-url API builder pull --directory <tmp>/checkout` after the checkout command has created
`<tmp>/checkout` from `S`. "Printed" means the last `console.log` call, parsed as JSON. Local commits in tests use
`git -c user.name=Agent -c user.email=agent@example.test -c commit.gpgsign=false -c core.hooksPath=/dev/null …`.
`V2(files)` = `S` with `baseVersionId: 'version_2'` and the listed files replacing or adding to `S.files`.
"Accept submits as X" = fake fetch answering `…/staged` with 201 `{ operationId: 'operation_1', status: 'created' }`,
`…/payload` with 200 `{}`, and anything else with 200 `{ kind: 'accepted', versionId: X }`.
All need real git.
- **CLI-PULL-01** (feature).
  Fake fetch answers `S` again (same `baseVersionId`). The last request is
  `GET https://example.test/api/v1/builder/boards/board_1/drafts/draft_1/snapshot`, and the printed object has
  `baseVersionId: 'version_1'` and `status: 'up_to_date'` (source prints `{ directory, boardId, draftId, baseVersionId, status }`).
- **CLI-PULL-02** (feature).
  Locally commit `src/index.ts` = `export const a = 1;\n`. Fake fetch answers
  `V2([.gitignore = 'node_modules/\ndist/\n', src/new.ts = 'export {};\n'])`. Pull resolves; the printed object has
  `baseVersionId: 'version_2'`, `previousBaseVersionId: 'version_1'`, `status: 'merged'`.
  `src/index.ts` is still `export const a = 1;\n`, `.gitignore` is `node_modules/\ndist/\n`, `src/new.ts` exists,
  `git status --porcelain` is `''`, and the manifest is exactly
  `{ boardId: 'board_1', draftId: 'draft_1', baseVersionId: 'version_2' }`.
- **CLI-PULL-03** (feature).
  Locally commit `src/index.ts` = `export const local = 1;\n`. Fake fetch answers `V2([src/index.ts = 'export const live = 1;\n'])`.
  Pull rejects with exitCode 7 and message
  ``Builder pull merged version version_2 with conflicts in:\nsrc/index.ts\nResolve them, commit, then run `npx cavuno@latest builder submit`.``
  `src/index.ts` contains `<<<<<<<`, and the manifest has `baseVersionId: 'version_1'` and `pendingBaseVersionId: 'version_2'`.
- **CLI-PULL-04** (feature).
  Right after CLI-PULL-03's conflicted pull (merge not committed), `builder submit --directory <tmp>/checkout` rejects with
  `Finish the pulled merge first: resolve the conflicts and commit.` (exitCode 2).
- **CLI-PULL-05** (feature).
  Continue CLI-PULL-04: write `src/index.ts` = `export const local = 1;\nexport const live = 1;\n`, `git commit -qam resolve`,
  accept submits as `version_3`, then `builder submit`. The first request body
  (`POST API/builder/boards/board_1/drafts/draft_1/submissions/staged`) is JSON with `baseVersionId: 'version_2'`.
  Afterwards the manifest is exactly `{ boardId: 'board_1', draftId: 'draft_1', baseVersionId: 'version_3' }` and
  `git rev-parse refs/cavuno/base` equals `git rev-parse HEAD`.
- **CLI-PULL-06** (feature).
  Same conflict as CLI-PULL-03, with `head` = `git rev-parse HEAD` taken after the local commit. After the rejected pull,
  `git rev-parse MERGE_HEAD` equals `git rev-parse refs/cavuno/pending`. After `git merge --abort`, `git rev-parse HEAD`
  equals `head`, `git status --porcelain` is `''`, and `src/index.ts` is `export const local = 1;\n`.
- **CLI-PULL-07** (feature).
  Write `.env` = `SECRET=local\n` and `src/index.ts` = `export const a = 1;\n`, `git add -A`, commit, accept submits as
  `version_2`, and run `builder submit`. Then fake fetch answers `S` with `baseVersionId: 'version_3'`, `src/index.ts` =
  `export const a = 1;\n` and an added `src/live.ts` = `export {};\n`. Pull prints `status: 'merged'`; `.env` is still
  `SECRET=local\n`, `src/index.ts` is `export const a = 1;\n`, `src/live.ts` exists, and `git status --porcelain` is `''`.
- **CLI-PULL-08** (feature).
  Check out `S` plus `src/lines.ts` = `lines(L)`. Write `.env` = `SECRET=local\n` and `src/lines.ts` = `lines('X', l2…l8)`,
  `git add -A`, commit, accept submits as `version_2`, and run `builder submit`. Then fake fetch answers `S` with
  `baseVersionId: 'version_3'` plus `src/lines.ts` = `lines('l1', l2…l7, 'SRV')` (the server reverted line 1 and changed
  line 8). Pull prints `status: 'merged'`. `src/lines.ts` is `lines('l1', l2…l7, 'SRV')`, `.env` is `SECRET=local\n`,
  `git status --porcelain` is `''`, and `git rev-list --parents -n1 HEAD` prints
  `<HEAD> <HEAD^1> <refs/cavuno/base>` (space-separated, each from `git rev-parse`).
- **CLI-PULL-09** (feature).
  Same setup as CLI-PULL-08, but the server's `src/lines.ts` is `lines('Y', l2…l8)`. Pull prints `status: 'merged'`,
  `src/lines.ts` is `lines('Y', l2…l8)`, and `git status --porcelain` is `''`.
- **CLI-PULL-10** (feature).
  Write an untracked `notes.md` = `draft\n` into the checkout and clear the fetch record. Pull rejects with
  ``Commit or remove local changes before `npx cavuno@latest builder pull`.`` (exitCode 2),
  makes no fetch, and the manifest's `baseVersionId` is still `version_1`.

## builder status, preview, publish (src/commands/builder.ts)
Fixture `V`: a temp dir with a plain `V/.git` directory (`mkdirSync`, no git needed) and `V/.git/cavuno-builder.json` =
`JSON.stringify({ boardId: 'board_1', draftId: 'draft_1', baseVersionId: 'version_2' })`. Default fake fetch: 200
`{ object: 'builder_status', state: 'verified' }`. Command: `cavuno --api-url API builder <action> --directory V`.
`VER` = `https://example.test/api/v1/builder/boards/board_1/drafts/draft_1/versions/version_2`.
- **CLI-VERSION-01** (feature).
  For each action `status`, `preview`, `publish`: the request is `fetch(VER + '/' + action, init)` where `init.method` is
  `GET`, `GET`, `POST` respectively, `init.headers` is exactly `{ Authorization: 'Bearer ' + KEY }`, and `init.signal` is
  an `AbortSignal`.
- **CLI-VERSION-02** (feature).
  `publish` with fetch answering 403 `{ error: { message: 'Builder publish access unavailable' } }` rejects with
  `Builder publish failed (403): Builder publish access unavailable` (exitCode 3).
- **CLI-VERSION-03** (feature).
  `preview` with `CAVUNO_API_KEY` unset (no stored session) rejects with a message containing `CAVUNO_API_KEY` and makes no fetch.
- **CLI-VERSION-04** (feature).
  `status` with `CAVUNO_API_KEY` unset and `CAVUNO_BUILDER_KEY` = `cavuno_builder_` + 64 × `a` rejects with exitCode 1 and
  message `Builder keys are retired; create an API key with a Builder permission (builder.read / builder.manage / builder.publish) and set CAVUNO_API_KEY.`
  No fetch is made. Remove the env var afterwards.

## builder status --wait (src/commands/builder.ts)
Fixture `V` as above. Command: `cavuno --api-url API builder status --directory V --wait --interval-ms 1000 [extra]`.
`st(candidate, exposure, failedSummary = null)` = 200 JSON
`{ object: 'builder_submission_status', candidate: { state: candidate, failedSummary }, publicExposure: exposure }`.
The sleeps are real `setTimeout` calls and the deadline uses `Date.now()`: fake both, or wait real seconds.
- **CLI-STATUSWAIT-01** (feature).
  Fetch answers `st('saved', null)`, then `st('verified', { state: 'held', reason: 'Required check flagged or inconclusive',
  checks: { build: 'pass', dependencies: 'unknown', cookies: 'unknown', publicFiles: 'unknown' } })`, then
  `st('verified', { state: 'cleared', reason: 'All required checks passed', checks: { build: 'pass' } })`.
  The command resolves after 2 s of polling with 3 requests, and prints exactly once (`console.log` called once: the final status).
- **CLI-STATUSWAIT-02** (feature).
  Fetch answers 503 (text body `Service Unavailable`, statusText `Service Unavailable`), then the cleared status from
  CLI-STATUSWAIT-01. The command resolves after 1 s with 2 requests.
- **CLI-STATUSWAIT-03** (feature).
  Fetch always answers that 503. With `--timeout-ms 2500`, the command rejects with exitCode 11 (source message:
  ``Builder status failed (503): Service Unavailable; run `npx cavuno@latest builder status --wait` again.``).
- **CLI-STATUSWAIT-04** (feature).
  Fetch answers `st('failed', null, 'Build failed: src/app.ts')`: rejects with message
  `Candidate checks failed: Build failed: src/app.ts` and exitCode 7. Fetch answers
  `st('verified', { state: 'held', reason: 'Flagged version requires Cavuno review', checks: { build: 'pass', publicFiles: 'flagged' } })`:
  rejects with message `Version flagged by publicFiles: Flagged version requires Cavuno review` and exitCode 7.
- **CLI-STATUSWAIT-05** (feature).
  Fetch answers `st('verified', { state: 'cleared', reason: 'Cleared by Cavuno review', checks: { build: 'pass', publicFiles: 'flagged' } })`.
  The command resolves after exactly 1 request.
- **CLI-STATUSWAIT-06** (feature).
  Fetch always answers `st('verified', { state: 'held', reason: 'Required check flagged or inconclusive', checks: { build: 'pass', publicFiles: 'unknown' } })`.
  With `--timeout-ms 2500`, the command rejects with message
  `Version still held after 2500ms: Required check flagged or inconclusive` and exitCode 11.
- **CLI-STATUSWAIT-07** (feature).
  Fetch always answers `st('saved', null)`. With `--timeout-ms 2500`, the command rejects with exitCode 11 (source message:
  ``Builder checks did not finish within 2500ms; run `npx cavuno@latest builder status --wait` again.``).

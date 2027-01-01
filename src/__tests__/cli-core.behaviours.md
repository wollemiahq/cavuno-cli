# cli-core: behaviours

What `cli-core.test.ts` checks, one id per behaviour. Each id appears in a comment
beside the assertions that cover it.

## resolveAuth and resolveBaseUrl (src/lib/auth.ts)
Set `CAVUNO_CONFIG_DIR` to a nonexistent path and unset `CAVUNO_API_KEY` / `CAVUNO_API_URL` unless stated.
- **CLI-AUTH-01** (unit).
  No `CAVUNO_API_KEY`, no session: `resolveAuth()` throws a `CliError` (instanceof) with exitCode 1 and a message containing
  `CAVUNO_API_KEY`.
- **CLI-AUTH-02** (unit).
  `CAVUNO_API_KEY=not-a-real-key`: `resolveAuth()` throws a `CliError` with exitCode 1 and a message containing `cavuno_live_`.
- **CLI-AUTH-03** (unit).
  A valid key (`cavuno_live_` + 16 chars of `[a-z2-7]` + `_` + 32 chars of `[A-Za-z0-9_-]`): `resolveAuth()` returns
  `{ apiKey: <key>, baseUrl: 'https://api.cavuno.com/v1' }`.
- **CLI-AUTH-04** (unit).
  Valid key and `CAVUNO_API_URL=https://api.example.com/v1`: `resolveAuth().baseUrl` is `https://api.example.com/v1`.
- **CLI-AUTH-05** (unit).
  Valid key, `CAVUNO_API_URL=https://env.example.com/v1`: `resolveAuth({ apiUrl: 'https://flag.example.com/v1' }).baseUrl` is
  `https://flag.example.com/v1`.
- **CLI-AUTH-06** (unit).
  `resolveBaseUrl({ apiUrl: 'https://api.cavuno.com/v1/' })` returns `https://api.cavuno.com/v1`.
- **CLI-AUTH-07** (feature; temp `CAVUNO_CONFIG_DIR`).
  A session saved with `saveSession(base, session)` whose `accessToken` is `T`, and `CAVUNO_API_KEY` =
  `cavuno_live_` + 16 × `a` + `_` + 32 × `B`: `resolveAuth({ apiUrl: base }).apiKey` is the key. With `CAVUNO_API_KEY`
  deleted it is `T`.

## Browser login and session refresh (src/lib/oauth.ts, src/lib/credentials.ts, src/commands/auth.ts)
Fake Cavuno (answer these at fetch, or run a loopback HTTP server), with `origin` the fake's origin and `base` = `origin + '/v1'`:
`GET origin/.well-known/oauth-protected-resource` → `{ resource: origin + '/api-audience', authorization_servers: [origin + '/oauth'], authorization_server_metadata: origin + '/.well-known/oauth-authorization-server' }`;
`GET origin/.well-known/oauth-authorization-server` → `{ issuer: origin + '/oauth', authorization_endpoint: origin + '/oauth/authorize', token_endpoint: origin + '/oauth/token', registration_endpoint: origin + '/oauth/register', revocation_endpoint: origin + '/oauth/revoke' }`;
`POST origin/oauth/register` → 201 `{ client_id: 'dcr_client' }`;
`POST origin/oauth/token` (form-encoded) → for `grant_type=authorization_code`, check `sha256(code_verifier)` base64url equals the
`code_challenge` from the authorize URL and `code=auth_code`; for `refresh_token`, accept only `refresh_<n>` where n is the
number issued so far; otherwise 400 `{ error: 'invalid_grant' }`. Each success issues n+1:
`{ access_token: 'header.payload<n>.signature', refresh_token: 'refresh_<n>', token_type: 'Bearer', expires_in: 3600 }`;
`GET base/me` → `{ object: 'operator', board: { id: 'acc_1', slug: 'acme-jobs', name: 'Acme Jobs' }, actor: {} }`.
The browser stand-in (`openUrl`) reads the authorize URL's `redirect_uri` and `state` and makes a real HTTP GET to
`redirect_uri?code=auth_code&state=<state>&iss=<origin>/oauth`. Set `CAVUNO_CONFIG_DIR` to a temp dir and unset
`CAVUNO_API_KEY` and `CAVUNO_OAUTH_CLIENT_ID`.
- **CLI-LOGIN-01** (feature; loopback callback server).
  `login({ baseUrl: base, openUrl, log: () => {} })` resolves. The first token request has `grant_type=authorization_code`,
  `client_id=dcr_client`, `resource` ending `/api-audience`, and `redirect_uri` matching `/^http:\/\/127\.0\.0\.1:\d+\/callback$/`,
  and its `code_verifier` hashes to the authorize `code_challenge`. The returned session has
  `accessToken: 'header.payload1.signature'` and `refreshToken: 'refresh_1'`.
- **CLI-LOGIN-02** (feature).
  The browser stand-in sends `state=forged`. `login(...)` rejects with a message matching `/did not match/`
  (`Sign-in failed: the response did not match this login.`, exitCode 1), and no token request is made.
- **CLI-LOGIN-03** (feature).
  After a login, `saveSession(base, { ...session, expiresAt: Date.now() - 1 })`. Then
  `createCliProgram('0.0.0').parseAsync(['me', 'get', '--api-url', base], { from: 'user' })` resolves. `GET base/me` was
  requested exactly once, with `Authorization: Bearer header.payload2.signature` (the refreshed token). `readSession(base)`
  has `refreshToken: 'refresh_2'` and `expiresAt > Date.now()`, and `<CAVUNO_CONFIG_DIR>/credentials.json` has mode `0o600`
  (`statSync(...).mode & 0o777`).
- **CLI-LOGIN-04** (feature).
  After a login, save the session as expired. `await Promise.all([refreshStoredSession({ apiUrl: base }), refreshStoredSession({ apiUrl: base })])`
  sends exactly one token request with `grant_type=refresh_token`, and `readSession(base).refreshToken` is `refresh_2`.

## confirmOrAbort and withYesOption (src/lib/confirm.ts)
- **CLI-CONFIRM-01** (unit).
  `withYesOption(new Command('delete'))` adds an option whose `long` is `--yes` and `short` is `-y`; the command's `opts()`
  is `{}` before parsing.
- **CLI-CONFIRM-02** (unit).
  `confirmOrAbort({ message: 'Delete it?', yes: true })` resolves to `undefined` without prompting (nothing is written to
  stdout and nothing is read).
- **CLI-CONFIRM-03** (unit).
  With `process.stdin.isTTY` and `process.stdout.isTTY` undefined, `confirmOrAbort({ message: 'Delete it?', yes: false })`
  rejects with exitCode 2 and message `This command is destructive. Pass --yes to run it non-interactively.`, without prompting.
- **CLI-CONFIRM-04** (unit; interactive stdin).
  With both `isTTY` true, answers `y`, `Y`, `yes`, `YES` each make `confirmOrAbort({ message: 'Delete it?', yes: false })`
  resolve to `undefined`, and the prompt written is `Delete it? (y/N) `.
- **CLI-CONFIRM-05** (unit; interactive stdin).
  With both `isTTY` true, answers `` (empty) and `n` each make it reject with exitCode 2 and message `Aborted.`.

## fromApiError (src/lib/error.ts, src/api/error-formatter.ts)
`fromApiError(envelope, { status, headers: new Headers(h) })` returns a CliError. Its message is the formatted error plus
`\n  Agents: if Cavuno got in your way, report it with \`cavuno feedback\` (see --help).`
- **CLI-ERROR-01** (unit).
  `{ error: { code: 'jobs_not_found', message: 'Job not found' } }`, status 404 → exitCode 4; message contains
  `jobs_not_found` and `Job not found` (source: first lines `✗ jobs_not_found (404)\n  Job not found`).
- **CLI-ERROR-02** (unit).
  `{ error: { code: 'marketing_permissions_not_found', message: 'Marketing permission resource not found' } }`, 404 → exitCode 4.
- **CLI-ERROR-03** (unit).
  `{ error: { code: 'jobs_quota_exceeded', message: 'Limit reached' } }`, 409 → exitCode 5.
- **CLI-ERROR-04** (unit).
  `{ error: { code: 'validation_bad_request', message: 'failed', details: { issues: [{ path: ['title'], message: 'Required' }, { path: ['filters', 'placeIds'], message: 'Too many values' }] } } }`,
  400 → exitCode 2; message contains `title: Required` and `filters.placeIds: Too many values`.
- **CLI-ERROR-05** (unit).
  `{ error: { code: 'rate_limited', message: 'Slow down' } }`, 429 with header `retry-after: 30` → exitCode 6; message
  contains `retry-after: 30s`.
- **CLI-ERROR-06** (unit).
  `{ error: { code: 'totally_unknown', message: 'huh' } }`, 500 → exitCode 10.
- **CLI-ERROR-07** (unit).
  `{}`, 500 → exitCode 10; message contains `http_500`.
- **CLI-ERROR-08** (unit).
  `{ error: { code: 'jobs_not_found', message: 'gone', requestId: 'req_abc123' } }`, 404 → message contains `req_abc123`.

## waitForOperation and withWaitOption (src/lib/wait.ts)
`waitForOperation({ client, id: 'op_1', format: 'json', intervalMs, timeoutMs })` takes any `client` with
`get(id) => Promise<{ data?, error?, response: { status, headers } }>`, so a plain object works (no module mock).
`ok(d)` = `{ data: d, error: undefined, response: new Response(null, { status: 200 }) }`. Driven through the real operations
client instead, each `get` is `GET <base>/operations/op_1`.
- **CLI-WAIT-01** (unit).
  `withWaitOption(new Command('verify'))` adds options whose longs, sorted, are exactly `['--interval-ms', '--timeout-ms', '--wait']`.
- **CLI-WAIT-02** (unit).
  `get` answers `ok({ id: 'op_1', state: 'running' })` then `ok({ id: 'op_1', state: 'succeeded' })`; `intervalMs: 1`,
  `timeoutMs: 60000`. Resolves to `undefined` after 2 calls, and `console.log` is called with
  `JSON.stringify({ id: 'op_1', state: 'succeeded' }, null, 2)`.
- **CLI-WAIT-03** (unit).
  `get` always answers `ok({ id: 'op_1', state: 'failed' })`: rejects with exitCode 7 (message `operation ended in state failed`),
  and `console.log` is called with `JSON.stringify({ id: 'op_1', state: 'failed' }, null, 2)`.
- **CLI-WAIT-04** (unit).
  `get` always answers `ok({ id: 'op_1', state: 'running' })`, `timeoutMs: 0`: rejects with exitCode 11
  (message `operation op_1 did not reach a terminal state within 0ms`).
- **CLI-WAIT-05** (unit; fake timers, since backoff is 150–1200 ms per retry).
  `get` answers, in order: `{ error: { error: { code: 'internal_error' } }, response: 503 }`; a rejection
  `new TypeError('network reset')`; `{ error: { error: { code: 'rate_limited' } }, response: 429 }`;
  `ok({ id: 'op_1', state: 'succeeded' })`. With `intervalMs: 100`, `timeoutMs: 60000`, it resolves to `undefined`
  after 4 calls.
- **CLI-WAIT-06** (unit; fake timers).
  `get` always answers `{ error: { error: { code: 'internal_error' } }, response: 503 }`: rejects (source: the fourth
  consecutive transient error rethrows `fromApiError`, exitCode 10) after exactly 4 calls.
- **CLI-WAIT-07** (unit).
  `get` answers `{ error: { error: { code: 'operations_not_found' } }, response: 404 }`: rejects after exactly 1 call
  (source: exitCode 4).
- **CLI-WAIT-08** (unit; fake timers).
  `get` returns a promise that never settles; `intervalMs: 100`, `timeoutMs: 250`. After 250 ms the call rejects with exitCode 11.

## readBatchBody (src/lib/batch-body.ts, src/lib/json-body.ts)
Failures write one line with `console.error` and call `process.exit(2)`.
- **CLI-BATCH-01** (unit; temp file).
  A file containing `{"operations":[{"id":"a","method":"DELETE"}]}`: `readBatchBody(path)` resolves to
  `{ operations: [{ id: 'a', method: 'DELETE' }] }`.
- **CLI-BATCH-02** (unit).
  A path that does not exist: exits with code 2, and `console.error` is called with a string containing
  `batch: could not read --file <path>` (source: followed by `: <fs error message>`).
- **CLI-BATCH-03** (unit; temp file).
  File contents `not json`: exits with code 2, and `console.error` is called with exactly `batch: body is not valid JSON`.
- **CLI-BATCH-04** (unit; temp file).
  File contents `   \n`: exits with code 2, and `console.error` is called with a string containing `expected JSON body`
  (source: `batch: expected JSON body via --file or stdin (shape: { "operations": [...] })`).

## buildManifest (src/lib/manifest.ts, src/lib/annotate.ts)
Fixture program P: `new Command().name('cavuno').version('1.2.3').option('--api-url <url>', …).option('--format <format>', 'Output format', 'json')`, with:
group `jobs` ("Manage jobs in the authenticated account.") holding `list` ("List jobs (paginated)."; options
`--status <status>` "Filter by status (draft|pending_approval|published|expired|archived)" and `--limit <n>`; annotated
`{ examples: ['cavuno jobs list --status published'], mapsTo: 'GET /v1/jobs' }`), `get` ("Fetch a single job by ID.";
argument `<id>` "Job ID"; annotated `{ examples: ['cavuno jobs get k17abc...'], mapsTo: 'GET /v1/jobs/:id' }`) and
`create` ("Create a draft job."; `requiredOption('--title <title>', 'Job title (required)')`);
group `settings` with `get`; group `blog` → subgroup `posts` holding `create` (`requiredOption('--title <title>', …)`,
`option('--seo-title <text>', 'SEO meta title')`, annotated `{ examples: ['cavuno blog posts create --title "Hello"'], mapsTo: 'POST /v1/blog/posts' }`)
and `list`.
- **CLI-MANIFEST-01** (unit).
  `buildManifest(P, { groups: ['jobs'] })`: group names are exactly `['jobs']` (`settings` and `blog` are left out); the
  jobs command names, sorted, are `['create', 'get', 'list']`.
- **CLI-MANIFEST-02** (unit).
  The jobs group's `description` is `Manage jobs in the authenticated account.`.
- **CLI-MANIFEST-03** (unit).
  The `list` command's `description` is `List jobs (paginated).`.
- **CLI-MANIFEST-04** (unit).
  The `get` command's `arguments` is exactly `[{ name: 'id', description: 'Job ID', required: true, variadic: false }]`.
- **CLI-MANIFEST-05** (unit).
  The `list` command has an option with `flags: '--status <status>'`, a `description` containing `Filter by status`, and `required: false`.
- **CLI-MANIFEST-06** (unit).
  The `create` command's `--title <title>` option has `required: true`.
- **CLI-MANIFEST-07** (unit).
  The `get` command has `examples: ['cavuno jobs get k17abc...']` and `mapsTo: 'GET /v1/jobs/:id'`.
- **CLI-MANIFEST-08** (unit).
  Synopses: `list` is `cavuno jobs list [options]` and `get` is `cavuno jobs get <id>`.
- **CLI-MANIFEST-09** (unit).
  The manifest's `version` is `1.2.3`.
- **CLI-MANIFEST-10** (unit).
  `buildManifest(P, { groups: ['blog'] })`: the command names, sorted, are `['posts create', 'posts list']`.
- **CLI-MANIFEST-11** (unit).
  In the blog manifest, `posts create` has option flags (sorted) `['--seo-title <text>', '--title <title>']`,
  `mapsTo: 'POST /v1/blog/posts'`, and `examples: ['cavuno blog posts create --title "Hello"']`.
- **CLI-MANIFEST-12** (unit).
  `posts create` has synopsis `cavuno blog posts create [options]`.
- **CLI-MANIFEST-13** (unit).
  With P plus a `usage` group (`get` subcommand), `buildManifest(P, { groups: ['usage', 'jobs'] })` lists group names
  `['usage', 'jobs']` in that order.

## The real program and the checked-in manifest (src/program.ts, packages/cli/manifest.json)
- **CLI-PROGRAM-01** (unit).
  `createCliProgram(<package.json version>).description()` is `Manage your Cavuno job board from the command line.`.
- **CLI-PROGRAM-02** (unit; reads committed `manifest.json`).
  The program's top-level command names, sorted, equal `PUBLIC_GROUPS` sorted; and `packages/cli/manifest.json` deep-equals
  `buildManifest(program, { groups: PUBLIC_GROUPS, generatedAt: <manifest.json's generatedAt> })`, with the program built
  from `package.json`'s version.

## operations command (src/commands/operations.ts, src/api/operations.ts)
Program: `new Command().exitOverride().option('--api-url <url>').option('--format <format>', 'Output format', 'json')`, with
`configureOutput({ writeOut: () => {}, writeErr: () => {} })` and `registerOperationsCommand(program)`. Env:
`CAVUNO_API_KEY` = a valid key K, `CAVUNO_API_URL=http://localhost:3000/api/v1`. Run with
`parseAsync(['node', 'cavuno', 'operations', …], { from: 'node' })`. Requests arrive at fetch as a `Request` object.
- **CLI-OPS-01** (unit).
  The `operations` command exists and its subcommand names, sorted, are `['cancel', 'get', 'wait']`.
- **CLI-OPS-02** (feature).
  `operations get op_1`, fetch answering 200 `{ id: 'op_1', state: 'running' }`: sends `GET http://localhost:3000/api/v1/operations/op_1`
  with header `Authorization: Bearer K`.
- **CLI-OPS-03** (feature).
  `operations cancel op_1`, fetch answering 200 `{ id: 'op_1', cancelRequested: true }`: sends
  `POST http://localhost:3000/api/v1/operations/op_1/cancel` (no body).
- **CLI-OPS-04** (feature).
  `operations wait op_1 --interval-ms 100 --timeout-ms 1000`, fetch answering 200 `{ id: 'op_1', state: 'succeeded' }`:
  sends `GET http://localhost:3000/api/v1/operations/op_1` and resolves.
- **CLI-OPS-05** (feature).
  The same wait with fetch answering 200 `{ id: 'op_1', state: 'failed' }` rejects with exitCode 7.
- **CLI-OPS-06** (feature).
  `operations get op_missing`, fetch answering 404 `{ error: { code: 'operations_not_found' } }`, rejects with exitCode 4.

## usage command (registerUsageCommand in src/commands/jobs.ts, src/api/usage.ts)
- **CLI-USAGE-01** (feature).
  Program `new Command().exitOverride()` with `registerUsageCommand(program)` (no global options), env valid `CAVUNO_API_KEY`
  and `CAVUNO_API_URL=http://localhost:3000/api/v1`. `parseAsync(['usage', 'get'], { from: 'user' })` with fetch answering
  200 `{ object: 'usage', capacities: [{ key: 'active_jobs', used: 47, limit: 100, remaining: 53 }, { key: 'confirmed_subscribers', used: 420, limit: 1000, remaining: 580 }, { key: 'team_seats', used: 3, limit: 5, remaining: 2 }] }`
  sends exactly one request, `GET http://localhost:3000/api/v1/usage`. Stdout (`console.log`) contains
  `active_jobs`, `confirmed_subscribers` and `team_seats`.

## me command (src/commands/me.ts, src/api/me.ts)
Program built like the operations program but with `registerMeCommand`; same env.
- **CLI-ME-01** (unit).
  The `me` command's subcommand names are exactly `['get']`.
- **CLI-ME-02** (feature).
  `me get` with fetch answering 200 P = `{ object: 'operator', board: { id: 'acc_1', slug: 'acme', name: 'Acme' }, actor: { type: 'api_key', role: null, permissions: ['members.self'], scopes: ['members.self'] } }`
  sends exactly one request, `GET http://localhost:3000/api/v1/me`, and `console.log` is called with
  `JSON.stringify(P, null, 2)`.

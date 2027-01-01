# resources-1: behaviours

What `resources-1.test.ts` checks, one id per behaviour. Each id appears in a comment
beside the assertions that cover it.

## analytics
- **CLI-ANALYTICS-01** (feature). `analytics overview --start 2026-01-01 --end 2026-01-30` sends
  `GET /analytics/overview?start=2026-01-01&end=2026-01-30` with no other query keys.
- **CLI-ANALYTICS-02** (feature). `analytics traffic --start 2026-01-01 --end 2026-01-07 --limit 5` sends
  `GET /analytics/traffic?start=2026-01-01&end=2026-01-07&limit=5`.
- **CLI-ANALYTICS-03** (feature). `analytics apply-clicks --start 2026-01-01 --end 2026-01-30 --limit 100 --cursor 100` sends
  `GET /analytics/apply-clicks?start=2026-01-01&end=2026-01-30&limit=100&cursor=100`.
- **CLI-ANALYTICS-04** (feature). `analytics job-visitors --start 2026-01-01 --end 2026-01-30` sends
  `GET /analytics/job-visitors?start=2026-01-01&end=2026-01-30` with no other query keys.

## backfill
- **CLI-BF-01** (feature). `backfill rules list` sends exactly one request, `GET /backfill/rules`, with no query
  string.
- **CLI-BF-02** (feature). `backfill rules get r1` sends `GET /backfill/rules/r1`.
- **CLI-BF-03** (feature). `backfill rules create --name Engineering --rules '[{"match":"any","conditions":[{"field":"title","operator":"contains_any","terms":["engineer"]}]}]' --idempotency-key k1`
  sends `POST /backfill/rules` with the header `Idempotency-Key: k1`.
  The JSON body has `name: "Engineering"` and `rules` equal to the parsed `--rules` array.
- **CLI-BF-04** (feature). `backfill rules remove r1 --yes --idempotency-key k2` sends `DELETE /backfill/rules/r1`
  with `Idempotency-Key: k2`. The server answers 204.
- **CLI-BF-05** (feature). `backfill companies list --state available` sends
  `GET /backfill/companies?state=available`.
- **CLI-BF-06** (feature). `backfill companies start co1 --idempotency-key s1` sends
  `POST /backfill/companies/co1/start` with `Idempotency-Key: s1` and no body.
- **CLI-BF-07** (feature). `backfill companies stop co1 --idempotency-key s2` sends
  `POST /backfill/companies/co1/stop` with `Idempotency-Key: s2` and no body.
- **CLI-BF-08** (feature). `backfill companies bulk-start --company-ids co1,co2 --idempotency-key b1` sends
  `POST /backfill/companies/bulk-start` with `Idempotency-Key: b1` and the body `{"companyIds":["co1","co2"]}`.
- **CLI-BF-09** (feature). `backfill companies match co1 --candidate-index 0 --start --idempotency-key m1` sends
  `POST /backfill/companies/co1/match` with `Idempotency-Key: m1` and the body `{"candidateIndex":0,"start":true}`.
- **CLI-BF-10** (feature). `backfill companies mark-no-match co1 --idempotency-key m2` sends
  `POST /backfill/companies/co1/mark-no-match` with `Idempotency-Key: m2` and no body.
- **CLI-BF-11** (feature). `backfill progress` sends exactly one request, `GET /backfill/progress`.
- **CLI-BF-12** (feature). `backfill settings get` sends exactly one request, `GET /backfill/settings`.
- **CLI-BF-13** (feature). `backfill settings update --job-limit 2000 --no-sponsored-jobs --idempotency-key u1` sends
  `PATCH /backfill/settings` with `Idempotency-Key: u1`.
  The body is exactly `{"jobLimit":2000,"sponsoredJobsEnabled":false}`, with no other keys.
- **CLI-BF-14** (feature). `backfill settings update --max-job-age-days '' --exclude-worldwide-remote --sponsored-jobs --idempotency-key u2`
  sends `PATCH /backfill/settings` with `Idempotency-Key: u2`.
  The body is exactly `{"maxJobAgeDays":null,"excludeWorldwideRemote":true,"sponsoredJobsEnabled":true}`. An empty
  string clears the setting to `null`.
- **CLI-BF-15** (feature). `backfill settings update` with no setting flags writes
  `Pass at least one of --job-limit, --max-job-age-days, --[no-]exclude-worldwide-remote, --[no-]sponsored-jobs` to stderr
  and calls `process.exit(2)`. It sends no request.
- **CLI-BF-16** (feature). `backfill blocked-jobs unblock-all --yes --idempotency-key b9` sends
  `POST /backfill/blocked-jobs/unblock-all` with `Idempotency-Key: b9` and no body.

## billing
- **CLI-BILLING-01** (feature). `billing subscription` sends exactly one request, `GET /billing/subscription`.
- **CLI-BILLING-02** (feature). `billing connect` sends exactly one request, `GET /billing/connect`.
- **CLI-BILLING-03** (feature). `billing connect-link` sends exactly one request, `POST /billing/connect/onboarding-link`,
  with no body.
  When the server returns
  `{"object":"billing_connect_onboarding_link","url":"https://connect.stripe.com/setup/s/abc","expiresAt":"2024-01-01T00:05:00.000Z"}`,
  stdout contains `https://connect.stripe.com/setup/s/abc`.

## blog
- **CLI-BLOG-01** (unit). The `blog` command has exactly the groups `authors`, `posts` and `tags`:
  - `posts` has exactly `batch, create, delete, get, list, publish, search, toggle-featured, unpublish, update`.
  - `authors` has exactly `create, delete, get, list, update`.
  - `tags` has exactly `create, delete, get, list, update`.
- **CLI-BLOG-02** (feature). `blog posts list --status draft` sends exactly one request,
  `GET /blog/posts?status=draft`.
- **CLI-BLOG-03** (feature). `blog posts create --title "Hiring trends" --author-ids "k_a, k_b"` sends
  `POST /blog/posts` with the body exactly `{"title":"Hiring trends","authorIds":["k_a","k_b"]}`.
  The author IDs are split on commas and trimmed. The body has no `slug` or `status` key.
- **CLI-BLOG-04** (feature). `blog posts create --title "Hiring trends" --seo-title "Hiring trends in 2026" --seo-description "What the data says" --canonical-url https://example.com/canonical --feature-image-alt "A team collaborating" --feature-image-caption "Photo by Cavuno"`
  sends exactly one request, `POST /blog/posts`, with the body exactly
  `{"title":"Hiring trends","seoTitle":"Hiring trends in 2026","seoDescription":"What the data says","canonicalUrl":"https://example.com/canonical","featureImageAlt":"A team collaborating","featureImageCaption":"Photo by Cavuno"}`.
- **CLI-BLOG-05** (feature). `blog posts update k1updateme --seo-title "Updated SEO title" --canonical-url https://example.com/new --feature-image-caption "New caption"`
  sends exactly one request, `PATCH /blog/posts/k1updateme`, with the body exactly
  `{"seoTitle":"Updated SEO title","canonicalUrl":"https://example.com/new","featureImageCaption":"New caption"}`.
- **CLI-BLOG-06** (feature). `blog posts publish k1publishme` sends exactly one request,
  `POST /blog/posts/k1publishme/publish`, with no body. It sends nothing to `/unpublish` or `/toggle-featured`.
- **CLI-BLOG-07** (feature). `blog authors create --name "Alex Chen"` sends exactly one request, `POST /blog/authors`,
  with the body exactly `{"name":"Alex Chen"}`.
- **CLI-BLOG-08** (feature). `blog tags create --name Hiring --visibility internal` sends exactly one request,
  `POST /blog/tags`, with the body exactly `{"name":"Hiring","visibility":"internal"}`.
- **CLI-BLOG-09** (feature). `blog posts get k_missing` sends `GET /blog/posts/k_missing`. The server answers 404 with
  `{"error":{"code":"blog_post_not_found"}}`. The command rejects with a `CliError` whose `exitCode` is 4 and whose
  message starts with `✗ blog_post_not_found (404)`.
- **CLI-BLOG-10** (feature). Without `--yes`, with stdin and stdout not TTYs, each of `blog posts delete k97`,
  `blog authors delete k97` and `blog tags delete k97` rejects with a `CliError` whose `exitCode` is 2. None of them
  sends a request.
- **CLI-BLOG-11** (feature). With `--yes`, the same three commands send, in turn, `DELETE /blog/posts/k97`,
  `DELETE /blog/authors/k97` and `DELETE /blog/tags/k97`. The server answers 204.

## candidates
- **CLI-CANDIDATES-01** (unit). The `candidates` command has exactly the subcommands `delete, get, list, resume`.
- **CLI-CANDIDATES-02** (feature). `candidates list --search alice --has-resume --limit 10` sends
  `GET /candidates?search=alice&limit=10&hasResume=true`. The boolean is sent as the string `true` and comes last.
- **CLI-CANDIDATES-03** (feature). `candidates delete nh7abc --yes` sends `DELETE /candidates/nh7abc` with
  `Idempotency-Key: <uuid>`. The server answers 202 with `{"id":"ops_1","object":"operation","kind":"candidates.remove"}`.
- **CLI-CANDIDATES-04** (feature). `candidates resume nh7abc --output <path>` sends `GET /candidates/nh7abc/resume`.
  When the server returns the bytes `01 02 03`, the file at `<path>` contains exactly those 3 bytes. Use a temp-dir
  path.
- **CLI-CANDIDATES-05** (feature). `candidates delete nh7abc` without `--yes`, when not interactive, rejects with a
  `CliError` whose `exitCode` is 2. It sends no request.
- **CLI-CANDIDATES-06** (feature). `candidates delete nh7abc --yes --idempotency-key candidate-delete-attempt-1` sends
  `DELETE /candidates/nh7abc` with `Idempotency-Key: candidate-delete-attempt-1`.
- **CLI-CANDIDATES-07** (feature). `candidates delete nh7abc --yes --wait` runs as follows:
  - It sends `DELETE /candidates/nh7abc`. The server answers 202 with `{"id":"ops_1","object":"operation","kind":"candidates.remove"}`.
  - It then sends `GET /operations/ops_1`. The server answers 200 with
    `{"id":"ops_1","object":"operation","state":"succeeded"}`.
  - stdout receives the single string `JSON.stringify({ id: 'ops_1', object: 'operation', state: 'succeeded' }, null, 2)`.

## companies
- **CLI-COMPANIES-01** (unit). The `companies` subcommands include `upload-logo` and `delete-logo`.
- **CLI-COMPANIES-02** (feature). `companies upload-logo k18company <file.png>` sends exactly one request,
  `POST /companies/k18company/logo`, to a file holding the bytes `89 50 4E 47`.
  - The body is multipart `FormData`, not JSON.
  - The request carries `Authorization: Bearer <key>`.
  - The server answers 201 with `{"id":"k18company","object":"company","logoUrl":"https://logo"}`.
- **CLI-COMPANIES-03** (feature). `companies delete-logo k18company --yes` sends `DELETE /companies/k18company/logo`.
  The server answers 204.
- **CLI-COMPANIES-04** (feature). `companies delete-logo k18company` without `--yes`, when not interactive, rejects with
  a `CliError` whose `exitCode` is 2. It sends no request.
- **CLI-COMPANIES-05** (feature). `companies create --name Acme --markets "fintech, saas"` sends `POST /companies` with the
  body exactly `{"name":"Acme","markets":["fintech","saas"]}`.
- **CLI-COMPANIES-06** (feature). `companies update k18company --markets ''` sends `PATCH /companies/k18company` with the
  body exactly `{"markets":[]}`. An empty string clears the markets.
- **CLI-COMPANIES-07** (feature). `companies search --markets fintech,saas` sends `POST /companies/search` with the body
  exactly `{"filters":{"markets":["fintech","saas"]}}`.
- **CLI-COMPANIES-08** (feature). `companies list --markets fintech --limit 10` sends `POST /companies/search` with the
  body exactly `{"limit":10,"filters":{"markets":["fintech"]}}`. It sends no `GET /companies` request.
- **CLI-COMPANIES-09** (feature). `companies list-plan-assignments k18co --status active` sends
  `GET /companies/k18co/plan-assignments?status=active`.
- **CLI-COMPANIES-10** (feature). `companies assign-plan k18co --plan k22gold --expires-at 2027-01-01T00:00:00Z` sends
  `POST /companies/k18co/plan-assignments`.
  - The body is exactly `{"planId":"k22gold","expiresAt":"2027-01-01T00:00:00Z"}`.
  - The request carries a generated, non-empty `Idempotency-Key` (a UUID).
- **CLI-COMPANIES-11** (feature). `companies revoke-plan k18co k33assign --yes` sends
  `POST /companies/k18co/plan-assignments/k33assign/revoke` with the body `{}` and a generated `Idempotency-Key`.
- **CLI-COMPANIES-12** (feature). `companies list-plan-invoices k18co --limit 10` sends
  `GET /companies/k18co/plan-invoices?limit=10`.
- **CLI-COMPANIES-13** (feature). `companies invoice-plan k18co --plan k22silver --email billing@acme.test --amount-cents 49900 --currency usd --interval month --interval-count 3 --idempotency-key retry-1`
  sends `POST /companies/k18co/plan-invoices` with `Idempotency-Key: retry-1`. The body is exactly
  `{"planId":"k22silver","contactEmail":"billing@acme.test","amountCents":49900,"currency":"usd","billingInterval":"month","billingIntervalCount":3}`.
- **CLI-COMPANIES-14** (feature). `companies cancel-plan-invoice k18co k44inv --yes` sends
  `POST /companies/k18co/plan-invoices/k44inv/cancel` with the body `{}` and a generated `Idempotency-Key`.

## contacts
- **CLI-CONTACTS-01** (feature). `contacts list --status suppressed --subscription marketing --limit 20` sends
  `GET /contacts?status=suppressed&subscription=marketing&limit=20` with no other query keys.
- **CLI-CONTACTS-02** (feature). `contacts get c1` sends `GET /contacts/c1`. When the server returns
  `{"id":"c1","status":"subscribed"}`, stdout contains `"status": "subscribed"`.
- **CLI-CONTACTS-03** (feature). Each command line below sends exactly one request, the one shown, and no other.
  The server answers 200 with `{"data":[]}`. "+key" means the request carries a non-empty `Idempotency-Key`.

  | command | request |
  |---|---|
  | `contacts get c1` | `GET /contacts/c1` |
  | `contacts emails c1` | `GET /contacts/c1/emails` |
  | `contacts activity c1` | `GET /contacts/c1/activity` |
  | `contacts job-alerts c1` | `GET /contacts/c1/job-alerts` |
  | `contacts job-alert c1 a1` | `GET /contacts/c1/job-alerts/a1` |
  | `contacts subscription c1 marketing` | `GET /contacts/c1/subscriptions/marketing` |
  | `contacts delete c1 --yes` | `DELETE /contacts/c1` +key |
  | `contacts unsubscribe c1 --yes` | `POST /contacts/c1/unsubscribe` +key, no body |
  | `contacts resubscribe c1 --yes` | `POST /contacts/c1/resubscribe` +key, no body |
  | `contacts remove-subscription c1 job_matches --yes` | `DELETE /contacts/c1/subscriptions/job_matches` +key |
  | `contacts remove-job-alert c1 a1 --yes` | `DELETE /contacts/c1/job-alerts/a1` +key |
  | `contacts topic c1 weekly` | `GET /contacts/c1/topics/weekly` |
  | `contacts add-topic c1 weekly` | `POST /contacts/c1/topics` +key, body `{"key":"weekly"}` |
  | `contacts remove-topic c1 weekly --yes` | `DELETE /contacts/c1/topics/weekly` +key |
- **CLI-CONTACTS-04** (feature). Without `--yes`, when not interactive, each of the commands below rejects with an error
  whose message contains `--yes`. None of them sends a request.
  - `contacts unsubscribe c1`
  - `contacts remove-subscription c1 marketing`
  - `contacts remove-job-alert c1 a1`
  - `contacts resubscribe c1`
  - `contacts remove-topic c1 weekly`
- **CLI-CONTACTS-05** (feature). `contacts remove-subscription c1 job_matches --yes` sends
  `DELETE /contacts/c1/subscriptions/job_matches` with an `Idempotency-Key`. The server answers 204, and stdout receives
  nothing.
- **CLI-CONTACTS-06** (feature). `contacts resubscribe c1 --yes` receives a 409 with
  `{"error":{"code":"not_resubscribable","message":"No."}}`. The command rejects with a `CliError`. The code is not in
  the exit table, so its `exitCode` is 10. The message starts with `✗ not_resubscribable (409)\n  No.`.

## distribution
- **CLI-DISTRIBUTION-01** (unit). The `distribution` subcommands are:
  - `feeds`: exactly `create, get, list, remove, update`
  - `origin`: exactly `acknowledge, get`
  - `settings`: exactly `get, update`
- **CLI-DISTRIBUTION-02** (feature). `distribution feeds create "Remote jobs" --template jooble --filter '{"remoteOptions":["remote"]}'`
  sends `POST /distribution/feeds` with a non-empty `Idempotency-Key`. The body is exactly
  `{"name":"Remote jobs","template":"jooble","filter":{"remoteOptions":["remote"]}}`.
- **CLI-DISTRIBUTION-03** (feature). `distribution feeds update feed_1 --filter null --clear-contact-email` sends
  `PATCH /distribution/feeds/feed_1` with a non-empty `Idempotency-Key` and the body exactly
  `{"filter":null,"contactEmail":null}`.
- **CLI-DISTRIBUTION-04** (feature). `distribution feeds create X --template monster` writes
  `--template: expected one of indeed, jooble, careerjet, jora, jobrapido, custom` to stderr and calls
  `process.exit(2)`. It sends no request.
- **CLI-DISTRIBUTION-05** (feature). `distribution feeds remove feed_1` without `--yes`, when not interactive, rejects
  with a `CliError` whose `exitCode` is 2. It sends no request.
- **CLI-DISTRIBUTION-06** (feature). `distribution feeds remove feed_1 --yes` sends `DELETE /distribution/feeds/feed_1`
  with a non-empty `Idempotency-Key`. The server answers 204.
- **CLI-DISTRIBUTION-07** (feature). `distribution feeds remove feed_1 --yes` receives a 409 with
  `{"error":{"code":"distribution_feed_prebuilt"}}`. The command rejects with a `CliError` whose `exitCode` is 7.
- **CLI-DISTRIBUTION-08** (feature). `distribution origin acknowledge` sends exactly one request,
  `POST /distribution/feed-origin/acknowledge`, with no body. The server answers 200 with `{"changed":false}`.
- **CLI-DISTRIBUTION-09** (feature). `distribution settings update --cavuno-distribution off` sends
  `PATCH /distribution/settings` with a non-empty `Idempotency-Key` and the body exactly
  `{"cavunoDistributionEnabled":false}`.

## domains
- **CLI-DOMAINS-01** (unit). The `domains` command has exactly the subcommands `add, get, list, remove, verify`.
- **CLI-DOMAINS-02** (feature). `domains add jobs.example.com` sends `POST /domains` with the body exactly
  `{"domain":"jobs.example.com"}`. The server answers 201.
- **CLI-DOMAINS-03** (feature). `domains verify domain_123` sends `POST /domains/domain_123/verify` with no body. The
  server answers 202 with `{"id":"op_123","object":"operation","kind":"domains.verify"}`.
- **CLI-DOMAINS-04** (feature). `domains remove domain_123 --yes` sends `DELETE /domains/domain_123`. The server answers
  204.
- **CLI-DOMAINS-05** (feature). `domains remove domain_123` without `--yes`, when not interactive, rejects with a
  `CliError` whose `exitCode` is 2. It sends no request.
- **CLI-DOMAINS-06** (feature). `domains verify domain_123 --wait` runs as follows:
  - It sends `POST /domains/domain_123/verify`. The server answers 202 with `{"id":"op_123",…}`.
  - It then sends `GET /operations/op_123`. The server answers 200 with
    `{"id":"op_123","object":"operation","state":"succeeded"}`.
  - stdout receives the single string `JSON.stringify({ id: 'op_123', object: 'operation', state: 'succeeded' }, null, 2)`.
- **CLI-DOMAINS-07** (feature). `domains get domain_missing` sends `GET /domains/domain_missing`. The server answers 404
  with `{"error":{"code":"domains_not_found"}}`. The command rejects with a `CliError` whose `exitCode` is 4.
- **CLI-DOMAINS-08** (feature). `domains list --limit abc` writes `--limit: expected an integer, got abc` to stderr and
  calls `process.exit(2)`. It sends no request.
- **CLI-DOMAINS-09** (feature). `domains list --limit 0` and `domains list --limit 51` each write
  `--limit: expected an integer from 1 to 50, got <n>` to stderr and call `process.exit(2)`. Neither sends a request.

## email-domains
- **CLI-EMAILDOMAINS-01** (unit). The `email-domains` command has exactly the subcommands
  `add, get, list, remove, update, verify`.
- **CLI-EMAILDOMAINS-02** (feature). `email-domains add notifications.example.com --sender-name "Acme Jobs" --sender-local-part hello`
  sends `POST /email-domains` with the body exactly
  `{"domain":"notifications.example.com","senderName":"Acme Jobs","senderLocalPart":"hello"}`.
- **CLI-EMAILDOMAINS-03** (feature). `email-domains add notifications.example.com` sends `POST /email-domains` with the
  body exactly `{"domain":"notifications.example.com"}`.
- **CLI-EMAILDOMAINS-04** (feature). `email-domains update ed_123 --sender-name "Acme Careers"` sends
  `PATCH /email-domains/ed_123` with the body exactly `{"senderName":"Acme Careers"}`.
- **CLI-EMAILDOMAINS-05** (feature). `email-domains verify ed_123` sends `POST /email-domains/ed_123/verify` with no body.
- **CLI-EMAILDOMAINS-06** (feature). `email-domains remove ed_123 --yes` sends `DELETE /email-domains/ed_123`. The server
  answers 204.
- **CLI-EMAILDOMAINS-07** (feature). `email-domains remove ed_123` without `--yes`, when not interactive, rejects with a
  `CliError` whose `exitCode` is 2. It sends no request.

## employers
- **CLI-EMPLOYERS-01** (unit). The `employers` command has exactly the subcommands
  `approve-claim, claims, delete, get, list, membership, memberships, reject-claim`.
- **CLI-EMPLOYERS-02** (feature). `employers membership pd7abc` sends `GET /employers/memberships/pd7abc`.
- **CLI-EMPLOYERS-03** (feature). `employers claims --status approved` sends `GET /employers/claims?status=approved`
  with no other query keys.
- **CLI-EMPLOYERS-04** (feature). `employers approve-claim pd7abc` runs without a prompt or `--yes`. It sends
  `POST /employers/claims/pd7abc/approve` with `Idempotency-Key: <uuid>` and no body.
- **CLI-EMPLOYERS-05** (feature). `employers reject-claim pd7abc` sends `POST /employers/claims/pd7abc/reject` with
  `Idempotency-Key: <uuid>` and no body.
- **CLI-EMPLOYERS-06** (feature). `employers delete nh7abc --yes` sends `DELETE /employers/nh7abc` with
  `Idempotency-Key: <uuid>`. The server answers 202 with `{"id":"ops_1","object":"operation","kind":"employers.remove"}`.
- **CLI-EMPLOYERS-07** (feature). `employers delete nh7abc` without `--yes`, when not interactive, rejects with a
  `CliError` whose `exitCode` is 2. It sends no request.
- **CLI-EMPLOYERS-08** (feature). `--idempotency-key idem-test` is sent as `Idempotency-Key: idem-test` by each of:
  - `employers delete nh7abc --yes` (`DELETE /employers/nh7abc`)
  - `employers approve-claim nh7abc` (`POST /employers/claims/nh7abc/approve`)
  - `employers reject-claim nh7abc` (`POST /employers/claims/nh7abc/reject`)

## feedback
- **CLI-FEEDBACK-01** (feature). With `CAVUNO_API_KEY` unset, `CAVUNO_API_URL=http://localhost:3000/api/v1` and root
  version `9.9.9`, run
  `feedback --type missing_capability --goal "List jobs by salary" --message "GET /v1/jobs has no salary filter" --outcome blocked --agent-name agent`.
  - It calls fetch once with the URL `http://localhost:3000/api/v1/feedback` and method POST.
  - The headers have no `Authorization` and include `X-Agent-Feedback-Source: cli`.
  - The JSON body is exactly
    `{"type":"missing_capability","goal":"List jobs by salary","message":"GET /v1/jobs has no salary filter","outcome":"blocked","agent":{"name":"agent"},"metadata":{"cli_version":"9.9.9"}}`.
  - The server answers 202 with `{"id":"fb_abc","status":"accepted","received_at":"2026-10-17T00:00:00.000Z"}`.
  - The first stdout line parses as JSON with `id` equal to `fb_abc`.
- **CLI-FEEDBACK-02** (feature). With a valid `CAVUNO_API_KEY`, run
  `feedback send --type missing_capability --goal "List jobs by salary" --message "GET /v1/jobs has no salary filter" --workaround "Filtered client-side"`.
  The request carries `Authorization: Bearer <that key>`. Its body includes `"workaround":true` and
  `"workaround_description":"Filtered client-side"`.
- **CLI-FEEDBACK-03** (feature). `feedback --type bug` rejects with an error whose message matches
  `/missing --goal, --message/`. The full message is
  `feedback: missing --goal, --message (or pass them in --json)` and the `CliError` exit code is 2. It makes no fetch
  call.
- **CLI-FEEDBACK-04** (feature). When the server answers 400 with
  `{"error":{"code":"invalid_feedback","message":"goal: must not be empty","details":[{"path":"goal","message":"must not be empty"}]}}`,
  the three-flag command rejects with a `CliError` whose `exitCode` is 2. Its message contains
  `- goal: must not be empty` and `Continue with your task.`.
- **CLI-FEEDBACK-05** (feature). Set up a credentials file in a temp config dir (`XDG_CONFIG_HOME` or
  `CAVUNO_CONFIG_DIR`) holding an already-expired session (`expiresAt: 1`, `tokenEndpoint`
  `https://unreachable.invalid/oauth/token`) for `http://localhost:3000/api/v1`, with `CAVUNO_API_KEY` unset.
  Then the full program from `createCliProgram('9.9.9')` runs `feedback --type … --goal … --message …` with no token
  refresh. It makes exactly one fetch call, to `http://localhost:3000/api/v1/feedback`.
- **CLI-FEEDBACK-06** (unit). `fromApiError({ error: { code: 'jobs_not_found', message: 'Job not found' } }, { status: 404, headers: new Headers() })`
  returns an error whose message's last line equals `FEEDBACK_HINT` (src/lib/error.ts).

## imports
- **CLI-IMPORTS-01** (unit). The `imports` command has exactly the subcommands
  `cancel, confirm, create, get, list, quota`.
- **CLI-IMPORTS-02** (feature). `imports list --status completed --from 2026-04-01T00:00:00.000Z --limit 10` sends
  `GET /imports?status=completed&from=2026-04-01T00:00:00.000Z&limit=10`. The raw URL encodes each `:` as `%3A`.
- **CLI-IMPORTS-03** (feature). `imports list --limit 51` writes `--limit: expected an integer from 1 to 50, got 51` to
  stderr and calls `process.exit(2)`. It sends no request.
- **CLI-IMPORTS-04** (feature). `imports get imports_missing` sends `GET /imports/imports_missing`. The server answers 404
  with `{"error":{"code":"imports_not_found"}}`. The command rejects with a `CliError` whose `exitCode` is 4.
- **CLI-IMPORTS-05** (feature). `imports create <dir>/jobs.csv`, where the file holds `title,url\nEngineer,https://x`,
  sends exactly one request, `POST /imports`, with `Idempotency-Key: <uuid>`.
  - The body is multipart `FormData`.
  - Its `file` part is a Blob or File named `jobs.csv` whose text is exactly `title,url\nEngineer,https://x`.
  - Its `sourceFormat` part is `csv`.
  - The server answers 202 with `{"id":"op_imp","object":"operation"}`.
- **CLI-IMPORTS-06** (feature). `imports create <file> --wait` sends `POST /imports`. The server answers 202 with
  `{"id":"op_imp",…}`. The command then sends `GET /operations/op_imp`, and the server answers
  `{"id":"op_imp","object":"operation","state":"succeeded"}`.
- **CLI-IMPORTS-07** (feature). `imports confirm imports_k25 --inline-mapping '{"schemaFingerprint":"fp","sourceFormat":"csv","fieldMappings":[{"sourceColumn":"Title","targetField":"title","confidence":1}]}'`
  sends `POST /imports/imports_k25/confirm` with `Idempotency-Key: <uuid>`. The body is exactly
  `{"inlineMapping":{"schemaFingerprint":"fp","sourceFormat":"csv","fieldMappings":[{"sourceColumn":"Title","targetField":"title","confidence":1}]}}`.
- **CLI-IMPORTS-08** (feature). `imports confirm imports_k25` sends `POST /imports/imports_k25/confirm` with
  `Idempotency-Key: <uuid>` and the JSON body `{}`.
- **CLI-IMPORTS-09** (feature). `imports confirm imports_k25 --inline-mapping '{not json'` writes
  `--inline-mapping: value is not valid JSON` to stderr and calls `process.exit(2)`. It sends no request.
- **CLI-IMPORTS-10** (feature). `imports cancel imports_k25`, without `--yes` and not interactive, runs with no prompt
  and no refusal. It sends `POST /imports/imports_k25/cancel` with `Idempotency-Key: <uuid>` and no body.
- **CLI-IMPORTS-11** (feature). `imports quota` sends `GET /imports/quota`.

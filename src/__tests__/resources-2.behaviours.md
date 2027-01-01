# resources-2: behaviours

What `resources-2.test.ts` checks, one id per behaviour. Each id appears in a comment
beside the assertions that cover it.

## indexing
- **CLI-INDEXING-01** (unit). After `registerIndexingCommand`, the `indexing` group exists and its subcommands, sorted, are exactly `config`, `disable-indexnow`, `enable-indexnow`.
- **CLI-INDEXING-02** (feature). `cavuno indexing config` sends exactly one request, `GET BASE/integrations/indexing`, with no body. With a 200 `{"id":"indexing_config","object":"indexing_config"}` response the command resolves.
- **CLI-INDEXING-03** (feature). `cavuno indexing enable-indexnow` sends `POST BASE/integrations/indexing/toggle-indexnow` with JSON body `{"enabled":true}` and `Idempotency-Key: UUID`.
- **CLI-INDEXING-04** (feature). `cavuno indexing disable-indexnow` sends `POST BASE/integrations/indexing/toggle-indexnow` with JSON body `{"enabled":false}` and `Idempotency-Key: UUID`.
- **CLI-INDEXING-05** (feature). `cavuno indexing enable-indexnow --idempotency-key indexnow-toggle-attempt-1` sends body `{"enabled":true}` with `Idempotency-Key: indexnow-toggle-attempt-1`. `disable-indexnow --idempotency-key indexnow-toggle-attempt-1` sends body `{"enabled":false}` with the same header value.

## invitations
- **CLI-INV-01** (unit). The `invitations` group's subcommands, sorted, are exactly `create`, `list`, `renew`, `revoke`, `update`.
- **CLI-INV-02** (feature). `cavuno invitations list --status pending` sends `GET BASE/invitations?status=pending`, and `status` is the only query parameter. The response is `{"data":[]}`.
- **CLI-INV-03** (feature). `cavuno invitations list --limit 0` is a validation exit 2 with the message `--limit: expected an integer from 1 to 100, got 0`. No request is sent.
- **CLI-INV-04** (feature). `cavuno invitations create --email new@acme.com --role member` sends `POST BASE/invitations` with JSON body `{"email":"new@acme.com","role":"member"}` and a non-empty `Idempotency-Key` (a UUID). The server answers 201 `{"id":"inv_1","token":"tok"}` and the command resolves.
- **CLI-INV-05** (feature). `cavuno invitations update inv_1 --role admin` sends `PATCH BASE/invitations/inv_1` with JSON body `{"role":"admin"}` and an `Idempotency-Key` header.
- **CLI-INV-06** (feature). `cavuno invitations renew inv_1` sends `POST BASE/invitations/inv_1/renew` with no body and an `Idempotency-Key` header.
- **CLI-INV-07** (feature). `cavuno invitations revoke inv_1 --yes`, with no TTY, sends `DELETE BASE/invitations/inv_1` with an `Idempotency-Key` header and no prompt. A 204 response resolves.
- **CLI-INV-08** (feature). `cavuno invitations revoke inv_1`, non-interactive, rejects with the confirmation refusal (exitCode 2). No request is sent.
- **CLI-INV-09** (feature). `cavuno invitations create --email x@acme.com --role member` against a `403 {"error":{"code":"members_seat_limit_exceeded"}}` response rejects with CliError exitCode 7.
- **CLI-INV-10** (feature). `cavuno invitations update inv_missing --role member` against a `404 {"error":{"code":"invitations_not_found"}}` response rejects with CliError exitCode 4.

## job-feeds
- **CLI-JF-01** (unit). The `job-feeds` group's subcommands, sorted, are exactly `create`, `delete`, `get`, `list`, `redetect-mapping`, `runs`, `update`.
- **CLI-JF-02** (feature). `cavuno job-feeds list --limit 10 --cursor c1` sends `GET BASE/job-feeds?limit=10&cursor=c1`, and these are the only query parameters.
- **CLI-JF-03** (feature). `cavuno job-feeds create --url https://ats.example.com/jobs.xml --interval-hours 12 --job-limit none` sends `POST BASE/job-feeds` with exactly the JSON body `{"url":"https://ats.example.com/jobs.xml","intervalHours":12,"jobLimit":null}` (no other keys) and `Idempotency-Key: UUID`. A 201 `{"id":"feed_1","object":"job_feed"}` response resolves.
- **CLI-JF-04** (feature). `cavuno job-feeds create --url https://a.example/x --interval-hours 2` is a validation exit 2 with the message `--interval-hours: expected one of 1, 3, 6, 12, 24, got 2`. No request is sent.
- **CLI-JF-05** (feature). `cavuno job-feeds update feed_1 --enabled false --mapping '{"fieldMappings":[{"sourceColumn":"job.title","targetField":"title","confidence":1}]}'` sends `PATCH BASE/job-feeds/feed_1` with exactly the JSON body `{"enabled":false,"mapping":{"fieldMappings":[{"sourceColumn":"job.title","targetField":"title","confidence":1}]}}` and an `Idempotency-Key` header.
- **CLI-JF-06** (feature). `cavuno job-feeds update feed_1` with no field options is a validation exit 2 with the message `job-feeds update: pass at least one field to change`. No request is sent.
- **CLI-JF-07** (feature). `cavuno job-feeds delete feed_1`, non-interactive, rejects with the confirmation refusal (exitCode 2). No request is sent.
- **CLI-JF-08** (feature). `cavuno job-feeds delete feed_1 --yes` sends `DELETE BASE/job-feeds/feed_1` with an `Idempotency-Key` header. A 204 response resolves.
- **CLI-JF-09** (feature). `cavuno job-feeds get feed_missing` sends `GET BASE/job-feeds/feed_missing`. Against a `404 {"error":{"code":"job_feeds_not_found"}}` response it rejects with CliError exitCode 4.
- **CLI-JF-10** (feature). `cavuno job-feeds redetect-mapping feed_1` sends `POST BASE/job-feeds/feed_1/redetect-mapping` with no body and an `Idempotency-Key` header.
- **CLI-JF-11** (feature). `cavuno job-feeds runs feed_1 --limit 5` sends `GET BASE/job-feeds/feed_1/runs?limit=5`, and `limit` is the only query parameter.

## jobs
- **CLI-JOBS-01** (feature). `cavuno jobs create --title 'Platform Engineer' --skills 'typescript, kubernetes' --categories 'engineering, infrastructure'` sends `POST BASE/jobs`. The JSON body contains `"skills":["typescript","kubernetes"]` and `"categories":["engineering","infrastructure"]`, trimmed and split on commas. The full body is `{"title":"Platform Engineer","skills":[…],"categories":[…]}`.
- **CLI-JOBS-02** (feature). `cavuno jobs create --title 'Faculty Position in AI and Analytics' --application-url recruitment@example.edu --external-id REQ-2027-14 --allow-shared-application-url` sends `POST BASE/jobs`. The JSON body contains `"externalId":"REQ-2027-14"` and `"allowSharedApplicationUrl":true`.
- **CLI-JOBS-03** (feature). `cavuno jobs create --title 'Platform Engineer'` sends `POST BASE/jobs`. The JSON body has no `allowSharedApplicationUrl` key (it is `{"title":"Platform Engineer"}`).
- **CLI-JOBS-04** (feature). `cavuno jobs update job_123 --skills ''` sends `PATCH BASE/jobs/job_123` with exactly the JSON body `{"skills":[]}`. The empty value clears the list.
- **CLI-JOBS-05** (feature). `cavuno jobs list --skills typescript,python --categories engineering` sends `POST BASE/jobs/search` with exactly the JSON body `{"filters":{"skills":["typescript","python"],"categories":["engineering"]}}`, with no `query` key. It sends no `GET BASE/jobs`. The response is `{"data":[]}`.
- **CLI-JOBS-06** (feature). `cavuno jobs list --status pending_approval` sends `GET BASE/jobs?status=pending_approval`, and `status` is the only query parameter. It sends no `POST …/jobs/search`.
- **CLI-JOBS-07** (feature). `cavuno jobs delete k17abc`, non-interactive, rejects with the confirmation refusal (exitCode 2). No request is sent.
- **CLI-JOBS-08** (feature). `cavuno jobs delete k17abc --yes` sends `DELETE BASE/jobs/k17abc`, and a 2xx response resolves.

## members
- **CLI-MEMBERS-01** (unit). The `members` group's subcommands, sorted, are exactly `get`, `list`, `remove`, `suspend`, `transfer-ownership`, `unsuspend`, `update`.
- **CLI-MEMBERS-02** (feature). `cavuno members list --role admin --suspended false` sends `GET BASE/members?role=admin&suspended=false`, and these are the only query parameters. `suspended` is sent as the string `false`.
- **CLI-MEMBERS-03** (feature). `cavuno members list --suspended nope` is a validation exit 2 with the message `--suspended: expected true or false, got nope`. No request is sent.
- **CLI-MEMBERS-04** (feature). `cavuno members get users_1` sends `GET BASE/members/users_1`.
- **CLI-MEMBERS-05** (feature). `cavuno members update users_1 --role admin` sends `PATCH BASE/members/users_1` with JSON body `{"role":"admin"}` and a non-empty `Idempotency-Key`.
- **CLI-MEMBERS-06** (feature). `cavuno members remove users_1 --yes`, with no TTY, sends `DELETE BASE/members/users_1` with a non-empty `Idempotency-Key` and no prompt.
- **CLI-MEMBERS-07** (feature). `cavuno members remove users_1`, non-interactive, rejects with the confirmation refusal (exitCode 2). No request is sent.
- **CLI-MEMBERS-08** (feature). `cavuno members suspend users_1`, non-interactive and without `--yes`, sends `POST BASE/members/users_1/suspend` with an `Idempotency-Key` header and resolves. There is no confirmation.
- **CLI-MEMBERS-09** (feature). `cavuno members unsuspend users_1`, non-interactive and without `--yes`, sends `POST BASE/members/users_1/unsuspend` with an `Idempotency-Key` header and resolves. There is no confirmation.
- **CLI-MEMBERS-10** (feature). `cavuno members transfer-ownership users_2 --yes` sends `POST BASE/members/transfer-ownership` with JSON body `{"newOwnerUserId":"users_2"}` and an `Idempotency-Key` header.
- **CLI-MEMBERS-11** (feature). `cavuno members transfer-ownership users_2`, non-interactive, rejects with the confirmation refusal (exitCode 2). No request is sent.
- **CLI-MEMBERS-12** (feature). `cavuno members get users_missing` against a `404 {"error":{"code":"members_not_found"}}` response rejects with CliError exitCode 4.
- **CLI-MEMBERS-13** (feature). `cavuno members remove users_owner --yes` against a `409 {"error":{"code":"members_cannot_remove_owner"}}` response rejects with CliError exitCode 7.

## paywall
- **CLI-PAYWALL-01** (feature). `cavuno paywall get` sends `GET BASE/paywall`. With a 200 `{"object":"candidate_paywall","offers":[]}` response it resolves.
- **CLI-PAYWALL-02** (feature). `cavuno paywall replace --body '<json>' --idempotency-key idem-paywall` sends `PUT BASE/paywall`, where `<json>` is `{"enabled":false,"previewCount":5,"lockHeading":"Subscribe","lockDescription":"","buttonText":"Unlock","disclaimerText":"","currency":"usd","perMonthLabel":"per month","savingsTemplate":"","offers":[]}`. The JSON body deep-equals that object, and the request carries `Idempotency-Key: idem-paywall`.
- **CLI-PAYWALL-03** (feature). `cavuno paywall subscriptions --status active --kind lifetime --limit 5` sends `GET BASE/paywall/subscriptions?status=active&kind=lifetime&limit=5` with no `cursor` parameter.

## redirects
- **CLI-REDIR-01** (unit). The `redirects` group's subcommands, sorted, are exactly `batch`, `create`, `list`, `remove`, `update`.
- **CLI-REDIR-02** (feature). `cavuno redirects create /old /new` sends `POST BASE/redirects` with JSON body `{"fromPath":"/old","toPath":"/new","statusCode":301}` (301 is the default) and a non-empty `Idempotency-Key`. A 201 `{"id":"redir_123","object":"redirect"}` response resolves.
- **CLI-REDIR-03** (feature). `cavuno redirects list --search /old --limit 10` sends `GET BASE/redirects?search=%2Fold&limit=10`, which decodes to `search=/old` and `limit=10`, and these are the only query parameters.
- **CLI-REDIR-04** (feature). `cavuno redirects remove redir_123 --yes` sends `DELETE BASE/redirects/redir_123` with a non-empty `Idempotency-Key`. A 204 response resolves.
- **CLI-REDIR-05** (feature). `cavuno redirects remove redir_123`, non-interactive, rejects with the confirmation refusal (exitCode 2). No request is sent.
- **CLI-REDIR-06** (feature). `cavuno redirects update missing --to-path /x` sends `PATCH BASE/redirects/missing` with JSON body `{"toPath":"/x"}`. Against a `404 {"error":{"code":"redirects_not_found"}}` response it rejects with CliError exitCode 4.
- **CLI-REDIR-07** (feature). `cavuno redirects list --limit abc` is a validation exit 2 with the message `--limit: expected an integer, got abc`. No request is sent.

## reporting
- **CLI-REP-01** (unit). The `reporting` group's subcommands, sorted, are exactly `connect`, `disable`, `disconnect`, `enable`, `get`, `integrations`.
- **CLI-REP-02** (feature). `cavuno reporting enable adsense` sends `PATCH BASE/integrations/reporting/adsense` with JSON body `{"enabled":true}` and `Idempotency-Key: UUID`.
- **CLI-REP-03** (feature). `cavuno reporting disable adsense` sends `PATCH BASE/integrations/reporting/adsense` with JSON body `{"enabled":false}` and `Idempotency-Key: UUID`.
- **CLI-REP-04** (feature). `cavuno reporting connect adsense` sends `POST BASE/integrations/reporting/adsense/connect` with no body and `Idempotency-Key: UUID`.
- **CLI-REP-05** (feature). `cavuno reporting disconnect adsense --yes` sends `DELETE BASE/integrations/reporting/adsense` with `Idempotency-Key: UUID`.
- **CLI-REP-06** (feature). `cavuno reporting disconnect adsense`, non-interactive, rejects with the confirmation refusal (exitCode 2). No request is sent.
- **CLI-REP-07** (feature). Adding `--idempotency-key reporting-mutation-attempt-1` to each of `connect adsense`, `enable adsense`, `disable adsense` and `disconnect adsense --yes` makes each send `Idempotency-Key: reporting-mutation-attempt-1`. Each still sends its own method, path and body as in CLI-REP-02 to CLI-REP-05.

## sales-led-plans
In this section, `BODY` is `{"name":"Full search","description":"Managed","priceText":"From $499","ctaText":"Talk to us","ctaDestination":"sales@example.com","featuredBullets":["A"],"isPublic":true,"displayOrder":0}`. Plan responses are `{"object":"sales_led_plan","id":"plan_1"}`, and the list response is `{"object":"list","data":[<plan>]}`.
- **CLI-SLP-01** (feature). `cavuno sales-led-plans list` sends `GET BASE/sales-led-plans`.
- **CLI-SLP-02** (feature). `cavuno sales-led-plans get plan_1` sends `GET BASE/sales-led-plans/plan_1`.
- **CLI-SLP-03** (feature). `cavuno sales-led-plans create --body 'BODY' --idempotency-key idem-1` sends `POST BASE/sales-led-plans`. The JSON body deep-equals BODY, and the request carries `Idempotency-Key: idem-1`.
- **CLI-SLP-04** (feature). `cavuno sales-led-plans update plan_1 --body 'BODY' --idempotency-key u` sends a `PATCH BASE/sales-led-plans/plan_1` request. The body is BODY and the key is `u`.
- **CLI-SLP-05** (feature). `cavuno sales-led-plans reorder --body '{"orders":[{"id":"plan_1","displayOrder":0}]}' --idempotency-key r` sends a `POST BASE/sales-led-plans/reorder` request. The body is that JSON and the key is `r`.
- **CLI-SLP-06** (feature). `cavuno sales-led-plans publish plan_1 --idempotency-key p` sends `POST BASE/sales-led-plans/plan_1/publish` with `Idempotency-Key: p`.
- **CLI-SLP-07** (feature). `cavuno sales-led-plans hide plan_1 --idempotency-key h` sends `POST BASE/sales-led-plans/plan_1/hide` with `Idempotency-Key: h`.
- **CLI-SLP-08** (feature). `cavuno sales-led-plans archive plan_1 --idempotency-key a` sends `POST BASE/sales-led-plans/plan_1/archive` with `Idempotency-Key: a`.

## seo
In this section, `RESULT` is `{"object":"seo_serp_brief","cached":false,"creditsUsed":0.3,"topResults":[{"domain":"indeed.com","pageType":"editorial"},{"domain":"indeed.com","pageType":"job_listing"}]}`. A completed job is `{"object":"seo_serp_brief_job","id":"job_1","status":"completed","result":RESULT}`, and a processing job is the same without `result` and with `"status":"processing"`.
- **CLI-SEO-01** (feature). `cavuno seo serp-brief 'venture capital investment memo template' --country US --language-code en --no-domain-authority --idempotency-key idem-brief-1` sends `POST BASE/seo/serp-brief/jobs` with exactly the JSON body `{"keyword":"venture capital investment memo template","country":"US","languageCode":"en","includeDomainAuthority":false}` and `Idempotency-Key: idem-brief-1`. When that POST returns a completed job, the command sends no `GET …/seo/serp-brief/jobs/…` and resolves.
- **CLI-SEO-02** (feature, fake timers). Set up `cavuno seo serp-brief jobs` so that the POST returns a processing job `job_1`, the first `GET BASE/seo/serp-brief/jobs/job_1` returns processing, and the next GET returns completed. Right after the POST (`advanceTimersByTimeAsync(0)`), stderr has one line containing `--resume job_1` (the full line is `SERP brief processing. Resume with: cavuno seo serp-brief --resume job_1`) and stdout has nothing. After running all timers, the command resolves. It wrote to stderr exactly once in total and sent exactly one POST and exactly two GETs, both to `/seo/serp-brief/jobs/job_1`. Stdout got exactly one `console.log` call whose argument is `JSON.stringify(RESULT, null, 2)`, which is the result only and not the job envelope.
- **CLI-SEO-03** (feature). `cavuno seo serp-brief --resume expired` sends `GET BASE/seo/serp-brief/jobs/expired`. Against a `404 {"error":{"code":"seo_serp_brief_job_not_found"}}` response it rejects with CliError exitCode 4.
- **CLI-SEO-04** (feature). `cavuno seo serp-brief --resume job_1`, where the GET returns 200 `{"object":"seo_serp_brief_job","id":"job_1","status":"failed","error":{"code":"dataforseo_upstream_error","message":"Lookup failed"}}`, rejects with CliError exitCode 10. The message contains `dataforseo_upstream_error: Lookup failed`; the full message is `SERP brief job job_1 failed: dataforseo_upstream_error: Lookup failed`. It sends exactly one request, `GET BASE/seo/serp-brief/jobs/job_1`, and no POST.
- **CLI-SEO-05** (feature). The same as CLI-SEO-04 with `"code":"ai_credits_exhausted"` rejects with CliError exitCode 5. The message contains `ai_credits_exhausted: Lookup failed`. It sends one GET and no POST.
- **CLI-SEO-06** (feature). The same as CLI-SEO-04 with `"code":"dataforseo_rate_limited","retryAfterSeconds":45` rejects with CliError exitCode 6. The message contains `retry-after: 45s`; the full message is `SERP brief job job_1 failed: dataforseo_rate_limited: Lookup failed\n  retry-after: 45s`. It sends one GET and no POST.
- **CLI-SEO-07** (feature, fake timers). `cavuno seo serp-brief --resume job_1`, where every GET returns a processing job `job_1`, rejects with CliError exitCode 11 (`Timed out waiting for SERP brief job job_1`) once fake time advances by 360,000 ms. After the rejection there are no pending timers (`vi.getTimerCount() === 0`).
- **CLI-SEO-08** (feature). `cavuno seo keywords --competitor wellfound.com --compare-to-board --limit 30 --idempotency-key idem-gap-1` sends `POST BASE/seo/keywords` with exactly the JSON body `{"competitorDomain":"wellfound.com","compareToBoard":true,"limit":30}` and `Idempotency-Key: idem-gap-1`.
- **CLI-SEO-09** (feature). `cavuno seo keywords --keywords 'rust developer salary, how to hire rust engineers, ' --idempotency-key idem-batch-1` sends `POST BASE/seo/keywords` with exactly the JSON body `{"keywords":["rust developer salary","how to hire rust engineers"]}`, trimmed with empty entries dropped, and `Idempotency-Key: idem-batch-1`.
- **CLI-SEO-10** (feature). `cavuno seo competitors --domain weworkremotely.com --limit 15 --idempotency-key idem-comp-1` sends `POST BASE/seo/competitors` with exactly the JSON body `{"targetDomain":"weworkremotely.com","limit":15}` and `Idempotency-Key: idem-comp-1`.
- **CLI-SEO-11** (feature). `cavuno seo ai-visibility --keyword 'climate tech jobs' --platform google --country GB --no-top-pages --limit 12 --idempotency-key idem-ai-1` sends `POST BASE/seo/ai-visibility` with exactly the JSON body `{"keyword":"climate tech jobs","platform":"google","country":"GB","includeTopPages":false,"limit":12}` and `Idempotency-Key: idem-ai-1`.

## settings
- **CLI-SET-01** (feature). `cavuno settings update --require-cookie-consent true --talent-directory-visibility employers_only` sends exactly one request, `PATCH BASE/settings`, with exactly the JSON body `{"requireCookieConsent":true,"talentDirectoryVisibility":"employers_only"}`.
- **CLI-SET-02** (feature). `cavuno settings update --job-recommendations-enabled false --recommended-talent-enabled true` sends exactly one `PATCH BASE/settings` with exactly the JSON body `{"jobRecommendationsEnabled":false,"recommendedTalentEnabled":true}`.
- **CLI-SET-03** (feature). `cavuno settings update --cookie-banner-title 'We use cookies' --cookie-banner-description 'For analytics' --cookie-banner-reject-label Reject --cookie-banner-accept-label Accept --cookie-banner-manage-label Manage` sends exactly one `PATCH BASE/settings` with exactly the JSON body `{"cookieBannerTitle":"We use cookies","cookieBannerDescription":"For analytics","cookieBannerRejectLabel":"Reject","cookieBannerAcceptLabel":"Accept","cookieBannerManageLabel":"Manage"}`.
- **CLI-SET-04** (feature). `cavuno settings update --ga4-measurement-id G-ABC123XYZ --linkedin-conversion-apply-submit-id 44444444 --meta-pixel-id ''` sends exactly one `PATCH BASE/settings` with exactly the JSON body `{"ga4MeasurementId":"G-ABC123XYZ","linkedinConversionApplySubmitId":"44444444","metaPixelId":""}`. An empty string is forwarded as `""` to clear the ID.
- **CLI-SET-05** (feature). `cavuno settings update-adsense --google-consent-message false` sends exactly one request, `PUT BASE/settings/adsense`, with exactly the JSON body `{"adsenseGoogleConsentMessage":false}`.
- **CLI-SET-06** (feature). `cavuno settings update --talent-directory-enabled false` sends exactly one `PATCH BASE/settings` with exactly the JSON body `{"talentDirectoryEnabled":false}`.
- **CLI-SET-07** (feature). `cavuno settings delete-hero`, non-interactive, rejects with the confirmation refusal (exitCode 2). No request is sent.
- **CLI-SET-08** (feature). `cavuno settings delete-hero --yes` sends exactly one request, `DELETE BASE/settings/hero`. A 204 response resolves.
- **CLI-SET-09** (feature). `cavuno settings delete-password-protection`, non-interactive, rejects with the confirmation refusal (exitCode 2). No request is sent.
- **CLI-SET-10** (feature). `cavuno settings delete-password-protection --yes` sends exactly one request, `DELETE BASE/settings/password-protection`. A 204 response resolves.
- **CLI-SET-11** (feature). `cavuno settings job-form-set-custom-fields --file <path>`, where the file contains `{"customFields":[{"key":"clearance","label":"Clearance","type":"short_text","required":false}]}`, sends exactly one request, `PUT BASE/settings/job-form/custom-fields`. The JSON body deep-equals the file's object.
- **CLI-SET-12** (feature). `cavuno settings job-form-set-custom-fields --file <path>` is a validation exit 2 for each of the file contents `null`, `[]` and `{"customFields":"nope"}`. The message is `job-form-set-custom-fields: body must be { "customFields": [...] }`. The process does not crash with a TypeError, and no request is sent.
- **CLI-SET-13** (feature). `cavuno settings job-form-ai-fill --fields 'visa_sponsorship, clearance'` sends `POST BASE/settings/job-form/custom-fields/ai-fill` with exactly the JSON body `{"fieldKeys":["visa_sponsorship","clearance"]}`. The response is `{"runId":"run_1","status":"queued","fieldKeys":["visa_sponsorship"]}`.
- **CLI-SET-14** (feature). `cavuno settings profile-fields-ai-fill --fields industry` (no `--entity`) sends `POST BASE/settings/profile-fields/company/ai-fill` with exactly the JSON body `{"fieldKeys":["industry"]}`. The entity defaults to `company`.
- **CLI-SET-15** (feature). `cavuno settings job-form-ai-fill --fields a` against a `409 {"error":{"code":"settings_ai_fill_running","message":"A run is already going."}}` response rejects with CliError exitCode 7.
- **CLI-SET-16** (feature). `cavuno settings profile-fields-ai-fill --entity candidate --fields a` is a validation exit 2 with the message `profile-fields-ai-fill: --entity must be company (only company fields have AI fill).`. No request is sent.
- **CLI-SET-17** (feature). `cavuno settings job-form-ai-fill --fields ,` is a validation exit 2 with the message `job-form-ai-fill: --fields needs at least one field key.`. No request is sent.
- **CLI-SET-18** (feature). `cavuno settings profile-fields-list --entity candidate` sends `GET BASE/settings/profile-fields/candidate`.
- **CLI-SET-19** (feature). `cavuno settings profile-fields-set --entity company --file <path>`, where the file is the bare array `[{"key":"industry","label":"Industry","type":"short_text"}]` (the shape `profile-fields-list` prints), sends `PUT BASE/settings/profile-fields/company` with exactly the JSON body `{"definitions":[{"key":"industry","label":"Industry","type":"short_text"}]}`.
- **CLI-SET-20** (feature). `cavuno settings profile-fields-set --entity company --file <path>`, where the file is `{"definitions":[{"key":"industry","label":"Industry","type":"short_text","aiFill":true}]}`, sends `PUT BASE/settings/profile-fields/company` with a JSON body that deep-equals the file's object.

## subscribers
- **CLI-SUBS-01** (unit). The `subscribers` group's subcommands, sorted, are exactly `alerts`, `count`, `export`, `get`, `import`, `list`, `resubscribe`, `unsubscribe`.
- **CLI-SUBS-02** (feature). `cavuno subscribers list --status confirmed --search alice --limit 10` sends `GET BASE/subscribers` with exactly the query parameters `status=confirmed`, `search=alice` and `limit=10`.
- **CLI-SUBS-03** (feature). `cavuno subscribers count` sends exactly one request, `GET BASE/subscribers/count`. The response is `{"object":"subscriber_count","confirmed":42}`.
- **CLI-SUBS-04** (feature). `cavuno subscribers alerts sub_123` sends `GET BASE/subscribers/sub_123/alerts`.
- **CLI-SUBS-05** (feature). `cavuno subscribers unsubscribe sub_123` sends `POST BASE/subscribers/sub_123/unsubscribe` with a non-empty `Idempotency-Key`.
- **CLI-SUBS-06** (feature). `cavuno subscribers resubscribe sub_123` sends `POST BASE/subscribers/sub_123/resubscribe` with a non-empty `Idempotency-Key`.
- **CLI-SUBS-07** (feature). `cavuno subscribers export` sends `GET BASE/subscribers/export?format=csv`, because the format defaults to csv. It answers 202 `{"id":"op_1","object":"operation","state":"pending"}`, and the command resolves without requesting `BASE/operations/…`.
- **CLI-SUBS-08** (feature). `cavuno subscribers export --export-format json` sends `GET BASE/subscribers/export?format=json`. It answers 200 `{"object":"list","data":[{"id":"sub_1"}]}`, and the command resolves without requesting `BASE/operations/…`.
- **CLI-SUBS-09** (feature). `cavuno subscribers export --export-format csv --wait` sends `GET BASE/subscribers/export?format=csv`, which answers 202 `{"id":"op_export","object":"operation","state":"pending"}`. It then sends `GET BASE/operations/op_export`, which answers 200 `{"id":"op_export","object":"operation","state":"succeeded","result":{"downloadUrl":"https://files/export.csv","rowCount":5}}`, and the command resolves. No sleep happens before the first poll.
- **CLI-SUBS-10** (feature). `cavuno subscribers export --export-format xml` is a validation exit 2 with the message `--export-format: expected "csv" or "json", got xml`. No request is sent.
- **CLI-SUBS-11** (feature). `cavuno subscribers export --export-format json` against a `413 {"error":{"code":"subscribers_export_too_large"}}` response rejects with CliError exitCode 2.
- **CLI-SUBS-12** (feature). `cavuno subscribers import <dir>/subscribers.csv --wait`, where the file content is `email\nalice@example.com\n`, sends exactly one `POST BASE/subscribers/import` with a multipart/form-data body. The body's `file` part is a file named `subscribers.csv` (type `text/csv`, with the file's contents) and its `sendConfirmation` field is `"true"`. The request carries `Authorization: Bearer <key>` and a non-empty `Idempotency-Key`. On a 202 `{"id":"op_import","object":"operation","state":"pending"}` response, the command then sends `GET BASE/operations/op_import`. When that answers 200 with `state` `succeeded` and `"result":{"totalRows":1,"created":1}`, the command resolves.
- **CLI-SUBS-13** (feature). `cavuno subscribers import <file> --no-send-confirmation` sends the multipart `POST BASE/subscribers/import` with `sendConfirmation` set to `"false"`.
- **CLI-SUBS-14** (feature). `cavuno subscribers get sub_missing` against a `404 {"error":{"code":"subscribers_not_found"}}` response rejects with CliError exitCode 4.
- **CLI-SUBS-15** (feature). `cavuno subscribers unsubscribe sub_123` against a `409 {"error":{"code":"subscribers_already_unsubscribed"}}` response rejects with CliError exitCode 7.
- **CLI-SUBS-16** (feature). `cavuno subscribers list --limit abc` is a validation exit 2 with the message `--limit: expected an integer, got abc`. No request is sent.

## taxonomies
- **CLI-TAX-01** (feature). `cavuno taxonomies remote-permits` sends `GET BASE/taxonomies/remote-permits`.
- **CLI-TAX-02** (feature). `cavuno taxonomies remote-timezones` sends `GET BASE/taxonomies/remote-timezones`.
- **CLI-TAX-03** (feature). `cavuno taxonomies skills list --limit 10` sends `GET BASE/taxonomies/skills` with the query parameter `limit=10`.
- **CLI-TAX-04** (feature). `cavuno taxonomies skills create --name TypeScript --slug typescript` sends `POST BASE/taxonomies/skills` with a JSON body that contains `"name":"TypeScript"` and `"slug":"typescript"`. The full body is exactly that.
- **CLI-TAX-05** (feature). `cavuno taxonomies skills add-alias sk_1 --alias ts,typescript-lang` sends `POST BASE/taxonomies/skills/sk_1/aliases` with exactly the JSON body `{"aliases":["ts","typescript-lang"]}`.
- **CLI-TAX-06** (feature). `cavuno taxonomies categories tree` sends `GET BASE/taxonomies/categories/tree`.
- **CLI-TAX-07** (feature). `cavuno taxonomies markets create --name SaaS --slug saas` sends `POST BASE/taxonomies/markets` with a JSON body that contains `"name":"SaaS"` and `"slug":"saas"`.

## transactions
- **CLI-TX-01** (unit). The root has a `transactions` group, and its subcommands, sorted, are exactly `get`, `list`.
- **CLI-TX-02** (feature). `cavuno transactions list --status paid --kind invoice --search Acme` sends `GET BASE/transactions` with exactly the query parameters `status=paid`, `kind=invoice` and `search=Acme`. The response is `{"object":"list","url":"/v1/transactions","hasMore":false,"nextCursor":null,"sortedBy":"date","data":[]}`.
- **CLI-TX-03** (feature). `cavuno transactions list --order-id jo_123` sends `GET BASE/transactions?orderId=jo_123`, and `orderId` is the only query parameter.
- **CLI-TX-04** (feature). `cavuno transactions list --subscription-id es_456` sends `GET BASE/transactions?subscriptionId=es_456`, and `subscriptionId` is the only query parameter.
- **CLI-TX-05** (feature). `cavuno transactions get tx_abc` sends `GET BASE/transactions/tx_abc`. The response is `{"id":"tx_1","object":"transaction","amountCents":100}`.

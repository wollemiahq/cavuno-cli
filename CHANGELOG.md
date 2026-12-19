# Changelog

This changelog records changes that affect installation, commands, API
compatibility, or automation behavior.

## 1.35.1 — 2026-12-19

- Reduced overhead in webhook signature verification by deferring timestamp
  checks until after header parsing; commands, installation, and automation
  behavior are unchanged.

## 1.35.0 — 2026-12-15

- `cavuno seo serp-brief` now waits for a background job. If you stop waiting,
  use `cavuno seo serp-brief --resume <id>` to retrieve the same brief.
- Briefs distinguish articles from job listings, forum discussions and other
  pages, even when they share a domain.

## 1.34.3 — 2026-12-12

- Use `cavuno seo serp-brief` to research a search term, `cavuno seo keywords`
  to find keyword opportunities, `cavuno seo competitors` to compare domains,
  and `cavuno seo ai-visibility` to check visibility in AI search results.

## 1.34.2 — 2026-12-08

- No user-facing changes. Internal release tooling only (public repository
  lockfiles regenerated for @types/node 26.6.11); commands, installation, and
  automation behavior are unchanged.

## 1.34.1 — 2026-12-07

- No user-facing changes. Internal release tooling only (public repository
  lockfiles regenerated for tsx 4.23.15); commands, installation, and
  automation behavior are unchanged.

## 1.34.0 — 2026-12-02

- **`cavuno automations`** manages the emails that go out when something
  happens on a board, both the defaults and your own: `list`, `get` (by ID or
  a default key such as `new_application`), `create` a draft from a trigger
  and an optional step graph file, `update` from a JSON file, `email` to write
  a Send email step's subject, preview text and body, `duplicate`, and `test`
  to run the latest edits once for the most recent record or a sample without
  sending anything. `publish` turns an automation on or resumes it with the
  latest edits, `pause` holds everyone at their step, `stop` turns it off,
  and `delete` removes a draft or turned-off automation; `publish`, `stop`
  and `delete` ask for confirmation unless you pass `--yes`. `enrolments`
  lists the people going, or who went, through one, filtered by `--status`.
  Edits to a live automation wait in a draft until you publish.
- `cavuno email-domains` now defaults the sender mailbox to `hello` instead
  of `info` when `--sender-local-part` is not given.
- Every API request gives up after 30 seconds instead of waiting
  indefinitely.
- `--wait` on long-running operations retries a status poll that times out
  or returns 408, 429 or 5xx, up to three times in a row with backoff that
  honours `Retry-After`, instead of failing the command.

## 1.33.0 — 2026-11-25

- `cavuno media upload` takes two more purposes: `help_image`, an image for
  the body of a help article (up to 10 MB), and `help_icon`, an image for a
  help category's icon (up to 2 MB). Both need the `help.manage` permission.

## 1.32.1 — 2026-11-24

- The command manifest (`manifest.json`) now lists `cavuno todos
  edit-comment` and `cavuno todos delete-comment`, which 1.32.0 added, so
  agents that read it can find them.

## 1.32.0 — 2026-11-24

- **`cavuno campaigns`** drafts one-off emails to a board's contacts:
  `list`, `get`, `create` and `update` (name, subject, inbox preview, body
  from a file, template, audience and token fallbacks), `duplicate`,
  `delete` for a draft, `test` to send it to your own inbox, and `verify`
  to run the pre-send checks (links, tokens, audience and deliverability).
  `schedule` sends now or at `--at`, `unschedule` takes a scheduled
  campaign back to draft, `stop` ends a send, and `report` shows sent,
  delivered, bounced, spam and unsubscribe counts. Sending opens board by
  board; until it is open for yours, `schedule` answers
  `campaign_sending_off`.
- **`cavuno todos`** adds `edit-comment` to change the words of a comment you
  wrote on a to-do, and `delete-comment` to delete one. A deleted comment's
  words can't be restored; its replies keep their thread.

## 1.31.0 — 2026-11-24

- **`cavuno todos`** manages a board's own to-dos:
  `get`, `add` (with a Markdown description), `update` to change the title,
  description, status (`open`, `in_progress`, `needs_review`, `done` or
  `canceled`) or assignee (`me`, `companion`, `none` or a member's user ID),
  `complete`, `reorder`, `remove`, `comments` to read a to-do's activity and
  `comment` to comment or reply in a thread. Setup and starter to-dos stay
  read-only and tick themselves.

## 1.30.0 — 2026-11-23

- **`cavuno system-emails`** manages the wording of a board's system emails
  (sign-in links, receipts and the like): `list`, `get <type>`,
  `publish <type>` with a subject, body and inbox preview, `set-layout` to
  choose the template an email is sent with, `test` to send the email in
  effect to your own inbox, and `reset` to go back to the default wording.

## 1.29.1 — 2026-11-18

- No command, API or behavior changes. This release only corrects the
  published changelog.

## 1.29.0 — 2026-11-18

- No command changes. The bundled Operator API types add the inbox's saved
  replies (list, get, create, update and delete) and the deliverability read,
  and inbox replies and notes take `bodyFormat`: `text` (the default) or
  `markdown`, which formats bold, italics, lists, quotes and links.

## 1.28.0 — 2026-11-17

- **`cavuno contacts delete`** erases a contact for a deletion request:
  their record, subscriptions, and sign-up and consent evidence. Their
  purchases stay for tax and refunds but no longer make them a contact; a
  new purchase does. Someone with a candidate or employer account is deleted
  with `cavuno candidates delete` or `cavuno employers delete` instead.

## 1.27.0 — 2026-11-17

- **`cavuno contacts list --status not_subscribed`** lists buyers with no
  subscription. Every paid digital product buyer is now a contact; one with
  no subscription has this status and gets no job alert, job match or
  marketing email.

## 1.26.0 — 2026-11-17

- **`cavuno contacts list --buyer true`** lists people who paid for a
  digital product. Leaving a tip no longer makes someone a buyer.

## 1.25.0 — 2026-11-16

- **`cavuno email-layouts`** designs the email templates your board's emails
  use. `list`, `get`, `versions` and `version` read them; `create`,
  `duplicate`, `rename` and `remove` manage them (`system` names the System
  template). `draft --dir` replaces a template's draft with the files in a
  directory and compiles it, `publish` checks the draft against every email
  that can use it and makes it live, `restore` copies a published version
  back into the draft, and `test --email-type` sends you one email rendered
  with the draft. `draft` and `restore` take `--base-revision`, the draft
  revision you read.
- **`cavuno contacts topic`**, **`add-topic`** and **`remove-topic`** read,
  add and remove one of a contact's marketing topics. `add-topic` works only
  for a contact whose marketing consent is granted and confirmed, and is
  refused with 409 for a topic they removed themselves; `remove-topic` needs
  `--yes`.
- **`cavuno contacts list`** gains `--buyer true|false`, and `--source`
  accepts `checkout`.
- `email_domains_sending_domain_required` exits with code 7.

## 1.24.0 — 2026-11-12

- **`cavuno contacts`** works with everyone the board can email, one row per
  person. `list` filters by `--status`, `--subscription`, `--role`,
  `--source` and `--search`; `get`, `emails`, `activity`, `job-alerts`,
  `job-alert` and `subscription` read one contact.
- **`unsubscribe`**, **`resubscribe`**, **`remove-subscription`** and
  **`remove-job-alert`** change a contact's email and need `--yes`.
  `resubscribe` undoes an unsubscribe your team made at once; otherwise it
  emails the person a confirmation link, or is refused with 409 when they
  turned the email off themselves.

## 1.23.1 — 2026-11-11

- Table output strips terminal control characters and escape sequences from
  cell values and column headers, so data returned by the API cannot change
  how your terminal displays it.

## 1.23.0 — 2026-11-05

- **`cavuno todos list`** reads the board's to-dos in Home's order, with each
  one's status and dashboard link. While the board is being set up these are
  its setup steps.
- A reserved or malformed redirect path now fails with
  `redirects_invalid_path` (exit code 2) instead of
  `redirects_invalid_status_code`.

## 1.22.0 — 2026-11-04

- **`cavuno auth login`** signs the CLI in with your browser: you approve
  access and choose the board, and the CLI saves a session that renews itself.
  `--no-browser` prints the sign-in URL instead of opening it. Sessions are
  stored in `~/.config/cavuno/credentials.json`, one per API URL.
- **`cavuno auth status`** shows the board the CLI is signed in to and how it
  authenticates; **`cavuno auth logout`** revokes the session and deletes it.
- `CAVUNO_API_KEY` still takes precedence over a saved session when set.

## 1.21.0 — 2026-11-04

- **`cavuno settings profile-fields-list`** and **`profile-fields-set`** read
  and replace company or candidate profile field definitions, including their
  AI fill settings. `profile-fields-set` accepts the array `profile-fields-list`
  prints, or `{ "definitions": [...] }`.
- **`cavuno settings job-form-ai-fill --fields <keys>`** and
  **`profile-fields-ai-fill --fields <keys>`** fill empty job or company custom
  fields with AI. A fill already running exits with code 7.

## 1.20.0 — 2026-11-03

- Company group errors (`company_group_depth`, `company_group_account`) exit
  with code 2, like other invalid input.

## 1.19.1 — 2026-10-28

- **`cavuno builder submit`** waits for a long submission to finish, for up
  to 10 minutes, and reports its outcome instead of failing on a gateway
  timeout.

## 1.19.0 — 2026-10-27

- **`cavuno backfill settings`** shows and updates the board-wide Backfill
  settings: `--job-limit`, `--max-job-age-days`, `--[no-]exclude-worldwide-remote`
  and `--[no-]sponsored-jobs`. `cavuno backfill blocked-jobs unblock-all --yes`
  lets Backfill import removed jobs again.
- **`cavuno distribution`** manages XML job feeds for aggregators and the
  Cavuno distribution opt-in: `feeds list|get|create|update|remove`,
  `origin get|acknowledge` and `settings get|update`.

## 1.18.0 — 2026-10-20

- **`cavuno job-feeds`** connects and manages recurring XML job feeds:
  `list`, `get`, `create`, `update`, `delete`, `redetect-mapping` and `runs`.
- **`cavuno companies`** assigns and invoices company plans:
  `list-plan-assignments`, `assign-plan`, `revoke-plan`, `list-plan-invoices`,
  `invoice-plan` and `cancel-plan-invoice`.
- **`cavuno settings update`** sets the board's analytics tracking IDs:
  `--ga4-measurement-id`, `--gtm-container-id`, `--meta-pixel-id`,
  `--linkedin-partner-id` and the LinkedIn conversion ID flags. Pass `""` to
  clear one.
- When a request is refused because of the board's plan, the error adds an
  `upgrade:` line naming the plan that unlocks it and the billing endpoint to
  start the upgrade.

## 1.17.0 — 2026-10-19

- **`cavuno email-domains`** manages the domain a board sends email from:
  `list`, `get`, `add`, `update` (sender name or mailbox), `verify` (check the
  DNS records now) and `remove`.
- **`cavuno billing connect-link`** creates a single-use payments onboarding
  URL for a person to open. It expires within minutes.

## 1.16.0 — 2026-10-17

- **`cavuno feedback send`** reports anything in Cavuno's API, CLI, MCP server
  or SDK that got in an agent's way, as an Agent Feedback Protocol v0.1
  report. It works without `CAVUNO_API_KEY`; a valid key attributes the report
  to your board. Pass the fields as flags, or the whole report with `--json`.
- API errors end with a one-line hint pointing agents to `cavuno feedback`.

## 1.15.1 — 2026-10-15

- `companies delete --block` now reaches the API, so the company stays on the
  blocklist as documented in 1.15.0.

## 1.15.0 — 2026-10-14

- **`companies delete --block`** deletes a company and keeps it on the
  blocklist, so sourcing, imports and the API cannot add it back until it is
  unblocked. Without `--block` it is a plain delete, after which sourcing may
  add the company again. A company that shares its website domain with another
  company on the board is always a plain delete.

## 1.14.1 — 2026-10-08

- **`builder status --wait` rides out deploys.** A `502`, `503` or `504`
  while Cavuno deploys no longer stops the wait; it keeps polling until the
  checks finish or `--timeout-ms` runs out.
- `--draft` accepts the chat ID from a Builder URL as well as a draft ID.

## 1.14.0 — 2026-10-07

- **`builder checkout` needs no board ID.** An API key belongs to one board,
  so `npx cavuno@latest builder checkout` checks out that board. Passing a
  board ID still works; a wrong one now returns `404 board_not_found` instead
  of a `503`.
- **`builder submit` sends what Git sees**: tracked files plus new ones,
  minus anything in `.gitignore`. Local dev server state and build output stay
  on your machine. Secrets in `.env*` and `.dev.vars*` are never sent.
- **`builder status --wait`** waits until the checks finish. It exits `0` when
  the version is ready to publish, `7` with the reason when a check fails or
  flags it, and `11` on timeout (`--timeout-ms`, `--interval-ms`).
- **Clear refusals.** Builder errors name the cause: a missing Builder
  permission, a board not yet in early access, Builder turned off, or a plan
  that does not include it. Exit codes follow the table in the README.
- Source files over 3 MiB check out, pull and submit correctly.
- `builder status` shows the board's daily agent build and screenshot limits.
  Agent screenshots no longer use Builder credits.
- `cavuno builder --help` links to the guide:
  https://cavuno.com/docs/ai-website-builder/coding-agents

## 1.13.0 — 2026-10-06

- **Builder commands use your API key.** `builder checkout`, `submit`, `pull`,
  `status` and `publish` now authenticate with `CAVUNO_API_KEY`, like every
  other command. Give the key a Builder permission: `builder.read` to check
  out, `builder.manage` to submit, `builder.publish` to publish. Separate
  Builder keys (`CAVUNO_BUILDER_KEY`) are retired; the CLI says so if only that
  variable is set.

## 1.12.0 — 2026-10-06

- **`jobs create --external-id <id>`** sets your own ID for the job (an ATS
  requisition ID or the source job URL). Set it so reposts of the same job are
  detected.
- **`jobs create --allow-shared-application-url`** creates the job even when
  another job already uses the same application URL or email, for roles that
  share one ATS page or inbox. A job with the same `--external-id`, or an
  identical job, is still rejected.

## 1.11.1 — 2026-10-06

- Package metadata now lists `settings update-adsense --google-consent-message`,
  which shipped in 1.11.0. Command behavior is unchanged.

## 1.11.0 — 2026-10-06

- **`builder checkout`, `builder submit` and `builder pull`** let a local
  coding agent check out an authorized website builder draft, submit source
  changes back, and pull the latest draft. The feature is in early access and
  is only enabled for selected accounts; for other accounts the API rejects
  these requests.
- **`settings update-adsense --google-consent-message <true|false>`** turns
  Google's consent message for visitors in the EEA, UK and Switzerland on or
  off on boards with AdSense. It is on by default.

## 1.10.0 — 2026-10-05

- **Jobs awaiting approval.** `jobs list --status pending_approval` and
  `companies list-jobs --status pending_approval` show jobs waiting for an
  operator. `jobs publish` on one approves it, and `jobs delete` rejects it.

## 1.9.1 — 2026-09-25

- Refresh package metadata and public release notes. Command behavior is unchanged.

## 1.9.0 — 2026-09-23

- **`companies block --remove`** also takes the company's profile and jobs
  off the board, while keeping it on the blocklist so automated sourcing
  cannot bring it back. Without `--remove`, blocking behaves as before: live
  jobs are archived and the profile stays.
- **Deleting a blocked company no longer unblocks it.** `companies delete` on
  a blocked company keeps the block and removes the company from the board.

## 1.8.0 — 2026-08-27

- **`settings update`** accepts `--job-recommendations-enabled` and
  `--recommended-talent-enabled` to toggle candidate job recommendations and
  employer recommended talent.
- **Webhooks**: `candidate.profile.updated` is a recognized event with a
  closed `changed_fields` vocabulary (`profile.headline`, `profile.bio`,
  `profile.location`, `profile.country_code`, `skills`, `languages`,
  `experience`, `education`).
- **Generated API types** cover operator candidate create, update, and
  reconcile routes plus the membership sync results. Candidate skills are
  capped at 200 entries.

## 1.7.0 — 2026-08-23

- **Apply country gating**: board settings now expose
  `countryGatingMode` through `settings get`, and `settings update` accepts
  `--country-gating-mode sponsored_only|all_jobs`. Sponsored-only is the safe
  default when sponsored jobs are enabled; all-jobs also covers ordinary
  external and native Apply flows in compatible starters.

## 1.6.1 — 2026-08-22

- **Company blocklist commands**: `confirmOrAbort` now receives a single
  options object, matching the current prompts helper. Block and unblock
  confirmation prompts work again.

## 1.6.0 — 2026-08-21

- **Company blocklist**: block a company from automated sourcing take-downs so
  imports, backfill, and aggregation cannot reintroduce its jobs; unblock to
  reverse.
- **Analytics**: apply-clicks and job-visitors support grouping by first-touch
  channel, and apply-click rows include `jobSlug`.

## 1.5.1 — 2026-08-07

- **Blog authors**: `location` and `facebookUrl` fields are available on blog
  author create/update/read (same contract as the Board API / dashboard).
  Deleting an author or tag schedules stripping of its ID from posts on the
  board (paginated drain) instead of leaving stale references.

## 1.5.0 — 2026-08-06

- **Integrations surface**: official n8n node, Zapier app, and Make app
  packaging for Cavuno automations (CLI packaging / discovery metadata only
  — commands and API behavior are unchanged).

## 1.4.0 — 2026-08-06

- **Outbound webhooks**: new `webhooks` command group for managing
  webhook subscriptions.
- **Marketing consent**: marketing-permission surfaces rewired
  to user-sourced consent — consent lives on the board user and flows
  through the same /v1 contract the SDK uses.

## 1.3.2 — 2026-08-04

- No user-facing changes. Internal release tooling only (public repository
  lockfiles regenerated for the tsgo provider); commands, installation, and
  automation behavior are unchanged.

## 1.3.1 — 2026-08-03

- No user-facing changes. Internal build tooling only (TypeScript program
  layout and compiler migration); commands, installation, and automation
  behavior are unchanged.

## 1.3.0 — 2026-08-03

- Added read-only Search Console commands for agent-driven reporting and
  diagnostics.

## 1.2.0 — 2026-08-01

- Repaired the audited public-repository export metadata and synchronized the
  generated CLI manifest used by standalone releases.

## 1.1.0 — 2026-07-30

- Renamed the blog image flags to match the media workflow: `--cover-storage-id`
  is now `--cover-media-id` and `--og-image-storage-id` is now
  `--og-image-media-id`. Pass the id returned by
  `cavuno media upload --purpose blog_image`. The previous flags stored an
  identifier the API could not resolve, so scripts using them were not working
  as intended and must be updated.
- Added the `company_not_backfillable` error code (exit code 4), returned when a
  company is registered for backfill but is not backfillable.

## 1.0.4 — 2026-07-24

- Aligned npm, GitHub, README, and command help copy around managing a Cavuno
  job board from the command line.
- Made the private Cavuno source the canonical input to audited public
  repository synchronization and trusted npm publishing.

## 1.0.3 — 2026-07-24

- Added verifiable npm provenance generated from the public Cavuno CLI source
  repository.
- Moved publishing to short-lived GitHub Actions credentials and made
  dependency installation reproducible with a committed lockfile.

## 1.0.2 — 2026-07-24

- Changed the public contact address to `hi@cavuno.com`.
- Simplified repository documentation for external contributors.

## 1.0.1 — 2026-07-24

- Pointed npm and support links to the standalone Cavuno CLI repository.
- Added the public license, trademark notice, security policy, contributing
  guide, and this consumer-facing changelog to the npm package.
- Improved package discovery metadata and linked directly to the
  [Cavuno CLI documentation](https://cavuno.com/docs/cli).

## 1.0.0 — 2026-07-23

- Established the stable public CLI for managing a Cavuno job board.
- Added Backfill rules, company source management, and progress commands.
- Added usage, billing, analytics, paywall, plans, settings, membership,
  invitation, subscriber, reporting, import, and transaction commands.
- Added consistent confirmation prompts and optional polling for asynchronous
  operations.
- Removed provider-specific and service-maintenance commands that are not part
  of the public product API.

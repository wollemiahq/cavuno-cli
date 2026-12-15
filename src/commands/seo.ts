import { Command } from 'commander';

import {
  createSeoClient,
  type SeoAiVisibilityBody,
  type SeoCompetitorsBody,
  type SeoKeywordsBody,
  type SerpBriefBody,
} from '../api/seo.js';
import { annotate } from '../lib/annotate.js';
import { CliError, resolveAuth } from '../lib/auth.js';
import { fromApiError } from '../lib/error.js';
import {
  resolveIdempotency,
  type IdempotencyOptions,
  withIdempotencyOption,
} from '../lib/idempotency.js';
import { print, type OutputFormat } from '../lib/output.js';

interface GlobalOpts {
  apiUrl?: string;
  format?: OutputFormat;
}

function getClient(parent: Command) {
  const opts = parent.optsWithGlobals<GlobalOpts>();
  const auth = resolveAuth({ apiUrl: opts.apiUrl });
  return createSeoClient({ apiKey: auth.apiKey, baseUrl: auth.baseUrl });
}

function getFormat(parent: Command): OutputFormat {
  return parent.optsWithGlobals<GlobalOpts>().format ?? 'json';
}

function parseIntegerFlag(value: string): number {
  const n = Number(value);
  if (!Number.isInteger(n)) {
    throw new Error(`Expected an integer, got "${value}"`);
  }
  return n;
}

function splitCsv(value: string): string[] {
  return value
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

async function waitForSerpBrief(
  client: ReturnType<typeof createSeoClient>,
  request: SerpBriefBody | string,
  opts: IdempotencyOptions,
) {
  let reply =
    typeof request === 'string'
      ? await client.getSerpBriefJob(request)
      : await client.createSerpBriefJob(request, resolveIdempotency(opts));
  const deadline = Date.now() + 6 * 60_000;
  let announced = false;
  for (;;) {
    if (reply.error) throw fromApiError(reply.error, reply.response);
    const job = reply.data;
    if (job?.status === 'completed' && job.result) return job.result;
    if (job?.status === 'failed' && job.error) {
      const { code, message, retryAfterSeconds } = job.error;
      const retry = retryAfterSeconds
        ? `\n  retry-after: ${retryAfterSeconds}s`
        : '';
      const exit =
        code === 'ai_credits_exhausted'
          ? 5
          : code === 'dataforseo_rate_limited'
            ? 6
            : code === 'invalid_input'
              ? 2
              : 10;
      throw new CliError(
        `SERP brief job ${job.id} failed: ${code}: ${message}${retry}`,
        exit,
      );
    }
    if (job?.status !== 'processing' || !job.id) {
      throw new CliError('Invalid SERP brief job response', 10);
    }
    if (!announced) {
      console.error(
        `SERP brief processing. Resume with: cavuno seo serp-brief --resume ${job.id}`,
      );
      announced = true;
    }
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    if (Date.now() >= deadline) {
      throw new CliError(`Timed out waiting for SERP brief job ${job.id}`, 11);
    }
    reply = await client.getSerpBriefJob(job.id);
  }
}

export function registerSeoCommand(root: Command): void {
  const seo = root
    .command('seo')
    .description(
      'Live SEO and AI search (AEO) research: SERP briefs, keyword discovery/gaps, organic competitors, and AI visibility.',
    );

  annotate(
    withIdempotencyOption(
      seo
        .command('serp-brief')
        .description(
          'Run a live Google top-10 SERP brief with parsed competitor outlines, consensus topics, People Also Ask, AI Overview citations, and a winnability verdict.',
        )
        .argument('[keyword]', 'Target search query to analyze')
        .option('--resume <id>', 'Wait for an existing SERP brief job by ID')
        .option(
          '--country <code>',
          'Country code (e.g. US, GB, AU; default US)',
        )
        .option(
          '--location-code <n>',
          'Numeric location code (overrides --country)',
          parseIntegerFlag,
        )
        .option(
          '--language-code <code>',
          'Two-letter language code (default en)',
        )
        .option(
          '--no-domain-authority',
          'Skip domain authority scoring for the top-10 results and board domain',
        ),
    ).action(async function (this: Command, keyword?: string) {
      const opts = this.opts<
        {
          resume?: string;
          country?: string;
          locationCode?: number;
          languageCode?: string;
          domainAuthority?: boolean;
        } & IdempotencyOptions
      >();
      if (opts.resume !== undefined) {
        if (!opts.resume.trim() || keyword !== undefined) {
          throw new CliError('Use --resume <id> without a keyword', 2);
        }
        print(
          await waitForSerpBrief(getClient(this), opts.resume, opts),
          getFormat(this),
        );
        return;
      }
      if (!keyword) throw new CliError('Provide a keyword or --resume <id>', 2);
      const body: SerpBriefBody = {
        keyword,
        ...(opts.country !== undefined ? { country: opts.country } : {}),
        ...(opts.locationCode !== undefined
          ? { locationCode: opts.locationCode }
          : {}),
        ...(opts.languageCode !== undefined
          ? { languageCode: opts.languageCode }
          : {}),
        ...(opts.domainAuthority === false
          ? { includeDomainAuthority: false }
          : {}),
      };
      print(
        await waitForSerpBrief(getClient(this), body, opts),
        getFormat(this),
      );
    }),
    {
      mapsTo: 'POST /v1/seo/serp-brief/jobs',
      examples: [
        'cavuno seo serp-brief "remote nurse practitioner jobs"',
        'cavuno seo serp-brief --resume job_123',
        'cavuno seo serp-brief "venture capital investment memo template" --country US',
        'cavuno seo serp-brief "fractional cfo salary" --no-domain-authority',
      ],
    },
  );

  annotate(
    withIdempotencyOption(
      seo
        .command('keywords')
        .description(
          'Discover keywords from a seed topic, pull a competitor domain’s top keywords, run a content-gap comparison, or batch-score up to 100 keywords.',
        )
        .option('--seed <keyword>', 'Seed keyword or topic to expand')
        .option(
          '--competitor <domain>',
          'Competitor domain to inspect (or pair with --gap-against / --compare-to-board)',
        )
        .option(
          '--gap-against <domain>',
          'Baseline domain for content-gap comparison (requires --competitor)',
        )
        .option(
          '--compare-to-board',
          'Compare --competitor against this board’s active custom domain',
        )
        .option(
          '--keywords <list>',
          'Comma-separated list of 1–100 keywords to batch-score in one call',
        )
        .option(
          '--country <code>',
          'Country code (e.g. US, GB, AU; default US)',
        )
        .option(
          '--location-code <n>',
          'Numeric location code (overrides --country)',
          parseIntegerFlag,
        )
        .option(
          '--language-code <code>',
          'Two-letter language code (default en)',
        )
        .option(
          '--limit <n>',
          'Max keyword ideas for seed, competitor, or gap modes (5–50, default 25)',
          parseIntegerFlag,
        ),
    ).action(async function (this: Command) {
      const opts = this.opts<
        {
          seed?: string;
          competitor?: string;
          gapAgainst?: string;
          compareToBoard?: boolean;
          keywords?: string;
          country?: string;
          locationCode?: number;
          languageCode?: string;
          limit?: number;
        } & IdempotencyOptions
      >();
      const body: SeoKeywordsBody = {
        ...(opts.seed !== undefined ? { seedKeyword: opts.seed } : {}),
        ...(opts.competitor !== undefined
          ? { competitorDomain: opts.competitor }
          : {}),
        ...(opts.gapAgainst !== undefined
          ? { gapAgainstDomain: opts.gapAgainst }
          : {}),
        ...(opts.compareToBoard ? { compareToBoard: true } : {}),
        ...(opts.keywords !== undefined
          ? { keywords: splitCsv(opts.keywords) }
          : {}),
        ...(opts.country !== undefined ? { country: opts.country } : {}),
        ...(opts.locationCode !== undefined
          ? { locationCode: opts.locationCode }
          : {}),
        ...(opts.languageCode !== undefined
          ? { languageCode: opts.languageCode }
          : {}),
        ...(opts.limit !== undefined ? { limit: opts.limit } : {}),
      };
      const { data, error, response } = await getClient(this).keywords(
        body,
        resolveIdempotency(opts),
      );
      if (error) throw fromApiError(error, response);
      print(data, getFormat(this));
    }),
    {
      mapsTo: 'POST /v1/seo/keywords',
      examples: [
        'cavuno seo keywords --seed "remote rust jobs" --limit 25',
        'cavuno seo keywords --competitor wellfound.com --compare-to-board',
        'cavuno seo keywords --keywords "rust developer salary,how to hire rust engineers"',
      ],
    },
  );

  annotate(
    withIdempotencyOption(
      seo
        .command('competitors')
        .description(
          'Discover domains overlapping with your job board (or a specified domain) in Google organic search.',
        )
        .option(
          '--domain <domain>',
          'Domain to inspect (omit to use this board’s active custom domain)',
        )
        .option(
          '--country <code>',
          'Country code (e.g. US, GB, AU; default US)',
        )
        .option(
          '--location-code <n>',
          'Numeric location code (overrides --country)',
          parseIntegerFlag,
        )
        .option(
          '--language-code <code>',
          'Two-letter language code (default en)',
        )
        .option(
          '--limit <n>',
          'Max competitor domains to return (5–30, default 15)',
          parseIntegerFlag,
        ),
    ).action(async function (this: Command) {
      const opts = this.opts<
        {
          domain?: string;
          country?: string;
          locationCode?: number;
          languageCode?: string;
          limit?: number;
        } & IdempotencyOptions
      >();
      const body: SeoCompetitorsBody = {
        ...(opts.domain !== undefined ? { targetDomain: opts.domain } : {}),
        ...(opts.country !== undefined ? { country: opts.country } : {}),
        ...(opts.locationCode !== undefined
          ? { locationCode: opts.locationCode }
          : {}),
        ...(opts.languageCode !== undefined
          ? { languageCode: opts.languageCode }
          : {}),
        ...(opts.limit !== undefined ? { limit: opts.limit } : {}),
      };
      const { data, error, response } = await getClient(this).competitors(
        body,
        resolveIdempotency(opts),
      );
      if (error) throw fromApiError(error, response);
      print(data, getFormat(this));
    }),
    {
      mapsTo: 'POST /v1/seo/competitors',
      examples: [
        'cavuno seo competitors',
        'cavuno seo competitors --domain weworkremotely.com --limit 15',
      ],
    },
  );

  annotate(
    withIdempotencyOption(
      seo
        .command('ai-visibility')
        .description(
          'Check AI search (AEO) mentions, top cited domains and pages, and AI search volume across ChatGPT (US English) and Google AI Overviews.',
        )
        .option('--keyword <text>', 'Topic or query to inspect')
        .option(
          '--domain <domain>',
          'Domain to inspect (omit both --keyword and --domain to inspect this board’s active custom domain)',
        )
        .option(
          '--platform <platform>',
          'AI platform: chat_gpt (US English) or google (default chat_gpt)',
        )
        .option(
          '--country <code>',
          'Country code (e.g. US, GB, AU; default US)',
        )
        .option(
          '--location-code <n>',
          'Numeric location code (overrides --country)',
          parseIntegerFlag,
        )
        .option(
          '--language-code <code>',
          'Two-letter language code (default en)',
        )
        .option(
          '--no-top-pages',
          'Skip individual top cited URLs and return aggregate mentions + top cited domains only',
        )
        .option(
          '--limit <n>',
          'Max top cited pages to return (3–25, default 10)',
          parseIntegerFlag,
        ),
    ).action(async function (this: Command) {
      const opts = this.opts<
        {
          keyword?: string;
          domain?: string;
          platform?: 'chat_gpt' | 'google';
          country?: string;
          locationCode?: number;
          languageCode?: string;
          topPages?: boolean;
          limit?: number;
        } & IdempotencyOptions
      >();
      const body: SeoAiVisibilityBody = {
        ...(opts.keyword !== undefined ? { keyword: opts.keyword } : {}),
        ...(opts.domain !== undefined ? { domain: opts.domain } : {}),
        ...(opts.platform !== undefined ? { platform: opts.platform } : {}),
        ...(opts.country !== undefined ? { country: opts.country } : {}),
        ...(opts.locationCode !== undefined
          ? { locationCode: opts.locationCode }
          : {}),
        ...(opts.languageCode !== undefined
          ? { languageCode: opts.languageCode }
          : {}),
        ...(opts.topPages === false ? { includeTopPages: false } : {}),
        ...(opts.limit !== undefined ? { limit: opts.limit } : {}),
      };
      const { data, error, response } = await getClient(this).aiVisibility(
        body,
        resolveIdempotency(opts),
      );
      if (error) throw fromApiError(error, response);
      print(data, getFormat(this));
    }),
    {
      mapsTo: 'POST /v1/seo/ai-visibility',
      examples: [
        'cavuno seo ai-visibility',
        'cavuno seo ai-visibility --keyword "climate tech jobs" --platform google',
        'cavuno seo ai-visibility --domain weworkremotely.com --platform chat_gpt',
      ],
    },
  );
}

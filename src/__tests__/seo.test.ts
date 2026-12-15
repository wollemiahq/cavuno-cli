import { Command } from 'commander';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { registerSeoCommand } from '../commands/seo.js';

const createSerpBriefJob = vi.fn();
const getSerpBriefJob = vi.fn();
const job = { object: 'seo_serp_brief_job', id: 'job_1' };
const processing = { ...job, status: 'processing' };
const result = {
  object: 'seo_serp_brief',
  cached: false,
  creditsUsed: 0.3,
  topResults: [
    { domain: 'indeed.com', pageType: 'editorial' },
    { domain: 'indeed.com', pageType: 'job_listing' },
  ],
};
const completed = { ...job, status: 'completed', result };
const keywords = vi.fn();
const competitors = vi.fn();
const aiVisibility = vi.fn();

vi.mock('../api/seo.js', () => ({
  createSeoClient: () => ({
    createSerpBriefJob,
    getSerpBriefJob,
    keywords,
    competitors,
    aiVisibility,
  }),
}));

vi.mock('../lib/auth.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/auth.js')>()),
  resolveAuth: () => ({
    apiKey: 'cavuno_live_abcdefghijklmnop_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    baseUrl: 'http://localhost:3000/api/v1',
  }),
}));

function buildProgram() {
  const program = new Command();
  program.exitOverride();
  registerSeoCommand(program);
  return program;
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

beforeEach(() => {
  vi.clearAllMocks();
  createSerpBriefJob.mockResolvedValue({ data: completed });
  getSerpBriefJob.mockResolvedValue({ data: completed });
  keywords.mockResolvedValue({
    data: { object: 'seo_keyword_discovery', cached: false, creditsUsed: 0.1 },
    error: undefined,
    response: new Response(),
  });
  competitors.mockResolvedValue({
    data: { object: 'seo_competitors', cached: false, creditsUsed: 0.1 },
    error: undefined,
    response: new Response(),
  });
  aiVisibility.mockResolvedValue({
    data: { object: 'seo_ai_visibility', cached: false, creditsUsed: 1.1 },
    error: undefined,
    response: new Response(),
  });
});

describe('cavuno seo', () => {
  it('serp-brief forwards keyword, locale flags, and --no-domain-authority', async () => {
    const program = buildProgram();
    await program.parseAsync(
      [
        'seo',
        'serp-brief',
        'venture capital investment memo template',
        '--country',
        'US',
        '--language-code',
        'en',
        '--no-domain-authority',
        '--idempotency-key',
        'idem-brief-1',
      ],
      { from: 'user' },
    );

    expect(getSerpBriefJob).not.toHaveBeenCalled();
    expect(createSerpBriefJob).toHaveBeenCalledWith(
      {
        keyword: 'venture capital investment memo template',
        country: 'US',
        languageCode: 'en',
        includeDomainAuthority: false,
      },
      { idempotencyKey: 'idem-brief-1' },
    );
  });

  it('prints the resume command once on stderr and only the analysis on stdout', async () => {
    vi.useFakeTimers();
    const stdout = vi.spyOn(console, 'log').mockImplementation(() => {});
    const stderr = vi.spyOn(console, 'error').mockImplementation(() => {});
    createSerpBriefJob.mockResolvedValueOnce({ data: processing });
    getSerpBriefJob.mockResolvedValueOnce({ data: processing });
    const run = buildProgram().parseAsync(['seo', 'serp-brief', 'jobs'], {
      from: 'user',
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(stderr).toHaveBeenCalledWith(
      expect.stringContaining('--resume job_1'),
    );
    expect(stdout).not.toHaveBeenCalled();
    await vi.runAllTimersAsync();
    await run;
    expect(stderr).toHaveBeenCalledTimes(1);
    expect(createSerpBriefJob).toHaveBeenCalledTimes(1);
    expect(getSerpBriefJob.mock.calls).toEqual([['job_1'], ['job_1']]);
    expect(stdout.mock.calls).toEqual([[JSON.stringify(result, null, 2)]]);
  });

  it('reports an expired job as missing', async () => {
    getSerpBriefJob.mockResolvedValueOnce({
      error: { error: { code: 'seo_serp_brief_job_not_found' } },
      response: new Response(null, { status: 404 }),
    });
    await expect(
      buildProgram().parseAsync(['seo', 'serp-brief', '--resume', 'expired'], {
        from: 'user',
      }),
    ).rejects.toMatchObject({ exitCode: 4 });
  });

  it.each([
    ['dataforseo_upstream_error', 10],
    ['ai_credits_exhausted', 5],
    ['dataforseo_rate_limited', 6],
  ] as const)('resumes by GET only and reports %s', async (code, exitCode) => {
    getSerpBriefJob.mockResolvedValueOnce({
      data: {
        ...job,
        status: 'failed',
        error: {
          code,
          message: 'Lookup failed',
          retryAfterSeconds: exitCode === 6 ? 45 : undefined,
        },
      },
    });
    await expect(
      buildProgram().parseAsync(['seo', 'serp-brief', '--resume', 'job_1'], {
        from: 'user',
      }),
    ).rejects.toMatchObject({
      exitCode,
      message: expect.stringContaining(
        exitCode === 6 ? 'retry-after: 45s' : `${code}: Lookup failed`,
      ),
    });
    expect(createSerpBriefJob).not.toHaveBeenCalled();
    expect(getSerpBriefJob.mock.calls).toEqual([['job_1']]);
  });

  it('stops polling an unfinished job after six minutes', async () => {
    vi.useFakeTimers();
    getSerpBriefJob.mockResolvedValue({ data: processing });
    const run = buildProgram().parseAsync(
      ['seo', 'serp-brief', '--resume', 'job_1'],
      { from: 'user' },
    );
    const failure = expect(run).rejects.toMatchObject({ exitCode: 11 });
    await vi.advanceTimersByTimeAsync(360_000);
    await failure;
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keywords supports seed, competitor content-gap, and batch CSV modes', async () => {
    const program = buildProgram();
    await program.parseAsync(
      [
        'seo',
        'keywords',
        '--competitor',
        'wellfound.com',
        '--compare-to-board',
        '--limit',
        '30',
        '--idempotency-key',
        'idem-gap-1',
      ],
      { from: 'user' },
    );

    expect(keywords).toHaveBeenCalledWith(
      {
        competitorDomain: 'wellfound.com',
        compareToBoard: true,
        limit: 30,
      },
      { idempotencyKey: 'idem-gap-1' },
    );

    keywords.mockClear();
    const program2 = buildProgram();
    await program2.parseAsync(
      [
        'seo',
        'keywords',
        '--keywords',
        'rust developer salary, how to hire rust engineers, ',
        '--idempotency-key',
        'idem-batch-1',
      ],
      { from: 'user' },
    );

    expect(keywords).toHaveBeenCalledWith(
      {
        keywords: ['rust developer salary', 'how to hire rust engineers'],
      },
      { idempotencyKey: 'idem-batch-1' },
    );
  });

  it('competitors defaults to empty body (board custom domain) or forwards --domain and --limit', async () => {
    const program = buildProgram();
    await program.parseAsync(
      [
        'seo',
        'competitors',
        '--domain',
        'weworkremotely.com',
        '--limit',
        '15',
        '--idempotency-key',
        'idem-comp-1',
      ],
      { from: 'user' },
    );

    expect(competitors).toHaveBeenCalledWith(
      {
        targetDomain: 'weworkremotely.com',
        limit: 15,
      },
      { idempotencyKey: 'idem-comp-1' },
    );
  });

  it('ai-visibility forwards keyword, platform, and --no-top-pages', async () => {
    const program = buildProgram();
    await program.parseAsync(
      [
        'seo',
        'ai-visibility',
        '--keyword',
        'climate tech jobs',
        '--platform',
        'google',
        '--country',
        'GB',
        '--no-top-pages',
        '--limit',
        '12',
        '--idempotency-key',
        'idem-ai-1',
      ],
      { from: 'user' },
    );

    expect(aiVisibility).toHaveBeenCalledWith(
      {
        keyword: 'climate tech jobs',
        platform: 'google',
        country: 'GB',
        includeTopPages: false,
        limit: 12,
      },
      { idempotencyKey: 'idem-ai-1' },
    );
  });
});

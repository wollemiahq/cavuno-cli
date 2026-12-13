import { Command } from 'commander';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { registerSeoCommand } from '../commands/seo.js';

const serpBrief = vi.fn();
const keywords = vi.fn();
const competitors = vi.fn();
const aiVisibility = vi.fn();

vi.mock('../api/seo.js', () => ({
  createSeoClient: () => ({
    serpBrief,
    keywords,
    competitors,
    aiVisibility,
  }),
}));

vi.mock('../lib/auth.js', () => ({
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

beforeEach(() => {
  vi.clearAllMocks();
  serpBrief.mockResolvedValue({
    data: { object: 'seo_serp_brief', cached: false, creditsUsed: 0.3 },
    error: undefined,
    response: new Response(),
  });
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

    expect(serpBrief).toHaveBeenCalledWith(
      {
        keyword: 'venture capital investment memo template',
        country: 'US',
        languageCode: 'en',
        includeDomainAuthority: false,
      },
      { idempotencyKey: 'idem-brief-1' },
    );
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

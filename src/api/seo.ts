import {
  type CavunoClient,
  type CavunoClientOptions,
  type IdempotencyOptions,
  createCavunoClient,
} from './client.js';

import type { paths } from './generated/openapi-types.js';

type JsonBody<P> = P extends {
  requestBody?: { content: { 'application/json': infer C } };
}
  ? C
  : never;

export type SerpBriefBody = JsonBody<paths['/seo/serp-brief']['post']>;
export type SeoKeywordsBody = JsonBody<paths['/seo/keywords']['post']>;
export type SeoCompetitorsBody = JsonBody<paths['/seo/competitors']['post']>;
export type SeoAiVisibilityBody = JsonBody<paths['/seo/ai-visibility']['post']>;

/**
 * Live SEO and AI search research requests fan out across multi-step lookups
 * (page outline extraction and AI answer citations), so allow up to 65s by
 * default instead of the 30s standard CRUD timeout.
 */
export const SEO_REQUEST_TIMEOUT_MS = 65_000;

/**
 * Typed SEO and AI search (AEO) research client (Operator API):
 * SERP briefs, keyword discovery/scoring/content gaps, organic competitors,
 * and AI answer visibility.
 */
export function createSeoClient(opts: CavunoClientOptions) {
  const c: CavunoClient = createCavunoClient({
    ...opts,
    timeoutMs: opts.timeoutMs ?? SEO_REQUEST_TIMEOUT_MS,
  });

  const headersFor = (idempotency?: Partial<IdempotencyOptions>) =>
    idempotency?.idempotencyKey
      ? { 'Idempotency-Key': idempotency.idempotencyKey }
      : undefined;

  return {
    /** POST /v1/seo/serp-brief */
    serpBrief: (
      body: SerpBriefBody,
      idempotency?: Partial<IdempotencyOptions>,
    ) =>
      c.POST('/seo/serp-brief', {
        body,
        headers: headersFor(idempotency),
      }),
    /** POST /v1/seo/serp-brief/jobs */
    createSerpBriefJob: (
      body: SerpBriefBody,
      idempotency?: Partial<IdempotencyOptions>,
    ) =>
      c.POST('/seo/serp-brief/jobs', {
        body,
        headers: headersFor(idempotency),
      }),
    /** GET /v1/seo/serp-brief/jobs/{id} */
    getSerpBriefJob: (id: string) =>
      c.GET('/seo/serp-brief/jobs/{id}', { params: { path: { id } } }),
    /** POST /v1/seo/keywords */
    keywords: (
      body: SeoKeywordsBody,
      idempotency?: Partial<IdempotencyOptions>,
    ) =>
      c.POST('/seo/keywords', {
        body,
        headers: headersFor(idempotency),
      }),
    /** POST /v1/seo/competitors */
    competitors: (
      body: SeoCompetitorsBody,
      idempotency?: Partial<IdempotencyOptions>,
    ) =>
      c.POST('/seo/competitors', {
        body,
        headers: headersFor(idempotency),
      }),
    /** POST /v1/seo/ai-visibility */
    aiVisibility: (
      body: SeoAiVisibilityBody,
      idempotency?: Partial<IdempotencyOptions>,
    ) =>
      c.POST('/seo/ai-visibility', {
        body,
        headers: headersFor(idempotency),
      }),
  };
}

export type SeoClient = ReturnType<typeof createSeoClient>;

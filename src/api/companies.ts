import {
  type CavunoClient,
  type CavunoClientOptions,
  type IdempotencyOptions,
  createCavunoClient,
  createFetchWithTimeout,
} from './client.js';

/**
 * Ergonomic facade for the v1 companies domain. Mirrors the jobs facade
 * shape; falls back to loosely-typed body args because the OpenAPI types
 * are regenerated from the public OpenAPI contract
 * against a live dev server. The wire shape is the spec at
 * `docs/api/v1/11-companies.md`.
 */
type AnyBody = Record<string, unknown> | unknown[];

export type CompanyListQuery = Record<string, unknown> & {
  cursor?: string;
  limit?: number;
  search?: string;
};

export function createCompaniesClient(opts: CavunoClientOptions) {
  const c: CavunoClient = createCavunoClient(opts);
  const doFetch = createFetchWithTimeout(opts.fetch);
  // Untyped helpers — see header comment for typing strategy.
  const get = (path: string, query?: Record<string, unknown>) =>
    (
      c.GET as unknown as (
        p: string,
        o: { params: { query: Record<string, unknown> } },
      ) => Promise<unknown>
    )(path, { params: { query: query ?? {} } });
  const post = (
    path: string,
    body?: AnyBody,
    idempotency?: IdempotencyOptions,
  ) =>
    (
      c.POST as unknown as (
        p: string,
        o: { body?: AnyBody; headers?: Record<string, string> },
      ) => Promise<unknown>
    )(path, {
      body,
      ...(idempotency
        ? { headers: { 'Idempotency-Key': idempotency.idempotencyKey } }
        : {}),
    });
  const patch = (path: string, body: AnyBody) =>
    (
      c.PATCH as unknown as (
        p: string,
        o: { body: AnyBody },
      ) => Promise<unknown>
    )(path, { body });
  const del = (path: string, query?: Record<string, unknown>) =>
    (
      c.DELETE as unknown as (
        p: string,
        o?: Record<string, unknown>,
      ) => Promise<unknown>
    )(path, query ? { params: { query } } : undefined);

  return {
    list: (query?: CompanyListQuery) => get('/companies', query),
    get: (id: string) => get(`/companies/${encodeURIComponent(id)}`),
    create: (body: AnyBody) => post('/companies', body),
    update: (id: string, body: AnyBody) =>
      patch(`/companies/${encodeURIComponent(id)}`, body),
    /**
     * Delete a company. With `block: true`, delete and block: the company is
     * removed from the board and stays blocked so nothing can add it back.
     * Without it, a plain delete.
     */
    remove: (id: string, opts?: { block?: boolean }) =>
      del(
        `/companies/${encodeURIComponent(id)}`,
        opts?.block ? { block: 'true' } : undefined,
      ),
    /**
     * Company blocklist. Without `remove`, archives live jobs and stops
     * automated re-import while keeping the profile. With `remove: true`,
     * also removes the profile and its jobs from the board and keeps the
     * company blocked so nothing can add it back.
     */
    block: (id: string, body?: { reason?: string; remove?: boolean }) =>
      post(`/companies/${encodeURIComponent(id)}/block`, body ?? {}),
    /** Remove from company blocklist. Does not republish archived jobs. */
    unblock: (id: string) =>
      post(`/companies/${encodeURIComponent(id)}/unblock`, {}),
    findOrCreate: (body: AnyBody) => post('/companies/find-or-create', body),
    search: (body: AnyBody) => post('/companies/search', body),
    batch: (body: AnyBody) => post('/companies/batch', body),
    listJobs: (
      id: string,
      query?: { cursor?: string; limit?: number; status?: string },
    ) => get(`/companies/${encodeURIComponent(id)}/jobs`, query),
    /** Plans assigned to a company, active first. */
    listPlanAssignments: (
      id: string,
      query?: { cursor?: string; limit?: number; status?: string },
    ) => get(`/companies/${encodeURIComponent(id)}/plan-assignments`, query),
    /** Assign a membership plan at no charge. */
    assignPlan: (
      id: string,
      body: { planId: string; expiresAt?: string },
      idempotency?: IdempotencyOptions,
    ) =>
      post(
        `/companies/${encodeURIComponent(id)}/plan-assignments`,
        body,
        idempotency,
      ),
    revokePlanAssignment: (
      id: string,
      assignmentId: string,
      idempotency?: IdempotencyOptions,
    ) =>
      post(
        `/companies/${encodeURIComponent(id)}/plan-assignments/${encodeURIComponent(assignmentId)}/revoke`,
        {},
        idempotency,
      ),
    /** Plan invoices issued to a company, newest first. */
    listPlanInvoices: (
      id: string,
      query?: { cursor?: string; limit?: number },
    ) => get(`/companies/${encodeURIComponent(id)}/plan-invoices`, query),
    /** Invoice a company for a membership plan. Idempotency-Key required. */
    invoicePlan: (
      id: string,
      body: {
        planId: string;
        contactEmail: string;
        amountCents?: number;
        currency?: string;
        billingInterval?: 'month' | 'year';
        billingIntervalCount?: number;
      },
      idempotency: IdempotencyOptions,
    ) =>
      post(
        `/companies/${encodeURIComponent(id)}/plan-invoices`,
        body,
        idempotency,
      ),
    /** Cancel a plan invoice awaiting payment. Idempotency-Key required. */
    cancelPlanInvoice: (
      id: string,
      invoiceId: string,
      idempotency: IdempotencyOptions,
    ) =>
      post(
        `/companies/${encodeURIComponent(id)}/plan-invoices/${encodeURIComponent(invoiceId)}/cancel`,
        {},
        idempotency,
      ),
    deleteLogo: (id: string) =>
      del(`/companies/${encodeURIComponent(id)}/logo`),
    /**
     * Multipart logo upload. The base openapi-fetch client doesn't help
     * here — callers pass a fully-formed Request body (FormData or Blob).
     */
    uploadLogo: async (id: string, formData: FormData) => {
      const url = `${opts.baseUrl ?? ''}/companies/${encodeURIComponent(id)}/logo`;
      const headers: Record<string, string> = {};
      if (opts.apiKey) headers['Authorization'] = `Bearer ${opts.apiKey}`;
      if (opts.accountId) headers['X-Cavuno-Account'] = opts.accountId;
      const response = await doFetch(url, {
        method: 'POST',
        headers,
        body: formData,
      });
      const data = response.ok ? await response.json() : null;
      const error = response.ok
        ? null
        : await response.json().catch(() => null);
      return { data, error, response };
    },
  };
}

export type CompaniesClient = ReturnType<typeof createCompaniesClient>;

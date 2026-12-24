export type UpstreamFailure = 'not_found' | 'rate_limited' | 'unavailable' | 'timeout' | 'auth' | 'invalid';

export class UpstreamError extends Error {
  readonly failure: UpstreamFailure;
  readonly status: number | null;
  readonly retryAfterSeconds: number | null;
  readonly uncappedRetryAfter: boolean;

  constructor(failure: UpstreamFailure, status: number | null, retryAfterSeconds: number | null, uncappedRetryAfter = false) {
    super(failure);
    this.name = 'UpstreamError';
    this.failure = failure;
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
    this.uncappedRetryAfter = uncappedRetryAfter;
  }
}

export type UpstreamHost = 'tmdb' | 'image' | 'firebase' | 'revenuecat' | 'movies' | 'shows' | 'shows-wf' | 'shows-tf' | 'anime';

export interface UpstreamCall {
  host: UpstreamHost;
  status: number | null;
  ms: number;
}

export interface FetchBudget {
  remaining: number;
  calls: UpstreamCall[];
  authFailed: boolean;
}

export const FETCH_BUDGET = 40;

export function createFetchBudget(remaining: number = FETCH_BUDGET): FetchBudget {
  return {remaining, calls: [], authFailed: false};
}

export function budgetSpent(): UpstreamError {
  return new UpstreamError('unavailable', null, 10);
}

export function spend(budget: FetchBudget | undefined): void {
  if (budget === undefined) return;
  if (budget.remaining <= 0) throw budgetSpent();
  budget.remaining -= 1;
}

export function hasBudget(budget: FetchBudget | undefined): boolean {
  return budget === undefined || budget.remaining > 0;
}

export function recordUpstream(budget: FetchBudget | undefined, call: UpstreamCall): void {
  budget?.calls.push(call);
}

export function markAuthFailure(budget: FetchBudget | undefined): void {
  if (budget !== undefined) budget.authFailed = true;
}

export function isUpstreamError(error: unknown, failure?: UpstreamFailure): error is UpstreamError {
  return error instanceof UpstreamError && (failure === undefined || error.failure === failure);
}

export function parseRetryAfter(value: string | null, fallback: number, now: number): number {
  const text = value?.trim() ?? '';
  let seconds = fallback;
  if (/^\d+$/.test(text)) seconds = Number(text);
  else if (text) {
    const date = Date.parse(text);
    if (Number.isFinite(date)) seconds = Math.ceil((date - now) / 1000);
  }
  return Math.min(60, Math.max(1, seconds));
}

export type UpstreamFailure = 'not_found' | 'rate_limited' | 'unavailable' | 'timeout' | 'auth' | 'invalid';

export class UpstreamError extends Error {
  readonly failure: UpstreamFailure;
  readonly status: number | null;
  readonly retryAfterSeconds: number | null;

  constructor(failure: UpstreamFailure, status: number | null, retryAfterSeconds: number | null) {
    super(failure);
    this.name = 'UpstreamError';
    this.failure = failure;
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export interface FetchBudget {
  remaining: number;
}

export const FETCH_BUDGET = 40;

export function createFetchBudget(remaining: number = FETCH_BUDGET): FetchBudget {
  return {remaining};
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

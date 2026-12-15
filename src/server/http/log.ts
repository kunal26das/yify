import type {FetchBudget} from './upstream';

export type UpstreamHost = 'tmdb' | 'legacy' | 'image' | 'firebase';

export interface UpstreamCall {
  host: UpstreamHost;
  status: number | null;
  ms: number;
}

interface Trace {
  calls: UpstreamCall[];
  authFailed: boolean;
}

const traces = new WeakMap<FetchBudget, Trace>();

function trace(budget: FetchBudget): Trace {
  let found = traces.get(budget);
  if (found === undefined) {
    found = {calls: [], authFailed: false};
    traces.set(budget, found);
  }
  return found;
}

export function recordUpstream(budget: FetchBudget | undefined, call: UpstreamCall): void {
  if (budget !== undefined) trace(budget).calls.push(call);
}

export function markAuthFailure(budget: FetchBudget | undefined): void {
  if (budget !== undefined) trace(budget).authFailed = true;
}

export function upstreamCalls(budget: FetchBudget): UpstreamCall[] {
  return [...(traces.get(budget)?.calls ?? [])];
}

export function sawAuthFailure(budget: FetchBudget): boolean {
  return traces.get(budget)?.authFailed ?? false;
}

export function logLine(entry: Record<string, unknown>): void {
  console.log(JSON.stringify(entry));
}

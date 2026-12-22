export type DiagnosticAttributes = Record<string, string | number | boolean | undefined>;

export type DiagnosticOutcome =
  | 'ok' | 'error' | 'cancelled' | 'timeout' | 'unavailable' | 'empty' | 'skipped' | 'pending';

export interface DiagnosticSpan {
  finish(outcome?: DiagnosticOutcome, attributes?: DiagnosticAttributes): void;
  fail(error: unknown, attributes?: DiagnosticAttributes): void;
}

export interface Diagnostics {
  trace<T>(operation: string, work: () => Promise<T>, attributes?: DiagnosticAttributes): Promise<T>;
  start(operation: string, attributes?: DiagnosticAttributes): DiagnosticSpan;
  capture(error: unknown, operation: string, attributes?: DiagnosticAttributes): string | undefined;
  event(operation: string, attributes?: DiagnosticAttributes): void;
}

const SPAN: DiagnosticSpan = Object.freeze({finish() {}, fail() {}});

export const NOOP_DIAGNOSTICS: Diagnostics = Object.freeze({
  async trace<T>(_operation: string, work: () => Promise<T>): Promise<T> {
    return work();
  },
  start(): DiagnosticSpan {
    return SPAN;
  },
  capture(): undefined {
    return undefined;
  },
  event(): void {},
});

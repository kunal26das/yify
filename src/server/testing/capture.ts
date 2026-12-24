export interface LogCapture {
  lines: Record<string, unknown>[];
  raw: string[];
  restore(): void;
}

export function captureLogs(): LogCapture {
  const original = console.log;
  const capture: LogCapture = {
    lines: [],
    raw: [],
    restore: () => {
      console.log = original;
    },
  };
  console.log = (...values: unknown[]) => {
    const text = values.map(String).join(' ');
    capture.raw.push(text);
    try {
      capture.lines.push(JSON.parse(text));
    } catch {
      capture.lines.push({text});
    }
  };
  return capture;
}

export function apiLines(capture: LogCapture): Record<string, unknown>[] {
  return capture.lines.filter((line) => line.t === 'api' && 'status' in line);
}

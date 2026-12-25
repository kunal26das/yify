const UNITS: Readonly<Record<string, number>> = {k: 1e3, M: 1e6, B: 1e9};

export class TokenCount {
  static parse(text: string | null | undefined): number {
    const match = /^(\d+(?:\.\d+)?)([kMB])$/.exec(String(text ?? '').trim());
    if (!match) {
      return NaN;
    }
    return Math.round(Number(match[1]) * UNITS[match[2]]);
  }

  static format(count: number): string {
    if (count === 0) {
      return '0M';
    }
    if (count >= 1e7) {
      return `${Math.round(count / 1e6)}M`;
    }
    if (count >= 999500) {
      return `${(count / 1e6).toFixed(1)}M`;
    }
    return `${Math.round(count / 1e3)}k`;
  }

  static rounded(count: number): number {
    return TokenCount.parse(TokenCount.format(count));
  }
}

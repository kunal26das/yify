export interface SprintWindow {
  start: Date;
  end: Date;
}

export class SprintClock {
  static readonly DAY = 24 * 60 * 60 * 1000;
  static readonly WEEK = 7 * SprintClock.DAY;
  static readonly WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  readonly label: string;
  readonly offset: number;
  readonly reset: number;
  private readonly stampPattern: RegExp;

  constructor(label: string, offsetMinutes: number, reset: string) {
    if (!/^[A-Z]{2,5}$/.test(label)) {
      throw new Error(`The time zone label "${label}" is not two to five capital letters`);
    }
    if (!Number.isInteger(offsetMinutes) || Math.abs(offsetMinutes) > 14 * 60) {
      throw new Error(`The time zone offset "${offsetMinutes}" is not a whole number of minutes within 14 hours of UTC`);
    }
    this.label = label;
    this.offset = offsetMinutes * 60 * 1000;
    this.stampPattern = new RegExp(`^(\\d{4})-(\\d{2})-(\\d{2}) (\\d{2}):(\\d{2}) ${label}$`);
    const anchor = this.parse(reset);
    if (!anchor) {
      throw new Error(`The weekly reset "${reset}" is not a time such as "2026-12-17 11:30 ${label}"`);
    }
    this.reset = anchor.getTime();
  }

  weekOf(now: Date): SprintWindow {
    const weeks = Math.floor((now.getTime() - this.reset) / SprintClock.WEEK);
    const start = this.reset + weeks * SprintClock.WEEK;
    return {start: new Date(start), end: new Date(start + SprintClock.WEEK)};
  }

  parse(text: string | null | undefined): Date | null {
    const match = this.stampPattern.exec(String(text ?? '').trim());
    if (!match) {
      return null;
    }
    const [year, month, day, hour, minute] = match.slice(1).map(Number);
    return new Date(Date.UTC(year, month - 1, day, hour, minute) - this.offset);
  }

  window(text: string | null | undefined): SprintWindow | null {
    const [from, to] = String(text ?? '').split(' to ');
    const start = this.parse(from);
    const end = this.parse(to);
    return start && end && end > start ? {start, end} : null;
  }

  stamp(date: Date): string {
    const local = new Date(date.getTime() + this.offset).toISOString();
    return `${local.slice(0, 10)} ${local.slice(11, 16)} ${this.label}`;
  }

  day(date: Date): string {
    return this.stamp(date).slice(0, 10);
  }

  resetDay(): string {
    return SprintClock.WEEKDAYS[new Date(this.reset + this.offset).getUTCDay()];
  }

  resetTime(): string {
    return this.stamp(new Date(this.reset)).slice(11);
  }
}

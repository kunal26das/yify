export const CLOCK_SHIFT_VARIABLE = 'YIFY_TEST_CLOCK_SHIFT';

export type Environment = Record<string, string | undefined>;

const INSTALLED = Symbol.for('yify.testClockShift');
const UNIT_MS: Readonly<Record<string, number>> = {h: 3_600_000, d: 86_400_000};

interface ClockTarget {
  Date: DateConstructor;
  [INSTALLED]?: {offset: number};
}

export function parseClockShift(text: string, from: number): number {
  const match = /^([+-]?)(\d+)([hdy])$/.exec(text);
  if (!match) throw new Error(`${CLOCK_SHIFT_VARIABLE} takes a whole number of hours, days or years, such as 30d, 400d or 5y; got ${JSON.stringify(text)}`);
  const sign = match[1] === '-' ? -1 : 1;
  const amount = Number(match[2]);
  if (match[3] !== 'y') return sign * amount * UNIT_MS[match[3]];
  const target = new Date(from);
  target.setUTCFullYear(target.getUTCFullYear() + sign * amount);
  return target.getTime() - from;
}

export function shiftedDate(RealDate: DateConstructor, offset: number): DateConstructor {
  function ShiftedDate(...args: unknown[]): Date | string {
    if (!new.target) return new RealDate(RealDate.now() + offset).toString();
    return Reflect.construct(RealDate, args.length ? args : [RealDate.now() + offset], new.target);
  }
  Object.setPrototypeOf(ShiftedDate, RealDate);
  ShiftedDate.prototype = RealDate.prototype;
  ShiftedDate.now = () => RealDate.now() + offset;
  Object.defineProperty(ShiftedDate, 'name', {value: RealDate.name});
  Object.defineProperty(ShiftedDate, 'length', {value: RealDate.length});
  return ShiftedDate as unknown as DateConstructor;
}

export function installClockShift(env: Environment = process.env, target: ClockTarget = globalThis, preload: string = import.meta.url): number {
  if (target[INSTALLED]) return target[INSTALLED].offset;
  const text = env[CLOCK_SHIFT_VARIABLE];
  if (!text) return 0;
  const RealDate = target.Date;
  const offset = parseClockShift(text, RealDate.now());
  target.Date = shiftedDate(RealDate, offset);
  Object.defineProperty(target, INSTALLED, {value: {offset}});
  const flag = `--import=${preload}`;
  const options = env.NODE_OPTIONS ?? '';
  if (!options.split(/\s+/).includes(flag)) env.NODE_OPTIONS = options ? `${options} ${flag}` : flag;
  return offset;
}

installClockShift();

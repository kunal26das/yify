export const CLOCK_SHIFT_VARIABLE = 'YIFY_TEST_CLOCK_SHIFT';

const INSTALLED = Symbol.for('yify.testClockShift');
const UNIT_MS = {h: 3_600_000, d: 86_400_000};

export function parseClockShift(text, from) {
  const match = /^([+-]?)(\d+)([hdy])$/.exec(text);
  if (!match) throw new Error(`${CLOCK_SHIFT_VARIABLE} takes a whole number of hours, days or years, such as 30d, 400d or 5y; got ${JSON.stringify(text)}`);
  const sign = match[1] === '-' ? -1 : 1;
  const amount = Number(match[2]);
  if (match[3] !== 'y') return sign * amount * UNIT_MS[match[3]];
  const target = new Date(from);
  target.setUTCFullYear(target.getUTCFullYear() + sign * amount);
  return target.getTime() - from;
}

export function shiftedDate(RealDate, offset) {
  function ShiftedDate(...args) {
    if (!new.target) return new RealDate(RealDate.now() + offset).toString();
    return Reflect.construct(RealDate, args.length ? args : [RealDate.now() + offset], new.target);
  }
  Object.setPrototypeOf(ShiftedDate, RealDate);
  ShiftedDate.prototype = RealDate.prototype;
  ShiftedDate.now = () => RealDate.now() + offset;
  Object.defineProperty(ShiftedDate, 'name', {value: RealDate.name});
  Object.defineProperty(ShiftedDate, 'length', {value: RealDate.length});
  return ShiftedDate;
}

export function installClockShift(env = process.env, target = globalThis, preload = import.meta.url) {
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

import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {CLOCK_SHIFT_VARIABLE, installClockShift, parseClockShift, shiftedDate} from './clockShift.mts';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const DAY = 86_400_000;

function wallClock() {
  return performance.timeOrigin + performance.now();
}

test('offsets are whole hours, days or calendar years, forward or back', () => {
  const from = Date.UTC(2026, 11, 24, 2, 0);
  assert.equal(parseClockShift('30d', from), 30 * DAY);
  assert.equal(parseClockShift('+400d', from), 400 * DAY);
  assert.equal(parseClockShift('-1d', from), -DAY);
  assert.equal(parseClockShift('12h', from), DAY / 2);
  assert.equal(parseClockShift('5y', from), Date.UTC(2031, 11, 24, 2, 0) - from);
  assert.equal(parseClockShift('5y', from), 1826 * DAY);
  for (const text of ['', '30', 'd', '1.5d', '30 d', ' 30d', '30d ', '2w', 'tomorrow']) {
    assert.throws(() => parseClockShift(text, from), new RegExp(CLOCK_SHIFT_VARIABLE), text);
  }
});

test('a shifted Date moves only the present: now, new Date() and Date() move, explicit times stay', () => {
  const Shifted = shiftedDate(Date, 400 * DAY);
  const moved = Shifted.now() - Date.now();
  assert.ok(Math.abs(moved - 400 * DAY) < 1000, String(moved));
  assert.ok(Math.abs(new Shifted().getTime() - Date.now() - 400 * DAY) < 1000);
  assert.equal(new Shifted(0).toISOString(), '1970-01-01T00:00:00.000Z');
  assert.equal(new Shifted(2027, 0, 15).getTime(), new Date(2027, 0, 15).getTime());
  assert.equal(new Shifted('2027-01-15T08:00:00.000Z').getTime(), 1_800_000_000_000);
  assert.equal(typeof Shifted(), 'string');
  assert.ok(Math.abs(Date.parse(Shifted()) - Date.now() - 400 * DAY) < 2000);
  assert.equal(Shifted.UTC(2027, 0, 15, 8), 1_800_000_000_000);
  assert.equal(Shifted.parse('2027-01-15T08:00:00.000Z'), 1_800_000_000_000);
  assert.ok(new Shifted() instanceof Date);
  assert.ok(new Date() instanceof Shifted);
  assert.equal(Object.prototype.toString.call(new Shifted()), '[object Date]');
  assert.deepEqual([Shifted.name, Shifted.length], [Date.name, Date.length]);
  class Stamp extends Shifted {}
  const stamp = new Stamp();
  assert.ok(stamp instanceof Stamp && stamp instanceof Date);
  assert.ok(Math.abs(stamp.getTime() - Date.now() - 400 * DAY) < 1000);
});

test('installing replaces Date once, only when the variable is set, and hands the preload to node subprocesses', () => {
  const preload = 'file:///repo/tests/setup/clockShift.mts';
  const untouched = {Date};
  assert.equal(installClockShift({}, untouched, preload), 0);
  assert.equal(untouched.Date, Date);
  const env = {[CLOCK_SHIFT_VARIABLE]: '30d', NODE_OPTIONS: '--max-old-space-size=8192'};
  const target = {Date};
  assert.equal(installClockShift(env, target, preload), 30 * DAY);
  assert.notEqual(target.Date, Date);
  assert.ok(Math.abs(target.Date.now() - Date.now() - 30 * DAY) < 1000);
  const shifted = target.Date;
  assert.equal(installClockShift({...env, [CLOCK_SHIFT_VARIABLE]: '5y'}, target, preload), 30 * DAY);
  assert.equal(target.Date, shifted);
  assert.equal(env.NODE_OPTIONS, `--max-old-space-size=8192 --import=${preload}`);
  assert.equal(installClockShift(env, {Date}, preload), 30 * DAY);
  assert.equal(env.NODE_OPTIONS, `--max-old-space-size=8192 --import=${preload}`);
  assert.throws(() => installClockShift({[CLOCK_SHIFT_VARIABLE]: 'soon'}, {Date}, preload), /soon/);
});

test('the test preload shifts a process and the node processes it starts, and does nothing without the variable', () => {
  const script = [
    'const {execFileSync} = require("node:child_process");',
    'const child = execFileSync(process.execPath, ["-e", "process.stdout.write(String(Date.now()))"], {encoding: "utf8"});',
    'process.stdout.write(JSON.stringify([Date.now(), Number(child)]));',
  ].join('\n');
  const run = (shift: string | null): [number, number] => {
    const env = {...process.env};
    delete env[CLOCK_SHIFT_VARIABLE];
    delete env.NODE_OPTIONS;
    if (shift) env[CLOCK_SHIFT_VARIABLE] = shift;
    const result = spawnSync(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', '--import', './tests/setup/register.mts', '-e', script], {cwd: ROOT, env, encoding: 'utf8'});
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  for (const [shift, offset] of [['400d', 400 * DAY], [null, 0]] as const) {
    const before = wallClock();
    const [parent, child] = run(shift);
    const after = wallClock();
    for (const seen of [parent, child]) assert.ok(seen >= before + offset - 1000 && seen <= after + offset + 1000, `${shift}: ${seen}`);
  }
});

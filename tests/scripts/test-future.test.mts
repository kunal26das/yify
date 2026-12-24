import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {DEFAULT_SHIFTS, main, plannedRuns, testCommand} from '../../scripts/test-future.mts';
import {CLOCK_SHIFT_VARIABLE} from '../setup/clockShift.mts';

const NOW = Date.parse('2026-12-24T02:00:00.000Z');
const scripts: Record<string, string> = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).scripts;

test('test:future runs the script, which reads yarn test\'s own command, so the file set cannot drift', () => {
  assert.equal(scripts['test:future'], 'node scripts/test-future.mts');
  assert.equal(testCommand(), scripts.test);
  assert.match(testCommand(), /--import \.\/tests\/setup\/register\.mts/);
});

test('without arguments the sweep runs at 30 days, 400 days and 5 years ahead', () => {
  assert.deepEqual(DEFAULT_SHIFTS, ['30d', '400d', '5y']);
  assert.deepEqual(plannedRuns([], NOW), [
    {shift: '30d', at: '2027-01-23T02:00:00.000Z'},
    {shift: '400d', at: '2028-01-28T02:00:00.000Z'},
    {shift: '5y', at: '2031-12-24T02:00:00.000Z'},
  ]);
  assert.deepEqual(plannedRuns(['12h'], NOW), [{shift: '12h', at: '2026-12-24T14:00:00.000Z'}]);
});

test('each run gets its own shift, every run is reported, and one failure fails the sweep', () => {
  const calls: [string, string | undefined, string | undefined][] = [];
  const lines: string[] = [];
  const status = main([], {env: {PATH: '/usr/bin'}, now: NOW, log: (line) => lines.push(line), run: (command, env) => {
    calls.push([command, env[CLOCK_SHIFT_VARIABLE], env.PATH]);
    return env[CLOCK_SHIFT_VARIABLE] === '400d' ? 1 : 0;
  }});
  assert.equal(status, 1);
  assert.deepEqual(calls, DEFAULT_SHIFTS.map((shift) => [scripts.test, shift, '/usr/bin']));
  assert.deepEqual(lines.slice(-3), [
    'test:future 30d (2027-01-23T02:00:00.000Z): passed',
    'test:future 400d (2028-01-28T02:00:00.000Z): failed with exit code 1',
    'test:future 5y (2031-12-24T02:00:00.000Z): passed',
  ]);
  assert.equal(main(['5y'], {env: {}, now: NOW, log: () => undefined, run: () => 0}), 0);
});

test('a bad offset or a shift already in the environment stops before any run', () => {
  for (const [args, env, message] of [[['soon'], {}, /YIFY_TEST_CLOCK_SHIFT takes a whole number/], [[], {[CLOCK_SHIFT_VARIABLE]: '30d'}, /pass the offsets as arguments/]] as const) {
    const lines: string[] = [];
    let runs = 0;
    const status = main(args, {env, now: NOW, log: (line) => lines.push(line), run: () => {
      runs += 1;
      return 0;
    }});
    assert.deepEqual([status, runs], [2, 0]);
    assert.match(lines.join('\n'), message);
  }
});

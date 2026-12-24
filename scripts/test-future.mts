import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {CLOCK_SHIFT_VARIABLE, parseClockShift} from '../tests/setup/clockShift.mts';
import type {Environment} from '../tests/setup/clockShift.mts';

export const DEFAULT_SHIFTS = ['30d', '400d', '5y'];

const ROOT = fileURLToPath(new URL('..', import.meta.url));

export interface PlannedRun {
  shift: string;
  at: string;
}

export interface MainOptions {
  env?: Environment;
  now?: number;
  run?: (command: string, env: Environment) => number;
  log?: (line: string) => void;
}

export function plannedRuns(shifts: readonly string[], now: number): PlannedRun[] {
  return (shifts.length ? shifts : DEFAULT_SHIFTS).map(shift => ({shift, at: new Date(now + parseClockShift(shift, now)).toISOString()}));
}

export function testCommand(): string {
  return JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')).scripts.test;
}

function runSuite(command: string, env: Environment): number {
  return spawnSync(command, {cwd: ROOT, env: env as NodeJS.ProcessEnv, shell: true, stdio: 'inherit'}).status ?? 1;
}

export function main(args: readonly string[] = process.argv.slice(2), {env = process.env, now = Date.now(), run = runSuite, log = console.log}: MainOptions = {}): number {
  if (env[CLOCK_SHIFT_VARIABLE]) {
    log(`test:future sets ${CLOCK_SHIFT_VARIABLE} itself; pass the offsets as arguments instead, such as yarn test:future 30d 400d 5y`);
    return 2;
  }
  let runs: PlannedRun[];
  try {
    runs = plannedRuns(args, now);
  } catch (error) {
    log((error as Error).message);
    return 2;
  }
  const command = testCommand();
  const results = runs.map(({shift, at}) => {
    log(`test:future: running yarn test's files with ${CLOCK_SHIFT_VARIABLE}=${shift}, so the clock starts at ${at}`);
    return {shift, at, status: run(command, {...env, [CLOCK_SHIFT_VARIABLE]: shift})};
  });
  for (const {shift, at, status} of results) log(`test:future ${shift} (${at}): ${status === 0 ? 'passed' : `failed with exit code ${status}`}`);
  return results.every(({status}) => status === 0) ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) process.exitCode = main();

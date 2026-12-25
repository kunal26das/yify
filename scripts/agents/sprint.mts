import {execFileSync} from 'node:child_process';
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {findRoot} from './settings.mts';
import {Backlog} from './sprint/backlog.mts';
import {DailyScrum} from './sprint/daily-scrum.mts';
import {Planning} from './sprint/planning.mts';
import {RecordCheck} from './sprint/record-check.mts';
import {Retrospective} from './sprint/retrospective.mts';
import {SprintClock} from './sprint/sprint-clock.mts';
import {SprintEvidence} from './sprint/sprint-evidence.mts';
import {SprintRecord} from './sprint/sprint-record.mts';
import {SprintReview} from './sprint/sprint-review.mts';
import {loadSprintSettings} from './sprint/sprint-settings.mts';
import type {Git} from './sprint/sprint-settings.mts';
import {SprintUsage} from './sprint/sprint-usage.mts';
import {Transcripts} from './sprint/transcripts.mts';

export interface SprintIo {
  root?: string;
  now?: Date;
  home?: string;
  print?: (line: string) => void;
  git?: Git;
}

const COMMANDS = ['plan', 'daily', 'review', 'retro'];
const SWITCHES = ['--write', '--all'];
const VALUES = ['--start', '--sprint', '--transcripts'];

export function main(argv: readonly string[], io: SprintIo = {}): number {
  const root = io.root ?? findRoot(import.meta.dirname);
  const now = io.now ?? new Date();
  const home = io.home ?? os.homedir();
  const print = io.print ?? ((line: string) => process.stdout.write(`${line}\n`));
  const git: Git = io.git ?? ((args) => execFileSync('git', args, {cwd: root, encoding: 'utf8'}));
  const script = path.relative(root, fileURLToPath(import.meta.url)) || 'sprint.mts';
  const [command, ...rest] = argv;
  const given = new Map<string, string>();
  const settings = loadSprintSettings(root, io.git);
  const clock = settings.clock;
  const usage = `Usage: node ${script} <plan|daily|review|retro|candidates|check> [--write] [--all] [--start "YYYY-MM-DD HH:MM ${clock.label}"] [--sprint <record>] [--transcripts <folder>]`;
  for (let index = 0; index < rest.length; index += 1) {
    const flag = rest[index];
    const value = rest[index + 1];
    if (SWITCHES.includes(flag)) {
      given.set(flag, 'yes');
    } else if (VALUES.includes(flag) && value !== undefined && !value.startsWith('--')) {
      given.set(flag, value);
      index += 1;
    } else {
      print(VALUES.includes(flag) ? `${flag} needs a value.` : `There is no option "${flag}".`);
      print(usage);
      return 2;
    }
  }
  const option = (name: string): string => given.get(name) ?? '';
  const write = given.has('--write');
  const dir = path.join(root, settings.records);
  const transcripts = option('--transcripts') || Transcripts.directory(home);
  if (command === 'check') {
    const problems = RecordCheck.problems(root, settings);
    (problems.length > 0 ? problems : ['The backlog and the sprint records keep their format.']).forEach((line) => print(line));
    return problems.length > 0 ? 1 : 0;
  }
  if (command === 'candidates') {
    Planning.candidates(root, given.has('--all') ? Infinity : 20, settings).forEach((line) => print(line));
    return 0;
  }
  if (command === undefined || !COMMANDS.includes(command)) {
    print(usage);
    return 2;
  }
  const sprints = SprintRecord.files(dir).map((file) => SprintRecord.read(file, settings));
  const latest = sprints.length > 0 ? sprints[sprints.length - 1] : null;
  if (command === 'plan') {
    if (write && latest && latest.state !== 'closed') {
      print(`Sprint ${SprintRecord.label(latest.number)} is ${latest.state}: close it before the next one is written.`);
      return 1;
    }
    const start = clock.parse(option('--start'));
    if (given.has('--start') && !start) {
      print(`--start "${option('--start')}" is not a time such as "${clock.stamp(clock.weekOf(now).start)}".`);
      return 2;
    }
    const problems = write ? RecordCheck.problems(root, settings) : [];
    if (problems.length > 0) {
      problems.forEach((line) => print(line));
      print('Nothing was written: the records have to keep their format first.');
      return 1;
    }
    const backlog = Backlog.read(path.join(dir, 'backlog.md'), settings);
    const plan = Planning.report({
      now,
      start,
      backlog,
      sprints,
      template: SprintRecord.read(path.join(dir, '_template.md'), settings),
      runs: Transcripts.runs(transcripts, latest && latest.window ? latest.window : {start: new Date(now.getTime() - 2 * SprintClock.WEEK), end: now}, clock),
      types: RecordCheck.types(root, settings),
      settings,
    });
    plan.lines.forEach((line) => print(line));
    if (write && plan.items === 0) {
      print('Nothing is planned, so no record was written.');
      return 1;
    }
    if (write && existsSync(path.join(dir, plan.name))) {
      print(`${path.join(settings.records, plan.name)} is already there, so nothing was written.`);
      return 1;
    }
    if (write) {
      writeFileSync(path.join(dir, plan.name), plan.record);
      writeFileSync(backlog.file, plan.backlog);
      print(`Wrote ${path.join(settings.records, plan.name)} and took its items out of the backlog. Set its goal next.`);
    }
    return 0;
  }
  const named = option('--sprint');
  const sprint = named ? SprintRecord.read(path.resolve(named), settings) : latest;
  if (!sprint || !sprint.window) {
    print('There is no sprint record to read yet: start with plan.');
    return 1;
  }
  const used = new SprintUsage(Transcripts.runs(transcripts, sprint.window, clock), sprint);
  if (command === 'daily') {
    if (sprint.state === 'closed') {
      print(`Sprint ${SprintRecord.label(sprint.number)} is closed: plan the next one.`);
      return 1;
    }
    const daily = DailyScrum.report({sprint, usage: used, now});
    daily.lines.forEach((line) => print(line));
    if (write) {
      writeFileSync(sprint.file, sprint.withDaily(daily.day, daily.entry));
      print(`Wrote the ${daily.day} line to ${path.basename(sprint.file)}.`);
    }
    return 0;
  }
  if (command === 'review') {
    const changelog = settings.releases ? path.join(root, settings.releases.file) : '';
    SprintReview.report({
      sprint,
      usage: used,
      commits: SprintEvidence.commits(sprint.window, git),
      released: settings.releases ? SprintEvidence.released(existsSync(changelog) ? readFileSync(changelog, 'utf8') : '', sprint.window, clock, settings.releases) : null,
      runRecords: settings.runRecords ? SprintEvidence.runRecords(path.join(root, settings.runRecords), sprint.window, clock) : null,
    }).forEach((line) => print(line));
    return 0;
  }
  Retrospective.report({sprint, usage: used}).forEach((line) => print(line));
  return 0;
}

if (import.meta.main) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 2;
  }
}

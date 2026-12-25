import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {PROFILE, amount, fields, inside, kitPaths, known, readProfile, required, text, texts} from '../settings.mts';
import type {Fields} from '../settings.mts';
import type {TableStyle} from './markdown-record.mts';
import {SprintClock} from './sprint-clock.mts';

export const LINES = ['Plan', 'Reserve', 'Main session', 'Untouched'] as const;

export type LineName = (typeof LINES)[number];
export type Git = (args: string[]) => string;

export interface ReleaseSource {
  file: string;
  pattern: RegExp;
}

export interface ExternalChanges {
  prefix: string;
  note: string;
}

export interface ProjectScope {
  roots: string[];
  folders: string[];
}

export interface Session {
  project: string;
  cwd: string;
}

export interface SprintLimits {
  bytes: number;
  ready: number;
  notReady: number;
  items: number;
  doing: number;
  needs: number;
  daily: number;
  review: number;
  retro: number;
  goal: number;
  days: number;
}

export interface SprintPace {
  ahead: number;
  reserveLow: number;
  dayShare: number;
  agents: number;
  wide: number;
  brief: number;
  measured: number;
}

export interface SprintSettings {
  records: string;
  agents: string;
  prefix: string;
  id: RegExp;
  mention: RegExp;
  clock: SprintClock;
  share: number;
  projects: ProjectScope | null;
  paysFor: Record<LineName, string>;
  tables: TableStyle;
  changes: string | null;
  external: ExternalChanges | null;
  releases: ReleaseSource | null;
  runRecords: string | null;
  limits: SprintLimits;
  pace: SprintPace;
}

export interface SettingsContext {
  root: string;
  git?: Git;
}

const LIMITS: SprintLimits = {bytes: 12000, ready: 15, notReady: 25, items: 10, doing: 3, needs: 6, daily: 24, review: 20, retro: 12, goal: 160, days: 14};
const PACE: SprintPace = {ahead: 0.15, reserveLow: 0.75, dayShare: 15, agents: 3, wide: 200000, brief: 5, measured: 3};
const PAYS_FOR: Record<LineName, string> = {
  Plan: 'Agent runs that name an item of the plan',
  Reserve: 'Every other agent run: defects, releases, chores',
  'Main session': 'Main sessions: ceremonies, orchestration, direct work',
  Untouched: 'Nothing: the week ends with it',
};

function numbers<Shape extends object>(value: unknown, defaults: Shape, name: string): Shape {
  const given = fields(value, name);
  const unknown = Object.keys(given).filter((key) => !Object.hasOwn(defaults, key));
  if (unknown.length > 0) {
    throw new Error(`${PROFILE}: ${name} has no setting named ${unknown.join(', ')}`);
  }
  return Object.fromEntries(Object.entries(defaults).map(([key, fallback]) => [key, amount(given[key], fallback, `${name}.${key}`)])) as Shape;
}

export function projectFolder(checkout: string): string {
  return path.resolve(checkout).replace(/[^A-Za-z0-9]/g, '-');
}

export function mainCheckout(root: string, git?: Git): string {
  const ask: Git = git ?? ((args) => execFileSync('git', args, {cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']}));
  try {
    const common = ask(['rev-parse', '--path-format=absolute', '--git-common-dir']).trim();
    return common !== '' && path.basename(common) === '.git' ? path.dirname(common) : root;
  } catch {
    return root;
  }
}

export function checkouts(root: string, git?: Git): string[] {
  const ask: Git = git ?? ((args) => execFileSync('git', args, {cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']}));
  let listed: string[] = [];
  try {
    listed = ask(['worktree', 'list', '--porcelain'])
      .split('\n')
      .filter((line) => line.startsWith('worktree '))
      .map((line) => line.slice('worktree '.length).trim());
  } catch {
    listed = [];
  }
  return [...new Set([mainCheckout(root, git), root, ...listed].map((folder) => path.resolve(folder)))];
}

export function inProject(session: Session, scope: ProjectScope | null): boolean {
  if (scope === null) {
    return true;
  }
  const cwd = session.cwd === '' ? '' : path.resolve(session.cwd);
  return (
    scope.roots.some((root) => (cwd === '' ? session.project === projectFolder(root) : cwd === root || cwd.startsWith(`${root}${path.sep}`))) ||
    scope.folders.some((folder) => (folder.endsWith('*') ? session.project.startsWith(folder.slice(0, -1)) : session.project === folder))
  );
}

function projects(value: unknown, context: SettingsContext): ProjectScope | null {
  if (value === 'all') {
    return null;
  }
  const named = value === undefined || value === null || value === 'repo' ? ['repo'] : texts(value, 'sprint.week.projects');
  if (named.length === 0) {
    throw new Error(`${PROFILE}: sprint.week.projects must be "all", "repo" or a list that names "repo" and transcript folders`);
  }
  return {roots: named.includes('repo') ? checkouts(context.root, context.git) : [], folders: named.filter((name) => name !== 'repo')};
}

function releases(value: unknown): ReleaseSource | null {
  if (value === undefined || value === null) {
    return null;
  }
  const given = fields(value, 'sprint.evidence.releases');
  known(given, ['file', 'pattern'], 'sprint.evidence.releases');
  const source = required(given.pattern, 'sprint.evidence.releases.pattern');
  let pattern: RegExp;
  try {
    pattern = new RegExp(source, 'gm');
  } catch (error) {
    throw new Error(`${PROFILE}: sprint.evidence.releases.pattern is not a regular expression: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!source.includes('(?<version>') || !source.includes('(?<day>')) {
    throw new Error(`${PROFILE}: sprint.evidence.releases.pattern needs the named groups "version" and "day"`);
  }
  return {file: inside(text(given.file, 'CHANGELOG.md', 'sprint.evidence.releases.file'), 'sprint.evidence.releases.file'), pattern};
}

function external(value: unknown): ExternalChanges | null {
  if (value === undefined || value === null) {
    return null;
  }
  const given = fields(value, 'sprint.evidence.external');
  known(given, ['prefix', 'note'], 'sprint.evidence.external');
  return {prefix: required(given.prefix, 'sprint.evidence.external.prefix'), note: required(given.note, 'sprint.evidence.external.note')};
}

function optional(value: unknown, fallback: string | null, name: string): string | null {
  const folder = value === null ? null : text(value, fallback ?? '', name) || null;
  return folder === null ? null : inside(folder, name);
}

export function sprintSettings(profile: Fields, context: SettingsContext): SprintSettings {
  const sprint = fields(profile.sprint === false ? undefined : profile.sprint, 'sprint');
  const paths = kitPaths(profile);
  const zone = fields(sprint.zone, 'sprint.zone');
  const week = fields(sprint.week, 'sprint.week');
  const evidence = fields(sprint.evidence, 'sprint.evidence');
  const pays = fields(sprint.paysFor, 'sprint.paysFor');
  known(sprint, ['prefix', 'tables', 'reset', 'zone', 'week', 'seed', 'limits', 'pace', 'evidence', 'paysFor'], 'sprint');
  known(zone, ['label', 'offsetMinutes'], 'sprint.zone');
  known(week, ['share', 'projects'], 'sprint.week');
  known(evidence, ['changes', 'external', 'releases', 'runRecords'], 'sprint.evidence');
  known(fields(sprint.seed, 'sprint.seed'), ['onePercent', 'basis', 'budget'], 'sprint.seed');
  if ((zone.label === undefined) !== (zone.offsetMinutes === undefined)) {
    throw new Error(`${PROFILE}: sprint.zone needs both "label" and "offsetMinutes", such as {"label": "UTC", "offsetMinutes": 0}`);
  }
  const label = text(zone.label, 'IST', 'sprint.zone.label');
  const offset = zone.offsetMinutes === undefined ? 330 : zone.offsetMinutes;
  if (typeof offset !== 'number') {
    throw new Error(`${PROFILE}: sprint.zone.offsetMinutes must be a number`);
  }
  const prefix = text(sprint.prefix, 'PB', 'sprint.prefix');
  if (!/^[A-Z]{1,4}$/.test(prefix)) {
    throw new Error(`${PROFILE}: sprint.prefix must be one to four capital letters`);
  }
  const share = amount(week.share, 100, 'sprint.week.share');
  if (share > 100) {
    throw new Error(`${PROFILE}: sprint.week.share is a percentage of the week, at most 100`);
  }
  const tables = text(sprint.tables, 'aligned', 'sprint.tables');
  if (tables !== 'aligned' && tables !== 'compact') {
    throw new Error(`${PROFILE}: sprint.tables must be "aligned" or "compact"`);
  }
  const unknown = Object.keys(pays).filter((line) => !(LINES as readonly string[]).includes(line));
  if (unknown.length > 0) {
    throw new Error(`${PROFILE}: sprint.paysFor names ${unknown.join(', ')}, which is not a budget line`);
  }
  return {
    records: paths.sprints,
    agents: paths.agents,
    prefix,
    id: new RegExp(`^${prefix}\\d{3}$`),
    mention: new RegExp(`\\b${prefix}\\d{3}\\b`, 'g'),
    clock: new SprintClock(label, offset, text(sprint.reset, `2026-12-17 11:30 ${label}`, 'sprint.reset')),
    share,
    projects: projects(week.projects, context),
    paysFor: Object.fromEntries(LINES.map((line) => [line, text(pays[line], PAYS_FOR[line], `sprint.paysFor.${line}`)])) as Record<LineName, string>,
    tables,
    changes: optional(evidence.changes, path.join('openspec', 'changes'), 'sprint.evidence.changes'),
    external: external(evidence.external),
    releases: releases(evidence.releases),
    runRecords: optional(evidence.runRecords, null, 'sprint.evidence.runRecords'),
    limits: numbers(sprint.limits, LIMITS, 'sprint.limits'),
    pace: numbers(sprint.pace, PACE, 'sprint.pace'),
  };
}

export function loadSprintSettings(root: string, git?: Git): SprintSettings {
  return sprintSettings(readProfile(root), {root, git});
}

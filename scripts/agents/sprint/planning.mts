import {existsSync, readFileSync, readdirSync} from 'node:fs';
import path from 'node:path';
import {inProject} from './sprint-settings.mts';
import type {SprintSettings} from './sprint-settings.mts';
import type {Backlog, ReadyRow} from './backlog.mts';
import {SprintClock} from './sprint-clock.mts';
import {SprintRecord} from './sprint-record.mts';
import type {BudgetLine, RunCount, RunSize} from './sprint-record.mts';
import {SprintUsage} from './sprint-usage.mts';
import {TokenCount} from './token-count.mts';
import type {Run} from './transcripts.mts';

export interface PlanningInput {
  now: Date;
  start: Date | null;
  backlog: Backlog;
  sprints: readonly SprintRecord[];
  template: SprintRecord;
  runs: readonly Run[];
  types: readonly string[];
  settings: SprintSettings;
}

export interface PlanningReport {
  lines: string[];
  items: number;
  name: string;
  record: string;
  backlog: string;
}

interface Candidate {
  id: string;
  item: string;
  runs: RunCount[];
  from: 'carried' | 'backlog';
}

export class Planning {
  static readonly UNSIZED: RunSize = {standard: 1e6, cap: 5e6, basis: 'no run measured yet'};

  static report({now, start, backlog, sprints, template, runs, types, settings}: PlanningInput): PlanningReport {
    const format = TokenCount.format;
    const clock = settings.clock;
    const previous = sprints.length > 0 ? sprints[sprints.length - 1] : null;
    const base = previous ?? template;
    const window = start ? {start, end: new Date(start.getTime() + SprintClock.WEEK)} : clock.weekOf(now);
    const number = previous ? previous.number + 1 : 1;
    const used = SprintUsage.read(runs);
    const calibrated = previous && previous.limitAtClose && used > 0 ? TokenCount.rounded(used / previous.limitAtClose) : null;
    const onePercent = calibrated ?? base.onePercent;
    const budget = new Map<string, BudgetLine>([...base.budget].map(([line, {share}]) => [line, {share, tokens: (share * settings.share * onePercent) / 100}]));
    const measuredTypes: string[] = [];
    const runSizes = new Map<string, RunSize>(
      [...[...base.runSizes.keys()].filter((type) => types.length === 0 || types.includes(type)), ...types.filter((type) => !base.runSizes.has(type)).sort()].map((type): [string, RunSize] => {
        const carried = base.runSizes.get(type) ?? Planning.UNSIZED;
        const sizes = runs.filter((run) => run.kind === 'agent' && run.type === type && inProject(run, settings.projects)).map((run) => run.read);
        if (sizes.length < settings.pace.measured) {
          return [type, carried];
        }
        const standard = TokenCount.rounded(SprintUsage.median(sizes));
        measuredTypes.push(`${type} ${format(standard)}`);
        return [type, {standard, cap: Math.max(carried.cap, 2 * standard), basis: `median of ${sizes.length} runs to ${clock.day(now)}`}];
      }),
    );
    const cost = (item: {runs: readonly RunCount[]}) =>
      item.runs.reduce((total, run) => {
        const size = runSizes.get(run.type);
        return total + run.count * (size ? size.standard : 0);
      }, 0);
    const carried = previous ? previous.items.filter((item) => SprintRecord.OPEN.includes(item.state)) : [];
    const candidates: Candidate[] = [
      ...carried.map((item): Candidate => ({id: item.id, item: item.item, runs: item.runs, from: 'carried'})),
      ...backlog.ready.map((item): Candidate => ({id: item.id, item: item.item, runs: item.runs, from: 'backlog'})),
    ];
    const line = budget.get('Plan');
    const limit = line ? line.tokens : 0;
    const picked: (Candidate & {total: number})[] = [];
    const unsized = (candidate: Candidate) => candidate.runs.length === 0 || candidate.runs.some((run) => !Number.isInteger(run.count) || run.count < 1 || !runSizes.has(run.type));
    let planned = 0;
    let cut: Candidate | null = null;
    for (const candidate of candidates) {
      if (unsized(candidate) || picked.length >= settings.limits.items || planned + cost(candidate) > limit) {
        cut = candidate;
        break;
      }
      planned += cost(candidate);
      picked.push({...candidate, total: planned});
    }
    const returned: ReadyRow[] = carried
      .filter((item) => !picked.some((chosen) => chosen.id === item.id))
      .map((item) => ({id: item.id, item: item.item, source: `Sprint ${SprintRecord.label(previous ? previous.number : 0)}, not finished`, runs: item.runs}));
    const taken = [...backlog.ids, ...sprints.flatMap((sprint) => sprint.items.map((item) => item.id))]
      .map((id) => Number(String(id).slice(settings.prefix.length)))
      .filter(Number.isFinite);
    const file = `${clock.day(window.start)}-sprint-${SprintRecord.label(number)}.md`;
    const share = settings.share === 100 ? '' : `, from ${settings.share}% of the week`;
    const lines = [
      `Sprint ${SprintRecord.label(number)} would run ${clock.stamp(window.start)} to ${clock.stamp(window.end)}.`,
      calibrated && previous
        ? `One percent of the week: ${format(onePercent)} read tokens, measured over sprint ${SprintRecord.label(previous.number)}: ${format(used)} at ${previous.limitAtClose}%.`
        : `One percent of the week: ${format(onePercent)} read tokens, carried: no reading of the limit at the last close.`,
      `Budget: ${[...budget].map(([name, {tokens}]) => `${name} ${format(tokens)}`).join(', ')}${share}.`,
      `Run sizes measured again: ${measuredTypes.join(', ') || 'none'}; the rest carried.`,
      ...(candidates.length > 0
        ? [
            "Plan, in the Product Owner's order:",
            ...picked.map((item) => `  ${item.id} ${item.from}: ${item.item} = ${format(cost(item))}, running total ${format(item.total)}`),
            cut && unsized(cut)
              ? `Cut line: ${cut.id} is sized "${SprintRecord.sized(cut.runs)}", which is not runs of agent types with a run size, such as "${[...runSizes.keys()][0] ?? 'engineer'} 1"; items: ${picked.length}.`
              : cut
                ? `Cut line: ${cut.id} needs ${format(cost(cut))} and ${format(planned)} of ${format(limit)} is planned; items: ${picked.length}.`
              : `Everything ready fits: ${format(planned)} of ${format(limit)} planned; items: ${picked.length}.`,
            ...(returned.length > 0 ? [`Back to the top of the backlog: ${returned.map((item) => item.id).join(', ')}.`] : []),
          ]
        : ['Plan: no row is ready, so refine the backlog first.']),
      `Items not ready: ${backlog.notReady.length}.`,
      `Next free ID: ${settings.prefix}${String(Math.max(0, ...taken) + 1).padStart(3, '0')}.`,
    ];
    return {
      lines,
      items: picked.length,
      name: file,
      record: SprintRecord.draft(
        {
          number,
          goal: SprintRecord.GOAL,
          window,
          share: settings.share,
          onePercent,
          budget,
          runSizes,
          items: picked.map((item) => ({id: item.id, item: item.item, runs: item.runs, state: 'todo', evidence: ''})),
        },
        settings,
      ),
      backlog: backlog.without(
        picked.map((item) => item.id),
        returned,
      ),
    };
  }

  static candidates(root: string, listed: number, settings: SprintSettings): string[] {
    if (settings.changes === null) {
      return ['This repository keeps no OpenSpec changes.'];
    }
    const dir = path.join(root, settings.changes);
    const count = (text: string, mark: string) => (text.match(new RegExp(`^\\s*- \\[${mark}\\]`, 'gim')) ?? []).length;
    const changes = (existsSync(dir) ? readdirSync(dir, {withFileTypes: true}) : [])
      .filter((entry) => entry.isDirectory() && entry.name !== 'archive')
      .map((entry) => {
        const file = path.join(dir, entry.name, 'tasks.md');
        const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
        return {name: entry.name, open: count(text, ' '), done: count(text, 'x')};
      })
      .sort((a, b) => b.open - a.open || (a.name < b.name ? -1 : 1));
    const open = changes.filter((change) => change.open > 0);
    const finished = changes.filter((change) => change.open === 0);
    const external = settings.external;
    return [
      `OpenSpec changes with open tasks: ${open.length}; with none: ${finished.length}.`,
      ...open
        .slice(0, listed)
        .map((change) => `  ${String(change.open).padStart(3)} open, ${String(change.done).padStart(3)} done  ${change.name}${external && change.name.startsWith(external.prefix) ? `  (${external.note})` : ''}`),
      ...(open.length > listed ? [`  and ${open.length - listed} more: add --all`] : []),
      `No open task: ${finished.map((change) => change.name).join(', ') || 'none'}.`,
    ];
  }
}

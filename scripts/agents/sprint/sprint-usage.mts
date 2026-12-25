import {inProject} from './sprint-settings.mts';
import type {SprintSettings} from './sprint-settings.mts';
import type {SprintRecord} from './sprint-record.mts';
import type {Run} from './transcripts.mts';

export interface UsedRun extends Run {
  item: string;
}

export interface TypeUsage {
  runs: number;
  read: number;
  median: number;
  largest: number;
}

export interface ItemUsage {
  read: number;
  runs: string;
}

export class SprintUsage {
  readonly sprint: SprintRecord;
  readonly scoped: boolean;
  readonly runs: UsedRun[];
  readonly agents: UsedRun[];
  readonly untagged: UsedRun[];
  readonly lanes: Map<string, number>;
  readonly total: number;
  readonly everything: number;
  readonly calls: number;
  readonly overCap: UsedRun[];
  readonly wide: UsedRun[];
  readonly peakAgents: number;
  readonly days = new Map<string, number>();
  readonly fable: {runs: number; read: number};

  constructor(runs: readonly Run[], sprint: SprintRecord) {
    const settings = sprint.settings;
    const ids = new Set(sprint.items.map((item) => item.id));
    const largestFirst = (a: Run, b: Run) => b.read - a.read;
    this.sprint = sprint;
    this.scoped = settings.projects !== null;
    this.everything = SprintUsage.read(runs);
    this.runs = runs.filter((run) => inProject(run, settings.projects)).map((run) => ({...run, item: run.kind === 'agent' ? SprintUsage.item(run, ids, settings) : ''}));
    this.agents = this.runs.filter((run) => run.kind === 'agent');
    this.untagged = this.agents.filter((run) => run.item === '').sort(largestFirst);
    this.lanes = new Map([
      ['Plan', SprintUsage.read(this.agents.filter((run) => run.item !== ''))],
      ['Reserve', SprintUsage.read(this.untagged)],
      ['Main session', SprintUsage.read(this.runs.filter((run) => run.kind === 'main'))],
    ]);
    this.total = SprintUsage.read(this.runs);
    this.calls = this.runs.reduce((total, run) => total + run.calls, 0);
    this.overCap = this.agents
      .filter((run) => {
        const size = sprint.runSizes.get(run.type);
        return size ? run.read > size.cap : false;
      })
      .sort(largestFirst);
    this.wide = this.agents.filter((run) => run.peak > settings.pace.wide).sort((a, b) => b.peak - a.peak);
    this.peakAgents = SprintUsage.overlap(this.agents);
    for (const run of this.runs) {
      for (const [day, read] of run.days) {
        this.days.set(day, (this.days.get(day) ?? 0) + read);
      }
    }
    const fable = this.runs.filter((run) => [...run.models].some((model) => model.includes('fable')));
    this.fable = {runs: fable.length, read: SprintUsage.read(fable)};
  }

  static read(runs: readonly Run[]): number {
    return runs.reduce((total, run) => total + run.read, 0);
  }

  static item(run: Run, ids: ReadonlySet<string>, settings: SprintSettings): string {
    const brief = run.prompt.split('\n').slice(0, settings.pace.brief).join(' ');
    const named = `${run.description} ${brief}`.match(settings.mention);
    return (named ?? []).find((id) => ids.has(id)) ?? '';
  }

  static overlap(agents: readonly Run[]): number {
    const events = agents.flatMap((run) => [
      [run.first.getTime(), 1],
      [run.last.getTime(), -1],
    ]);
    events.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
    let running = 0;
    let peak = 0;
    for (const [, step] of events) {
      running += step;
      peak = Math.max(peak, running);
    }
    return peak;
  }

  static median(numbers: readonly number[]): number {
    const sorted = [...numbers].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    if (sorted.length === 0) {
      return 0;
    }
    return sorted.length % 2 === 1 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
  }

  static label(run: UsedRun): string {
    const words = (run.description || run.prompt.split('\n')[0]).slice(0, 60);
    return `${run.type} ${run.item || `"${words}"`}`;
  }

  percent(tokens: number): number {
    return this.sprint.onePercent > 0 ? tokens / this.sprint.onePercent : 0;
  }

  byType(): Map<string, TypeUsage> {
    const types = new Map<string, number[]>();
    for (const run of this.agents) {
      types.set(run.type, [...(types.get(run.type) ?? []), run.read]);
    }
    return new Map(
      [...types]
        .map(([type, sizes]): [string, TypeUsage] => [type, {runs: sizes.length, read: sizes.reduce((total, size) => total + size, 0), median: SprintUsage.median(sizes), largest: Math.max(...sizes)}])
        .sort((a, b) => b[1].read - a[1].read),
    );
  }

  ofItem(id: string): ItemUsage {
    const runs = this.agents.filter((run) => run.item === id);
    const types = new Map<string, number>();
    for (const run of runs) {
      types.set(run.type, (types.get(run.type) ?? 0) + 1);
    }
    return {read: SprintUsage.read(runs), runs: [...types].map(([type, count]) => `${type} ${count}`).join(', ')};
  }
}

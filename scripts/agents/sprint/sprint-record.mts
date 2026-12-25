import {existsSync, readFileSync, readdirSync} from 'node:fs';
import path from 'node:path';
import type {SprintSettings} from './sprint-settings.mts';
import {MarkdownRecord} from './markdown-record.mts';
import type {SprintWindow} from './sprint-clock.mts';
import {TokenCount} from './token-count.mts';

export interface RunCount {
  type: string;
  count: number;
}

export interface PlanItem {
  id: string;
  item: string;
  runs: RunCount[];
  state: string;
  evidence: string;
}

export interface BudgetLine {
  share: number;
  tokens: number;
}

export interface RunSize {
  standard: number;
  cap: number;
  basis: string;
}

export interface SprintDraft {
  number: number;
  goal: string;
  window: SprintWindow;
  share: number;
  onePercent: number;
  budget: ReadonlyMap<string, BudgetLine>;
  runSizes: ReadonlyMap<string, RunSize>;
  items: readonly PlanItem[];
}

export class SprintRecord {
  static readonly NAME = /^(\d{4}-\d{2}-\d{2})-sprint-(\d{2})\.md$/;
  static readonly STATES = ['todo', 'doing', 'blocked', 'done', 'shipped', 'dropped'];
  static readonly OPEN = ['todo', 'doing', 'blocked'];
  static readonly FINISHED = ['done', 'shipped'];
  static readonly GOAL = 'set the goal here';

  readonly file: string;
  readonly settings: SprintSettings;
  readonly record: MarkdownRecord;
  readonly number: number;
  readonly goal: string;
  readonly state: string;
  readonly window: SprintWindow | null;
  readonly share: number;
  readonly onePercent: number;
  readonly limitAtClose: number | null;
  readonly budget: Map<string, BudgetLine>;
  readonly runSizes: Map<string, RunSize>;
  readonly items: PlanItem[];
  readonly needs: string[];

  constructor(file: string, text: string, settings: SprintSettings) {
    const record = new MarkdownRecord(text);
    const title = /^Sprint (\d+): (.+)$/.exec(record.title);
    const limit = /(\d+(?:\.\d+)?)%/.exec(record.field('Limit used at close'));
    const share = record.field('Share of the week');
    this.file = file;
    this.settings = settings;
    this.record = record;
    this.number = title ? Number(title[1]) : NaN;
    this.goal = title ? title[2] : '';
    this.state = record.field('State');
    this.window = settings.clock.window(record.field('Window'));
    this.share = share === '' ? 100 : Number(share.replace(/%$/, ''));
    this.onePercent = TokenCount.parse(record.field('One percent of the week').split(' ')[0]);
    this.limitAtClose = limit ? Number(limit[1]) : null;
    this.budget = new Map(record.table('Budget').map((row) => [row.Line, {share: Number(String(row.Share).replace(/%$/, '')), tokens: TokenCount.parse(row['Read tokens'])}]));
    this.runSizes = new Map(record.table('Run sizes').map((row) => [row.Type, {standard: TokenCount.parse(row['Standard run']), cap: TokenCount.parse(row.Cap), basis: row.Basis}]));
    this.items = record.table('Plan').map((row) => ({id: row.ID, item: row.Item, runs: SprintRecord.runs(row.Runs), state: row.State, evidence: row.Evidence}));
    this.needs = record.bullets('Needs the Product Owner').filter((need) => need !== 'Nothing.');
  }

  static read(file: string, settings: SprintSettings): SprintRecord {
    return new SprintRecord(file, readFileSync(file, 'utf8'), settings);
  }

  static files(dir: string): string[] {
    if (!existsSync(dir)) {
      return [];
    }
    return readdirSync(dir)
      .filter((name) => SprintRecord.NAME.test(name))
      .sort()
      .map((name) => path.join(dir, name));
  }

  static runs(text: string | null | undefined): RunCount[] {
    return String(text ?? '')
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const match = /^([A-Za-z][A-Za-z-]*) (\d+)$/.exec(part);
        return match ? {type: match[1], count: Number(match[2])} : {type: part, count: NaN};
      });
  }

  static sized(runs: readonly RunCount[]): string {
    return runs.map((run) => `${run.type} ${run.count}`).join(', ');
  }

  static label(number: number): string {
    return String(number).padStart(2, '0');
  }

  static draft(values: SprintDraft, settings: SprintSettings): string {
    const format = TokenCount.format;
    const table = (header: string[], rows: string[][]) => MarkdownRecord.tableLines(header, rows, settings.tables);
    return [
      `# Sprint ${SprintRecord.label(values.number)}: ${values.goal}`,
      '',
      '- State: planned',
      `- Window: ${settings.clock.stamp(values.window.start)} to ${settings.clock.stamp(values.window.end)}`,
      ...(values.share === 100 ? [] : [`- Share of the week: ${values.share}%`]),
      `- One percent of the week: ${format(values.onePercent)} read tokens`,
      '- Limit used at close: not read yet',
      '',
      '## Budget',
      '',
      ...table(
        ['Line', 'Share', 'Read tokens', 'Pays for'],
        [...values.budget].map(([line, {share, tokens}]) => [line, `${share}%`, format(tokens), (settings.paysFor as Record<string, string | undefined>)[line] ?? '']),
      ),
      '',
      '## Run sizes',
      '',
      ...table(
        ['Type', 'Standard run', 'Cap', 'Basis'],
        [...values.runSizes].map(([type, size]) => [type, format(size.standard), format(size.cap), size.basis]),
      ),
      '',
      '## Plan',
      '',
      ...table(
        ['ID', 'Item', 'Runs', 'State', 'Evidence'],
        values.items.map((item) => [item.id, item.item, SprintRecord.sized(item.runs), item.state, item.evidence]),
      ),
      '',
      '## Needs the Product Owner',
      '',
      '- Nothing.',
      '',
      '## Daily scrum',
      '',
      '## Review',
      '',
      '## Retro',
      '',
    ].join('\n');
  }

  planned(item: PlanItem): number {
    return item.runs.reduce((total, run) => {
      const size = this.runSizes.get(run.type);
      return total + run.count * (size ? size.standard : 0);
    }, 0);
  }

  lineTokens(share: number): number {
    return (share * this.share * this.onePercent) / 100;
  }

  withDaily(day: string, entry: string): string {
    const prefix = `- ${day}: `;
    const lines = this.record.lines('Daily scrum');
    const old = lines.find((line) => line.startsWith(prefix));
    const note = old && old.includes(' Note: ') ? old.slice(old.indexOf(' Note: ')) : '';
    return this.record.withSection('Daily scrum', [...lines.filter((line) => line !== old), `${prefix}${entry}${note}`]);
  }
}

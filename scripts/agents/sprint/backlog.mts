import {readFileSync} from 'node:fs';
import type {SprintSettings} from './sprint-settings.mts';
import {MarkdownRecord} from './markdown-record.mts';
import {SprintRecord} from './sprint-record.mts';
import type {RunCount} from './sprint-record.mts';

export interface ReadyRow {
  id: string;
  item: string;
  source: string;
  runs: RunCount[];
}

export interface WaitingRow {
  id: string;
  item: string;
  source: string;
  missing: string;
}

export class Backlog {
  static readonly READY = ['ID', 'Item', 'Source', 'Runs'];
  static readonly NOT_READY = ['ID', 'Item', 'Source', 'Missing'];

  readonly file: string;
  readonly settings: SprintSettings;
  readonly record: MarkdownRecord;
  readonly ready: ReadyRow[];
  readonly notReady: WaitingRow[];
  readonly columns: string[];
  private readonly cells: Record<string, string>[];

  constructor(file: string, text: string, settings: SprintSettings) {
    const record = new MarkdownRecord(text);
    this.file = file;
    this.settings = settings;
    this.record = record;
    const header = record.lines('Ready').find((line) => line.startsWith('|'));
    const named = header ? MarkdownRecord.cells(header) : [];
    this.columns = [...Backlog.READY, ...named.filter((name) => !Backlog.READY.includes(name))];
    this.cells = record.table('Ready');
    this.ready = this.cells.map((row) => ({id: row.ID, item: row.Item, source: row.Source, runs: SprintRecord.runs(row.Runs)}));
    this.notReady = record.table('Not ready').map((row) => ({id: row.ID, item: row.Item, source: row.Source, missing: row.Missing}));
  }

  static read(file: string, settings: SprintSettings): Backlog {
    return new Backlog(file, readFileSync(file, 'utf8'), settings);
  }

  get ids(): string[] {
    return [...this.ready, ...this.notReady].map((entry) => entry.id);
  }

  without(ids: readonly string[], first: readonly ReadyRow[] = []): string {
    const written = (entry: ReadyRow): Record<string, string> => ({ID: entry.id, Item: entry.item, Source: entry.source, Runs: SprintRecord.sized(entry.runs)});
    const rows = [...first.map(written), ...this.cells.filter((_row, index) => !ids.includes(this.ready[index].id))];
    const table = MarkdownRecord.tableLines(
      this.columns,
      rows.map((row) => this.columns.map((name) => row[name] ?? '')),
      this.settings.tables,
    );
    const section = this.record.sections.get('Ready') ?? [];
    const top = section.findIndex((line) => line.startsWith('|'));
    const bottom = section.findLastIndex((line) => line.startsWith('|'));
    const body = top < 0 ? [...section, '', ...table] : [...section.slice(0, top), ...table, ...section.slice(bottom + 1)];
    const from = body.findIndex((line) => line.trim() !== '');
    const to = body.findLastIndex((line) => line.trim() !== '');
    return this.record.withSection('Ready', from < 0 ? [] : body.slice(from, to + 1));
  }
}

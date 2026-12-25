import {closeSync, existsSync, openSync, readFileSync, readSync, readdirSync, statSync} from 'node:fs';
import type {Dirent} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {StringDecoder} from 'node:string_decoder';
import {isFields} from '../settings.mts';
import type {Fields} from '../settings.mts';
import type {SprintClock, SprintWindow} from './sprint-clock.mts';

export interface Run {
  kind: 'agent' | 'main';
  type: string;
  project: string;
  cwd: string;
  description: string;
  prompt: string;
  models: Set<string>;
  calls: number;
  read: number;
  output: number;
  peak: number;
  first: Date;
  last: Date;
  days: Map<string, number>;
}

interface Tally {
  type: string;
  cwd: string;
  prompt: string | null;
  calls: number;
  read: number;
  output: number;
  peak: number;
  first: Date | null;
  last: Date | null;
}

function count(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

export class Transcripts {
  static directory(home: string = os.homedir()): string {
    return path.join(home, '.claude', 'projects');
  }

  static files(dir: string): string[] {
    const found: string[] = [];
    const list = (folder: string): Dirent[] => {
      try {
        return readdirSync(folder, {withFileTypes: true});
      } catch {
        return [];
      }
    };
    const walk = (folder: string): void => {
      const entries = list(folder).sort((a, b) => (a.name < b.name ? -1 : 1));
      for (const entry of entries) {
        const file = path.join(folder, entry.name);
        if (entry.isDirectory()) {
          walk(file);
        } else if (entry.name.endsWith('.jsonl')) {
          found.push(file);
        }
      }
    };
    if (existsSync(dir)) {
      walk(dir);
    }
    return found;
  }

  static eachLine(file: string, visit: (line: string) => void): void {
    const descriptor = openSync(file, 'r');
    const buffer = Buffer.alloc(1024 * 1024);
    const decoder = new StringDecoder('utf8');
    let rest = '';
    try {
      for (;;) {
        const read = readSync(descriptor, buffer, 0, buffer.length, null);
        if (read === 0) {
          break;
        }
        const chunk = decoder.write(buffer.subarray(0, read));
        if (!chunk.includes('\n')) {
          rest += chunk;
          continue;
        }
        const lines = (rest + chunk).split('\n');
        rest = lines.pop() ?? '';
        lines.forEach((line) => visit(line));
      }
      if (rest !== '') {
        visit(rest);
      }
    } finally {
      closeSync(descriptor);
    }
  }

  static meta(file: string): Fields {
    try {
      const parsed: unknown = JSON.parse(readFileSync(`${file.slice(0, -'.jsonl'.length)}.meta.json`, 'utf8'));
      return isFields(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }

  static prompt(row: Fields): string {
    const content = isFields(row.message) ? row.message.content : '';
    if (typeof content === 'string') {
      return content;
    }
    const part = (Array.isArray(content) ? content : []).find((candidate: unknown) => isFields(candidate) && candidate.type === 'text');
    return isFields(part) ? String(part.text ?? '') : '';
  }

  static project(dir: string, file: string): string {
    return path.relative(dir, file).split(path.sep)[0] ?? '';
  }

  static runs(dir: string, window: SprintWindow, clock: SprintClock): Run[] {
    const seen = new Set<string>();
    const runs: Run[] = [];
    for (const file of Transcripts.files(dir)) {
      let changed = 0;
      try {
        changed = statSync(file).mtimeMs;
      } catch {
        continue;
      }
      if (changed < window.start.getTime()) {
        continue;
      }
      const agent = file.split(path.sep).includes('subagents');
      const meta = agent ? Transcripts.meta(file) : {};
      const tally: Tally = {type: agent ? String(meta.agentType ?? '') : 'main', cwd: '', prompt: null, calls: 0, read: 0, output: 0, peak: 0, first: null, last: null};
      const models = new Set<string>();
      const days = new Map<string, number>();
      Transcripts.eachLine(file, (line) => {
        const wanted = line.includes('"usage"') || (tally.prompt === null && line.includes('"user"'));
        if (!wanted) {
          return;
        }
        let row: unknown;
        try {
          row = JSON.parse(line);
        } catch {
          return;
        }
        if (!isFields(row)) {
          return;
        }
        if (tally.cwd === '' && typeof row.cwd === 'string') {
          tally.cwd = row.cwd;
        }
        if (row.type === 'user' && tally.prompt === null) {
          tally.prompt = Transcripts.prompt(row).slice(0, 300);
        }
        const message = row.type === 'assistant' && isFields(row.message) ? row.message : null;
        const usage = message && isFields(message.usage) ? message.usage : null;
        const id = message ? String(message.id || row.uuid || '') : '';
        const time = new Date(typeof row.timestamp === 'string' ? row.timestamp : '');
        if (!message || !usage || !id || seen.has(id) || Number.isNaN(time.getTime()) || time < window.start || time >= window.end) {
          return;
        }
        seen.add(id);
        const tokens = count(usage.input_tokens) + count(usage.cache_creation_input_tokens) + count(usage.cache_read_input_tokens);
        const day = clock.day(time);
        tally.calls += 1;
        tally.read += tokens;
        tally.output += count(usage.output_tokens);
        tally.peak = Math.max(tally.peak, tokens);
        tally.first = tally.first ?? time;
        tally.last = time;
        days.set(day, (days.get(day) ?? 0) + tokens);
        if (typeof message.model === 'string' && message.model !== '' && message.model !== '<synthetic>') {
          models.add(message.model);
        }
        if (agent && tally.type === '') {
          tally.type = String(row.attributionAgent ?? '');
        }
      });
      if (tally.calls > 0 && tally.first && tally.last) {
        runs.push({
          kind: agent ? 'agent' : 'main',
          type: tally.type || 'agent',
          project: Transcripts.project(dir, file),
          cwd: tally.cwd,
          description: String(meta.description ?? ''),
          prompt: tally.prompt ?? '',
          models,
          calls: tally.calls,
          read: tally.read,
          output: tally.output,
          peak: tally.peak,
          first: tally.first,
          last: tally.last,
          days,
        });
      }
    }
    return runs;
  }
}

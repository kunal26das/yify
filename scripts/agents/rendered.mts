import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {PROFILE, isFields} from './settings.mts';

export const LOCK = path.join('.agents', 'kit.lock.json');

const FENCE = /^\s*(```|~~~)/;

export interface Lock {
  files: Map<string, string>;
  seeds: Map<string, string>;
}

export interface SectionExtent {
  start: number;
  end: number;
  marked: boolean;
}

export function unix(content: string): string {
  return content.replace(/\r\n/g, '\n');
}

export function hash(content: string): string {
  return createHash('sha256').update(unix(content)).digest('hex');
}

export function sectionEnd(heading: string): string {
  return `<!-- agent-kit: end of "${heading}" -->`;
}

export function sectionExtent(lines: readonly string[], heading: string): SectionExtent | null {
  const title = `## ${heading}`;
  const marker = sectionEnd(heading);
  let fenced = false;
  let start = -1;
  let next = -1;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (FENCE.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (fenced) {
      continue;
    }
    if (start < 0) {
      if (line.trimEnd() === title) {
        start = index;
      }
    } else if (line.trim() === marker) {
      return {start, end: index, marked: true};
    } else if (next < 0 && /^#{1,2} /.test(line)) {
      next = index;
    }
  }
  return start < 0 ? null : {start, end: next < 0 ? lines.length : next, marked: false};
}

export function sectionBody(text: string, heading: string): string | null {
  const lines = unix(text).split('\n');
  const found = sectionExtent(lines, heading);
  if (!found) {
    return null;
  }
  let first = found.start + 1;
  let last = found.end;
  while (first < last && lines[first].trim() === '') {
    first += 1;
  }
  while (last > first && lines[last - 1].trim() === '') {
    last -= 1;
  }
  return lines.slice(first, last).join('\n');
}

function entries(value: unknown): Map<string, string> {
  return new Map(Object.entries(isFields(value) ? value : {}).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
}

export function readLock(root: string): Lock | null {
  const file = path.join(root, LOCK);
  if (!fs.existsSync(file)) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`${LOCK} is not JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  const lock = isFields(parsed) ? parsed : {};
  return {files: entries(lock.files), seeds: entries(lock.seeds)};
}

export function lockedPart(name: string): {file: string; heading: string | null} {
  const at = name.indexOf('#');
  return at < 0 ? {file: name, heading: null} : {file: name.slice(0, at), heading: name.slice(at + 1)};
}

export function renderedProblems(root: string): string[] {
  const lock = readLock(root);
  if (lock === null) {
    return [`${LOCK} is missing, so nothing shows which files the kit wrote. Apply the kit again.`];
  }
  const problems: string[] = [];
  const again = `It is rendered from ${PROFILE}: make the change in the profile, then apply the kit with --force, which writes it again.`;
  for (const [name, locked] of lock.files) {
    const {file, heading} = lockedPart(name);
    const full = path.join(root, file);
    if (!fs.existsSync(full)) {
      problems.push(`${file} is missing, and the kit's lock lists it. Apply the kit again, with --prune if the profile no longer asks for it.`);
      continue;
    }
    const content = fs.readFileSync(full, 'utf8');
    if (heading === null) {
      if (hash(content) !== locked) {
        problems.push(`${file} is not what the kit wrote. ${again}`);
      }
      continue;
    }
    const body = sectionBody(content, heading);
    if (body === null) {
      problems.push(`${file} has no "${heading}" section, and the kit's lock lists it. Apply the kit again, with --prune if the profile no longer asks for it.`);
    } else if (hash(body) !== locked) {
      problems.push(`"${heading}" in ${file} is not what the kit wrote. ${again}`);
    }
  }
  return problems;
}

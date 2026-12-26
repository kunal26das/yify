import {existsSync, readFileSync} from 'node:fs';
import path from 'node:path';

export const PROFILE = path.join('.agents', 'kit.json');
export const CLAUDE_SETTINGS = path.join('.claude', 'settings.json');

const RULE = /^[A-Za-z_*][\w*-]*(?:\(.+\))?$/;

export type Fields = Record<string, unknown>;

export function isFields(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function fields(value: unknown, name: string): Fields {
  if (value === undefined || value === null) {
    return {};
  }
  if (!isFields(value)) {
    throw new Error(`${PROFILE}: ${name} must be an object`);
  }
  return value;
}

export function text(value: unknown, fallback: string, name: string): string {
  if (value === undefined || value === null) {
    return fallback;
  }
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`${PROFILE}: ${name} must be a non-empty string`);
  }
  return value;
}

export function required(value: unknown, name: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`${PROFILE}: ${name} must be a non-empty string`);
  }
  return value;
}

export function amount(value: unknown, fallback: number, name: string): number {
  if (value === undefined || value === null) {
    return fallback;
  }
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new Error(`${PROFILE}: ${name} must be a number above zero`);
  }
  return value;
}

export function known(given: Fields, allowed: readonly string[], name: string): void {
  const unknown = Object.keys(given).filter((key) => !allowed.includes(key));
  if (unknown.length > 0) {
    throw new Error(`${PROFILE}: ${name} has no field named ${unknown.join(', ')}. Its fields are ${allowed.join(', ')}`);
  }
}

export function inside(value: string, name: string): string {
  const cleaned = value.replace(/^(?:\.[\\/])+/, '').replace(/[\\/]+$/, '');
  if (cleaned === '' || path.isAbsolute(cleaned) || /^[A-Za-z]:/.test(cleaned) || cleaned.split(/[\\/]/).some((part) => part === '..' || part === '')) {
    throw new Error(`${PROFILE}: ${name} must be a path inside the repository, written from its root without ".."`);
  }
  return cleaned;
}

export function texts(value: unknown, name: string): string[] {
  if (value === undefined || value === null) {
    return [];
  }
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string' || entry.trim() === '')) {
    throw new Error(`${PROFILE}: ${name} must be a list of non-empty strings`);
  }
  return value;
}

export function askRules(profile: Fields): string[] {
  const permissions = fields(profile.permissions, 'permissions');
  known(permissions, ['ask'], 'permissions');
  const rules = texts(permissions.ask, 'permissions.ask');
  rules.forEach((rule, index) => {
    if (!RULE.test(rule)) {
      throw new Error(`${PROFILE}: permissions.ask[${index}] must be a Claude Code permission rule on one line, such as "Bash(gh pr merge *)" or "mcp__github__merge_pull_request"`);
    }
  });
  return [...new Set(rules)];
}

export function findRoot(from: string): string {
  let folder = path.resolve(from);
  for (;;) {
    if (existsSync(path.join(folder, PROFILE))) {
      return folder;
    }
    const parent = path.dirname(folder);
    if (parent === folder) {
      throw new Error(`No ${PROFILE} at or above ${path.resolve(from)}`);
    }
    folder = parent;
  }
}

export function readProfile(root: string): Fields {
  const file = path.join(root, PROFILE);
  if (!existsSync(file)) {
    return {};
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`${PROFILE} is not JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  return fields(parsed, 'the profile');
}

export interface KitPaths {
  agents: string;
  skills: string;
  sprints: string;
  workflows: string;
  templates: string;
  tooling: string;
  tests: string;
}

export function kitPaths(profile: Fields): KitPaths {
  const paths = fields(profile.paths, 'paths');
  const defaults: KitPaths = {
    agents: path.join('.claude', 'agents'),
    skills: path.join('.agents', 'skills'),
    sprints: path.join('docs', 'sprints'),
    workflows: path.join('docs', 'agent-workflows.md'),
    templates: path.join('docs', 'templates'),
    tooling: path.join('scripts', 'agents'),
    tests: path.join('tests', 'agents'),
  };
  known(paths, Object.keys(defaults), 'paths');
  return Object.fromEntries(Object.entries(defaults).map(([key, fallback]) => [key, inside(text(paths[key], fallback, `paths.${key}`), `paths.${key}`)])) as unknown as KitPaths;
}

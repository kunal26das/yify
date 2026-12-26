import {existsSync, readFileSync, readdirSync, statSync} from 'node:fs';
import path from 'node:path';
import {renderedProblems, sectionExtent} from './rendered.mts';
import {CLAUDE_SETTINGS, PROFILE, askRules, fields, findRoot, inside, isFields, kitPaths, known, readProfile, text, texts} from './settings.mts';
import type {Fields} from './settings.mts';

export interface GuidanceSettings {
  files: string[];
  agents: string;
  skills: string;
  slug: string;
  table: string | null;
  heading: string;
  scripts: 'yarn' | 'npm' | null;
  manifest: string;
  models: string[];
  efforts: string[];
}

export interface Frontmatter {
  values: Map<string, string>;
  lists: Map<string, string[]>;
  body: string;
}

const MODELS = ['opus', 'sonnet', 'haiku', 'fable'];
const EFFORTS = ['low', 'medium', 'high'];
const HEADING = 'Delegating to subagents';
const DESCRIPTION = 1024;
const BUILT_IN = new Set(
  'add audit autoclean bin cache check config create dedupe dlx exec generate-lock-entry global help import info init install licenses link list login logout node outdated owner pack policies publish remove run self-update set tag team unlink unplug upgrade upgrade-interactive up version versions why workspace workspaces'.split(
    ' ',
  ),
);

export function guidanceSettings(profile: Fields): GuidanceSettings {
  const paths = kitPaths(profile);
  const project = fields(profile.project, 'project');
  const guidance = fields(profile.guidance, 'guidance');
  known(guidance, ['scripts', 'files', 'table', 'heading', 'manifest', 'models', 'efforts'], 'guidance');
  const slug = text(project.slug, 'project', 'project.slug');
  const scripts = guidance.scripts === undefined || guidance.scripts === null ? null : text(guidance.scripts, '', 'guidance.scripts');
  if (scripts !== null && scripts !== 'yarn' && scripts !== 'npm') {
    throw new Error(`${PROFILE}: guidance.scripts must be "yarn" or "npm"`);
  }
  return {
    files: ['AGENTS.md', 'CLAUDE.md', paths.agents, paths.workflows, paths.templates, paths.sprints, ...texts(guidance.files, 'guidance.files').map((file, index) => inside(file, `guidance.files[${index}]`))],
    agents: paths.agents,
    skills: paths.skills,
    slug,
    table: guidance.table === null ? null : inside(text(guidance.table, 'CLAUDE.md', 'guidance.table'), 'guidance.table'),
    heading: text(guidance.heading, HEADING, 'guidance.heading'),
    scripts,
    manifest: inside(text(guidance.manifest, 'package.json', 'guidance.manifest'), 'guidance.manifest'),
    models: guidance.models === undefined ? MODELS : texts(guidance.models, 'guidance.models'),
    efforts: guidance.efforts === undefined ? EFFORTS : texts(guidance.efforts, 'guidance.efforts'),
  };
}

export function frontmatter(source: string): Frontmatter | null {
  const match = /^---\n([\s\S]*?)\n---\n?/.exec(source);
  if (!match) {
    return null;
  }
  const values = new Map<string, string>();
  const lists = new Map<string, string[]>();
  let list: string[] | null = null;
  for (const line of match[1].split('\n')) {
    const item = /^\s+-\s+(.*)$/.exec(line);
    const pair = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (item && list) {
      list.push(item[1].trim());
    } else if (pair) {
      const value = pair[2].trim().replace(/^(['"])(.*)\1$/, '$2');
      values.set(pair[1], value);
      list = value === '' ? [] : null;
      if (list) {
        lists.set(pair[1], list);
      }
    }
  }
  return {values, lists, body: source.slice(match[0].length)};
}

export function tools(matter: Frontmatter): string[] {
  const listed = matter.lists.get('tools') ?? [];
  const inline = (matter.values.get('tools') ?? '')
    .split(',')
    .map((tool) => tool.trim())
    .filter(Boolean);
  return listed.length > 0 ? listed : inline;
}

export function prose(source: string): string {
  let fenced = false;
  return source
    .split('\n')
    .map((line) => {
      if (/^\s*(```|~~~)/.test(line)) {
        fenced = !fenced;
        return '';
      }
      return fenced ? '' : line.replace(/`[^`\n]*`/g, '');
    })
    .join('\n');
}

function anchor(title: string): string {
  return title
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|\*)(?=\S)(.+?)(?<=\S)\1/g, '$2')
    .replace(/(?<![\p{L}\p{N}_])(__|_)(?=\S)(.+?)(?<=\S)\1(?![\p{L}\p{N}_])/gu, '$2')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-');
}

export function anchors(source: string): Set<string> {
  const seen = new Map<string, number>();
  const found = new Set<string>();
  let fenced = false;
  let above = '';
  for (const line of source.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced;
      above = '';
      continue;
    }
    if (fenced) {
      continue;
    }
    const atx = /^#{1,6}\s+(.*?)\s*#*$/.exec(line);
    const underlined = /^ {0,3}(=+|-+)\s*$/.test(line) && above !== '' && !/^\s*([-*+>|#]|\d+[.)])/.test(above);
    const title = atx ? atx[1] : underlined ? above.trim() : null;
    above = atx || underlined ? '' : line.trim();
    if (title === null) {
      continue;
    }
    const slug = anchor(title);
    const count = seen.get(slug) ?? 0;
    seen.set(slug, count + 1);
    found.add(count === 0 ? slug : `${slug}-${count}`);
  }
  return found;
}

function markdown(root: string, entry: string): string[] {
  const start = path.join(root, entry);
  if (!existsSync(start)) {
    return [];
  }
  if (statSync(start).isFile()) {
    return entry.endsWith('.md') ? [entry] : [];
  }
  return readdirSync(start, {withFileTypes: true})
    .sort((a, b) => (a.name < b.name ? -1 : 1))
    .flatMap((child) => (child.isDirectory() ? markdown(root, path.join(entry, child.name)) : child.name.endsWith('.md') ? [path.join(entry, child.name)] : []));
}

function projectSkills(root: string, settings: GuidanceSettings): string[] {
  const dir = path.join(root, settings.skills);
  if (!existsSync(dir)) {
    return [];
  }
  return readdirSync(dir, {withFileTypes: true})
    .filter((entry) => entry.isDirectory() && entry.name.startsWith(`${settings.slug}-`) && !entry.name.endsWith('-workspace'))
    .map((entry) => entry.name)
    .sort();
}

const TITLE = `(?:\\s+(?:"[^"]*"|'[^']*'|\\([^)]*\\)))?`;
const INLINE = new RegExp(`(?=\\[(?:[^\\][]|\\[[^\\]]*\\])*\\]\\(\\s*(<[^>]*>|[^)\\s]+)${TITLE}\\s*\\))`, 'g');
const DEFINED = new RegExp(`^ {0,3}\\[(?!\\^)[^\\]]+\\]:\\s*(<[^>]*>|\\S+)${TITLE}\\s*$`, 'gm');
const CITED = /^([\w@./-]*[\w-]\.[A-Za-z][A-Za-z0-9]*):(\d+)(?:-(\d+))?$/;

function decoded(target: string): string {
  try {
    return decodeURIComponent(target);
  } catch {
    return target;
  }
}

export function code(source: string): string[] {
  const spans: string[] = [];
  let fenced = false;
  for (const line of source.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced;
    } else if (fenced) {
      spans.push(line);
    } else {
      spans.push(...[...line.matchAll(/`([^`\n]+)`/g)].map((match) => match[1]));
    }
  }
  return spans;
}

export function linkProblems(root: string, file: string): string[] {
  const source = readFileSync(path.join(root, file), 'utf8');
  const text = prose(source);
  const problems: string[] = [];
  for (const match of [...text.matchAll(INLINE), ...text.matchAll(DEFINED)]) {
    const target = match[1].replace(/^<|>$/g, '');
    if (/^[a-z][a-z0-9+.-]*:/i.test(target)) {
      continue;
    }
    const [relative, fragment] = target.split('#');
    const resolved = relative === '' ? path.join(root, file) : path.resolve(root, path.dirname(file), decoded(relative));
    if (!existsSync(resolved)) {
      problems.push(`links to ${target}, which does not exist`);
    } else if (fragment && resolved.endsWith('.md') && !anchors(readFileSync(resolved, 'utf8')).has(fragment.toLowerCase())) {
      problems.push(`links to ${target}, which has no such heading`);
    }
  }
  return problems;
}

export function citationProblems(root: string, source: string): string[] {
  const problems = new Set<string>();
  for (const span of code(source)) {
    const cited = CITED.exec(span.trim());
    if (!cited) {
      continue;
    }
    const target = path.join(root, cited[1]);
    if (!existsSync(target) || !statSync(target).isFile()) {
      if (cited[1].includes('/')) {
        problems.add(`cites \`${span.trim()}\`, and there is no such file`);
      }
    } else {
      const content = readFileSync(target, 'utf8');
      const lines = content.split('\n').length - (content.endsWith('\n') ? 1 : 0);
      if (Math.max(Number(cited[2]), Number(cited[3] ?? 0)) > lines) {
        problems.add(`cites \`${span.trim()}\`, and the file has ${lines} lines`);
      }
    }
  }
  return [...problems];
}

export function scriptProblems(source: string, runner: 'yarn' | 'npm', scripts: ReadonlySet<string>): string[] {
  const pattern =
    runner === 'yarn'
      ? /(?<![\w./-])yarn (?:(?:-s|--silent) )?(?:(run) (?:(?:-s|--silent) )?)?([a-z][\w:.-]*)/g
      : /(?<![\w./-])npm (?:(?:-s|--silent) )?(?:(run|run-script) (?:(?:-s|--silent) )?([a-z][\w:.-]*)|()(test|start|stop|restart)(?![\w:.-]))/g;
  const missing = new Map<string, string>();
  for (const span of code(source)) {
    for (const match of span.matchAll(pattern)) {
      const name = (match[2] ?? match[4]).replace(/[.:-]+$/, '');
      const said = runner === 'yarn' ? `yarn ${match[1] ? 'run ' : ''}${name}` : `npm ${match[1] ? `${match[1]} ` : ''}${name}`;
      if (!(runner === 'yarn' && !match[1] && BUILT_IN.has(name)) && !scripts.has(name)) {
        missing.set(said, name);
      }
    }
  }
  return [...missing.keys()].map((said) => `names \`${said}\`, which is not a script`);
}

export function agentProblems(name: string, source: string, settings: GuidanceSettings): string[] {
  const matter = frontmatter(source);
  if (!matter) {
    return ['has no frontmatter'];
  }
  const problems: string[] = [];
  const turns = Number(matter.values.get('maxTurns'));
  if (matter.values.get('name') !== name) {
    problems.push(`is named ${matter.values.get('name') ?? 'nothing'} in its frontmatter`);
  }
  if ((matter.values.get('description') ?? '') === '') {
    problems.push('has no description');
  }
  if (!settings.models.includes(matter.values.get('model') ?? '')) {
    problems.push(`runs on the model "${matter.values.get('model') ?? ''}", which is not one of ${settings.models.join(', ')}`);
  }
  if (!settings.efforts.includes(matter.values.get('effort') ?? '')) {
    problems.push(`runs at the effort "${matter.values.get('effort') ?? ''}", which is not one of ${settings.efforts.join(', ')}`);
  }
  if (!Number.isInteger(turns) || turns < 1) {
    problems.push('has no maxTurns');
  }
  if (tools(matter).length === 0) {
    problems.push('lists no tools');
  }
  if (matter.body.trim() === '') {
    problems.push('has no instructions');
  }
  return problems;
}

export function tableProblems(source: string, agents: ReadonlyMap<string, Frontmatter>, heading: string): string[] {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const section = sectionExtent(lines, heading);
  if (!section) {
    return [`has no "${heading}" section`];
  }
  const rows = lines
    .slice(section.start + 1, section.end)
    .filter((line) => line.startsWith('|'))
    .map((line) =>
      line
        .split(/(?<!\\)\|/)
        .slice(1, -1)
        .map((cell) => cell.trim()),
    )
    .slice(2);
  const problems: string[] = [];
  const named = new Set<string>();
  for (const cells of rows) {
    const type = (cells[1] ?? '').replace(/`/g, '');
    const [model, effort] = (cells[2] ?? '').split(',').map((part) => part.trim().toLowerCase());
    const agent = agents.get(type);
    named.add(type);
    if (!agent) {
      problems.push(`delegates to ${type}, which has no file`);
    } else if (agent.values.get('model') !== model || agent.values.get('effort') !== effort) {
      problems.push(`says ${type} runs on ${cells[2]}, and its file says ${agent.values.get('model')}, ${agent.values.get('effort')}`);
    }
  }
  return [...problems, ...[...agents.keys()].filter((type) => !named.has(type)).map((type) => `has no row for ${type}`)];
}

export function skillProblems(root: string, settings: GuidanceSettings, name: string): string[] {
  const folder = path.join(root, settings.skills, name);
  const file = path.join(folder, 'SKILL.md');
  if (!existsSync(file)) {
    return ['has no SKILL.md'];
  }
  const matter = frontmatter(readFileSync(file, 'utf8'));
  if (!matter) {
    return ['has no frontmatter'];
  }
  const problems: string[] = [];
  const description = matter.values.get('description') ?? '';
  const host = path.join(folder, 'agents', 'openai.yaml');
  if (matter.values.get('name') !== name) {
    problems.push(`is named ${matter.values.get('name') ?? 'nothing'} in its frontmatter`);
  }
  if (description === '') {
    problems.push('has no description');
  } else if (description.length > DESCRIPTION) {
    problems.push(`has a description longer than ${DESCRIPTION} characters`);
  }
  if (!existsSync(host)) {
    problems.push('has no agents/openai.yaml');
  } else {
    const yaml = readFileSync(host, 'utf8');
    for (const key of ['display_name', 'short_description', 'default_prompt']) {
      if (!new RegExp(`^\\s+${key}:\\s*\\S`, 'm').test(yaml)) {
        problems.push(`has no ${key} in agents/openai.yaml`);
      }
    }
  }
  return problems;
}

export function guidanceProblems(root: string, settings: GuidanceSettings): string[] {
  const at = (file: string, problems: readonly string[]) => problems.map((problem) => `${file} ${problem}`);
  const skills = projectSkills(root, settings);
  const files = [...new Set([...settings.files.flatMap((entry) => markdown(root, entry)), ...skills.flatMap((name) => markdown(root, path.join(settings.skills, name)))])];
  const problems = files.flatMap((file) => at(file, [...linkProblems(root, file), ...citationProblems(root, readFileSync(path.join(root, file), 'utf8'))]));
  const agents = new Map<string, Frontmatter>();
  for (const file of markdown(root, settings.agents)) {
    const name = path.basename(file, '.md');
    const source = readFileSync(path.join(root, file), 'utf8');
    const matter = frontmatter(source);
    problems.push(...at(file, agentProblems(name, source, settings)));
    if (matter) {
      agents.set(name, matter);
    }
  }
  if (agents.size === 0) {
    problems.push(`${settings.agents} holds no agent type`);
  }
  if (settings.table !== null) {
    const table = path.join(root, settings.table);
    problems.push(...at(settings.table, existsSync(table) ? tableProblems(readFileSync(table, 'utf8'), agents, settings.heading) : ['is missing']));
  }
  for (const name of skills) {
    problems.push(...at(path.join(settings.skills, name), skillProblems(root, settings, name)));
  }
  if (settings.scripts !== null) {
    const manifest = path.join(root, settings.manifest);
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(readFileSync(manifest, 'utf8'));
    } catch {
      problems.push(`${settings.manifest} cannot be read for its scripts`);
    }
    if (isFields(parsed)) {
      const scripts = new Set(Object.keys(fields(parsed.scripts, 'scripts')));
      const runner = settings.scripts;
      problems.push(...files.flatMap((file) => at(file, scriptProblems(readFileSync(path.join(root, file), 'utf8'), runner, scripts))));
    }
  }
  return problems;
}

export function permissionProblems(root: string, rules: readonly string[]): string[] {
  if (rules.length === 0) {
    return [];
  }
  const file = path.join(root, CLAUDE_SETTINGS);
  if (!existsSync(file)) {
    return [`${CLAUDE_SETTINGS} is missing, and ${PROFILE} lists ${rules.length === 1 ? 'a call' : `${rules.length} calls`} that Claude Code must ask about. Apply the kit again.`];
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return [`${CLAUDE_SETTINGS} is not JSON, so Claude Code reads none of it and asks about nothing that ${PROFILE} lists.`];
  }
  const permissions = isFields(parsed) ? parsed.permissions : null;
  const ask: unknown[] = isFields(permissions) && Array.isArray(permissions.ask) ? permissions.ask : [];
  return rules.filter((rule) => !ask.includes(rule)).map((rule) => `${CLAUDE_SETTINGS} does not list \`${rule}\` under permissions.ask, and ${PROFILE} does. Apply the kit again, or take the rule out of the profile.`);
}

export function repositoryProblems(root: string): string[] {
  const profile = readProfile(root);
  return [...guidanceProblems(root, guidanceSettings(profile)), ...permissionProblems(root, askRules(profile)), ...renderedProblems(root)];
}

export function main(io: {root?: string; print?: (line: string) => void} = {}): number {
  const root = io.root ?? findRoot(import.meta.dirname);
  const print = io.print ?? ((line: string) => process.stdout.write(`${line}\n`));
  const problems = repositoryProblems(root);
  (problems.length > 0 ? problems : ['The agent guidance is consistent.']).forEach((line) => print(line));
  return problems.length > 0 ? 1 : 0;
}

if (import.meta.main) {
  try {
    process.exitCode = main();
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 2;
  }
}

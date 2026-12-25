import {spawnSync} from 'node:child_process';
import {readFileSync, readdirSync, statSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {PROFILE, fields, findRoot, isFields, known, readProfile, required, text, texts} from './settings.mts';
import type {Fields} from './settings.mts';

export interface DoctorCheck {
  id: string;
  status: 'pass' | 'fail';
  message: string;
  remediation?: string;
}

export interface DoctorReport {
  schemaVersion: 1;
  target: string;
  ok: boolean;
  checks: DoctorCheck[];
  scope: string;
}

export interface Spawned {
  status: number | null;
  stdout?: string;
  stderr?: string;
  signal?: string | null;
  error?: unknown;
}

export interface DoctorIo {
  root?: string;
  env?: Record<string, string | undefined>;
  platform?: string;
  nodeVersion?: string;
  timeoutMs?: number;
  spawn?: (command: string, args: string[]) => Spawned;
  write?: (text: string) => void;
}

interface Outcome {
  ok: boolean;
  pass: string;
  fail: string;
  remediation?: string;
}

interface Host {
  root: string;
  env: Record<string, string | undefined>;
  platform: string;
  nodeVersion: string;
  timeoutMs: number;
  run: (command: string, args: string[]) => Spawned;
}

interface Prepared {
  id: string;
  run: (host: Host) => Outcome;
  pass: string | null;
  fail: string | null;
  remediation: string | null;
}

export interface DoctorSettings {
  scope: string;
  targets: Map<string, Prepared[]>;
}

const SCOPE = 'Prerequisites only: no builds, tests, devices or runtime acceptance were verified.';
const COMMON = ['id', 'kind', 'pass', 'fail', 'remediation'];
const KINDS: Record<string, readonly string[]> = {
  platform: ['allowed'],
  node: ['min'],
  command: ['command', 'args', 'name', 'equals', 'matches', 'min'],
  file: ['path', 'contains'],
  directory: ['path'],
  anyFile: ['paths'],
  env: ['names', 'directory'],
  java: ['version'],
  installed: ['manifests'],
  pathExcludes: ['words', 'patterns'],
};
const EXACT = /^\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/;
const MINIMUM = /^\d+(?:\.\d+){0,2}$/;
const TIMEOUT = 5000;

function isFile(file: string): boolean {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

function isDirectory(file: string): boolean {
  try {
    return statSync(file).isDirectory();
  } catch {
    return false;
  }
}

function read(file: string): string | null {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

function json(file: string): Fields | null {
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
    return isFields(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function entries(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

function output(result: Spawned): string {
  return `${result.stdout ?? ''}${result.stderr ?? ''}`;
}

function parts(value: string): number[] | null {
  const found = /(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(value);
  return found ? [1, 2, 3].map((index) => Number(found[index] ?? 0)) : null;
}

function atLeast(version: string, minimum: string): boolean {
  const have = parts(version);
  const want = parts(minimum);
  if (!have || !want) {
    return false;
  }
  for (let index = 0; index < 3; index += 1) {
    if (have[index] !== want[index]) {
      return have[index] > want[index];
    }
  }
  return true;
}

function minimum(value: unknown, name: string): string {
  const min = required(value, name);
  if (!MINIMUM.test(min)) {
    throw new Error(`${PROFILE}: ${name} must be a version of one to three numbers, such as 24, 24.12 or 24.12.0`);
  }
  return min;
}

function pattern(source: string, flags: string, name: string): RegExp {
  try {
    return new RegExp(source, flags);
  } catch {
    throw new Error(`${PROFILE}: ${name} "${source}" is not a regular expression`);
  }
}

function some(list: string[], name: string, what: string): string[] {
  if (list.length === 0) {
    throw new Error(`${PROFILE}: ${name} must list at least one ${what}`);
  }
  return list;
}

function cause(result: Spawned): string {
  return isFields(result.error) && typeof result.error.code === 'string' ? result.error.code : '';
}

function versions(manifest: Fields): [string, string][] {
  const declared = (value: unknown): Fields => (isFields(value) ? value : {});
  return Object.entries({...declared(manifest.dependencies), ...declared(manifest.devDependencies)}).map(([name, requested]) => [name, String(requested)]);
}

interface Installed {
  problems: string[];
  declared: number;
  found: number;
}

function installed(host: Host, manifests: readonly string[]): Installed {
  const result: Installed = {problems: [], declared: 0, found: 0};
  for (const manifest of manifests) {
    const directory = path.dirname(path.resolve(host.root, manifest));
    const declared = json(path.resolve(host.root, manifest));
    if (!declared) {
      result.problems.push(`${manifest}: unreadable manifest`);
      continue;
    }
    for (const [name, requested] of versions(declared)) {
      const alias = /^npm:(.+)@([^@]+)$/.exec(requested);
      const expectedName = alias ? alias[1] : name;
      const expectedVersion = alias ? alias[2] : requested;
      let found: Fields | null = null;
      for (let cursor = directory; ; cursor = path.dirname(cursor)) {
        const candidate = path.join(cursor, 'node_modules', name, 'package.json');
        if (isFile(candidate)) {
          found = json(candidate);
          break;
        }
        if (cursor === host.root || path.dirname(cursor) === cursor) {
          break;
        }
      }
      result.declared += 1;
      result.found += found ? 1 : 0;
      const wrongVersion = EXACT.test(expectedVersion) && found?.version !== expectedVersion;
      if (!found || found.name !== expectedName || wrongVersion) {
        result.problems.push(`${manifest}: ${name}`);
      }
    }
  }
  return result;
}

function jdk(host: Host, version: number): boolean {
  const candidates = host.env.JAVA_HOME ? [host.env.JAVA_HOME] : [];
  if (host.platform === 'darwin') {
    const mac = host.run('/usr/libexec/java_home', ['-v', String(version)]);
    if (mac.status === 0 && (mac.stdout ?? '').trim() !== '') {
      candidates.push((mac.stdout ?? '').trim());
    }
  } else if (host.platform === 'linux') {
    candidates.push(...entries('/usr/lib/jvm').map((name) => path.join('/usr/lib/jvm', name)));
  }
  return [...new Set(candidates)].some((home) => {
    const java = path.join(home, 'bin', 'java');
    const javac = path.join(home, 'bin', 'javac');
    if (!isFile(java) || !isFile(javac)) {
      return false;
    }
    const runtime = host.run(java, ['-version']);
    const compiler = host.run(javac, ['-version']);
    return (
      runtime.status === 0 && new RegExp(`version "${version}(?:[."])`).test(output(runtime)) && compiler.status === 0 && new RegExp(`\\bjavac ${version}(?:\\.|\\s|$)`).test(output(compiler))
    );
  });
}

function prepare(spec: Fields, name: string): (host: Host) => Outcome {
  const kind = required(spec.kind, `${name}.kind`);
  if (!Object.hasOwn(KINDS, kind)) {
    throw new Error(`${PROFILE}: ${name}.kind must be one of ${Object.keys(KINDS).join(', ')}`);
  }
  known(spec, [...COMMON, ...KINDS[kind]], name);
  if (kind === 'platform') {
    const allowed = some(texts(spec.allowed, `${name}.allowed`), `${name}.allowed`, 'platform');
    return (host) => ({ok: allowed.includes(host.platform), pass: `This host (${host.platform}) is supported.`, fail: `This host (${host.platform}) is not one of ${allowed.join(', ')}.`});
  }
  if (kind === 'node') {
    const min = minimum(spec.min, `${name}.min`);
    return (host) => ({
      ok: atLeast(host.nodeVersion, min),
      pass: `Node ${host.nodeVersion} meets the >=${min} requirement.`,
      fail: `Node ${host.nodeVersion} does not meet the >=${min} requirement.`,
      remediation: `Use Node ${min} or newer.`,
    });
  }
  if (kind === 'command') {
    const command = required(spec.command, `${name}.command`);
    const args = texts(spec.args, `${name}.args`);
    const label = text(spec.name, command, `${name}.name`);
    const equals = spec.equals === undefined ? null : required(spec.equals, `${name}.equals`);
    const matches = spec.matches === undefined ? null : pattern(required(spec.matches, `${name}.matches`), 'm', `${name}.matches`);
    const min = spec.min === undefined ? null : minimum(spec.min, `${name}.min`);
    const pass = `${label} is available.`;
    const install = `Install ${label} and put it on PATH.`;
    const yourself = `Run \`${[command, ...args].join(' ')}\` yourself to see what it reports.`;
    return (host) => {
      const result = host.run(command, args);
      const said = output(result);
      if (cause(result) === 'ENOENT') {
        return {ok: false, pass, fail: `${label} was not found on PATH.`, remediation: install};
      }
      if (cause(result) === 'ETIMEDOUT') {
        return {ok: false, pass, fail: `${label} did not answer within ${host.timeoutMs / 1000} seconds.`, remediation: yourself};
      }
      if (result.status === null) {
        return {ok: false, pass, fail: `${label} could not be run.`, remediation: install};
      }
      if (result.status !== 0) {
        return {ok: false, pass, fail: `${label} exited with status ${result.status}.`, remediation: yourself};
      }
      const found = matches === null ? null : matches.exec(said);
      const seen = /\d+\.\d+(?:\.\d+)?/.exec(said)?.[0];
      if (equals !== null && (result.stdout ?? '').trim() !== equals) {
        return {ok: false, pass, fail: `${label} answered ${seen ?? 'something else'}, not ${equals}.`, remediation: install};
      }
      if (matches !== null && !found) {
        return {ok: false, pass, fail: `${label} ${seen ? `answered ${seen}, which is not` : 'did not answer'} what this check expects.`, remediation: install};
      }
      if (min !== null) {
        const have = found?.groups?.version ?? /\d+(?:\.\d+){0,2}/.exec(said)?.[0];
        if (!have || !parts(have)) {
          return {ok: false, pass, fail: `${label} reported no version to set against ${min}.`, remediation: yourself};
        }
        if (!atLeast(have, min)) {
          return {ok: false, pass, fail: `${label} is ${have}, which is older than ${min}.`, remediation: `Use ${label} ${min} or newer.`};
        }
      }
      return {ok: true, pass, fail: ''};
    };
  }
  if (kind === 'file' || kind === 'directory') {
    const target = required(spec.path, `${name}.path`);
    const contains = spec.contains === undefined ? null : required(spec.contains, `${name}.contains`);
    return (host) => {
      const file = path.resolve(host.root, target);
      const present = kind === 'directory' ? isDirectory(file) : isFile(file);
      return {
        ok: present && (contains === null || (read(file) ?? '').includes(contains)),
        pass: `${target} is present.`,
        fail: present ? `${target} does not hold what its check expects.` : `${target} is missing.`,
      };
    };
  }
  if (kind === 'anyFile') {
    const paths = some(texts(spec.paths, `${name}.paths`), `${name}.paths`, 'path');
    return (host) => ({ok: paths.some((candidate) => isFile(path.resolve(host.root, candidate))), pass: `One of ${paths.join(', ')} is present.`, fail: `None of ${paths.join(', ')} is present.`});
  }
  if (kind === 'env') {
    const names = some(texts(spec.names, `${name}.names`), `${name}.names`, 'name');
    if (spec.directory !== undefined && typeof spec.directory !== 'boolean') {
      throw new Error(`${PROFILE}: ${name}.directory must be true or false`);
    }
    const directory = spec.directory === true;
    return (host) => {
      const set = names.find((candidate) => {
        const value = host.env[candidate] ?? '';
        return value !== '' && (!directory || isDirectory(value));
      });
      return {ok: set !== undefined, pass: `${set} is set.`, fail: `None of ${names.join(', ')} is set${directory ? ' to a folder that exists' : ''}.`};
    };
  }
  if (kind === 'java') {
    const version = spec.version;
    if (typeof version !== 'number' || !Number.isInteger(version)) {
      throw new Error(`${PROFILE}: ${name}.version must be a whole number`);
    }
    return (host) => ({ok: jdk(host, version), pass: `JDK ${version} is available.`, fail: `JDK ${version} was not found.`, remediation: `Install JDK ${version} and set JAVA_HOME, or use the standard host JDK location.`});
  }
  if (kind === 'installed') {
    const manifests = spec.manifests === undefined ? ['package.json'] : some(texts(spec.manifests, `${name}.manifests`), `${name}.manifests`, 'manifest');
    return (host) => {
      const {problems, declared, found} = installed(host, manifests);
      const shown = problems.slice(0, 10).join(', ');
      const never = declared > 0 && found === 0 && problems.length === declared;
      return {
        ok: problems.length === 0,
        pass: declared === 0 ? 'No direct dependency is declared.' : 'Declared direct dependencies are installed at their declared versions.',
        fail: never ? 'Dependencies are not installed.' : `Missing or mismatched dependencies: ${shown}${problems.length > 10 ? ` and ${problems.length - 10} more` : ''}.`,
        remediation: "Run the repository's install command.",
      };
    };
  }
  const words = texts(spec.words, `${name}.words`);
  const patterns = texts(spec.patterns, `${name}.patterns`).map((source) => pattern(source, 'i', `${name}.patterns`));
  if (words.length + patterns.length === 0) {
    throw new Error(`${PROFILE}: ${name} must list at least one word or pattern`);
  }
  return (host) => {
    const found = [...words.filter((word) => host.root.toLowerCase().includes(word.toLowerCase())), ...patterns.filter((candidate) => candidate.test(host.root)).map((candidate) => candidate.source)];
    return {ok: found.length === 0, pass: 'The checkout path holds none of the words its checks reject.', fail: `The checkout path contains ${found.join(', ')}.`, remediation: 'Move the checkout to a path without those words.'};
  };
}

export function doctorSettings(profile: Fields): DoctorSettings {
  const doctor = fields(profile.doctor, 'doctor');
  known(doctor, ['scope', 'targets'], 'doctor');
  const targets = new Map<string, Prepared[]>();
  for (const [target, list] of Object.entries(fields(doctor.targets, 'doctor.targets'))) {
    if (!Array.isArray(list) || list.some((check) => !isFields(check))) {
      throw new Error(`${PROFILE}: doctor.targets.${target} must be a list of checks`);
    }
    targets.set(
      target,
      list.map((spec: Fields, index): Prepared => {
        const id = required(spec.id, `doctor.targets.${target}[${index}].id`);
        const name = `doctor check ${id}`;
        const optional = (value: unknown, field: string): string | null => (value === undefined ? null : required(value, `${name}.${field}`));
        return {id, run: prepare(spec, name), pass: optional(spec.pass, 'pass'), fail: optional(spec.fail, 'fail'), remediation: optional(spec.remediation, 'remediation')};
      }),
    );
  }
  const core = targets.get('core') ?? [];
  targets.set('core', core);
  for (const [target, checks] of targets) {
    const seen = new Set<string>();
    for (const check of target === 'core' ? checks : [...core, ...checks]) {
      if (seen.has(check.id)) {
        throw new Error(`${PROFILE}: the doctor check ${check.id} appears twice${target === 'core' ? '' : ` in the target ${target}`}`);
      }
      seen.add(check.id);
    }
  }
  return {scope: text(doctor.scope, SCOPE, 'doctor.scope'), targets};
}

export function diagnose(settings: DoctorSettings, target: string, io: DoctorIo = {}): DoctorReport {
  const asked = settings.targets.get(target);
  if (!asked) {
    throw new Error(`There is no doctor target named ${target}. The targets are ${[...settings.targets.keys()].join(', ')}`);
  }
  const root = path.resolve(io.root ?? process.cwd());
  const env = io.env ?? process.env;
  const timeoutMs = io.timeoutMs ?? TIMEOUT;
  const quiet = {...process.env, ...env, COREPACK_ENABLE_NETWORK: '0', COREPACK_ENABLE_DOWNLOAD_PROMPT: '0'};
  const spawn =
    io.spawn ??
    ((command: string, args: string[]): Spawned => spawnSync(command, args, {cwd: root, env: quiet, encoding: 'utf8', timeout: timeoutMs, killSignal: 'SIGKILL', maxBuffer: 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe']}));
  const host: Host = {
    root,
    env,
    platform: io.platform ?? process.platform,
    nodeVersion: io.nodeVersion ?? process.versions.node,
    timeoutMs,
    run: (command, args) => {
      try {
        return spawn(command, args);
      } catch {
        return {status: null};
      }
    },
  };
  const checks = [...(target === 'core' ? [] : (settings.targets.get('core') ?? [])), ...asked].map((check): DoctorCheck => {
    const result = check.run(host);
    const remediation = check.remediation ?? result.remediation;
    return result.ok ? {id: check.id, status: 'pass', message: check.pass ?? result.pass} : {id: check.id, status: 'fail', message: check.fail ?? result.fail, ...(remediation ? {remediation} : {})};
  });
  return {schemaVersion: 1, target, ok: checks.every((check) => check.status === 'pass'), checks, scope: settings.scope};
}

export function main(argv: readonly string[], io: DoctorIo = {}): number {
  const write = io.write ?? ((line: string) => process.stdout.write(line));
  const root = io.root ?? findRoot(import.meta.dirname);
  const settings = doctorSettings(readProfile(root));
  const script = path.relative(root, fileURLToPath(import.meta.url)) || 'doctor.mts';
  const usage = `Usage: node ${script} [--target ${[...settings.targets.keys()].join('|')}] [--json]`;
  const asked = {target: 'core', json: false, valid: true};
  const seen = new Set<string>();
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (seen.has(argument)) {
      asked.valid = false;
    }
    seen.add(argument);
    if (argument === '--json') {
      asked.json = true;
    } else if (argument === '--target' && settings.targets.has(argv[index + 1] ?? '')) {
      asked.target = argv[index + 1];
      index += 1;
    } else {
      asked.valid = false;
    }
  }
  if (!asked.valid) {
    write(argv.includes('--json') ? `${JSON.stringify({schemaVersion: 1, ok: false, error: usage})}\n` : `${usage}\n`);
    return 2;
  }
  const report = diagnose(settings, asked.target, {...io, root});
  if (asked.json) {
    write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    for (const check of report.checks) {
      write(`${check.status.toUpperCase()}  ${check.id}: ${check.message}\n`);
      if (check.remediation) {
        write(`      ${check.remediation}\n`);
      }
    }
    write(`${report.scope}\n`);
  }
  return report.ok ? 0 : 1;
}

if (import.meta.main) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 2;
  }
}

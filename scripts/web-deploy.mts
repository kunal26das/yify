import {spawnSync} from 'node:child_process';
import type {SpawnSyncOptions} from 'node:child_process';
import {appendFileSync, existsSync, readdirSync, readFileSync, rmSync, statSync} from 'node:fs';
import {createRequire} from 'node:module';
import {dirname, join, resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {BUILD_PATH, buildIdentifier} from './finalize-web-export.mts';
type Environment = Record<string, string | undefined>;

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(import.meta.url);

export const PRODUCTION_ORIGIN = 'https://yify.expo.app';
export const PREVIEW_ORIGIN = 'https://yify--v2.expo.app';
export const ENTRY_SCRIPT = /\/_expo\/static\/js\/web\/(entry-[\w-]+\.js)\b/;
export const MATCHING_READS = 4;
export const READ_INTERVAL_MS = 15_000;
export const MAX_READS = 80;
const DEBUG_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REQUEST_TIMEOUT_MS = 30_000;
const USAGE = [
  'usage: node scripts/web-deploy.mts upload-maps <export dir>',
  '       node scripts/web-deploy.mts strip-maps <export dir>',
  '       node scripts/web-deploy.mts wait <eas deploy --json output> <site origin>',
].join('\n');

export interface SentryPluginOptions {
  url?: string;
  organization?: string;
  project?: string;
}

export interface AppConfig {
  expo?: {plugins?: unknown[]};
}

export interface SentryTarget {
  SENTRY_URL: string;
  SENTRY_ORG: string;
  SENTRY_PROJECT: string;
}

export interface SpawnResult {
  status?: number | null;
  signal?: NodeJS.Signals | null;
  error?: Error;
}

export type Run = (command: string, args: readonly string[], options: SpawnSyncOptions) => SpawnResult;

export interface UploadOptions {
  env?: Environment;
  run?: Run;
  appConfig?: AppConfig;
}

export interface SiteTarget {
  deployment: string;
  origin: string;
}

export interface DeploymentTarget extends SiteTarget {
  identifier: string | undefined;
}

interface EasDeployment {
  identifier?: string;
  url?: string;
  production?: {url?: string} | null;
  aliases?: ({url?: string} | null)[] | null;
}

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

interface ReadResult {
  status: number | 'network error';
  text: string;
  error?: string;
}

export interface WaitOptions {
  fetchImpl?: FetchLike;
  sleep?: (ms: number) => Promise<unknown>;
  log?: (line: string) => void;
  reads?: number;
  intervalMs?: number;
}

export interface MainOptions {
  log?: (line: string) => void;
  error?: (line: string) => void;
  fetchImpl?: FetchLike;
  sleep?: (ms: number) => Promise<unknown>;
  env?: Environment;
  run?: Run;
}

function filesUnder(directory: string, keep: (name: string) => boolean): string[] {
  return readdirSync(directory, {withFileTypes: true}).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return filesUnder(path, keep);
    return entry.isFile() && keep(entry.name) ? [path] : [];
  });
}

function exportClient(exportDir: string): string {
  const client = join(exportDir, 'client');
  if (!existsSync(client) || !statSync(client).isDirectory()) throw new Error(`${client} is missing. Run the web export first.`);
  return client;
}

export function sentryTarget(appConfig: AppConfig = JSON.parse(readFileSync(join(ROOT, 'app.json'), 'utf8'))): SentryTarget {
  const plugin = appConfig.expo?.plugins?.find((entry): entry is [string, SentryPluginOptions | undefined] => Array.isArray(entry) && entry[0] === '@sentry/react-native/expo');
  const {url, organization, project} = plugin?.[1] ?? {};
  if (!url || !organization || !project) throw new Error('app.json must give the Sentry url, organization and project in the @sentry/react-native/expo plugin.');
  return {SENTRY_URL: url, SENTRY_ORG: organization, SENTRY_PROJECT: project};
}

export function clientSourceMaps(exportDir: string): string[] {
  const client = exportClient(exportDir);
  const maps = filesUnder(client, (name) => name.endsWith('.js.map'));
  if (maps.length === 0) throw new Error(`${client} has no *.js.map. Export with --source-maps before uploading.`);
  for (const map of maps) {
    const bundle = map.slice(0, -'.map'.length);
    let debugId: unknown;
    try {
      const parsed: {debugId?: unknown; debug_id?: unknown} = JSON.parse(readFileSync(map, 'utf8'));
      debugId = parsed.debugId ?? parsed.debug_id;
    } catch {
      throw new Error(`${map} is not a JSON source map.`);
    }
    if (typeof debugId !== 'string' || !DEBUG_ID.test(debugId) || !existsSync(bundle)) {
      throw new Error(`${map} needs its matching bundle and a Sentry debug ID. Export with the Sentry Metro configuration.`);
    }
    if (!readFileSync(bundle, 'utf8').includes(debugId)) throw new Error(`${bundle} does not carry the debug ID of its source map.`);
  }
  return maps;
}

export function uploadSourceMaps(exportDir: string, {env = process.env, run = spawnSync, appConfig}: UploadOptions = {}): number {
  if (!env.SENTRY_AUTH_TOKEN?.trim()) throw new Error('SENTRY_AUTH_TOKEN is required to upload source maps.');
  const maps = clientSourceMaps(exportDir);
  const target = sentryTarget(appConfig);
  const packagePath = require.resolve('@sentry/react-native/package.json');
  const uploader = resolve(dirname(packagePath), JSON.parse(readFileSync(packagePath, 'utf8')).bin['sentry-expo-upload-sourcemaps']);
  const result = run(process.execPath, [uploader, exportClient(exportDir)], {
    cwd: ROOT,
    stdio: 'inherit',
    env: {
      ...(env as NodeJS.ProcessEnv),
      SENTRY_URL: env.SENTRY_URL || target.SENTRY_URL,
      SENTRY_ORG: env.SENTRY_ORG || target.SENTRY_ORG,
      SENTRY_PROJECT: env.SENTRY_PROJECT || target.SENTRY_PROJECT,
    },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`The Sentry source map upload failed with exit code ${result.status ?? result.signal}.`);
  return maps.length;
}

export function stripSourceMaps(exportDir: string): number {
  exportClient(exportDir);
  const maps = filesUnder(exportDir, (name) => name.endsWith('.map'));
  for (const map of maps) rmSync(map);
  const left = filesUnder(exportDir, (name) => name.endsWith('.map'));
  if (left.length > 0) throw new Error(`Source maps are still in ${exportDir}: ${left.join(', ')}`);
  return maps.length;
}

function httpsOrigin(value: string, label: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${label} is not a URL: ${value}`);
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error(`${label} must be a bare https origin, received ${value}`);
  }
  return url.origin;
}

export function deploymentTarget(output: string, site: string): DeploymentTarget {
  const origin = httpsOrigin(site, 'The site origin');
  if (![PRODUCTION_ORIGIN, PREVIEW_ORIGIN].includes(origin)) throw new Error(`The site must be ${PRODUCTION_ORIGIN} or ${PREVIEW_ORIGIN}, received ${origin}`);
  let deployment: EasDeployment;
  try {
    deployment = JSON.parse(output.slice(output.indexOf('{'), output.lastIndexOf('}') + 1));
  } catch {
    throw new Error('The eas deploy output has no JSON result.');
  }
  const url = httpsOrigin(deployment?.url ?? '', 'The deployment URL');
  if (!/^yify--[\w-]+\.expo\.app$/.test(new URL(url).hostname) || url === PREVIEW_ORIGIN) throw new Error(`The deployment URL is not a unique deployment of this project: ${url}`);
  const served = origin === PRODUCTION_ORIGIN ? [deployment.production?.url] : (deployment.aliases ?? []).map((alias) => alias?.url);
  if (!served.some((value) => {
    try {
      return httpsOrigin(value ?? '', 'The served URL') === origin;
    } catch {
      return false;
    }
  })) {
    throw new Error(`The deployment was not assigned to ${origin}: ${JSON.stringify({production: deployment.production, aliases: deployment.aliases})}`);
  }
  return {identifier: deployment.identifier, deployment: url, origin};
}

export function entryScript(html: string): string | null {
  return html.match(ENTRY_SCRIPT)?.[1] ?? null;
}

async function read(fetchImpl: FetchLike, url: string): Promise<ReadResult> {
  try {
    const response = await fetchImpl(url, {redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)});
    return {status: response.status, text: await response.text()};
  } catch (error) {
    return {status: 'network error', text: '', error: (error as Error).message};
  }
}

export async function waitForSite(target: SiteTarget, {fetchImpl = fetch, sleep = delay, log = console.log, reads = MAX_READS, intervalMs = READ_INTERVAL_MS}: WaitOptions = {}): Promise<{entry: string; build: string; reads: number}> {
  const home = await read(fetchImpl, `${target.deployment}/`);
  const expected = home.status === 200 ? entryScript(home.text) : null;
  if (expected === null) throw new Error(`${target.deployment}/ answered ${home.status} with no entry script.`);
  const identity = await read(fetchImpl, `${target.deployment}${BUILD_PATH}`);
  const build = identity.status === 200 ? buildIdentifier(identity.text) : null;
  if (build === null) throw new Error(`${target.deployment}${BUILD_PATH} answered ${identity.status} with no build identifier.`);
  log(`${target.deployment} serves ${expected} and build ${build}.`);
  let streak = 0;
  for (let attempt = 1; attempt <= reads; attempt += 1) {
    const served = await read(fetchImpl, `${target.origin}/`);
    const entry = served.status === 200 ? entryScript(served.text) : null;
    const answered = await read(fetchImpl, `${target.origin}${BUILD_PATH}`);
    const named = answered.status === 200 ? buildIdentifier(answered.text) : null;
    streak = entry === expected && named === build ? streak + 1 : 0;
    log(`${target.origin} read ${attempt}: / ${served.status} ${entry ?? 'no entry script'}, ${BUILD_PATH} ${answered.status} ${named ?? 'no build identifier'} (${streak}/${MATCHING_READS} in a row)`);
    if (streak === MATCHING_READS) return {entry: expected, build, reads: attempt};
    if (attempt < reads) await sleep(intervalMs);
  }
  throw new Error(`${target.origin} did not serve ${expected} and build ${build} for ${MATCHING_READS} reads in a row within ${reads} reads.`);
}

export async function sourceMapFailures(target: SiteTarget, entry: string, {fetchImpl = fetch}: {fetchImpl?: FetchLike} = {}): Promise<string[]> {
  const failures: string[] = [];
  for (const origin of [target.deployment, target.origin]) {
    const script = await read(fetchImpl, `${origin}/_expo/static/js/web/${entry}`);
    if (script.status !== 200) failures.push(`${origin}/_expo/static/js/web/${entry} answered ${script.status}, expected 200`);
    const map = await read(fetchImpl, `${origin}/_expo/static/js/web/${entry}.map`);
    if (map.status !== 404) failures.push(`${origin}/_expo/static/js/web/${entry}.map answered ${map.status}, expected 404`);
  }
  return failures;
}

export async function main(args: readonly string[] = process.argv.slice(2), {log = console.log, error = console.error, fetchImpl = fetch, sleep = delay, env = process.env, run = spawnSync}: MainOptions = {}): Promise<number> {
  const [command, first, second, ...rest] = args;
  try {
    if (command === 'upload-maps' && first && second === undefined) {
      log(`Uploaded ${uploadSourceMaps(first, {env, run})} client source maps from ${first} to Sentry.`);
      return 0;
    }
    if (command === 'strip-maps' && first && second === undefined) {
      log(`Removed ${stripSourceMaps(first)} source maps from ${first}; none remain.`);
      return 0;
    }
    if (command === 'wait' && first && second && rest.length === 0) {
      const target = deploymentTarget(readFileSync(first, 'utf8'), second);
      if (env.GITHUB_STEP_SUMMARY) {
        appendFileSync(env.GITHUB_STEP_SUMMARY, `## EAS Hosting deployment\n\nDeployment \`${target.identifier}\` at ${target.deployment}, assigned to ${target.origin}.\n`);
      }
      const {entry, build, reads} = await waitForSite(target, {fetchImpl, sleep, log});
      const failures = await sourceMapFailures(target, entry, {fetchImpl});
      for (const failure of failures) error(`FAIL ${failure}`);
      if (env.GITHUB_STEP_SUMMARY) {
        appendFileSync(env.GITHUB_STEP_SUMMARY, `\n${target.origin} served \`${entry}\` and build \`${build}\` on ${MATCHING_READS} reads in a row after ${reads} reads. Public source maps: ${failures.length === 0 ? 'none' : failures.join('; ')}.\n`);
      }
      if (failures.length > 0) return 1;
      log(`${target.origin} serves deployment ${target.identifier} (${entry}, build ${build}) with no public source map.`);
      return 0;
    }
  } catch (failure) {
    error((failure as Error).message);
    return 1;
  }
  error(USAGE);
  return 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = await main();
}

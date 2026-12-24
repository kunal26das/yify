import {execFileSync} from 'node:child_process';
import type {ExecException} from 'node:child_process';
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {createRequire, registerHooks} from 'node:module';
import {loadavg, tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import type {RequestHandler} from 'expo-server/adapter/eas';

const SCRIPT = fileURLToPath(import.meta.url);
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(import.meta.url);

export const SITE_HOST = 'yify.expo.app';
export const DEFAULT_COLD = 7;
export const DEFAULT_PRELOADED = 3;
export const DEFAULT_WARM = 20;
export const MODES: Mode[] = ['cold', 'preloaded', 'warm', 'uncached'];
export const CATALOG_HOSTS = ['movies-api.accel.li', 'eztvx.to', 'nyaa.si'];
export const TMDB_HOST = 'api.themoviedb.org';
export const PAGE_ACCEPT = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8';
export const API_ACCEPT = 'application/json';
export const API_NOISE_RATIO = 1.25;
export const API_NOISE_FLOOR_MS = 0.25;
export const HOSTED_LIMIT_PAGES = ['page home', 'page search', 'page shows', 'page plus', 'page movie'];
export const HOSTED_CLEAN_ROUTES = ['api discover', 'api search', 'api shows', 'api title movie', 'api health', 'api v1 movies', 'api v1 movie'];
export const USAGE = 'usage: node scripts/measure-web-cpu.mts --head <web-export> [--base <web-export>] [--routes <key,key>] [--cold <n>] [--preloaded <n>] [--warm <n>] [--out <report.json>]';

const BROWSER_AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const TEXT_EXTENSIONS = ['.html', '.json'];
const MOVIE = 38698;
const MOVIE_SLUG = 'the-matrix-resurrections';
const SHOW = 910001;
const SEASON = 2;
const FIND_IDS = ['tt0133093', 'tt0910001', 'tt0944947', 'tt2224026', 'tt4154756'];
const FACT_IDS = [23, 24, 28, 29, 26977, 38130, 38698, 38746, 38982, 39166, 40617, 59406, 80687, 80688, 80689, 80691];
const MAX_BUFFER = 64 * 1024 * 1024;

export type Mode = 'cold' | 'preloaded' | 'warm' | 'uncached';
export type RouteKind = 'page' | 'api';
export type Label = 'base' | 'head';
type Fetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export interface RouteEntry {
  key: string;
  kind: RouteKind;
  name: string;
  path: string;
  accept: string;
}

export interface Stats {
  n: number;
  median: number;
  p90: number;
  min: number;
  max: number | undefined;
}

export interface Recording {
  url: string;
  status: number;
  contentType: string;
  body: string;
}

export interface RecordResult {
  statuses: Record<string, number>;
  recorded: number;
  upstream404: Record<string, string[]>;
}

export interface MeasureSample {
  status: number;
  bytes: number;
  thread: number;
  process: number;
}

export interface MeasureResult {
  route: string;
  mode: string;
  samples: MeasureSample[];
  missing: string[];
}

export type ChildResult = RecordResult | MeasureResult;

export type ChildRunner = (args: string[]) => ChildResult;

export interface ExportResults {
  cold: MeasureResult[];
  preloaded: MeasureResult[];
  warm: MeasureResult;
  uncached: MeasureResult;
}

type PendingResults = Omit<ExportResults, 'warm' | 'uncached'> & Partial<Pick<ExportResults, 'warm' | 'uncached'>>;

export interface ExportSummary {
  status: string;
  bytes: number;
  cold: Stats;
  coldProcess: Stats;
  preloaded: Stats;
  warm: Stats;
  warmProcess: Stats;
  uncached: Stats;
  missing: string[];
}

export interface ReportRow {
  key: string;
  kind: RouteKind;
  path: string;
  accept: string;
  base?: ExportSummary;
  head?: ExportSummary;
}

export type CalibrationRow = Pick<ReportRow, 'key' | 'kind' | 'base' | 'head'>;

type ComparedRow = CalibrationRow & Required<Pick<ReportRow, Label>>;

export interface Range {
  min: number;
  max: number;
}

export interface Calibration {
  limitedPages: string[];
  limitedWarm: Range | null;
  headPageWarm: Range | null;
  headPageWarmP90: Range | null;
  headPageCold: Range | null;
  cleanApiCold: Range | null;
  warmMargin: number | null;
  apiColdRatio: Range | null;
  apiWarmRatio: Range | null;
  apiUncachedRatio: Range | null;
  apiSlower: string[];
}

export interface Report {
  exports: Record<string, string>;
  recorded: Record<string, RecordResult>;
  rows: ReportRow[];
  calibration: Calibration | null;
}

export interface SampleCounts {
  cold: number;
  preloaded: number;
  warm: number;
}

export interface MeasureOptions extends Partial<SampleCounts> {
  head: string;
  base?: string;
  routes?: string[];
  run?: ChildRunner;
  scratch?: string;
}

export interface MeasureArguments extends SampleCounts {
  head: string;
  base: string | undefined;
  routes: string[];
  out: string | undefined;
}

interface RecordTask {
  task: 'record';
  dist: string;
  routes: string[];
  out: string;
}

interface MeasureTask {
  task: 'measure';
  dist: string;
  route: string;
  mode: Mode;
  warm: number;
  recordings: string;
}

interface ServerGlobal {
  __yifyServer?: unknown;
}

function route(kind: RouteKind, name: string, path: string, accept = kind === 'page' ? PAGE_ACCEPT : API_ACCEPT): RouteEntry {
  return {key: `${kind} ${name}`, kind, name, path, accept};
}

export const ROUTES: RouteEntry[] = [
  route('page', 'home', '/'),
  route('page', 'search', '/search?q=matrix'),
  route('page', 'shows', '/shows'),
  route('page', 'anime', '/anime'),
  route('page', 'library', '/library'),
  route('page', 'you', '/you'),
  route('page', 'plus', '/plus'),
  route('page', 'settings', '/settings'),
  route('page', 'movie', `/title/movie/${MOVIE}-${MOVIE_SLUG}`),
  route('page', 'movie without slug', `/title/movie/${MOVIE}`),
  route('page', 'movie json accept', `/title/movie/${MOVIE}-${MOVIE_SLUG}`, API_ACCEPT),
  route('page', 'missing title', '/title/movie/999999'),
  route('page', 'show', `/title/tv/${SHOW}`),
  route('page', 'season', `/title/tv/${SHOW}/season/${SEASON}`),
  route('page', 'legacy link', '/movie/abc'),
  route('page', 'legacy redirect', `/movie/${MOVIE}`),
  route('page', 'not found', '/no-such-page'),
  route('api', 'home', '/api/v2/home'),
  route('api', 'discover', '/api/v2/discover?page=1'),
  route('api', 'search', '/api/v2/search?q=matrix'),
  route('api', 'shows', '/api/v2/shows?page=1'),
  route('api', 'title movie', `/api/v2/title/movie/${MOVIE}`),
  route('api', 'releases', `/api/v2/title/movie/${MOVIE}/releases`),
  route('api', 'title tv', `/api/v2/title/tv/${SHOW}`),
  route('api', 'season', `/api/v2/title/tv/${SHOW}/season/${SEASON}`),
  route('api', 'regions', '/api/v2/regions'),
  route('api', 'providers', '/api/v2/providers?region=US'),
  route('api', 'find', `/api/v2/find/${FIND_IDS[2]}`),
  route('api', 'find batch', `/api/v2/find?ids=${FIND_IDS.join(',')}`),
  route('api', 'facts', `/api/v2/facts?ids=${FACT_IDS.join(',')}`),
  route('api', 'geo', '/api/v2/geo'),
  route('api', 'health', '/api/v2/health'),
  route('api', 'v1 movies', '/api/catalog/movies?v=2&page=1&limit=50&sort_by=like_count&order_by=desc'),
  route('api', 'v1 movie', `/api/catalog/movie?id=${MOVIE}&v=2`),
];

export function routeByKey(key: string): RouteEntry {
  const found = ROUTES.find((entry) => entry.key === key);
  if (!found) throw new Error(`unknown route ${JSON.stringify(key)}; the routes are: ${ROUTES.map((entry) => entry.key).join(', ')}`);
  return found;
}

export function redact(url: string): string {
  return url.replace(/([?&]api_key=)[^&]*/gi, '$1REDACTED');
}

export function stats(samples: readonly number[]): Stats {
  const sorted = [...samples].sort((a, b) => a - b);
  const pick = (quantile: number) => sorted[Math.min(sorted.length - 1, Math.floor(quantile * sorted.length))];
  return {n: sorted.length, median: pick(0.5), p90: pick(0.9), min: sorted[0], max: sorted.at(-1)};
}

export function webRequest(entry: Pick<RouteEntry, 'accept' | 'path'>, index = 0): Request {
  const headers: Record<string, string> = {accept: entry.accept, 'x-forwarded-host': SITE_HOST, 'x-real-ip': `203.0.113.${(index % 250) + 1}`};
  if (entry.accept === PAGE_ACCEPT) headers['user-agent'] = BROWSER_AGENT;
  return new Request(`https://${SITE_HOST}${entry.path}`, {headers});
}

export function serverDirectory(exportDirectory: string): string {
  const directory = join(resolve(exportDirectory), 'server');
  if (!existsSync(join(directory, '_expo', 'routes.json'))) throw new Error(`${resolve(exportDirectory)} is not a web export: server/_expo/routes.json is missing`);
  return directory;
}

export function replayFetch(entries: readonly Recording[], missing: string[] = []): Fetch {
  const byUrl = new Map(entries.map((entry) => [entry.url, entry]));
  return async (input, init) => {
    init?.signal?.throwIfAborted?.();
    const url = input instanceof Request ? input.url : input instanceof URL ? input.href : String(input);
    const entry = byUrl.get(url);
    if (entry === undefined) {
      missing.push(url);
      return new Response('Not recorded', {status: 404, headers: {'Content-Type': 'text/plain'}});
    }
    return new Response(entry.body, {status: entry.status, headers: {'Content-Type': entry.contentType}});
  };
}

function loadExportText(directory: string): void {
  const prefix = `${pathToFileURL(directory).href}/`;
  registerHooks({
    load(url, context, nextLoad) {
      if (url.startsWith(prefix) && TEXT_EXTENSIONS.some((extension) => url.endsWith(extension))) {
        return {format: 'module', source: `export default ${JSON.stringify(readFileSync(fileURLToPath(url), 'utf8'))};`, shortCircuit: true};
      }
      return nextLoad(url, context);
    },
  });
}

function createHandler(directory: string): RequestHandler {
  loadExportText(directory);
  const eas: typeof import('expo-server/adapter/eas') = require('expo-server/adapter/eas');
  return eas.createRequestHandler({build: directory});
}

async function fixtureUpstream(): Promise<Fetch> {
  await import(pathToFileURL(join(ROOT, 'tests', 'setup', 'register.mts')).href);
  const {createLoaderFetch} = await import('@/server/testing/loaderRecordings');
  const {createTmdbHandler}: typeof import('./dev/tmdb-fixture-server.mjs') = await import(pathToFileURL(join(ROOT, 'scripts', 'dev', 'tmdb-fixture-server.mjs')).href);
  const catalog = createLoaderFetch();
  const tmdb = createTmdbHandler();
  return async (input, init) => {
    const request = input instanceof Request && init === undefined ? input : new Request(input, init);
    const {hostname} = new URL(request.url);
    if (hostname === TMDB_HOST) return tmdb(request);
    if (CATALOG_HOSTS.includes(hostname)) return catalog.fetch(request.url, {signal: request.signal});
    return new Response('Not recorded', {status: 404, headers: {'Content-Type': 'text/plain'}});
  };
}

async function recordChild({dist, routes, out}: RecordTask): Promise<RecordResult> {
  const directory = serverDirectory(dist);
  const upstream = await fixtureUpstream();
  const captured = new Map<string, Recording>();
  let unanswered: string[] = [];
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const response = await upstream(input, init);
    const url = input instanceof Request ? input.url : input instanceof URL ? input.href : String(input);
    if (response.status === 404) unanswered.push(redact(url));
    if (!captured.has(url)) captured.set(url, {url, status: response.status, contentType: response.headers.get('content-type') ?? 'application/json', body: await response.clone().text()});
    return response;
  };
  const handler = createHandler(directory);
  const statuses: Record<string, number> = {};
  const upstream404: Record<string, string[]> = {};
  for (const key of routes) {
    delete (globalThis as ServerGlobal).__yifyServer;
    unanswered = [];
    const response = await handler(webRequest(routeByKey(key)), {}, {});
    await response.arrayBuffer();
    statuses[key] = response.status;
    if (unanswered.length > 0) upstream404[key] = [...new Set(unanswered)];
  }
  writeFileSync(out, JSON.stringify([...captured.values()]));
  return {statuses, recorded: captured.size, upstream404};
}

async function measureChild({dist, route: key, mode, warm, recordings}: MeasureTask): Promise<MeasureResult> {
  const directory = serverDirectory(dist);
  const entry = routeByKey(key);
  const missing: string[] = [];
  globalThis.fetch = replayFetch(JSON.parse(readFileSync(recordings, 'utf8')), missing);
  const handler = createHandler(directory);
  if (mode === 'preloaded') await handler.preload();
  const runs = mode === 'warm' || mode === 'uncached' ? warm : 1;
  const samples: MeasureSample[] = [];
  for (let index = 0; index < runs; index += 1) {
    if (mode === 'uncached') delete (globalThis as ServerGlobal).__yifyServer;
    const request = webRequest(entry, index);
    const thread = process.threadCpuUsage();
    const total = process.cpuUsage();
    const response = await handler(request, {}, {});
    const body = await response.arrayBuffer();
    const threadDelta = process.threadCpuUsage(thread);
    const totalDelta = process.cpuUsage(total);
    samples.push({status: response.status, bytes: body.byteLength, thread: (threadDelta.user + threadDelta.system) / 1000, process: (totalDelta.user + totalDelta.system) / 1000});
  }
  return {route: key, mode, samples, missing: [...new Set(missing)].map(redact)};
}

export function runChild(args: string[]): ChildResult {
  let output: string;
  try {
    output = execFileSync(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', '--disable-warning=ExperimentalWarning', SCRIPT, '--child', ...args], {
      cwd: ROOT,
      encoding: 'utf8',
      maxBuffer: MAX_BUFFER,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {...process.env, NODE_COMPILE_CACHE: '', NODE_DISABLE_COMPILE_CACHE: '1', TZ: 'UTC'},
    });
  } catch (error) {
    throw new Error(`the harness child ${args.slice(0, 2).join(' ')} failed: ${String((error as ExecException).stderr ?? (error as ExecException).message).trim().split('\n').slice(-5).join(' | ')}`);
  }
  return JSON.parse(output.trim().split('\n').at(-1)!);
}

function sampleStats(results: readonly MeasureResult[], field: 'thread' | 'process', skipFirst: boolean): Stats {
  return stats(results.flatMap((result) => (skipFirst ? result.samples.slice(1) : result.samples)).map((sample) => sample[field]));
}

function statusSummary(results: readonly MeasureResult[], skipFirst: boolean): string {
  const counts = new Map<number, number>();
  for (const result of results) for (const sample of skipFirst ? result.samples.slice(1) : result.samples) counts.set(sample.status, (counts.get(sample.status) ?? 0) + 1);
  return [...counts].map(([status, count]) => (counts.size === 1 ? String(status) : `${status}x${count}`)).join(' ');
}

export function summarizeExport({cold, preloaded, warm, uncached}: ExportResults): ExportSummary {
  const first = cold[0].samples[0];
  return {
    status: statusSummary([...cold, ...preloaded, warm, uncached], false),
    bytes: first.bytes,
    cold: sampleStats(cold, 'thread', false),
    coldProcess: sampleStats(cold, 'process', false),
    preloaded: sampleStats(preloaded, 'thread', false),
    warm: sampleStats([warm], 'thread', true),
    warmProcess: sampleStats([warm], 'process', true),
    uncached: sampleStats([uncached], 'thread', true),
    missing: [...new Set([...cold, ...preloaded, warm, uncached].flatMap((result) => result.missing))],
  };
}

function range(values: readonly number[]): Range | null {
  return values.length ? {min: Math.min(...values), max: Math.max(...values)} : null;
}

export function isSlower(base: number, head: number): boolean {
  return head - base > Math.max(API_NOISE_FLOOR_MS, (API_NOISE_RATIO - 1) * base);
}

export function calibrate(rows: readonly CalibrationRow[]): Calibration | null {
  const compared = rows.filter((row) => row.base && row.head) as ComparedRow[];
  if (compared.length === 0) return null;
  const pages = compared.filter((row) => row.kind === 'page');
  const apis = compared.filter((row) => row.kind === 'api');
  const limited = compared.filter((row) => HOSTED_LIMIT_PAGES.includes(row.key));
  const clean = compared.filter((row) => HOSTED_CLEAN_ROUTES.includes(row.key));
  const ratios = (field: 'cold' | 'warm' | 'uncached') => range(apis.map((row) => row.head[field].median / row.base[field].median));
  const limitedWarm = range(limited.map((row) => row.base.warm.median));
  const headPageWarmP90 = range(pages.map((row) => row.head.warm.p90));
  return {
    limitedPages: limited.map((row) => row.key),
    limitedWarm,
    headPageWarm: range(pages.map((row) => row.head.warm.median)),
    headPageWarmP90,
    headPageCold: range(pages.map((row) => row.head.cold.median)),
    cleanApiCold: range(clean.map((row) => row.base.cold.median)),
    warmMargin: limitedWarm && headPageWarmP90 ? limitedWarm.min / headPageWarmP90.max : null,
    apiColdRatio: ratios('cold'),
    apiWarmRatio: ratios('warm'),
    apiUncachedRatio: ratios('uncached'),
    apiSlower: apis.filter((row) => (['cold', 'warm', 'uncached'] as const).some((field) => isSlower(row.base[field].median, row.head[field].median))).map((row) => row.key),
  };
}

function interleaved(labels: readonly string[], index: number): readonly string[] {
  return index % 2 === 0 ? labels : [...labels].reverse();
}

export function measureWebCpu({head, base, routes = ROUTES.map((entry) => entry.key), cold = DEFAULT_COLD, preloaded = DEFAULT_PRELOADED, warm = DEFAULT_WARM, run = runChild, scratch}: MeasureOptions): Report {
  const exportsByLabel: Record<string, string> = base ? {base: resolve(base), head: resolve(head)} : {head: resolve(head)};
  for (const directory of Object.values(exportsByLabel)) serverDirectory(directory);
  const labels = Object.keys(exportsByLabel);
  const workspace = scratch ?? mkdtempSync(join(tmpdir(), 'yify-web-cpu-'));
  try {
    const recordings: Record<string, string> = {};
    const recorded: Record<string, RecordResult> = {};
    for (const label of labels) {
      recordings[label] = join(workspace, `${label}-upstream.json`);
      recorded[label] = run(['record', '--dist', exportsByLabel[label], '--routes', routes.join(','), '--out', recordings[label]]) as RecordResult;
    }
    const measure = (label: string, key: string, mode: Mode) => run(['measure', '--dist', exportsByLabel[label], '--route', key, '--mode', mode, '--warm', String(warm), '--recordings', recordings[label]]) as MeasureResult;
    const rows = routes.map((key): ReportRow => {
      const entry = routeByKey(key);
      const results: Record<string, PendingResults> = Object.fromEntries(labels.map((label) => [label, {cold: [], preloaded: []}]));
      for (let index = 0; index < cold; index += 1) for (const label of interleaved(labels, index)) results[label].cold.push(measure(label, key, 'cold'));
      for (let index = 0; index < preloaded; index += 1) for (const label of interleaved(labels, index)) results[label].preloaded.push(measure(label, key, 'preloaded'));
      for (const label of labels) {
        results[label].warm = measure(label, key, 'warm');
        results[label].uncached = measure(label, key, 'uncached');
      }
      return {key, kind: entry.kind, path: entry.path, accept: entry.accept, ...Object.fromEntries(labels.map((label) => [label, summarizeExport(results[label] as ExportResults)]))};
    });
    return {exports: exportsByLabel, recorded, rows, calibration: calibrate(rows)};
  } finally {
    if (!scratch) rmSync(workspace, {recursive: true, force: true});
  }
}

const cell = (value: number) => value.toFixed(2).padStart(7);

export function formatReport(report: Report, {cold, preloaded, warm}: SampleCounts): string {
  const labels = Object.keys(report.exports) as Label[];
  const lines = [
    `thread CPU ms per request, medians, max or p90 in brackets: cold = first request of a fresh process (${cold} runs); preload = first request after handler.preload() (${preloaded} runs); warm = requests 2-${warm} of one process; uncached = warm with the server state and response caches reset before each request`,
    `${'route'.padEnd(24)} ${labels.map((label) => `| ${`${label} status`.padEnd(13)} ${'bytes'.padStart(7)} ${'cold'.padStart(7)} ${'(max)'.padStart(7)} ${'preload'.padStart(7)} ${'warm'.padStart(7)} ${'(p90)'.padStart(7)} ${'uncached'.padStart(8)}`).join(' ')}`,
  ];
  for (const row of report.rows) {
    const cells = labels.map((label) => {
      const entry = row[label]!;
      return `| ${entry.status.padEnd(13)} ${String(entry.bytes).padStart(7)} ${cell(entry.cold.median)} ${cell(entry.cold.max!)} ${cell(entry.preloaded.median)} ${cell(entry.warm.median)} ${cell(entry.warm.p90)} ${cell(entry.uncached.median).padStart(8)}`;
    });
    lines.push(`${row.key.padEnd(24)} ${cells.join(' ')}`);
  }
  for (const label of labels) {
    const {recorded, upstream404} = report.recorded[label];
    const gaps = Object.entries(upstream404).map(([key, urls]) => `${key} (${urls.length})`);
    const missing = report.rows.filter((row) => row[label]!.missing.length > 0).map((row) => `${row.key} (${row[label]!.missing.length})`);
    lines.push(`${label}: ${recorded} upstream responses recorded from the committed fixtures; upstream requests the fixtures answer 404: ${gaps.length ? gaps.join(', ') : 'none'}; requests missing from the recording: ${missing.length ? missing.join(', ') : 'none'}`);
  }
  const calibration = report.calibration;
  if (calibration) {
    const span = (value: Range | null) => (value ? `${value.min.toFixed(2)}-${value.max.toFixed(2)}` : 'n/a');
    lines.push(`pages, warm: head medians ${span(calibration.headPageWarm)} ms, p90 up to ${calibration.headPageWarmP90?.max.toFixed(2) ?? 'n/a'} ms; the base pages that hit the hosting platform's per-request CPU limit when hosted (${calibration.limitedPages.join(', ') || 'none measured'}) cost ${span(calibration.limitedWarm)} ms here, so the cheapest of them costs ${calibration.warmMargin?.toFixed(1) ?? 'n/a'}x the head's worst warm p90`);
    lines.push(`pages, cold: head medians ${span(calibration.headPageCold)} ms; the API routes that ran without CPU-limit failures when hosted cost ${span(calibration.cleanApiCold)} ms cold here`);
    lines.push(`api: head/base median ratios cold ${span(calibration.apiColdRatio)}, warm ${span(calibration.apiWarmRatio)}, uncached ${span(calibration.apiUncachedRatio)}; slower than the base by more than ${Math.round((API_NOISE_RATIO - 1) * 100)}% and ${API_NOISE_FLOOR_MS} ms: ${calibration.apiSlower.length ? calibration.apiSlower.join(', ') : 'none'}`);
  }
  return lines.join('\n');
}

function count(value: string | undefined, name: string, minimum: number, maximum: number): number {
  const number = Number(value);
  if (!Number.isInteger(number) || number < minimum || number > maximum) throw new Error(`--${name} takes a whole number from ${minimum} to ${maximum}, received ${value}`);
  return number;
}

export function parseMeasureArguments(argv: string[]): MeasureArguments {
  const {values} = parseArgs({
    args: argv,
    strict: true,
    options: {
      head: {type: 'string'},
      base: {type: 'string'},
      routes: {type: 'string'},
      cold: {type: 'string', default: String(DEFAULT_COLD)},
      preloaded: {type: 'string', default: String(DEFAULT_PRELOADED)},
      warm: {type: 'string', default: String(DEFAULT_WARM)},
      out: {type: 'string'},
    },
  });
  if (!values.head) throw new Error(USAGE);
  const routes = values.routes ? values.routes.split(',').map((key) => routeByKey(key.trim()).key) : ROUTES.map((entry) => entry.key);
  return {head: values.head, base: values.base, routes, cold: count(values.cold, 'cold', 1, 50), preloaded: count(values.preloaded, 'preloaded', 1, 50), warm: count(values.warm, 'warm', 2, 500), out: values.out};
}

function parseChildArguments(argv: string[]): RecordTask | MeasureTask {
  const {values, positionals} = parseArgs({
    args: argv,
    strict: true,
    allowPositionals: true,
    options: {child: {type: 'boolean'}, dist: {type: 'string'}, route: {type: 'string'}, routes: {type: 'string'}, mode: {type: 'string'}, warm: {type: 'string'}, recordings: {type: 'string'}, out: {type: 'string'}},
  });
  const [task] = positionals;
  if (task === 'record') return {task, dist: values.dist!, routes: values.routes!.split(','), out: values.out!};
  if (task === 'measure' && MODES.includes(values.mode as Mode)) return {task, dist: values.dist!, route: values.route!, mode: values.mode as Mode, warm: Number(values.warm), recordings: values.recordings!};
  throw new Error(`unknown harness child task ${task} ${values.mode ?? ''}`);
}

async function main(argv: string[]): Promise<void> {
  if (argv.includes('--child')) {
    const options = parseChildArguments(argv);
    const result = options.task === 'record' ? await recordChild(options) : await measureChild(options);
    process.stdout.write(`${JSON.stringify(result)}\n`, () => process.exit(0));
    return;
  }
  const options = parseMeasureArguments(argv);
  const loadStart = loadavg();
  const report = measureWebCpu(options);
  const loadEnd = loadavg();
  console.log(formatReport(report, options));
  console.log(`load average ${loadStart.map((value) => value.toFixed(1)).join('/')} at the start, ${loadEnd.map((value) => value.toFixed(1)).join('/')} at the end; node ${process.version}`);
  if (options.out) writeFileSync(options.out, `${JSON.stringify({node: process.version, loadStart, loadEnd, ...report}, null, 1)}\n`);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main(process.argv.slice(2)).catch((error: Error) => {
    console.error(error.message);
    process.exit(1);
  });
}

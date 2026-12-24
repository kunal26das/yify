import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import type {TestContext} from 'node:test';
import {API_ROUTES, PAGE_KINDS} from '../../scripts/check-hosted-cpu.mts';
import {API_ACCEPT, calibrate, formatReport, HOSTED_CLEAN_ROUTES, HOSTED_LIMIT_PAGES, isSlower, measureWebCpu, PAGE_ACCEPT, parseMeasureArguments, redact, replayFetch, ROUTES, routeByKey, serverDirectory, SITE_HOST, stats, webRequest} from '../../scripts/measure-web-cpu.mts';
import type {CalibrationRow, ChildResult, ExportSummary, Stats} from '../../scripts/measure-web-cpu.mts';

function fakeExport(t: TestContext, name: string): string {
  const root = mkdtempSync(join(tmpdir(), `yify-cpu-${name}-`));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  mkdirSync(join(root, 'server', '_expo'), {recursive: true});
  writeFileSync(join(root, 'server', '_expo', 'routes.json'), '{}');
  return root;
}

function summary(warm: number, overrides: Partial<ExportSummary> = {}): ExportSummary {
  const spread = (median: number): Stats => ({n: 5, median, p90: median * 1.5, min: median / 2, max: median * 2});
  return {status: '200', bytes: 100, cold: spread(warm * 10), coldProcess: spread(warm * 10), preloaded: spread(warm * 6), warm: spread(warm), warmProcess: spread(warm), uncached: spread(warm), missing: [], ...overrides};
}

test('the harness measures every page kind and API route the hosted probe requests, with keys the --routes list can name', () => {
  const keys = ROUTES.map((entry) => entry.key);
  assert.equal(new Set(keys).size, keys.length);
  for (const key of keys) assert.doesNotMatch(key, /,/);
  for (const name of PAGE_KINDS) assert.ok(ROUTES.some((entry) => entry.kind === 'page' && entry.name === name), `page ${name}`);
  for (const name of API_ROUTES) assert.ok(ROUTES.some((entry) => entry.kind === 'api' && entry.name === name), `api ${name}`);
  assert.deepEqual(ROUTES.filter((entry) => entry.kind === 'page' && entry.accept !== PAGE_ACCEPT).map((entry) => entry.key), ['page movie json accept']);
  assert.ok(ROUTES.filter((entry) => entry.kind === 'api').every((entry) => entry.accept === API_ACCEPT && entry.path.startsWith('/api/')));
  assert.equal(routeByKey('api health').path, '/api/v2/health');
  assert.throws(() => routeByKey('page nowhere'), /unknown route "page nowhere"/);
});

test('stats reads the median, p90 and range, and printed URLs never carry the TMDB credential', () => {
  assert.deepEqual(stats([5, 1, 4, 2, 3]), {n: 5, median: 3, p90: 5, min: 1, max: 5});
  assert.deepEqual(stats([0.2]), {n: 1, median: 0.2, p90: 0.2, min: 0.2, max: 0.2});
  assert.equal(redact('https://api.themoviedb.org/3/find/tt1?external_source=imdb_id&api_key=abc123&language=en'), 'https://api.themoviedb.org/3/find/tt1?external_source=imdb_id&api_key=REDACTED&language=en');
  assert.equal(redact('https://api.themoviedb.org/3/movie/1?api_key=abc'), 'https://api.themoviedb.org/3/movie/1?api_key=REDACTED');
});

test('requests carry the production host, the route Accept, a browser agent only for pages, and a client address per sample', () => {
  const page = webRequest(routeByKey('page movie'), 3);
  assert.equal(page.url, `https://${SITE_HOST}/title/movie/38698-the-matrix-resurrections`);
  assert.equal(page.headers.get('accept'), PAGE_ACCEPT);
  assert.equal(page.headers.get('x-forwarded-host'), SITE_HOST);
  assert.match(page.headers.get('user-agent')!, /Chrome\//);
  assert.equal(page.headers.get('x-real-ip'), '203.0.113.4');
  const api = webRequest(routeByKey('api home'), 0);
  assert.equal(api.headers.get('accept'), API_ACCEPT);
  assert.equal(api.headers.get('user-agent'), null);
  assert.equal(api.headers.get('x-real-ip'), '203.0.113.1');
  assert.equal(webRequest(routeByKey('api home'), 250).headers.get('x-real-ip'), '203.0.113.1');
});

test('the replayed upstream answers recorded URLs and logs every other one as missing', async () => {
  const missing: string[] = [];
  const fetch = replayFetch([{url: 'https://eztvx.to/api/get-torrents?page=1', status: 200, contentType: 'application/json', body: '{"torrents":[]}'}], missing);
  const recorded = await fetch(new Request('https://eztvx.to/api/get-torrents?page=1'));
  assert.equal(recorded.status, 200);
  assert.equal(recorded.headers.get('content-type'), 'application/json');
  assert.equal(await recorded.text(), '{"torrents":[]}');
  const unrecorded = await fetch(new URL('https://nyaa.si/?page=rss'));
  assert.equal(unrecorded.status, 404);
  assert.deepEqual(missing, ['https://nyaa.si/?page=rss']);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(fetch('https://eztvx.to/api/get-torrents?page=1', {signal: controller.signal}));
});

test('only a web export with a server manifest can be measured', (t) => {
  const exported = fakeExport(t, 'ok');
  assert.equal(serverDirectory(exported), join(exported, 'server'));
  const empty = mkdtempSync(join(tmpdir(), 'yify-cpu-empty-'));
  t.after(() => rmSync(empty, {recursive: true, force: true}));
  assert.throws(() => serverDirectory(empty), /is not a web export: server\/_expo\/routes\.json is missing/);
});

test('base and head are recorded first, then measured interleaved, cold, preloaded, warm and uncached', (t) => {
  const base = fakeExport(t, 'base');
  const head = fakeExport(t, 'head');
  const scratch = mkdtempSync(join(tmpdir(), 'yify-cpu-scratch-'));
  t.after(() => rmSync(scratch, {recursive: true, force: true}));
  const calls: string[] = [];
  const run = (args: string[]): ChildResult => {
    const label = args[2] === base ? 'base' : 'head';
    calls.push(`${args[0]} ${label}${args[0] === 'measure' ? ` ${args[4]} ${args[6]}` : ''}`);
    if (args[0] === 'record') return {statuses: {}, recorded: 4, upstream404: label === 'base' ? {'api home': ['https://api.themoviedb.org/3/find/tt1?api_key=REDACTED']} : {}};
    const cost = label === 'base' ? 12 : 0.4;
    const scale = args[6] === 'cold' ? 10 : args[6] === 'preloaded' ? 6 : 1;
    const runs = args[6] === 'warm' || args[6] === 'uncached' ? Number(args[8]) : 1;
    return {route: args[4], mode: args[6], samples: Array.from({length: runs}, (_, index) => ({status: 200, bytes: 50, thread: cost * scale * (index === 0 && runs > 1 ? 9 : 1), process: cost * scale})), missing: []};
  };
  const report = measureWebCpu({head, base, routes: ['page plus'], cold: 2, preloaded: 1, warm: 3, run, scratch});
  assert.deepEqual(calls, [
    'record base',
    'record head',
    'measure base page plus cold',
    'measure head page plus cold',
    'measure head page plus cold',
    'measure base page plus cold',
    'measure base page plus preloaded',
    'measure head page plus preloaded',
    'measure base page plus warm',
    'measure base page plus uncached',
    'measure head page plus warm',
    'measure head page plus uncached',
  ]);
  const [row] = report.rows;
  assert.equal(row.key, 'page plus');
  assert.equal(row.base!.cold.median, 120);
  assert.equal(row.base!.warm.n, 2);
  assert.equal(row.base!.warm.max, 12);
  assert.equal(row.head!.warm.median, 0.4);
  assert.equal(row.head!.status, '200');
  assert.equal(report.calibration!.warmMargin, 12 / (0.4 * 1));
  const text = formatReport(report, {cold: 2, preloaded: 1, warm: 3});
  assert.match(text, /^page plus +\| 200 /m);
  assert.match(text, /base: 4 upstream responses recorded from the committed fixtures; upstream requests the fixtures answer 404: api home \(1\)/);
  assert.match(text, /head: 4 upstream responses recorded from the committed fixtures; upstream requests the fixtures answer 404: none; requests missing from the recording: none/);
  assert.match(text, /the base pages that hit the hosting platform's per-request CPU limit when hosted \(page plus\) cost 12\.00-12\.00 ms here, so the cheapest of them costs 30\.0x the head's worst warm p90/);
  assert.match(text, /^pages, cold: head medians 4\.00-4\.00 ms; the API routes that ran without CPU-limit failures when hosted cost n\/a ms cold here$/m);
  assert.doesNotMatch(text, /api_key=(?!REDACTED)/);
});

test('calibration compares head pages with the base pages that hit the limit when hosted, and flags an API route only above the noise', () => {
  assert.ok(HOSTED_LIMIT_PAGES.every((key) => routeByKey(key).kind === 'page'));
  assert.ok(HOSTED_CLEAN_ROUTES.every((key) => routeByKey(key).kind === 'api'));
  const rows: CalibrationRow[] = [
    {key: 'page plus', kind: 'page', base: summary(5), head: summary(0.2)},
    {key: 'page movie', kind: 'page', base: summary(20), head: summary(0.3)},
    {key: 'page legacy link', kind: 'page', base: summary(2), head: summary(0.2)},
    {key: 'page legacy redirect', kind: 'page', base: summary(0.1, {status: '301'}), head: summary(0.1, {status: '301'})},
    {key: 'api health', kind: 'api', base: summary(0.2), head: summary(0.21)},
    {key: 'api home', kind: 'api', base: summary(2), head: summary(2.6)},
  ];
  const calibration = calibrate(rows)!;
  assert.deepEqual(calibration.limitedPages, ['page plus', 'page movie']);
  assert.deepEqual(calibration.limitedWarm, {min: 5, max: 20});
  assert.deepEqual(calibration.headPageWarm, {min: 0.1, max: 0.3});
  assert.equal(calibration.warmMargin, 5 / (0.3 * 1.5));
  assert.deepEqual(calibration.cleanApiCold, {min: 2, max: 2});
  assert.deepEqual(calibration.apiSlower, ['api home']);
  assert.equal(isSlower(0.2, 0.44), false);
  assert.equal(isSlower(0.2, 0.46), true);
  assert.equal(isSlower(10, 12.4), false);
  assert.equal(isSlower(10, 12.6), true);
  assert.equal(calibrate([{key: 'page plus', kind: 'page', head: summary(0.2)}]), null);
});

test('the command takes a head export, an optional base and bounded sample counts', () => {
  assert.throws(() => parseMeasureArguments([]), /usage: node scripts\/measure-web-cpu\.mts --head/);
  const defaults = parseMeasureArguments(['--head', 'dist']);
  assert.equal(defaults.head, 'dist');
  assert.equal(defaults.base, undefined);
  assert.deepEqual([defaults.cold, defaults.preloaded, defaults.warm], [7, 3, 20]);
  assert.equal(defaults.routes.length, ROUTES.length);
  const chosen = parseMeasureArguments(['--head', 'dist', '--base', 'base-dist', '--routes', 'page home, api home', '--cold', '3', '--warm', '10', '--out', 'report.json']);
  assert.deepEqual(chosen.routes, ['page home', 'api home']);
  assert.equal(chosen.out, 'report.json');
  assert.throws(() => parseMeasureArguments(['--head', 'dist', '--routes', 'page home,page nowhere']), /unknown route "page nowhere"/);
  assert.throws(() => parseMeasureArguments(['--head', 'dist', '--cold', '0']), /--cold takes a whole number from 1 to 50/);
  assert.throws(() => parseMeasureArguments(['--head', 'dist', '--warm', '1']), /--warm takes a whole number from 2 to 500/);
  assert.throws(() => parseMeasureArguments(['--head', 'dist', '--rounds', '3']), /Unknown option '--rounds'/);
  const scripts: Record<string, string> = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).scripts;
  assert.equal(scripts['measure:web-cpu'], 'node scripts/measure-web-cpu.mts');
});

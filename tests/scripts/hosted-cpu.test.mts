import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {
  API_ROUTES, checkHostedCpu, classify, DEFAULT_PACE_MS, DEFAULT_RETRY_AFTER_MS, hostedOrigin, isCpuLimit, isEdgeHit, MAX_RETRY_AFTER_MS, PAGE_KINDS, parseHostedArguments, probeRequests,
  retryAfterMs, summarize,
} from '../../scripts/check-hosted-cpu.mts';
import type {Catalog, HostedRequestInit} from '../../scripts/check-hosted-cpu.mts';

const CATALOG: Catalog = {movies: [{id: 38698, slug: 'the-matrix-resurrections'}, {id: 80691, slug: 'club-kid'}], shows: [{id: 9100001}, {id: 910001}]};
const LIMIT_PAGE = '<html><body><h1>Error</h1><p>Worker exceeded CPU time limit.</p></body></html>';
const PER_ROUND = PAGE_KINDS.length + API_ROUTES.length;
const CATALOG_READS = 2;

function sleeper() {
  const waits: number[] = [];
  return {waits, sleep: async (ms: number) => { waits.push(ms); }};
}

function limited(retryAfter?: string): Response {
  return new Response('Too Many Requests', {status: 429, headers: retryAfter === undefined ? {} : {'retry-after': retryAfter}});
}

interface SiteRequest {
  path: string;
  accept: string | undefined;
  redirect: RequestRedirect | undefined;
}

function stubSite(answer: (target: URL) => Response) {
  const requests: SiteRequest[] = [];
  const fetch = async (url: URL, init?: HostedRequestInit) => {
    const target = new URL(url);
    requests.push({path: `${target.pathname}${target.search}`, accept: init?.headers?.accept, redirect: init?.redirect});
    if (target.pathname === '/api/v2/discover' && target.search === '?page=1') return Response.json({results: [{id: 38698, slug: 'the-matrix-resurrections'}, {id: 0, slug: ''}]});
    if (target.pathname === '/api/v2/shows' && target.search === '?page=1') return Response.json({results: [{id: 910001}]});
    return answer(target);
  };
  return {fetch, requests};
}

function plainAnswer(target: URL): Response {
  if (target.pathname.startsWith('/no-such-page')) return new Response('<title>Yify</title>', {status: 404, headers: {'content-type': 'text/html'}});
  if (target.pathname === '/movie/38698') return new Response(null, {status: 301, headers: {location: '/title/movie/38698-the-matrix-resurrections'}});
  return new Response('ok', {status: 200, headers: {'cache-status': target.pathname === '/api/v2/regions' ? 'EAS; hit' : 'EAS; fwd=miss'}});
}

test('a 5xx is a CPU-limit failure only when its body names the CPU time limit', () => {
  const request = {expect: [200]};
  assert.equal(isCpuLimit(504, LIMIT_PAGE), true);
  assert.equal(isCpuLimit(503, 'cpu time limit exceeded'), true);
  assert.equal(isCpuLimit(504, 'Gateway timeout'), false);
  assert.equal(isCpuLimit(200, LIMIT_PAGE), false);
  assert.equal(isCpuLimit('network error', LIMIT_PAGE), false);
  assert.equal(classify(request, 504, LIMIT_PAGE), 'cpu-limit');
  assert.equal(classify(request, 502, '{"error":{"code":"upstream_unavailable"}}'), 'server');
  assert.equal(classify(request, 400, '{"error":{"code":"invalid_request"}}'), 'unexpected');
  assert.equal(classify({expect: [200, 404]}, 404, ''), 'ok');
  assert.equal(classify(request, 'network error', ''), 'network');
  assert.equal(classify(request, 429, ''), 'rate-limited');
  assert.equal(classify({expect: [200, 429]}, 429, LIMIT_PAGE), 'rate-limited');
  assert.equal(isEdgeHit(new Headers({'cache-status': 'EAS; hit'})), true);
  assert.equal(isEdgeHit(new Headers({'cache-status': 'EAS; fwd=miss'})), false);
  assert.equal(isEdgeHit(new Headers()), false);
});

test('each round covers every page kind and the main API routes, and only pages carry the probe parameter', () => {
  const requests = probeRequests(CATALOG, 1, 'n1');
  assert.deepEqual(requests.filter((request) => request.kind === 'page').map((request) => request.name), PAGE_KINDS);
  assert.deepEqual(requests.filter((request) => request.kind === 'api').map((request) => request.name), API_ROUTES);
  assert.deepEqual(requests.map((request) => request.path), [
    '/?probe=n1',
    '/search?q=alien&probe=n1',
    '/shows?probe=n1',
    '/anime?probe=n1',
    '/library?probe=n1',
    '/you?probe=n1',
    '/plus?probe=n1',
    '/settings?probe=n1',
    '/title/movie/80691-club-kid?probe=n1',
    '/title/tv/910001?probe=n1',
    '/title/tv/910001/season/1?probe=n1',
    '/movie/abc?probe=n1',
    '/movie/80691',
    '/no-such-page-n1',
    '/api/v2/home',
    '/api/v2/discover?page=3',
    '/api/v2/search?q=alien',
    '/api/v2/shows?page=3',
    '/api/v2/title/movie/80691',
    '/api/v2/title/movie/80691/releases',
    '/api/v2/title/tv/910001',
    '/api/v2/title/tv/910001/season/1',
    '/api/v2/regions',
    '/api/v2/providers?region=IN',
    '/api/v2/geo',
    '/api/v2/health',
    '/api/catalog/movies?v=2&page=3',
    '/api/catalog/movie?id=80691&v=2',
  ]);
  assert.ok(requests.filter((request) => request.kind === 'api').every((request) => !request.path.includes('probe=') && request.accept === 'application/json'));
  assert.ok(requests.filter((request) => request.kind === 'page').every((request) => request.accept === 'text/html'));
  assert.deepEqual(probeRequests(CATALOG, 2, 'n2').find((request) => request.name === 'movie')!.path, '/title/movie/38698-the-matrix-resurrections?probe=n2');
});

test('the probe passes with zero CPU-limit failures, and reports edge hits and other server errors without failing on them', async () => {
  let clock = 0;
  const site = stubSite((target) => (target.pathname === '/api/v2/shows' ? new Response('{}', {status: 502}) : plainAnswer(target)));
  const result = await checkHostedCpu('https://preview.example', {rounds: 2, fetch: site.fetch, sleep: sleeper().sleep, now: () => (clock += 5), nonce: () => 'x'});
  assert.equal(result.total, 2 * PER_ROUND);
  assert.equal(result.measured, 2 * PER_ROUND);
  assert.equal(result.cpuLimit, 0);
  assert.equal(result.rateLimited, 0);
  assert.equal(result.retried429, 0);
  assert.deepEqual(result.failures, []);
  assert.deepEqual(result.notes, [
    'api regions: every response came from the edge cache, so no worker run was measured',
    'api shows: 2 server errors that were not the CPU limit (502 502)',
  ]);
  const movie = result.table.find((row) => row.kind === 'page' && row.name === 'movie');
  assert.deepEqual(movie, {kind: 'page', name: 'movie', ok: 2, cpuLimit: 0, server: 0, unexpected: 0, network: 0, rateLimited: 0, retried429: 0, edgeHits: 0, worker: 2, medianMs: 5, failedStatuses: ''});
  const probed = site.requests.slice(2);
  assert.ok(probed.every((request) => request.redirect === 'manual'));
  assert.deepEqual(probed.filter((request) => request.path.startsWith('/title/movie/')).map((request) => request.path), ['/title/movie/38698-the-matrix-resurrections?probe=x0', '/title/movie/38698-the-matrix-resurrections?probe=x1']);
});

test('one CPU-limit response, a rejected request or a dropped connection fails the probe', async () => {
  let calls = 0;
  const site = stubSite((target) => {
    if (target.pathname === '/title/tv/910001' && (calls += 1) === 2) return new Response(LIMIT_PAGE, {status: 504});
    if (target.pathname === '/api/v2/search') return Response.json({error: {code: 'invalid_request'}}, {status: 400});
    if (target.pathname === '/api/v2/geo') throw new TypeError('fetch failed');
    return plainAnswer(target);
  });
  const result = await checkHostedCpu('https://preview.example', {rounds: 3, fetch: site.fetch, sleep: sleeper().sleep, nonce: () => 'y'});
  assert.equal(result.cpuLimit, 1);
  assert.deepEqual(result.failures, [
    `1 of ${3 * PER_ROUND} responses hit the hosting platform's per-request CPU limit`,
    'api search: 3 responses with an unexpected status (400 400 400); the probe must send only requests the route accepts',
    'api geo: 3 requests failed before a response, so they measured nothing',
  ]);
  assert.equal(result.table.find((row) => row.kind === 'page' && row.name === 'show')!.failedStatuses, '504');
});

test('the probe needs real titles from the catalog before it starts', async () => {
  const {sleep} = sleeper();
  const empty = async () => Response.json({results: []});
  await assert.rejects(checkHostedCpu('https://preview.example', {fetch: empty, sleep}), /\/api\/v2\/discover\?page=1 did not answer a result list in 3 attempts \(last answer: 200\)/);
  const cpuLimited = async () => new Response(LIMIT_PAGE, {status: 504});
  await assert.rejects(checkHostedCpu('https://preview.example', {fetch: cpuLimited, sleep}), /did not answer a result list in 3 attempts \(last answer: 504\)/);
  const throttled = async () => limited('1');
  await assert.rejects(checkHostedCpu('https://preview.example', {fetch: throttled, sleep}), /did not answer a result list in 3 attempts \(last answer: 429\)/);
  await assert.rejects(checkHostedCpu('https://preview.example', {rounds: 0, fetch: empty, sleep}), /--rounds must be a whole number from 1 to 50/);
  for (const paceMs of [-1, 1.5, 60_001, Number.NaN]) {
    await assert.rejects(checkHostedCpu('https://preview.example', {paceMs, fetch: empty, sleep}), /--pace-ms must be a whole number of milliseconds from 0 to 60000/);
  }
});

test('a summary that never requested a page kind or an API route fails', () => {
  const {failures} = summarize([{kind: 'page', name: 'home', status: 200, verdict: 'ok', edgeHit: false, ms: 1}]);
  assert.equal(failures.length, PAGE_KINDS.length - 1 + API_ROUTES.length);
  assert.equal(failures[0], 'page search: never requested');
});

test('the command line takes an https origin, a round count and a pace, and the script is wired into package.json', () => {
  assert.deepEqual(parseHostedArguments(['--origin', 'https://yify--v2.expo.app']), {origin: 'https://yify--v2.expo.app', rounds: 6, paceMs: 650});
  assert.deepEqual(parseHostedArguments(['--origin', 'https://yify--v2.expo.app', '--rounds', '12']), {origin: 'https://yify--v2.expo.app', rounds: 12, paceMs: 650});
  assert.deepEqual(parseHostedArguments(['--pace-ms', '1200', '--origin', 'https://yify--v2.expo.app']), {origin: 'https://yify--v2.expo.app', rounds: 6, paceMs: 1200});
  for (const argv of [[], ['--rounds', '3'], ['--origin'], ['--origin', '--rounds'], ['--origin', 'https://a.example', '--rounds', 'x'], ['--origin', 'https://a.example', '--prod'],
    ['--origin', 'https://a.example', '--pace-ms'], ['--origin', 'https://a.example', '--pace-ms', '-5'], ['--origin', 'https://a.example', '--pace-ms', '0.5']]) {
    assert.equal(parseHostedArguments(argv), null, argv.join(' '));
  }
  assert.throws(() => hostedOrigin('http://yify.expo.app'), /--origin must use https/);
  assert.throws(() => hostedOrigin('https://yify.expo.app/api'), /--origin must be a bare origin/);
  assert.equal(hostedOrigin('http://127.0.0.1:8790').origin, 'http://127.0.0.1:8790');
  const scripts: Record<string, string> = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).scripts;
  assert.equal(scripts['check:hosted-cpu'], 'node scripts/check-hosted-cpu.mts');
});

test('every request waits the pace after the previous answer, 650 ms by default, catalog reads included, and the wait never counts as latency', async () => {
  let clock = 0;
  const paced = sleeper();
  const sleep = async (ms: number) => {
    clock += ms;
    await paced.sleep(ms);
  };
  const site = stubSite(plainAnswer);
  const result = await checkHostedCpu('https://preview.example', {rounds: 2, fetch: site.fetch, sleep, now: () => (clock += 5), nonce: () => 'p'});
  assert.equal(DEFAULT_PACE_MS, 650);
  assert.equal(result.paceMs, 650);
  assert.equal(site.requests.length, CATALOG_READS + 2 * PER_ROUND);
  assert.deepEqual(paced.waits, Array(site.requests.length - 1).fill(650));
  assert.ok(result.samples.every((sample) => sample.ms === 5));
  const slower = sleeper();
  await checkHostedCpu('https://preview.example', {rounds: 1, paceMs: 1500, fetch: stubSite(plainAnswer).fetch, sleep: slower.sleep, nonce: () => 'q'});
  assert.deepEqual([...new Set(slower.waits)], [1500]);
  const unpaced = sleeper();
  await checkHostedCpu('http://127.0.0.1:8790', {rounds: 1, paceMs: 0, fetch: stubSite(plainAnswer).fetch, sleep: unpaced.sleep, nonce: () => 'r'});
  assert.deepEqual(unpaced.waits, []);
});

test('a 429 is retried once after its bounded Retry-After and counts as neither a pass nor a CPU-limit failure', async () => {
  const seen = new Map<string, number>();
  const site = stubSite((target) => {
    const count = (seen.get(target.pathname) ?? 0) + 1;
    seen.set(target.pathname, count);
    if (target.pathname === '/api/v2/regions' && count === 1) return limited('7');
    if (target.pathname === '/api/v2/geo') return limited();
    if (target.pathname === '/plus') return count === 1 ? limited('120') : new Response(LIMIT_PAGE, {status: 503});
    return plainAnswer(target);
  });
  const clock = sleeper();
  let elapsed = 0;
  const result = await checkHostedCpu('https://preview.example', {rounds: 1, fetch: site.fetch, sleep: clock.sleep, now: () => (elapsed += 5), nonce: () => 'z'});
  assert.deepEqual(clock.waits.filter((ms) => ms !== 650), [MAX_RETRY_AFTER_MS, 7000, DEFAULT_RETRY_AFTER_MS]);
  assert.deepEqual(site.requests.filter((request) => ['/plus?probe=z0', '/api/v2/regions', '/api/v2/geo'].includes(request.path)).map((request) => request.path),
    ['/plus?probe=z0', '/plus?probe=z0', '/api/v2/regions', '/api/v2/regions', '/api/v2/geo', '/api/v2/geo']);
  const row = (kind: string, name: string) => result.table.find((entry) => entry.kind === kind && entry.name === name);
  assert.deepEqual(row('api', 'regions'), {kind: 'api', name: 'regions', ok: 1, cpuLimit: 0, server: 0, unexpected: 0, network: 0, rateLimited: 0, retried429: 1, edgeHits: 1, worker: 0, medianMs: 5, failedStatuses: ''});
  assert.deepEqual(row('api', 'geo'), {kind: 'api', name: 'geo', ok: 0, cpuLimit: 0, server: 0, unexpected: 0, network: 0, rateLimited: 1, retried429: 1, edgeHits: 0, worker: 0, medianMs: null, failedStatuses: '429'});
  assert.equal(row('page', 'plus')!.cpuLimit, 1);
  assert.equal(result.total, PER_ROUND);
  assert.equal(result.measured, PER_ROUND - 1);
  assert.equal(result.cpuLimit, 1);
  assert.equal(result.rateLimited, 1);
  assert.equal(result.retried429, 3);
  assert.deepEqual(result.failures, [
    `1 of ${PER_ROUND - 1} responses hit the hosting platform's per-request CPU limit`,
    `1 of ${PER_ROUND} requests stayed rate limited (HTTP 429) after one retry, so they measured nothing; rerun later or raise --pace-ms`,
  ]);
  assert.ok(result.notes.every((note) => !/429|rate limit/i.test(note)));
  assert.ok(!result.notes.some((note) => note.startsWith('api geo: every response came from the edge cache')));
});

test('a probe whose only problem is a 429 that clears on the retry passes, and one that stays rate limited fails', async () => {
  let throttledOnce = false;
  const recovering = stubSite((target) => {
    if (target.pathname === '/api/v2/home' && !throttledOnce) {
      throttledOnce = true;
      return limited('2');
    }
    return plainAnswer(target);
  });
  const passed = await checkHostedCpu('https://preview.example', {rounds: 1, fetch: recovering.fetch, sleep: sleeper().sleep, nonce: () => 'a'});
  assert.deepEqual(passed.failures, []);
  assert.equal(passed.retried429, 1);
  assert.equal(passed.rateLimited, 0);
  const blocked = stubSite((target) => (target.pathname.startsWith('/api/') ? limited('1') : plainAnswer(target)));
  const failed = await checkHostedCpu('https://preview.example', {rounds: 1, fetch: blocked.fetch, sleep: sleeper().sleep, nonce: () => 'b'});
  assert.equal(failed.cpuLimit, 0);
  assert.equal(failed.rateLimited, API_ROUTES.length);
  assert.deepEqual(failed.failures, [`${API_ROUTES.length} of ${PER_ROUND} requests stayed rate limited (HTTP 429) after one retry, so they measured nothing; rerun later or raise --pace-ms`]);
  assert.ok(failed.table.filter((row) => row.kind === 'api').every((row) => row.ok === 0 && row.unexpected === 0 && row.rateLimited === 1));
});

test('Retry-After is honoured in seconds or as an HTTP date, never below the pace, never above 30 s, and 20 s when absent or unreadable', () => {
  const now = Date.parse('2026-12-24T12:00:00Z');
  assert.equal(DEFAULT_RETRY_AFTER_MS, 20_000);
  assert.equal(MAX_RETRY_AFTER_MS, 30_000);
  assert.equal(retryAfterMs('12', now), 12_000);
  assert.equal(retryAfterMs(' 3 ', now), 3000);
  assert.equal(retryAfterMs('0', now), 650);
  assert.equal(retryAfterMs('0', now, 0), 0);
  assert.equal(retryAfterMs('0', now, 2000), 2000);
  assert.equal(retryAfterMs('120', now), 30_000);
  assert.equal(retryAfterMs('Thu, 24 Dec 2026 12:00:09 GMT', now), 9000);
  assert.equal(retryAfterMs('Thu, 24 Dec 2026 11:59:00 GMT', now), 650);
  assert.equal(retryAfterMs('Fri, 25 Dec 2026 12:00:00 GMT', now), 30_000);
  for (const value of [null, undefined, '', 'soon', '1.5', '-3']) assert.equal(retryAfterMs(value, now), 20_000, String(value));
});

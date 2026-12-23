import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {API_ROUTES, checkHostedCpu, classify, hostedOrigin, isCpuLimit, isEdgeHit, PAGE_KINDS, parseHostedArguments, probeRequests, summarize} from '../../scripts/check-hosted-cpu.mjs';

const CATALOG = {movies: [{id: 38698, slug: 'the-matrix-resurrections'}, {id: 80691, slug: 'club-kid'}], shows: [{id: 9100001}, {id: 910001}]};
const LIMIT_PAGE = '<html><body><h1>Error</h1><p>Worker exceeded CPU time limit.</p></body></html>';

function stubSite(answer) {
  const requests = [];
  const fetch = async (url, init) => {
    const target = new URL(url);
    requests.push({path: `${target.pathname}${target.search}`, accept: init?.headers?.accept, redirect: init?.redirect});
    if (target.pathname === '/api/v2/discover' && target.search === '?page=1') return Response.json({results: [{id: 38698, slug: 'the-matrix-resurrections'}, {id: 0, slug: ''}]});
    if (target.pathname === '/api/v2/shows' && target.search === '?page=1') return Response.json({results: [{id: 910001}]});
    return answer(target);
  };
  return {fetch, requests};
}

function plainAnswer(target) {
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
  assert.deepEqual(probeRequests(CATALOG, 2, 'n2').find((request) => request.name === 'movie').path, '/title/movie/38698-the-matrix-resurrections?probe=n2');
});

test('the probe passes with zero CPU-limit failures, and reports edge hits and other server errors without failing on them', async () => {
  let clock = 0;
  const site = stubSite((target) => (target.pathname === '/api/v2/shows' ? new Response('{}', {status: 502}) : plainAnswer(target)));
  const result = await checkHostedCpu('https://preview.example', {rounds: 2, fetch: site.fetch, now: () => (clock += 5), nonce: () => 'x'});
  assert.equal(result.total, 2 * (PAGE_KINDS.length + API_ROUTES.length));
  assert.equal(result.cpuLimit, 0);
  assert.deepEqual(result.failures, []);
  assert.deepEqual(result.notes, [
    'api regions: every response came from the edge cache, so no worker run was measured',
    'api shows: 2 server errors that were not the CPU limit (502 502)',
  ]);
  const movie = result.table.find((row) => row.kind === 'page' && row.name === 'movie');
  assert.deepEqual(movie, {kind: 'page', name: 'movie', ok: 2, cpuLimit: 0, server: 0, unexpected: 0, network: 0, edgeHits: 0, worker: 2, medianMs: 5, failedStatuses: ''});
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
  const result = await checkHostedCpu('https://preview.example', {rounds: 3, fetch: site.fetch, nonce: () => 'y'});
  assert.equal(result.cpuLimit, 1);
  assert.deepEqual(result.failures, [
    `1 of ${3 * (PAGE_KINDS.length + API_ROUTES.length)} responses hit the hosting platform's per-request CPU limit`,
    'api search: 3 responses with an unexpected status (400 400 400); the probe must send only requests the route accepts',
    'api geo: 3 requests failed before a response, so they measured nothing',
  ]);
  assert.equal(result.table.find((row) => row.kind === 'page' && row.name === 'show').failedStatuses, '504');
});

test('the probe needs real titles from the catalog before it starts', async () => {
  const empty = async () => Response.json({results: []});
  await assert.rejects(checkHostedCpu('https://preview.example', {fetch: empty}), /\/api\/v2\/discover\?page=1 did not answer a result list in 3 attempts/);
  const limited = async () => new Response(LIMIT_PAGE, {status: 504});
  await assert.rejects(checkHostedCpu('https://preview.example', {fetch: limited}), /did not answer a result list/);
  await assert.rejects(checkHostedCpu('https://preview.example', {rounds: 0, fetch: empty}), /--rounds must be a whole number from 1 to 50/);
});

test('a summary that never requested a page kind or an API route fails', () => {
  const {failures} = summarize([{kind: 'page', name: 'home', status: 200, verdict: 'ok', edgeHit: false, ms: 1}]);
  assert.equal(failures.length, PAGE_KINDS.length - 1 + API_ROUTES.length);
  assert.equal(failures[0], 'page search: never requested');
});

test('the command line takes an https origin and a round count, and the script is wired into package.json', () => {
  assert.deepEqual(parseHostedArguments(['--origin', 'https://yify--v2.expo.app']), {origin: 'https://yify--v2.expo.app', rounds: 6});
  assert.deepEqual(parseHostedArguments(['--origin', 'https://yify--v2.expo.app', '--rounds', '12']), {origin: 'https://yify--v2.expo.app', rounds: 12});
  for (const argv of [[], ['--rounds', '3'], ['--origin'], ['--origin', '--rounds'], ['--origin', 'https://a.example', '--rounds', 'x'], ['--origin', 'https://a.example', '--prod']]) {
    assert.equal(parseHostedArguments(argv), null, argv.join(' '));
  }
  assert.throws(() => hostedOrigin('http://yify.expo.app'), /--origin must use https/);
  assert.throws(() => hostedOrigin('https://yify.expo.app/api'), /--origin must be a bare origin/);
  assert.equal(hostedOrigin('http://127.0.0.1:8790').origin, 'http://127.0.0.1:8790');
  const scripts = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).scripts;
  assert.equal(scripts['check:hosted-cpu'], 'node scripts/check-hosted-cpu.mjs');
});

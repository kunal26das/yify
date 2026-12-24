import assert from 'node:assert/strict';
import {test} from 'node:test';
import {APP_NAME, APP_VERSION, SITE_ORIGIN} from '@/core/config/app';
import {
  EZTV_BASE_URL, EZTV_FALLBACK_HOSTS, EZTV_REQUEST_HEADERS, EztvApiDataSource, eztvHostLabel, EztvUnavailableError, isEztvChallenge,
} from './dataSource';
import {EztvShowRepository} from './showRepository';

interface Seen {
  url: string;
  headers: Headers;
}

interface Upstream {
  fetch: typeof fetch;
  seen: Seen[];
  hosts(): string[];
}

const TORRENT = {id: 7, title: 'Harbor Lights S01E05 1080p WEB', imdb_id: '9100001', season: '1', episode: '5', date_released_unix: 1_766_000_000};

function challenge(): Response {
  return new Response('<!DOCTYPE html><html><head><title>Just a moment...</title></head><body></body></html>', {
    status: 403, headers: {'Content-Type': 'text/html; charset=UTF-8', 'cf-mitigated': 'challenge', 'Server': 'cloudflare'},
  });
}

function htmlPage(): Response {
  return new Response('<html><body>Checking your browser</body></html>', {status: 200, headers: {'Content-Type': 'text/html; charset=UTF-8'}});
}

function torrents(page = 1, list: unknown[] = [TORRENT]): Response {
  return Response.json({torrents_count: list.length, limit: 50, page, ...(list.length > 0 ? {torrents: list} : {})});
}

function upstream(answer: (url: URL) => Response | Promise<Response>): Upstream {
  const seen: Seen[] = [];
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    seen.push({url: request.url, headers: request.headers});
    return answer(new URL(request.url));
  }) as typeof fetch;
  return {fetch: fetcher, seen, hosts: () => seen.map((entry) => new URL(entry.url).hostname)};
}

function source(network: Upstream): EztvApiDataSource {
  return new EztvApiDataSource(undefined, undefined, network.fetch);
}

const onPrimary = (respond: () => Response) => (url: URL) => (url.hostname === 'eztvx.to' ? respond() : torrents(Number(url.searchParams.get('page'))));

test('every EZTV request names the app and its site and asks for JSON, on eztvx.to and on each fallback host', async () => {
  assert.equal(EZTV_BASE_URL, 'https://eztvx.to/api');
  assert.deepEqual(EZTV_FALLBACK_HOSTS.map((host) => host.hostname), ['eztv.wf', 'eztv.tf']);
  assert.deepEqual({...EZTV_REQUEST_HEADERS}, {'Accept': 'application/json', 'User-Agent': `${APP_NAME}/${APP_VERSION} (+${SITE_ORIGIN})`});
  assert.match(EZTV_REQUEST_HEADERS['User-Agent'], /^\w+\/\d+\.\d+\.\d+ \(\+https:\/\/[a-z0-9.-]+\)$/);
  const network = upstream(() => challenge());
  await assert.rejects(source(network).getTorrents({page: 1}), EztvUnavailableError);
  assert.equal(network.seen.length, 3);
  for (const {headers} of network.seen) {
    assert.equal(headers.get('user-agent'), EZTV_REQUEST_HEADERS['User-Agent']);
    assert.equal(headers.get('accept'), 'application/json');
  }
});

test('a Cloudflare challenge from eztvx.to repeats the same path and query once on eztv.wf, which answers', async () => {
  const network = upstream(onPrimary(challenge));
  const body = await source(network).getTorrents({page: 2, limit: 10, imdb_id: '9100001'});
  assert.deepEqual(network.seen.map((entry) => entry.url), [
    'https://eztvx.to/api/get-torrents?page=2&limit=10&imdb_id=9100001',
    'https://eztv.wf/api/get-torrents?page=2&limit=10&imdb_id=9100001',
  ]);
  assert.deepEqual(body.torrents?.map((torrent) => torrent.id), [7]);
});

test('an HTML page where the API answers JSON counts as a challenge', async () => {
  const network = upstream(onPrimary(htmlPage));
  assert.equal((await source(network).getTorrents({page: 1})).page, 1);
  assert.deepEqual(network.hosts(), ['eztvx.to', 'eztv.wf']);
});

test('eztv.tf is asked only after eztv.wf challenges too, and when all three challenge the call fails with the error it always had', async () => {
  const third = upstream((url) => (url.hostname === 'eztv.tf' ? torrents() : challenge()));
  assert.equal((await source(third).getTorrents({page: 1})).page, 1);
  assert.deepEqual(third.hosts(), ['eztvx.to', 'eztv.wf', 'eztv.tf']);
  const none = upstream(() => challenge());
  await assert.rejects(source(none).getTorrents({page: 1}), (error) => error instanceof EztvUnavailableError);
  assert.deepEqual(none.hosts(), ['eztvx.to', 'eztv.wf', 'eztv.tf']);
});

test('every other refusal or failure stays on eztvx.to with its usual single retry, so a fallback host is never asked', async () => {
  const cases: [string, () => Response | Promise<Response>, number][] = [
    ['a block without a challenge', () => new Response('<html>Sorry, you have been blocked</html>', {status: 403, headers: {'Content-Type': 'text/html'}}), 1],
    ['a challenge header on a status other than 403', () => new Response('<html></html>', {status: 503, headers: {'Content-Type': 'text/html', 'cf-mitigated': 'challenge', 'Retry-After': '5'}}), 1],
    ['a missing page', () => new Response('Not Found', {status: 404, headers: {'Content-Type': 'text/plain'}}), 1],
    ['a rate limit', () => new Response('Too Many Requests', {status: 429, headers: {'Content-Type': 'text/plain'}}), 1],
    ['an outage', () => new Response('<html>Bad Gateway</html>', {status: 502, headers: {'Content-Type': 'text/html'}}), 2],
    ['a broken JSON body', () => new Response('{"torrents":', {status: 200, headers: {'Content-Type': 'application/json'}}), 2],
    ['an invalid envelope', () => Response.json({error: 'private upstream error'}), 1],
    ['a network failure', () => Promise.reject(new TypeError('fetch failed')), 2],
  ];
  for (const [label, respond, attempts] of cases) {
    const network = upstream(respond);
    await assert.rejects(source(network).getTorrents({page: 1}), EztvUnavailableError, label);
    assert.deepEqual(network.hosts(), Array.from({length: attempts}, () => 'eztvx.to'), label);
  }
});

test('after a challenge, the rest of the request goes straight to the host that answered, and a new request starts on eztvx.to again', async () => {
  const network = upstream((url) => {
    if (url.hostname === 'eztvx.to') return challenge();
    const page = Number(url.searchParams.get('page'));
    return torrents(page, page === 1 ? [TORRENT] : []);
  });
  const episodes = await new EztvShowRepository(source(network)).listEpisodes('9100001');
  assert.deepEqual(episodes.map((episode) => episode.id), [7]);
  assert.deepEqual(network.seen.map((entry) => `${new URL(entry.url).hostname} ${new URL(entry.url).searchParams.get('page')}`), [
    'eztvx.to 1', 'eztv.wf 1', 'eztv.wf 2',
  ]);
  await source(network).getTorrents({page: 1});
  assert.deepEqual(network.hosts().slice(3), ['eztvx.to', 'eztv.wf']);
});

test('once every host has challenged, later calls of the same request ask eztv.tf alone, so a request makes at most two extra attempts', async () => {
  const network = upstream(() => challenge());
  const api = source(network);
  await assert.rejects(api.getTorrents({page: 1}), EztvUnavailableError);
  await assert.rejects(api.getTorrents({page: 2}), EztvUnavailableError);
  assert.deepEqual(network.hosts(), ['eztvx.to', 'eztv.wf', 'eztv.tf', 'eztv.tf']);
});

test('the answer is cached under the request itself, whichever host gave it', async () => {
  const network = upstream(onPrimary(challenge));
  const api = source(network);
  const first = await api.getTorrents({page: 1, imdb_id: '9100001'});
  const second = await api.getTorrents({page: 1, limit: 50, imdb_id: '9100001'});
  assert.equal(second, first);
  assert.equal(network.seen.length, 2);
});

test('a challenge is a 403 with cf-mitigated: challenge, or an HTML page answering with a success status', () => {
  const response = (status: number, headers: Record<string, string>) => new Response('x', {status, headers});
  assert.equal(isEztvChallenge(challenge()), true);
  assert.equal(isEztvChallenge(response(403, {'cf-mitigated': ' Challenge '})), true);
  assert.equal(isEztvChallenge(htmlPage()), true);
  assert.equal(isEztvChallenge(response(200, {'Content-Type': 'TEXT/HTML'})), true);
  assert.equal(isEztvChallenge(response(403, {'Content-Type': 'text/html'})), false);
  assert.equal(isEztvChallenge(response(503, {'Content-Type': 'text/html', 'cf-mitigated': 'challenge'})), false);
  assert.equal(isEztvChallenge(response(200, {'Content-Type': 'application/json; charset=utf-8'})), false);
  assert.equal(isEztvChallenge(response(200, {})), false);
});

test('the log label of an EZTV request is a fixed name for its host, never the URL', () => {
  assert.equal(eztvHostLabel('https://eztvx.to/api/get-torrents?page=1&limit=50'), 'shows');
  assert.equal(eztvHostLabel('https://eztv.wf/api/get-torrents?page=1&limit=50&imdb_id=9100001'), 'shows-wf');
  assert.equal(eztvHostLabel('https://EZTV.TF/api/get-torrents?page=3'), 'shows-tf');
  assert.equal(eztvHostLabel('https://eztv.wf.example/api/get-torrents'), 'shows');
  assert.equal(eztvHostLabel('http://eztv.wf/api/get-torrents'), 'shows');
});

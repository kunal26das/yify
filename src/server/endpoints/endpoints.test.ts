import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import {afterEach, beforeEach, test} from 'node:test';
import {availabilityRoute} from './availability';
import {catalogListRoute} from './catalogList';
import {findRoute} from './find';
import {countryFromHeader, geoRoute} from './geo';
import {healthRoute} from './health';
import {homeRoute} from './home';
import {imageRoute} from './image';
import {providersRoute} from './providers';
import {regionsRoute} from './regions';
import {releasesRoute} from './releases';
import {searchRoute} from './search';
import {seasonRoute} from './season';
import {showsRoute} from './shows';
import {titleRoute} from './title';

process.env.YIFY_API_FIXTURES = '1';

const FIXTURES = new URL('../fixtures/v2/', import.meta.url);

const originalLog = console.log;

beforeEach(() => {
  console.log = () => undefined;
});

afterEach(() => {
  console.log = originalLog;
});

function get(path: string, headers: Record<string, string> = {}): Request {
  return new Request(`https://yify.expo.app/api/v2${path}`, {headers});
}

function post(path: string, body: unknown): Request {
  return new Request(`https://yify.expo.app/api/v2${path}`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
}

async function json(response: Response): Promise<any> {
  return response.json();
}

test('home answers the fixture sections in order and takes no parameters', async () => {
  const home = await homeRoute(get('/home'), {});
  assert.equal(home.status, 200);
  assert.equal(home.headers.get('x-yify-source'), 'fixture');
  assert.match(home.headers.get('cache-control') ?? '', /^public, max-age=300, s-maxage=900/);
  const body = await json(home);
  assert.equal(body.hero.length, 4);
  assert.deepEqual(body.rails.map((rail: {id: string; kind: string}) => `${rail.id}:${rail.kind}`),
    ['just-added:landscape', 'latest-episodes:shows', 'top-10:ranked', 'uhd:posters', 'top-rated:posters', 'loved:posters']);
  assert.equal((await homeRoute(get('/home?region=IN'), {})).status, 400);
  assert.equal((await homeRoute(get('/home?x=1'), {})).status, 400);
});

test('the browse list and movie search answer the recorded YTS pages and reject TMDB-era parameters', async () => {
  const browse = await json(await catalogListRoute(get('/discover'), {}));
  assert.equal(browse.results.length, 6);
  assert.ok(browse.results.every((item: {type: string}) => item.type === 'movie'));
  const filtered = await json(await catalogListRoute(get('/discover?genre=action&quality=1080p&rating=7&sort=seeds&order=asc&page=2'), {}));
  assert.equal(filtered.page, 2);
  assert.equal((await catalogListRoute(get('/discover?type=movie'), {})).status, 400);
  assert.equal((await catalogListRoute(get('/discover?providers=8'), {})).status, 400);
  const matrix = await json(await searchRoute(get('/search?q=MATRIX'), {}));
  assert.equal(matrix.q, 'MATRIX');
  assert.ok(matrix.results.length > 0);
  assert.ok(matrix.results.every((item: {title: string}) => /matrix/i.test(item.title)));
  const imdb = await json(await searchRoute(get('/search?q=tt10838180'), {}));
  assert.deepEqual(imdb.results.map((item: {key: string}) => item.key), ['movie:38698']);
  assert.equal((await json(await searchRoute(get('/search?q=zxqvbnmlkjhg'), {}))).totalResults, 0);
  assert.match((await searchRoute(get('/search?q=matrix'), {})).headers.get('cache-control') ?? '', /^public, max-age=300, s-maxage=3600/);
  assert.equal((await searchRoute(get('/search?q=%20'), {})).status, 400);
  assert.equal((await searchRoute(get('/search?q=keanu&type=person'), {})).status, 400);
});

test('title, releases, shows and seasons answer their fixtures and 404 everything else', async () => {
  const matrix = await json(await titleRoute(get('/title/movie/38698'), {type: 'movie', id: '38698'}));
  assert.equal(matrix.title.key, 'movie:38698');
  assert.equal('availability' in matrix.title, false);
  const missing = await titleRoute(get('/title/movie/1'), {type: 'movie', id: '1'});
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get('cache-control'), 'public, max-age=3600, s-maxage=86400');
  assert.equal((await titleRoute(get('/title/movie/38698?region=IN'), {type: 'movie', id: '38698'})).status, 400);
  assert.equal((await titleRoute(get('/title/anime/38698'), {type: 'anime', id: '38698'})).status, 400);
  assert.equal((await titleRoute(get('/title/tv/38698'), {type: 'tv', id: '38698'})).status, 404);
  assert.ok((await json(await releasesRoute(get('/title/movie/38698/releases'), {type: 'movie', id: '38698'}))).releases.length > 0);
  assert.equal((await releasesRoute(get('/title/tv/910001/releases'), {type: 'tv', id: '910001'})).status, 404);
  const lantern = await json(await titleRoute(get('/title/tv/910001'), {type: 'tv', id: '910001'}));
  assert.equal(lantern.show.key, 'tv:910001');
  assert.deepEqual(lantern.show.seasons.map((item: {season: number}) => item.season), [2, 1, 0]);
  const shows = await json(await showsRoute(get('/shows'), {}));
  assert.ok(shows.results.some((item: {key: string}) => item.key === 'tv:910001'));
  const other = await json(await seasonRoute(get('/title/tv/910001/season/0'), {type: 'tv', id: '910001', season: '0'}));
  assert.equal(other.episodes.length, 1);
  assert.equal((await seasonRoute(get('/title/tv/910001/season/9'), {type: 'tv', id: '910001', season: '9'})).status, 404);
  assert.equal((await seasonRoute(get('/title/movie/38698/season/1'), {type: 'movie', id: '38698', season: '1'})).status, 404);
});

test('fixture mode serves every generated title, release list, show and season, so a click-through meets no fixture gap', async () => {
  const names = readdirSync(FIXTURES).filter((name) => name.endsWith('.json'));
  const fixture = (name: string) => JSON.parse(readFileSync(new URL(name, FIXTURES), 'utf8'));
  let served = 0;
  for (const name of names) {
    const [kind, type, id, season] = name.replace(/\.json$/, '').split('.');
    let response: Response | null = null;
    if (kind === 'title') response = await titleRoute(get(`/title/${type}/${id}`), {type, id});
    else if (kind === 'releases') response = await releasesRoute(get(`/title/${type}/${id}/releases`), {type, id});
    else if (kind === 'season') response = await seasonRoute(get(`/title/${type}/${id}/season/${season}`), {type, id, season});
    if (response === null) continue;
    assert.equal(response.status, 200, name);
    assert.deepEqual(await json(response), fixture(name), name);
    served += 1;
  }
  assert.equal(served, names.filter((name) => /^(?:title|releases|season)\./.test(name)).length);
  assert.ok(served > 0);
});

test('reference routes answer regions and providers', async () => {
  assert.ok((await json(await regionsRoute(get('/regions'), {}))).regions.some((region: {code: string}) => region.code === 'IN'));
  const providers = await providersRoute(get('/providers?region=US'), {});
  assert.match(providers.headers.get('cache-control') ?? '', /^public, max-age=86400/);
  assert.equal((await json(providers)).region, 'US');
  assert.equal((await json(await providersRoute(get('/providers?region=BR'), {}))).region, 'BR');
  assert.equal((await providersRoute(get('/providers'), {})).status, 400);
});

test('availability answers known keys, null for unknown ones and validates the body', async () => {
  const response = await availabilityRoute(post('/availability', {region: 'IN', keys: ['tv:944947', 'movie:38698', 'movie:1']}), {});
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control') ?? '', /^public, max-age=0, s-maxage=21600/);
  const body = await json(response);
  assert.equal(body.items['tv:944947'].region, 'IN');
  assert.equal(body.items['movie:1'], null);
  assert.deepEqual(body.failed, []);
  const tooMany = await availabilityRoute(post('/availability', {region: 'IN', keys: Array.from({length: 41}, (_, index) => `movie:${index + 1}`)}), {});
  assert.equal(tooMany.status, 413);
  assert.equal((await availabilityRoute(post('/availability', {region: 'IN'}), {})).status, 400);
  assert.equal((await availabilityRoute(post('/availability', {region: 'IN', keys: ['person:6384']}), {})).status, 400);
});

test('find answers from the mapping fixtures', async () => {
  const find = await json(await findRoute(get('/find/tt0944947'), {imdbId: 'tt0944947'}));
  assert.equal(find.artwork.type, 'tv');
  assert.equal((await findRoute(get('/find/tt0000001'), {imdbId: 'tt0000001'})).status, 404);
});

test('geo reads the EAS country header, health reports fixtures and fixture mode serves no images', async () => {
  const geo = await geoRoute(get('/geo', {'eas-ip-country': 'in'}), {});
  assert.equal(geo.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(await json(geo), {v: 2, country: 'IN'});
  assert.equal(countryFromHeader('XX'), null);
  assert.equal(countryFromHeader('T1'), null);
  assert.equal(countryFromHeader(null), null);
  const health = await healthRoute(get('/health'), {});
  assert.equal(health.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(await json(health), {v: 2, ok: true, upstream: 'ok'});
  assert.equal((await imageRoute(get('/img/w342/abcdef.jpg'), {size: 'w342', file: 'abcdef.jpg'})).status, 404);
  assert.equal((await imageRoute(get('/img/original/abcdef.jpg'), {size: 'original', file: 'abcdef.jpg'})).status, 400);
});

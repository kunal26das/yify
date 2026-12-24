import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {
  decodeAvailabilityResponse,
  decodeCatalogHomeResponse,
  decodeCatalogListResponse,
  decodeCatalogSearchResponse,
  decodeFindResponse,
  decodeMovieReleasesResponse,
  decodeMovieTitleResponse,
  decodeProvidersResponse,
  decodeRegionsResponse,
  decodeShowResponse,
  decodeShowSeasonResponse,
  decodeShowsResponse,
} from '@/core/api/decode';
import {buildFixtures} from '@/server/testing/fixtureGenerator';
import * as policy from '../policy/bannedStrings.mts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const FIXTURES = join(ROOT, 'src/server/fixtures/v2/');
const CATALOG_FIXTURE_DIRS = ['src/server/sources/fixtures', 'src/server/v2catalog/snapshots', 'tests/contracts/v1-goldens'];
const KB = 1024;

const EXPECTED = [
  'availability.IN.json', 'availability.US.json', 'find.json', 'home.json', 'lists.json', 'providers.IN.json', 'providers.US.json', 'regions.json',
  'releases.movie.23.json', 'releases.movie.24.json', 'releases.movie.26977.json', 'releases.movie.28.json', 'releases.movie.29.json',
  'releases.movie.38130.json', 'releases.movie.38698.json', 'releases.movie.38746.json', 'releases.movie.38982.json', 'releases.movie.39166.json',
  'releases.movie.40617.json', 'releases.movie.59406.json', 'releases.movie.80687.json', 'releases.movie.80688.json', 'releases.movie.80689.json',
  'releases.movie.80691.json', 'search.json', 'season.tv.9100001.1.json', 'season.tv.9100003.1.json', 'season.tv.9100003.2.json',
  'season.tv.9100004.1.json', 'season.tv.9100005.3.json', 'season.tv.9100005.4.json', 'season.tv.9100006.0.json', 'season.tv.9100006.1.json',
  'season.tv.910001.0.json', 'season.tv.910001.1.json', 'season.tv.910001.2.json', 'shows.json', 'title.movie.23.json', 'title.movie.24.json',
  'title.movie.26977.json', 'title.movie.28.json', 'title.movie.29.json', 'title.movie.38130.json', 'title.movie.38698.json',
  'title.movie.38746.json', 'title.movie.38982.json', 'title.movie.39166.json', 'title.movie.40617.json', 'title.movie.59406.json',
  'title.movie.80687.json', 'title.movie.80688.json', 'title.movie.80689.json', 'title.movie.80691.json', 'title.tv.9100001.json',
  'title.tv.9100002.json', 'title.tv.9100003.json', 'title.tv.9100004.json', 'title.tv.9100005.json', 'title.tv.9100006.json',
  'title.tv.910001.json',
];

type Decoder = (body: unknown) => unknown;

interface Rule {
  pattern: RegExp;
  decode: Decoder;
  maxBytes: number;
  keyed?: boolean;
}

const RULES: readonly Rule[] = [
  {pattern: /^home\.json$/, decode: decodeCatalogHomeResponse, maxBytes: 150 * KB},
  {pattern: /^lists\.json$/, decode: decodeCatalogListResponse, maxBytes: 60 * KB, keyed: true},
  {pattern: /^search\.json$/, decode: decodeCatalogSearchResponse, maxBytes: 60 * KB, keyed: true},
  {pattern: /^shows\.json$/, decode: decodeShowsResponse, maxBytes: 80 * KB, keyed: true},
  {pattern: /^title\.movie\.\d+\.json$/, decode: decodeMovieTitleResponse, maxBytes: 80 * KB},
  {pattern: /^releases\.movie\.\d+\.json$/, decode: decodeMovieReleasesResponse, maxBytes: 16 * KB},
  {pattern: /^title\.tv\.\d+\.json$/, decode: decodeShowResponse, maxBytes: 80 * KB},
  {pattern: /^season\.tv\.\d+\.\d+\.json$/, decode: decodeShowSeasonResponse, maxBytes: 300 * KB},
  {pattern: /^regions\.json$/, decode: decodeRegionsResponse, maxBytes: 20 * KB},
  {pattern: /^providers\.[A-Z]{2}\.json$/, decode: decodeProvidersResponse, maxBytes: 80 * KB},
  {pattern: /^availability\.[A-Z]{2}\.json$/, decode: decodeAvailabilityResponse, maxBytes: 200 * KB},
  {pattern: /^find\.json$/, decode: decodeFindResponse, maxBytes: 8 * KB, keyed: true},
];

function fixtureFiles(): string[] {
  return readdirSync(FIXTURES).filter((name) => name.endsWith('.json')).sort();
}

function text(name: string): string {
  return readFileSync(join(FIXTURES, name), 'utf8');
}

function json(name: string): any {
  return JSON.parse(text(name));
}

function rule(name: string): Rule {
  const found = RULES.find((candidate) => candidate.pattern.test(name));
  assert.ok(found, `${name} has no decoder`);
  return found;
}

function bodies(name: string): [string, unknown][] {
  const data = json(name);
  if (!rule(name).keyed) return [[name, data]];
  assert.ok(typeof data === 'object' && data !== null && !Array.isArray(data), name);
  return Object.entries(data).map(([key, value]) => [`${name} ${key}`, value]);
}

test('the fixture folder holds exactly the generated fixtures', () => {
  assert.deepEqual(fixtureFiles(), [...EXPECTED].sort());
  assert.deepEqual(readdirSync(FIXTURES).filter((name) => !name.endsWith('.json')), []);
});

test('the committed fixtures are byte for byte what the generator builds from the recordings', async () => {
  const files = await buildFixtures();
  assert.deepEqual([...files.keys()], fixtureFiles());
  for (const [name, body] of files) assert.equal(text(name), body, `${name} is stale: run node scripts/dev/generate-v2-fixtures.mts`);
});

test('every fixture decodes with the client decoders without dropping anything', () => {
  for (const name of fixtureFiles()) {
    for (const [label, body] of bodies(name)) assert.deepStrictEqual(rule(name).decode(body), body, `${label} lost data while decoding`);
  }
});

test('the comparison fails when a decoder drops an item', () => {
  const home = json('home.json');
  home.rails[0].items[0].key = 'movie:0';
  assert.notDeepStrictEqual(decodeCatalogHomeResponse(home), home);
  const title = json('title.movie.38698.json');
  title.title.genres[0].slug = 'Action';
  assert.notDeepStrictEqual(decodeMovieTitleResponse(title), title);
});

test('every fixture response fits the size cap of its endpoint', () => {
  for (const name of fixtureFiles()) {
    for (const [label, body] of bodies(name)) {
      const bytes = Buffer.byteLength(JSON.stringify(body));
      assert.ok(bytes <= rule(name).maxBytes, `${label} is ${bytes} bytes, over ${rule(name).maxBytes}`);
    }
  }
});

test('fixture names match their content', () => {
  for (const name of fixtureFiles()) {
    const region = /^(?:providers|availability)\.([A-Z]{2})\.json$/.exec(name);
    if (region) assert.equal(json(name).region, region[1], name);
    const movie = /^title\.movie\.(\d+)\.json$/.exec(name);
    if (movie) assert.equal(json(name).title.key, `movie:${movie[1]}`, name);
    const releases = /^releases\.movie\.(\d+)\.json$/.exec(name);
    if (releases) assert.equal(json(name).key, `movie:${releases[1]}`, name);
    const show = /^title\.tv\.(\d+)\.json$/.exec(name);
    if (show) assert.equal(json(name).show.key, `tv:${show[1]}`, name);
    const season = /^season\.tv\.(\d+)\.(\d+)\.json$/.exec(name);
    if (season) {
      assert.equal(json(name).key, `tv:${season[1]}`, name);
      assert.equal(json(name).season, Number(season[2]), name);
    }
  }
  for (const page of Object.values(json('lists.json')) as {results: {type: string}[]}[]) assert.ok(page.results.every((item) => item.type === 'movie'));
  for (const page of Object.values(json('shows.json')) as {results: {type: string}[]}[]) assert.ok(page.results.every((item) => item.type === 'tv'));
});

test('search holds the text, IMDb code and empty searches, and the text search finds the detail fixture', () => {
  const search = json('search.json') as Record<string, {q: string; results: {key: string}[]}>;
  assert.deepEqual(Object.values(search).map((page) => page.q), ['matrix', 'tt10838180', 'zxqvbnmlkjhg']);
  const [text, imdb, empty] = Object.values(search);
  assert.ok(text.results.some((item) => item.key === 'movie:38698'));
  assert.deepEqual(imdb.results.map((item) => item.key), ['movie:38698']);
  assert.deepEqual(empty.results, []);
});

test('the mapping fixtures hold TMDB artwork by IMDb id', () => {
  const find = json('find.json');
  assert.deepEqual(Object.keys(find).sort(), ['tt0133093', 'tt0910001', 'tt0944947', 'tt2224026', 'tt4154756']);
  assert.equal(find.tt0133093.artwork.type, 'movie');
  assert.equal(find.tt0944947.artwork.type, 'tv');
});

test('a show in fixture mode has TMDB artwork: Lantern Street, its show page, its seasons and its card on Home and Shows', () => {
  const lantern = json('find.json').tt0910001;
  assert.equal(lantern.artwork.type, 'tv');
  assert.equal(lantern.artwork.title, 'Lantern Street');
  assert.ok(lantern.artwork.posterPath);
  assert.equal(json('title.tv.910001.json').show.imdbId, 'tt0910001');
  const strip = json('home.json').rails.find((rail: {id: string}) => rail.id === 'latest-episodes');
  assert.equal(strip.items.find((show: {key: string}) => show.key === 'tv:910001').thumbnailPath, lantern.artwork.posterPath);
  assert.ok((Object.values(json('shows.json')) as {results: {key: string}[]}[]).some((page) => page.results.some((show) => show.key === 'tv:910001')));
});

function linkedKeys(value: unknown, type: 'movie' | 'tv', keys = new Set<string>()): Set<string> {
  if (Array.isArray(value)) for (const item of value) linkedKeys(item, type, keys);
  else if (value !== null && typeof value === 'object') {
    const key = (value as {key?: unknown}).key;
    if (typeof key === 'string' && key.startsWith(`${type}:`)) keys.add(key);
    for (const child of Object.values(value)) linkedKeys(child, type, keys);
  }
  return keys;
}

test('fixture mode clicks through: every movie and show a fixture links to has its own title fixture', () => {
  const home = json('home.json');
  const heroAndRails = linkedKeys([home.hero, home.rails.filter((rail: {kind: string}) => rail.kind !== 'shows')], 'movie');
  assert.ok(home.hero.length > 0 && heroAndRails.size > home.hero.length);
  for (const key of heroAndRails) assert.ok(fixtureFiles().includes(`title.movie.${key.slice('movie:'.length)}.json`), `Home links to ${key} without a title fixture`);
  const everything = fixtureFiles().map((name) => json(name));
  for (const key of linkedKeys(everything, 'movie')) {
    const id = key.slice('movie:'.length);
    assert.ok(fixtureFiles().includes(`title.movie.${id}.json`), `${key} is linked but has no title fixture`);
    assert.ok(fixtureFiles().includes(`releases.movie.${id}.json`), `${key} is linked but has no releases fixture`);
  }
  const shows = linkedKeys([home, json('shows.json')], 'tv');
  assert.equal(shows.size, 7);
  for (const key of linkedKeys(everything, 'tv')) {
    const id = key.slice('tv:'.length);
    assert.ok(fixtureFiles().includes(`title.tv.${id}.json`), `${key} is linked but has no show fixture`);
    for (const {season} of json(`title.tv.${id}.json`).show.seasons as {season: number}[]) {
      assert.ok(fixtureFiles().includes(`season.tv.${id}.${season}.json`), `${key} lists season ${season} but has no season fixture`);
    }
  }
});

test('the availability fixtures hold the recorded show for both fixture regions', () => {
  for (const region of ['IN', 'US']) {
    const items = json(`availability.${region}.json`).items;
    assert.deepEqual(Object.keys(items), ['tv:944947'], region);
    assert.ok(items['tv:944947'], region);
  }
});

test('fixtures name only the catalog artwork hosts and release names, with no other banned string, API host or credential', () => {
  const upstreamNames = new Set(['/\\byts\\b/i', '/yts\\.(mx|pw|lt|am|ag|to)/i', '/eztv/i']);
  const extra = [/infohash/i, /free movies/i, /watch movies/i, /watch now/i, /api\.themoviedb\.org/i, /api_key/i, /\b[0-9a-f]{32}\b/i,
    /\b(?!0{40}\b)[0-9a-f]{40}\b/i, /movies-api/i, /get-torrents/i];
  for (const name of fixtureFiles()) {
    const body = text(name);
    assert.deepEqual(policy.bannedMatches(body).filter((pattern) => !upstreamNames.has(pattern)), [], name);
    for (const pattern of extra) assert.doesNotMatch(body, pattern, name);
  }
});

test('the catalog recordings, loader snapshots and v1 goldens may name their upstreams but carry no credential, magnet link or info hash', () => {
  const files = CATALOG_FIXTURE_DIRS.flatMap((directory) => readdirSync(join(ROOT, directory)).filter((name) => name.endsWith('.json')).map((name) => `${directory}/${name}`)).sort();
  assert.deepEqual(files, [
    'src/server/sources/fixtures/loaderRecordings.json',
    'src/server/sources/fixtures/recordings.json',
    'src/server/v2catalog/snapshots/anime.all.json',
    'src/server/v2catalog/snapshots/anime.search.json',
    'src/server/v2catalog/snapshots/discover.default.json',
    'src/server/v2catalog/snapshots/discover.filtered.json',
    'src/server/v2catalog/snapshots/discover.genre-sci-fi.json',
    'src/server/v2catalog/snapshots/home.json',
    'src/server/v2catalog/snapshots/releases.movie.38698.json',
    'src/server/v2catalog/snapshots/search.empty.json',
    'src/server/v2catalog/snapshots/search.imdb.json',
    'src/server/v2catalog/snapshots/search.text.json',
    'src/server/v2catalog/snapshots/season.tv.910001.0.json',
    'src/server/v2catalog/snapshots/season.tv.910001.2.json',
    'src/server/v2catalog/snapshots/show.tv.9100001.json',
    'src/server/v2catalog/snapshots/show.tv.9100002.json',
    'src/server/v2catalog/snapshots/show.tv.910001.json',
    'src/server/v2catalog/snapshots/shows.1.json',
    'src/server/v2catalog/snapshots/shows.2.json',
    'src/server/v2catalog/snapshots/title.movie.38698.json',
    'tests/contracts/v1-goldens/goldens.json',
  ]);
  const checks = [/magnet:/i, /urn:btih:/i, /\b(?!0{40}\b)[0-9a-f]{40}\b/i, /api\.themoviedb\.org/i, /api_key/i, /\b[0-9a-f]{32}\b/i, /\beyJ[A-Za-z0-9_-]{10,}/, /bearer\s+[A-Za-z0-9._~+/-]{8,}/i];
  for (const path of files) {
    const body = readFileSync(join(ROOT, path), 'utf8');
    for (const pattern of checks) assert.doesNotMatch(body, pattern, `${path} ${pattern}`);
  }
});

import assert from 'node:assert/strict';
import {readdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {afterEach, beforeEach, test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {DEFAULT_CATALOG_QUERY, genreRailQuery} from '@/core/domain/catalog';
import {createNyaaTransport} from '@/server/sources/nyaa/nyaa';
import type {FakeClock} from '@/server/testing/fakeClock';
import {installFakeClock} from '@/server/testing/fakeClock';
import type {FetchStub} from '@/server/testing/fetchStub';
import {resetServerState, stubFetch} from '@/server/testing/fetchStub';
import {createLoaderFetch} from '@/server/testing/loaderRecordings';
import {metadataViolations} from '@/server/testing/metadataOnly';
import {tmdbFixtures} from '@/server/testing/upstreams';
import {loadAnime} from './anime';
import type {CatalogContext} from './context';
import {loadCatalogHome} from './home';
import {loadCatalogList, loadCatalogSearch, loadMovieReleases, loadMovieTitle} from './movies';
import {loadShow, loadShows, loadShowSeason} from './shows';

const SNAPSHOTS = fileURLToPath(new URL('./snapshots/', import.meta.url));
const UPDATE = process.env.YIFY_UPDATE_LOADER_SNAPSHOTS === '1';
const NOW = Date.UTC(2026, 11, 22, 12, 0, 0);

type Scenario = (context: CatalogContext) => Promise<{body: unknown}>;

const SCENARIOS: Readonly<Record<string, Scenario>> = {
  'home': (context) => loadCatalogHome(context),
  'discover.default': (context) => loadCatalogList(DEFAULT_CATALOG_QUERY, context),
  'discover.genre-sci-fi': (context) => loadCatalogList(genreRailQuery('sci-fi'), context),
  'discover.filtered': (context) => loadCatalogList({genre: 'action', quality: '1080p', minimumRating: 7, sort: 'seeds', order: 'asc', page: 2}, context),
  'search.text': (context) => loadCatalogSearch('  matrix ', DEFAULT_CATALOG_QUERY, context),
  'search.imdb': (context) => loadCatalogSearch('tt10838180', DEFAULT_CATALOG_QUERY, context),
  'search.empty': (context) => loadCatalogSearch('zxqvbnmlkjhg', DEFAULT_CATALOG_QUERY, context),
  'title.movie.38698': (context) => loadMovieTitle(38698, context),
  'releases.movie.38698': (context) => loadMovieReleases(38698, context),
  'shows.1': (context) => loadShows(1, context),
  'shows.2': (context) => loadShows(2, context),
  'show.tv.910001': (context) => loadShow(910001, context),
  'show.tv.9100001': (context) => loadShow(9100001, context),
  'show.tv.9100002': (context) => loadShow(9100002, context),
  'season.tv.910001.2': (context) => loadShowSeason(910001, 2, context),
  'season.tv.910001.0': (context) => loadShowSeason(910001, 0, context),
  'anime.all': (context) => loadAnime({}, {signal: context.signal, fetch: context.fetch, transport: createNyaaTransport({fetch: context.fetch, spacingMs: 0})}),
  'anime.search': (context) => loadAnime({query: 'moonlight'}, {signal: context.signal, fetch: context.fetch, transport: createNyaaTransport({fetch: context.fetch, spacingMs: 0})}),
};

let clock: FakeClock;
let tmdb: FetchStub;

beforeEach(() => {
  resetServerState();
  clock = installFakeClock(NOW);
  tmdb = stubFetch((request) => {
    if (new URL(request.url).hostname !== 'api.themoviedb.org') throw new TypeError(`a loader reached ${request.url} outside its catalog fetch`);
    return tmdbFixtures(request);
  });
});

afterEach(() => {
  tmdb.restore();
  clock.restore();
  resetServerState();
});

function snapshotPath(name: string): string {
  return join(SNAPSHOTS, `${name}.json`);
}

for (const [name, scenario] of Object.entries(SCENARIOS)) {
  test(`the ${name} loader over the recordings matches its committed DTO snapshot`, async () => {
    const upstream = createLoaderFetch();
    const {body} = await scenario({signal: new AbortController().signal, fetch: upstream.fetch});
    assert.deepEqual(upstream.missing, [], 'every upstream request is recorded');
    assert.deepEqual(metadataViolations(body), [], 'the DTO carries metadata only');
    const serialized = `${JSON.stringify(body, null, 2)}\n`;
    if (UPDATE) writeFileSync(snapshotPath(name), serialized);
    assert.equal(serialized, readFileSync(snapshotPath(name), 'utf8'));
  });
}

test('the snapshot directory holds exactly one snapshot per scenario', () => {
  const files = readdirSync(SNAPSHOTS).sort();
  assert.deepEqual(files, Object.keys(SCENARIOS).map((name) => `${name}.json`).sort());
});

test('no committed DTO snapshot carries a blocked field, a magnet or info-hash URI, or a .torrent name', () => {
  for (const file of readdirSync(SNAPSHOTS)) {
    const text = readFileSync(join(SNAPSHOTS, file), 'utf8');
    assert.deepEqual(metadataViolations(JSON.parse(text)), [], file);
    assert.doesNotMatch(text, /magnet:|urn:btih:|\.torrent\b/i, file);
  }
});

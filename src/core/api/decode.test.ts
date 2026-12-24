import assert from 'node:assert/strict';
import {beforeEach, test} from 'node:test';
import {MAX_TITLE_ID} from '@/core/domain/keys';
import {
  decodeAvailabilityResponse,
  decodeCatalogHomeResponse,
  decodeCatalogListResponse,
  decodeCatalogSearchResponse,
  decodeFindBatchResponse,
  decodeFindResponse,
  decodeGeoResponse,
  decodeHealthResponse,
  decodeMovieFactsResponse,
  decodeMovieReleasesResponse,
  decodeMovieSummary,
  decodeMovieTitleResponse,
  decodeProvidersResponse,
  decodeRegionAvailability,
  decodeShowResponse,
  decodeShowSeasonResponse,
  decodeShowsResponse,
} from './decode';
import {ApiDecodeError} from './errors';
import {clearSummaries, getSummary} from './summaryCache';

const COVER = 'https://images.filmhost.net/assets/images/movies/the_matrix_1999/medium-cover.jpg';
const BACKGROUND = 'https://images.filmhost.net/assets/images/movies/the_matrix_1999/background.jpg';
const HEADSHOT = 'https://images.filmhost.net/assets/images/actors/thumb/nm0005251.jpg';
const UNSAFE_IMAGES = [
  'http://images.filmhost.net/assets/medium-cover.jpg',
  'javascript:alert(1)//x.jpg',
  'https://user:secret@images.filmhost.net/x.jpg',
  'https://user@images.filmhost.net/x.jpg',
  'https://images.filmhost.net:8443/x.jpg',
  `${COVER}?w=300`,
  'https://localhost/x.jpg',
  '/short.jpg',
];

function movie(id: number) {
  return {
    key: `movie:${id}`, type: 'movie', id, slug: `title-${id}`, title: `Title ${id}`, originalTitle: `Title ${id}`, year: 2001,
    releaseDate: null, overview: 'Overview.', posterPath: COVER, backdropPath: BACKGROUND, rating: 7.5, voteCount: null,
    genres: [{name: 'Action', slug: 'action'}, {name: 'Biography', slug: null}], originalLanguage: 'en',
  };
}

function video() {
  return {key: 'vKQi3bBA1y8', type: 'Trailer', name: 'Trailer', official: true, language: null, publishedAt: null};
}

function details(id: number) {
  return {
    ...movie(id), posterLargePath: COVER, runtimeMinutes: 136, certification: 'R', imdbId: 'tt0133093', downloadCount: 1200,
    trailer: video(), screenshots: [BACKGROUND, UNSAFE_IMAGES[0]],
    cast: [{name: 'Keanu Reeves', character: 'Neo', profilePath: HEADSHOT}, {name: '', character: 'x', profilePath: null}],
    recommendations: [movie(id + 1), {...movie(id + 2), key: 'movie:1'}],
  };
}

function episode(id: number, season = 1, number = 1) {
  return {id, season, episode: number, name: `Lantern.Street.S0${season}E0${number}.1080p`, sizeBytes: 1_500_000_000, seeds: 12, peers: 3, releasedAt: '2026-12-01T10:00:00.000Z'};
}

function show(id: number) {
  return {
    key: `tv:${id}`, type: 'tv', id, imdbId: `tt${String(id).padStart(7, '0')}`, slug: `show-${id}`, title: `Show ${id}`, episodeCount: 4,
    latestEpisode: episode(1), updatedAt: '2026-12-01T10:00:00.000Z', thumbnailPath: null,
  };
}

function offers() {
  return {stream: [{id: 8, name: 'Service', logoPath: '/logo1234.png', priority: 1}], free: [], ads: [], rent: [], buy: []};
}

function availability(region = 'IN') {
  return {region, offers: offers(), link: null, attribution: 'JustWatch'};
}

beforeEach(() => clearSummaries());

test('a wrong top-level shape throws ApiDecodeError naming the route', () => {
  for (const body of [null, [], {}, {v: 1}, 'v2']) {
    assert.throws(() => decodeCatalogHomeResponse(body), (error: unknown) => error instanceof ApiDecodeError && error.route === 'home');
  }
  assert.throws(() => decodeCatalogHomeResponse({v: 2, generatedAt: 'now', hero: {}, rails: []}), ApiDecodeError);
  assert.throws(() => decodeCatalogListResponse({v: 2, page: 0, totalPages: 1, totalResults: 1, results: [], hasMore: false}), ApiDecodeError);
  assert.throws(() => decodeCatalogListResponse({v: 2, page: 1, totalPages: 1, totalResults: 1, results: []}), ApiDecodeError);
  assert.throws(() => decodeCatalogSearchResponse({v: 2, page: 1, totalPages: 1, totalResults: 0, results: [], hasMore: false}), ApiDecodeError);
  assert.throws(() => decodeMovieTitleResponse({v: 2, title: {...details(1), imdbId: '133093'}}), ApiDecodeError);
  assert.throws(() => decodeMovieTitleResponse({v: 2, title: show(1)}), ApiDecodeError);
  assert.throws(() => decodeShowResponse({v: 2, show: movie(1)}), ApiDecodeError);
  assert.throws(() => decodeShowSeasonResponse({v: 2, key: 'movie:1', season: 1, episodes: []}), ApiDecodeError);
  assert.throws(() => decodeMovieReleasesResponse({v: 2, key: 'tv:1', releases: []}), ApiDecodeError);
  assert.throws(() => decodeShowsResponse({v: 2, page: 1, results: []}), ApiDecodeError);
  assert.throws(() => decodeProvidersResponse({v: 2, region: 'india', providers: []}), ApiDecodeError);
  assert.throws(() => decodeGeoResponse({v: 2, country: 'india'}), ApiDecodeError);
  assert.throws(() => decodeHealthResponse({v: 2, ok: true, upstream: 'down'}), ApiDecodeError);
  assert.throws(() => decodeFindResponse({v: 2, imdbId: '133093', artwork: {}}), ApiDecodeError);
});

test('home keeps the hero and known rails, drops bad items one by one and ignores unknown rails', () => {
  const home = decodeCatalogHomeResponse({
    v: 2, generatedAt: '2026-12-22T12:00:00.000Z',
    hero: [{...movie(1), trailer: video()}, {...movie(2), trailer: {key: 'short'}}, {...movie(3), trailer: null}],
    rails: [
      {id: 'just-added', kind: 'landscape', items: [movie(4), {...movie(5), key: 'movie:6'}, {...movie(7), title: ''}, show(8)]},
      {id: 'top-10', kind: 'posters', items: [movie(9)]},
      {id: 'latest-episodes', kind: 'shows', items: [show(910001), movie(10)]},
      {id: 'trending', kind: 'ranked', items: [movie(11)]},
    ],
  });
  assert.deepEqual(home.hero.map((item) => [item.key, item.trailer?.key ?? null]), [['movie:1', 'vKQi3bBA1y8'], ['movie:3', null]]);
  assert.deepEqual(home.rails.map((rail) => [rail.id, rail.items.map((item) => item.key)]), [['just-added', ['movie:4']], ['latest-episodes', ['tv:910001']]]);
});

test('movie summaries keep slugged genres, reject inconsistent keys and land in the summary cache', () => {
  const decoded = decodeMovieSummary(movie(1));
  assert.deepEqual(decoded?.genres, [{name: 'Action', slug: 'action'}, {name: 'Biography', slug: null}]);
  assert.equal(getSummary('movie:1')?.title, 'Title 1');
  assert.equal(decodeMovieSummary({...movie(1), type: 'tv'}), null);
  assert.equal(decodeMovieSummary({...movie(1), key: 'tv:1', type: 'tv'}), null);
  assert.equal(decodeMovieSummary({...movie(1), year: 99}), null);
  assert.equal(decodeMovieSummary({...movie(1), rating: 11}), null);
  assert.equal(decodeMovieSummary({...movie(1), id: 0, key: 'movie:0'}), null);
  assert.equal(decodeMovieSummary(movie(MAX_TITLE_ID))?.key, `movie:${MAX_TITLE_ID}`);
  assert.equal(decodeMovieSummary({...movie(1), id: MAX_TITLE_ID + 1, key: `movie:${MAX_TITLE_ID + 1}`}), null);
  assert.deepEqual(decodeMovieSummary({...movie(1), genres: [{name: 'Bad', slug: 'nope'}, {name: 'Drama', slug: 'drama'}]})?.genres, [{name: 'Drama', slug: 'drama'}]);
});

test('image fields drop http, javascript:, credential-bearing and other unsafe URLs and keep the rest of the item', () => {
  for (const url of UNSAFE_IMAGES) {
    const decoded = decodeMovieSummary({...movie(1), posterPath: url, backdropPath: url});
    assert.equal(decoded?.title, 'Title 1', url);
    assert.equal(decoded?.posterPath, null, url);
    assert.equal(decoded?.backdropPath, null, url);
  }
  assert.equal(decodeMovieSummary({...movie(1), posterPath: 42}), null);
  assert.equal(decodeMovieSummary({...movie(1), posterPath: '/kq8nOMqHXKpzLxlpVt8eUNNqvK8.jpg'})?.posterPath, '/kq8nOMqHXKpzLxlpVt8eUNNqvK8.jpg');
  const unsafeLogo = {...availability(), offers: {...offers(), stream: [{id: 8, name: 'Service', logoPath: UNSAFE_IMAGES[1], priority: 1}]}};
  assert.equal(decodeRegionAvailability(unsafeLogo)?.offers.stream[0].logoPath, null);
});

test('movie details decode their own fields, keep safe screenshots and drop bad credits and suggestions', () => {
  const title = decodeMovieTitleResponse({v: 2, title: details(38698)}).title;
  assert.equal(title.key, 'movie:38698');
  assert.equal(title.runtimeMinutes, 136);
  assert.equal(title.imdbId, 'tt0133093');
  assert.deepEqual(title.screenshots, [BACKGROUND]);
  assert.deepEqual(title.cast, [{name: 'Keanu Reeves', character: 'Neo', profilePath: HEADSHOT}]);
  assert.deepEqual(title.recommendations.map((item) => item.key), ['movie:38699']);
  assert.equal(title.trailer?.key, 'vKQi3bBA1y8');
  assert.equal(getSummary('movie:38698')?.title, 'Title 38698');
  assert.equal(getSummary('movie:38699')?.title, 'Title 38699');
  assert.equal(decodeMovieTitleResponse({v: 2, title: {...details(5), trailer: null, imdbId: null}}).title.trailer, null);
  assert.throws(() => decodeMovieTitleResponse({v: 2, title: {...details(5), trailer: {key: 'bad'}}}), ApiDecodeError);
});

test('releases, shows, show details and seasons decode and drop invalid rows', () => {
  const releases = decodeMovieReleasesResponse({v: 2, key: 'movie:38698', releases: [
    {quality: '1080p', type: 'web', codec: 'x264', bitDepth: '8', audioChannels: '5.1', size: '2.1 GB', seeds: 10, peers: 2},
    {quality: '720p', seeds: -1},
  ]});
  assert.deepEqual(releases.releases.map((release) => release.quality), ['1080p']);
  const shows = decodeShowsResponse({v: 2, page: 1, hasMore: true, results: [show(910001), {...show(2), imdbId: 'nope'}, {...show(3), latestEpisode: null}]});
  assert.deepEqual(shows.results.map((item) => item.key), ['tv:910001']);
  const shown = {
    key: 'tv:910001', type: 'tv', id: 910001, imdbId: 'tt0910001', slug: 'lantern-street', title: null, thumbnailPath: null, updatedAt: null,
    latestEpisode: null, releaseStatus: 'available', releaseCount: 3, seasons: [{season: 2, releaseCount: 1}, {season: 0, releaseCount: 2}, {season: -1, releaseCount: 1}],
  };
  const detail = decodeShowResponse({v: 2, show: shown}).show;
  assert.equal(detail.title, null);
  assert.equal(detail.releaseStatus, 'available');
  assert.deepEqual(detail.seasons, [{season: 2, releaseCount: 1}, {season: 0, releaseCount: 2}]);
  const partial = decodeShowResponse({v: 2, show: {...shown, title: 'Lantern Street', releaseStatus: 'unavailable', releaseCount: 0, seasons: []}}).show;
  assert.deepEqual([partial.title, partial.releaseStatus, partial.releaseCount, partial.seasons], ['Lantern Street', 'unavailable', 0, []]);
  for (const releaseStatus of [undefined, 'partial', null]) {
    assert.throws(() => decodeShowResponse({v: 2, show: {...shown, releaseStatus}}), ApiDecodeError, String(releaseStatus));
  }
  const season = decodeShowSeasonResponse({v: 2, key: 'tv:910001', season: 1, episodes: [episode(1), {...episode(2), id: 0}, {...episode(3), sizeBytes: -5}]});
  assert.deepEqual(season.episodes.map((item) => item.id), [1]);
});

test('search and list pages keep their paging and the search term', () => {
  const page = {page: 1, totalPages: 2, totalResults: 51, hasMore: true, results: [movie(1), {...movie(2), title: ''}]};
  const list = decodeCatalogListResponse({v: 2, ...page});
  assert.deepEqual([list.page, list.totalPages, list.totalResults, list.hasMore, list.results.length], [1, 2, 51, true, 1]);
  const search = decodeCatalogSearchResponse({v: 2, q: 'matrix', ...page});
  assert.equal(search.q, 'matrix');
  assert.equal(search.results[0].key, 'movie:1');
});

test('availability keeps valid keys and null answers and drops the rest', () => {
  const response = decodeAvailabilityResponse({v: 2, region: 'IN', items: {
    'movie:38698': availability(), 'tv:944947': null, 'movie:x': availability(), 'movie:1': {...availability(), attribution: 'Other'},
  }, failed: ['movie:2', 'bad', 3]});
  assert.deepEqual(Object.keys(response.items).sort(), ['movie:38698', 'tv:944947']);
  assert.equal(response.items['tv:944947'], null);
  assert.deepEqual(response.failed, ['movie:2']);
  assert.equal(decodeRegionAvailability({...availability(''), offers: offers()})?.region, '');
  assert.equal(decodeRegionAvailability({...availability(), offers: {stream: []}}), null);
});

test('reference, find, geo and health responses decode', () => {
  assert.equal(decodeProvidersResponse({v: 2, region: 'US', providers: [{id: 8, name: 'S', logoPath: null, priority: 1, types: ['tv']}]}).providers.length, 1);
  const artwork = {type: 'tv', title: 'Game of Thrones', overview: 'Seven noble families.', posterPath: '/1XS1oqL89opfnbLl8WnZY1O1uJx.jpg', backdropPath: null, rating: 8.5};
  assert.deepEqual(decodeFindResponse({v: 2, imdbId: 'tt0944947', artwork}).artwork, artwork);
  assert.throws(() => decodeFindResponse({v: 2, imdbId: 'tt0944947', artwork: {...artwork, rating: 12}}), ApiDecodeError);
  const batch = {v: 2, items: {tt0944947: artwork, tt0133093: null, tt9100001: {...artwork, rating: 12}, x1: artwork}, failed: ['tt9100002', 'x', null]};
  assert.deepEqual(decodeFindBatchResponse(batch), {v: 2, items: {tt0944947: artwork, tt0133093: null}, failed: ['tt9100002']});
  const polluted = decodeFindBatchResponse(JSON.parse(`{"v": 2, "items": {"__proto__": ${JSON.stringify(artwork)}, "tt0944947": null}, "failed": []}`));
  assert.deepEqual(Object.keys(polluted.items), ['tt0944947']);
  assert.equal(Object.getPrototypeOf(polluted.items), Object.prototype);
  for (const body of [null, [], {v: 1, items: {}, failed: []}, {v: 2, items: [], failed: []}, {v: 2, items: {}}, {v: 2, failed: []}]) {
    assert.throws(() => decodeFindBatchResponse(body), ApiDecodeError);
  }
  assert.equal(decodeGeoResponse({v: 2, country: null}).country, null);
  assert.deepEqual(decodeHealthResponse({v: 2, ok: true, upstream: 'ok', tmdbKey: 'env'}), {v: 2, ok: true, upstream: 'ok'});
});

test('movie facts keep valid ids, null answers and failed ids, and drop the rest', () => {
  const known = {runtimeMinutes: 148, genres: ['Action', 'Sci-Fi']};
  const body = {
    v: 2,
    items: {38698: known, 23: null, 24: {runtimeMinutes: null, genres: ['Drama', '', 7]}, 28: {runtimeMinutes: 97.5, genres: []}, 29: {runtimeMinutes: 97},
      0: known, '023': known, [String(MAX_TITLE_ID + 1)]: known, 'movie:26977': known},
    failed: [80687, 0, -1, 1.5, '80688', MAX_TITLE_ID + 1, null],
  };
  assert.deepEqual(decodeMovieFactsResponse(body), {v: 2, items: {38698: known, 23: null, 24: {runtimeMinutes: null, genres: ['Drama']}}, failed: [80687]});
  assert.deepEqual(decodeMovieFactsResponse(decodeMovieFactsResponse(body)), decodeMovieFactsResponse(body));
  const polluted = decodeMovieFactsResponse(JSON.parse(`{"v": 2, "items": {"__proto__": ${JSON.stringify(known)}, "23": null}, "failed": []}`));
  assert.deepEqual(Object.keys(polluted.items), ['23']);
  assert.equal(Object.getPrototypeOf(polluted.items), Object.prototype);
  for (const bad of [null, [], {v: 1, items: {}, failed: []}, {v: 2, items: [], failed: []}, {v: 2, items: {}}, {v: 2, failed: []}]) {
    assert.throws(() => decodeMovieFactsResponse(bad), ApiDecodeError);
  }
});

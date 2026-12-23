import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {APP_NAME} from '@/core/config/app';
import type {EpisodeRelease, MovieTitle, ShowDetails} from '@/core/domain/catalog';
import type {RegionAvailability} from '@/core/domain/providers';
import {
  castItems,
  emptyAvailabilityCopy,
  episodeCode,
  episodeLabel,
  episodeMeta,
  formatSize,
  movieDetailRows,
  movieMeta,
  parseSeasonNumber,
  providerRows,
  routeTitleKey,
  seasonCards,
  seasonLabel,
  seasonSummaryLine,
  shareMessage,
  showMeta,
  slugFromRouteId,
  stillItems,
  TITLE_COPY,
  titleImages,
} from './titleModel';

function fixture<T>(name: string, field: string): T {
  return JSON.parse(readFileSync(new URL(`../../server/fixtures/v2/${name}.json`, import.meta.url), 'utf8'))[field] as T;
}

const movie = fixture<MovieTitle>('title.movie.38698', 'title');
const show = fixture<ShowDetails>('title.tv.910001', 'show');
const seasonTwo = fixture<EpisodeRelease[]>('season.tv.910001.2', 'episodes');
const otherReleases = fixture<EpisodeRelease[]>('season.tv.910001.0', 'episodes');

function provider(id: number, name: string) {
  return {id, name, logoPath: null, priority: id};
}

function availability(offers: Partial<RegionAvailability['offers']>): RegionAvailability {
  return {region: 'IN', offers: {stream: [], free: [], ads: [], rent: [], buy: [], ...offers}, link: 'https://www.themoviedb.org/movie/603/watch?locale=IN', attribution: 'JustWatch'};
}

test('provider rows put Your services first and leave those providers out of the later rows', () => {
  const netflix = provider(8, 'Netflix');
  const prime = provider(119, 'Prime Video');
  const apple = provider(2, 'Apple TV');
  const rows = providerRows(availability({stream: [netflix, prime], rent: [apple, prime], buy: [apple, netflix]}), [119, 2]);
  assert.deepEqual(rows.map((row) => row.label), ['Your services', 'Stream', 'Buy']);
  assert.deepEqual(rows[0].offers.map((offer) => [offer.provider.name, offer.type]), [['Prime Video', 'stream'], ['Apple TV', 'rent']]);
  assert.deepEqual(rows[1].offers.map((offer) => offer.provider.name), ['Netflix']);
  assert.deepEqual(rows[2].offers.map((offer) => offer.provider.name), ['Netflix']);
});

test('provider rows follow Stream, Free, With ads, Rent, Buy, omit empty rows and drop duplicates inside a row', () => {
  const a = provider(1, 'A');
  const b = provider(2, 'B');
  const rows = providerRows(availability({buy: [a], ads: [b], free: [a, a], stream: [b]}), []);
  assert.deepEqual(rows.map((row) => row.label), ['Stream', 'Free', 'With ads', 'Buy']);
  assert.equal(rows[1].offers.length, 1);
  assert.deepEqual(providerRows(availability({}), [8]), []);
  assert.equal(emptyAvailabilityCopy('India'), 'Not available to stream, rent or buy in India right now.');
});

test('the movie meta line shows the YTS year, runtime and rating once, and only the year before details load', () => {
  assert.equal(movieMeta(movie, movie), '2021 · 2h 28m · TV-PG');
  assert.equal(movieMeta(movie, null), '2021');
  assert.equal(movieMeta({...movie, year: null}, null), '');
  assert.equal(movieMeta(movie, {...movie, runtimeMinutes: null, certification: null}), '2021');
});

test('the show meta line counts real seasons and names the latest release', () => {
  assert.equal(showMeta(show), '2 seasons · Latest: S02E02');
  assert.equal(showMeta({...show, seasons: [{season: 0, releaseCount: 3}], latestEpisode: null}), '');
  assert.equal(showMeta({...show, seasons: [{season: 1, releaseCount: 5}]}), '1 season · Latest: S02E02');
  assert.equal(showMeta({...show, releaseStatus: 'unavailable', seasons: [], latestEpisode: null}), 'Episode releases unavailable');
});

test('movie details list year, runtime, language and rating', () => {
  assert.deepEqual(movieDetailRows(movie), [
    {label: 'Year', value: '2021'},
    {label: 'Runtime', value: '2h 28m'},
    {label: 'Language', value: 'English'},
    {label: 'Rated', value: 'TV-PG'},
  ]);
  assert.deepEqual(movieDetailRows({...movie, year: null, runtimeMinutes: null, originalLanguage: '', certification: null}), []);
});

test('cast rail items are the YTS cast with characters and photos, and never link to a person page', () => {
  const items = castItems(movie);
  assert.equal(items.length, movie.cast.length);
  assert.deepEqual(items[0], {kind: 'person', name: 'Keanu Reeves', role: 'Neo / Thomas Anderson', profilePath: 'https://yts.pw/assets/images/actors/thumb/nm0000206.jpg'});
  for (const item of items) assert.deepEqual(Object.keys(item).sort(), ['kind', 'name', 'profilePath', 'role']);
});

test('season cards run newest first, count releases, and season 0 is Other releases', () => {
  const cards = seasonCards(show.seasons);
  assert.deepEqual(cards, [
    {seasonNumber: 2, label: 'Season 2', meta: '2 releases'},
    {seasonNumber: 1, label: 'Season 1', meta: '2 releases'},
    {seasonNumber: 0, label: 'Other releases', meta: '1 release'},
  ]);
  assert.equal(seasonLabel(0), TITLE_COPY.otherReleases);
  assert.equal(seasonCards([{season: 3, releaseCount: 0}])[0].meta, '');
});

test('images are the YTS screenshots, falling back to the backdrop, and open in a still rail', () => {
  const images = titleImages(movie);
  assert.deepEqual(images.map((image) => image.kind), ['still', 'still', 'still']);
  assert.deepEqual(stillItems(images).map((item) => [item.path, item.index]), movie.screenshots.map((path, index) => [path, index]));
  assert.deepEqual(titleImages({...movie, screenshots: []}), [{path: movie.backdropPath, kind: 'backdrop'}]);
  assert.deepEqual(titleImages({...movie, screenshots: [], backdropPath: null}), []);
});

test('share copy names the title and year', () => {
  assert.equal(shareMessage('The Matrix Resurrections', 2021), `The Matrix Resurrections (2021) on ${APP_NAME}`);
  assert.equal(shareMessage('Lantern Street', null), `Lantern Street on ${APP_NAME}`);
});

test('episode rows show the release code, name, size, seeds, peers and date', () => {
  const [latest] = seasonTwo;
  assert.equal(episodeCode(latest), 'S02E02');
  assert.equal(episodeCode(otherReleases[0]), 'Release');
  assert.equal(episodeMeta(latest), '1.88 GB · 210 seeds · 34 peers · 22 Dec 2025');
  assert.equal(episodeLabel(latest), 'S02E02. Lantern Street S02E02 1080p WEB h264-EXAMPLE EZTV. 1.88 GB · 210 seeds · 34 peers · 22 Dec 2025');
  assert.equal(episodeMeta({...latest, sizeBytes: 0, seeds: 1, peers: 1, releasedAt: ''}), '1 seed · 1 peer');
  assert.equal(seasonSummaryLine(seasonTwo), '2 releases');
  assert.equal(formatSize(524_288_000), '524 MB');
  assert.equal(formatSize(400), '1 MB');
  assert.equal(formatSize(Number.NaN), '');
});

test('route ids accept the YTS id or the show number with an optional slug, and refuse anything else', () => {
  assert.equal(routeTitleKey('movie', '38698-the-matrix-resurrections'), 'movie:38698');
  assert.equal(routeTitleKey('movie', '38698'), 'movie:38698');
  assert.equal(routeTitleKey('tv', '910001'), 'tv:910001');
  assert.equal(routeTitleKey('tv', ['910001-lantern-street']), 'tv:910001');
  assert.equal(routeTitleKey('movie', '0'), null);
  assert.equal(routeTitleKey('movie', '9999999999'), null);
  assert.equal(routeTitleKey('movie', 'matrix'), null);
  assert.equal(routeTitleKey('tv', undefined), null);
});

test('season route params accept 0–999 and the slug comes from the route id', () => {
  assert.equal(parseSeasonNumber('1'), 1);
  assert.equal(parseSeasonNumber('0'), 0);
  assert.equal(parseSeasonNumber(['12']), 12);
  assert.equal(parseSeasonNumber('1000'), null);
  assert.equal(parseSeasonNumber('one'), null);
  assert.equal(parseSeasonNumber(undefined), null);
  assert.equal(slugFromRouteId('38698-the-matrix-resurrections'), 'the-matrix-resurrections');
  assert.equal(slugFromRouteId('910001'), '');
});

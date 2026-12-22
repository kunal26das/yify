import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {APP_NAME} from '@/core/config/app';
import type {Episode, MovieDetails, TvDetails} from '@/core/domain/title';
import type {RegionAvailability} from '@/core/domain/providers';
import {
  castItems,
  creditLine,
  detailRows,
  emptyAvailabilityCopy,
  episodeLabel,
  episodeMeta,
  episodeOverview,
  isAired,
  parseSeasonNumber,
  providerRows,
  seasonCards,
  shareMessage,
  slugFromRouteId,
  stillItems,
  titleImages,
  titleMeta,
  tmdbUrl,
} from './titleModel';

function fixture<T>(name: string): T {
  return JSON.parse(readFileSync(new URL(`../../server/fixtures/v2/${name}.json`, import.meta.url), 'utf8')).title as T;
}

const movie = fixture<MovieDetails>('title.movie.603');
const show = fixture<TvDetails>('title.tv.1399');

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

test('the meta line shows each fact once: movie year, runtime and certification; TV span, seasons and next episode', () => {
  assert.equal(titleMeta(movie, movie), '1999 · 2h 16m · R');
  assert.equal(titleMeta(show, show), '2011–2019 · 8 seasons · TV-MA');
  const next = {...show, nextEpisode: {seasonNumber: 2, episodeNumber: 3, name: 'Next', airDate: '2026-12-12'}};
  assert.equal(titleMeta(next, next), '2011–2019 · 8 seasons · TV-MA · Next: S2 E3 · 12 Dec');
  assert.equal(titleMeta(movie, null), '1999');
});

test('details rows follow B4.4 and skip the original title when it matches', () => {
  assert.deepEqual(detailRows(movie), [
    {label: 'Original language', value: 'English'},
    {label: 'Release date', value: '31 Mar 1999'},
    {label: 'Runtime', value: '2h 16m'},
    {label: 'Status', value: 'Released'},
  ]);
  const rows = detailRows(show);
  assert.deepEqual(rows.map((row) => row.label), ['Original language', 'First aired', 'Episodes', 'Status']);
});

test('the credit line names one or more directors, or the creators of a show, with person links', () => {
  assert.deepEqual(creditLine(movie), {
    label: 'Directors',
    people: [
      {key: 'person:9340', id: 9340, slug: 'lana-wachowski', name: 'Lana Wachowski'},
      {key: 'person:9339', id: 9339, slug: 'lilly-wachowski', name: 'Lilly Wachowski'},
    ],
  });
  const single = {...movie, crew: movie.crew.filter((credit) => credit.name === 'Lana Wachowski')};
  assert.equal(creditLine(single)?.label, 'Director');
  assert.deepEqual(creditLine(show), {
    label: 'Created by',
    people: [
      {key: 'person:9813', id: 9813, slug: 'david-benioff', name: 'David Benioff'},
      {key: 'person:228068', id: 228068, slug: 'd-b-weiss', name: 'D.B. Weiss'},
    ],
  });
});

test('cast rail items are the top 20 billed people with their characters', () => {
  const items = castItems(movie);
  assert.equal(items.length, 20);
  assert.deepEqual(items[0], {kind: 'person', personId: 6384, slug: 'keanu-reeves', name: 'Keanu Reeves', role: 'Neo', profilePath: '/8RZLOyYGsoRe9p44q3xin9QkMHv.jpg'});
});

test('a cast credit without a person link becomes an unlinked rail item', () => {
  const photo = 'https://images.filmhost.net/assets/images/actors/thumb/nm0005251.jpg';
  const unlinked = {personKey: null, personId: null, slug: '', name: 'Carrie-Anne Moss', character: 'Trinity', profilePath: photo, episodeCount: null};
  const [item] = castItems({...movie, cast: [unlinked]});
  assert.deepEqual(item, {kind: 'person', personId: null, slug: '', name: 'Carrie-Anne Moss', role: 'Trinity', profilePath: photo});
});

test('season cards run in order with Specials last', () => {
  const cards = seasonCards(show.seasons);
  assert.deepEqual(cards.map((card) => card.label), ['Season 1', 'Season 2', 'Season 3', 'Season 4', 'Season 5', 'Season 6', 'Season 7', 'Season 8', 'Specials']);
  assert.equal(cards[0].meta, '10 episodes · 2011');
});

test('images come from the backdrop and open in a still rail', () => {
  const images = titleImages(movie);
  assert.deepEqual(images, [{path: movie.backdropPath, kind: 'backdrop'}]);
  assert.deepEqual(stillItems(images), [{kind: 'still', path: movie.backdropPath, index: 0}]);
  assert.deepEqual(titleImages({...movie, backdropPath: null}), []);
});

test('share copy and the TMDB link follow B4.4', () => {
  assert.equal(shareMessage('The Matrix', 1999), `The Matrix (1999) on ${APP_NAME}`);
  assert.equal(shareMessage('Untitled', null), `Untitled on ${APP_NAME}`);
  assert.equal(tmdbUrl('movie', 603), 'https://www.themoviedb.org/movie/603');
  assert.equal(tmdbUrl('tv', 1399), 'https://www.themoviedb.org/tv/1399');
});

test('episode rows show date, runtime and rating once aired, and "Airs" with "Not yet aired." before', () => {
  const aired: Episode = {id: 1, seasonNumber: 1, episodeNumber: 1, name: 'Winter Is Coming', overview: 'Jon Arryn is dead.', airDate: '2011-04-17', runtimeMinutes: 62, stillPath: null, rating: 8.24};
  assert.equal(episodeMeta(aired, '2026-12-15'), '17 Apr 2011 · 1h 2m · ★ 8.2');
  assert.equal(episodeOverview(aired, '2026-12-15'), 'Jon Arryn is dead.');
  assert.equal(episodeLabel(aired, '2026-12-15'), '1. Winter Is Coming. 17 Apr 2011, 1h 2m, rated 8.2 out of 10. Jon Arryn is dead.');
  const upcoming: Episode = {...aired, episodeNumber: 3, airDate: '2026-12-20', rating: 7.5, overview: 'Spoilers.'};
  assert.equal(episodeMeta(upcoming, '2026-12-15'), 'Airs 20 Dec 2026');
  assert.equal(episodeOverview(upcoming, '2026-12-15'), 'Not yet aired.');
  assert.equal(episodeMeta({...upcoming, airDate: null}, '2026-12-15'), '');
  assert.equal(isAired('2026-12-15', '2026-12-15'), true);
  assert.equal(isAired(null, '2026-12-15'), false);
});

test('season route params accept 0–999 and the show slug comes from the route id', () => {
  assert.equal(parseSeasonNumber('1'), 1);
  assert.equal(parseSeasonNumber('0'), 0);
  assert.equal(parseSeasonNumber(['12']), 12);
  assert.equal(parseSeasonNumber('1000'), null);
  assert.equal(parseSeasonNumber('one'), null);
  assert.equal(parseSeasonNumber(undefined), null);
  assert.equal(slugFromRouteId('1399-game-of-thrones'), 'game-of-thrones');
  assert.equal(slugFromRouteId('1399'), '');
});

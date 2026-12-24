import assert from 'node:assert/strict';
import {test} from 'node:test';
import {CATALOG_GENRES, CATALOG_QUALITIES, CATALOG_SORTS} from '@/core/domain/catalog';
import {GENRES, QUALITIES, SORTS} from '@/server/catalog/parameters';
import type {Movie, MovieDetails} from '@/server/sources/types/movie';
import type {Show, ShowEpisode} from '@/server/sources/types/show';
import {metadataViolations} from '@/server/testing/metadataOnly';
import {
  CAST_MAX,
  episodeRelease,
  heroItem,
  movieSummaries,
  movieSummary,
  movieTitle,
  RELEASES_MAX,
  releasesOf,
  seasonsOf,
  showDetails,
  showImdbId,
  showSummaries,
  showSummary,
  SUMMARY_OVERVIEW_MAX,
} from './project';

const ART = 'https://img.example.org/movies/sample_2024';

function movie(overrides: Partial<Movie> = {}): Movie {
  return {
    id: 42,
    imdbCode: 'tt0042042',
    title: 'Sample Title',
    titleLong: 'Sample Title (2024)',
    year: 2024,
    rating: 7.4,
    runtimeMinutes: 101,
    genres: ['Action', 'Music', 'Sci-Fi', 'action'],
    summary: 'A short summary.',
    language: 'en',
    mpaRating: 'PG-13',
    posterUrls: [`${ART}/medium-cover.jpg`, `${ART}/large-cover.jpg`],
    backgroundImageUrl: `${ART}/background.jpg`,
    ytTrailerCode: 'abcdefghijk',
    ...overrides,
  };
}

function details(overrides: Partial<MovieDetails> = {}): MovieDetails {
  return {
    ...movie(),
    descriptionIntro: 'An intro.',
    descriptionFull: 'The full description.',
    synopsis: 'A synopsis.',
    ytTrailerCode: 'abcdefghijk',
    likeCount: 12,
    downloadCount: 3456,
    screenshotUrls: [`${ART}/large-screenshot1.jpg`],
    screenshotThumbUrls: [`${ART}/large-screenshot1.jpg`],
    cast: [{name: 'Lead Actor', character: 'Hero', imdbCode: '0000001', imageUrl: 'https://img.example.org/actors/nm0000001.jpg'}],
    torrents: [{
      url: 'https://provider.example.org/file.torrent',
      hash: 'a'.repeat(40),
      quality: '1080p',
      type: 'bluray',
      videoCodec: 'x265',
      bitDepth: '10',
      audioChannels: '5.1',
      seeds: 12,
      peers: 3,
      size: '1.9 GB',
      sizeBytes: 2040109465,
      uploadedAt: new Date(Date.UTC(2024, 0, 2)),
    }],
    ...overrides,
  };
}

function episode(overrides: Partial<ShowEpisode> = {}): ShowEpisode {
  return {
    id: 7,
    title: 'Sample Show S02E03 1080p WEB',
    season: 2,
    episode: 3,
    seeds: 20,
    peers: 4,
    sizeBytes: 1073741824,
    magnetUrl: 'magnet:?xt=urn:btih:example',
    releasedAt: new Date(Date.UTC(2025, 5, 1)),
    thumbnailUrl: 'https://img.example.org/shows/sample.jpg',
    ...overrides,
  };
}

function show(overrides: Partial<Show> = {}): Show {
  return {
    imdbId: '0944947',
    imdbCode: 'tt0944947',
    title: 'Sample Show',
    episodeCount: 3,
    latestEpisode: episode(),
    thumbnailUrl: 'https://img.example.org/shows/sample.jpg',
    updatedAt: new Date(Date.UTC(2025, 5, 1)),
    ...overrides,
  };
}

test('the server keeps v1 genre identity: the 15 catalog slugs are the v1 server parameter list without All', () => {
  assert.deepEqual(CATALOG_GENRES.map((genre) => genre.slug), GENRES.filter((genre) => genre !== ''));
  assert.equal(CATALOG_GENRES.length, 15);
});

test('the catalog qualities and sorts are the values the v1 routes accept', () => {
  assert.deepEqual([...CATALOG_QUALITIES], QUALITIES.filter((quality) => quality !== ''));
  assert.deepEqual([...CATALOG_SORTS], SORTS);
});

test('a movie summary keys the title by its YTS id and links only the 15 v1 genres', () => {
  const summary = movieSummary(movie());
  assert.deepEqual(summary, {
    key: 'movie:42',
    type: 'movie',
    id: 42,
    slug: 'sample-title',
    title: 'Sample Title',
    originalTitle: 'Sample Title',
    year: 2024,
    releaseDate: null,
    overview: 'A short summary.',
    posterPath: `${ART}/medium-cover.jpg`,
    backdropPath: `${ART}/background.jpg`,
    rating: 7.4,
    voteCount: null,
    genres: [{name: 'Action', slug: 'action'}, {name: 'Music', slug: null}, {name: 'Sci-Fi', slug: 'sci-fi'}],
    originalLanguage: 'en',
  });
});

test('a movie summary drops unrated, undated and unsafe values the way v1 hid them', () => {
  const summary = movieSummary(movie({
    rating: 0,
    year: 0,
    summary: `${'word '.repeat(100)}see https://elsewhere.example.org/x and magnet:?xt=urn:btih:${'b'.repeat(40)}`,
    posterUrls: ['http://img.example.org/a.jpg', 'https://img.example.org/downloads/b.jpg', `${ART}/medium-cover.jpg`],
    backgroundImageUrl: `https://img.example.org/${'c'.repeat(40)}.jpg`,
  }));
  assert.ok(summary !== null);
  assert.equal(summary.rating, null);
  assert.equal(summary.year, null);
  assert.ok(summary.overview.length <= SUMMARY_OVERVIEW_MAX);
  assert.match(summary.overview, /^(?:word )+word…$/);
  assert.doesNotMatch(summary.overview, /elsewhere|magnet|btih/);
  assert.equal(summary.posterPath, `${ART}/medium-cover.jpg`);
  assert.equal(summary.backdropPath, null);
  assert.deepEqual(metadataViolations(summary), []);
});

test('the server image filter rejects the v1 tokens the client copy leaves out', () => {
  for (const url of ['https://img.example.org/bittorrent/poster.jpg', 'https://img.example.org/a.torrent/poster.jpg']) {
    assert.equal(movieSummary(movie({posterUrls: [url]}))?.posterPath, null, url);
  }
});

test('movies without a usable id or title are skipped and duplicates keep their first position', () => {
  assert.equal(movieSummary(movie({id: 0})), null);
  assert.equal(movieSummary(movie({id: 2_147_483_648})), null);
  assert.equal(movieSummary(movie({title: '<b></b>'})), null);
  assert.deepEqual(movieSummaries([movie({id: 2}), movie({id: 1}), movie({id: 2, title: 'Again'}), movie({id: 0})]).map((item) => item.id), [2, 1]);
});

test('a hero item carries the list trailer code as a trailer and nothing when the code is missing or malformed', () => {
  const summary = movieSummary(movie());
  assert.ok(summary !== null);
  assert.deepEqual(heroItem(movie(), summary).trailer, {key: 'abcdefghijk', type: 'Trailer', name: 'Trailer', official: false, language: null, publishedAt: null});
  assert.equal(heroItem(movie({ytTrailerCode: undefined}), summary).trailer, null);
  assert.equal(heroItem(movie({ytTrailerCode: 'short'}), summary).trailer, null);
});

test('a movie title uses the v1 description order, the large poster, cast photos and the suggestions in order', () => {
  const title = movieTitle(details(), [movie({id: 9, title: 'Next'}), movie({id: 8, title: 'After'})]);
  assert.ok(title !== null);
  assert.equal(title.overview, 'The full description.');
  assert.equal(title.posterLargePath, `${ART}/large-cover.jpg`);
  assert.equal(title.runtimeMinutes, 101);
  assert.equal(title.certification, 'PG-13');
  assert.equal(title.imdbId, 'tt0042042');
  assert.equal(title.downloadCount, 3456);
  assert.deepEqual(title.screenshots, [`${ART}/large-screenshot1.jpg`]);
  assert.deepEqual(title.cast, [{name: 'Lead Actor', character: 'Hero', profilePath: 'https://img.example.org/actors/nm0000001.jpg'}]);
  assert.deepEqual(title.recommendations.map((item) => item.id), [9, 8]);
  assert.equal(movieTitle(details({descriptionFull: ''}), [])?.overview, 'An intro.');
  assert.equal(movieTitle(details({descriptionFull: '', descriptionIntro: undefined}), [])?.overview, 'A short summary.');
  assert.deepEqual(metadataViolations(title), []);
});

test('a movie title leaves out empty runtime, rating label, IMDb code and download count', () => {
  const title = movieTitle(details({runtimeMinutes: 0, mpaRating: '', imdbCode: 'tt12', downloadCount: undefined, cast: []}), []);
  assert.ok(title !== null);
  assert.equal(title.runtimeMinutes, null);
  assert.equal(title.certification, null);
  assert.equal(title.imdbId, null);
  assert.equal(title.downloadCount, null);
  assert.deepEqual(title.cast, []);
});

test('cast and releases keep the v1 caps of 100 and 30', () => {
  const many = details({
    cast: Array.from({length: CAST_MAX + 5}, (_, index) => ({name: `Actor ${index}`, character: 'Role'})),
    torrents: Array.from({length: RELEASES_MAX + 5}, () => details().torrents[0]),
  });
  assert.equal(movieTitle(many, [])?.cast.length, CAST_MAX);
  assert.equal(releasesOf(many).length, RELEASES_MAX);
});

test('a release lists what v1 showed under Available qualities and never a hash, URL or byte count', () => {
  const releases = releasesOf(details());
  assert.deepEqual(releases, [{quality: '1080p', type: 'bluray', codec: 'x265', bitDepth: '10', audioChannels: '5.1', size: '1.9 GB', seeds: 12, peers: 3}]);
  assert.deepEqual(metadataViolations(releases), []);
});

test('an episode release keeps the v1 release name, code, size and swarm counts and drops the magnet link', () => {
  const release = episodeRelease(episode());
  assert.deepEqual(release, {
    id: 7, season: 2, episode: 3, name: 'Sample Show S02E03 1080p WEB', sizeBytes: 1073741824, seeds: 20, peers: 4, releasedAt: '2025-06-01T00:00:00.000Z',
  });
  assert.deepEqual(metadataViolations(release), []);
});

test('a show is keyed by its number and its IMDb id is tt plus the number padded to 7 digits', () => {
  assert.equal(showImdbId(944947), 'tt0944947');
  assert.equal(showImdbId(12345678), 'tt12345678');
  const summary = showSummary(show());
  assert.ok(summary !== null);
  assert.equal(summary.key, 'tv:944947');
  assert.equal(summary.id, 944947);
  assert.equal(summary.imdbId, 'tt0944947');
  assert.equal(summary.slug, 'sample-show');
  assert.equal(summary.thumbnailPath, 'https://img.example.org/shows/sample.jpg');
  assert.deepEqual(metadataViolations(summary), []);
});

test('shows without a usable IMDb number are skipped and duplicates keep their first position', () => {
  assert.equal(showSummary(show({imdbId: '0'})), null);
  assert.equal(showSummary(show({imdbId: ''})), null);
  assert.equal(showSummary(show({imdbId: 'tt0944947'})), null);
  assert.equal(showSummary(show({imdbId: '99999999999'})), null);
  assert.deepEqual(showSummaries([show({imdbId: '0944947'}), show({imdbId: '944947', title: 'Again'}), show({imdbId: '0000001'})]).map((item) => item.id), [944947, 1]);
});

test('seasons are counted newest first and season 0 holds the other releases', () => {
  const episodes = [episode({season: 1, episode: 1}), episode({season: 0, episode: 0}), episode({season: 3, episode: 2}), episode({season: 1, episode: 2})];
  assert.deepEqual(seasonsOf(episodes), [{season: 3, releaseCount: 1}, {season: 1, releaseCount: 2}, {season: 0, releaseCount: 1}]);
});

test('show details fall back to the scan alone when the listing has no group for the show', () => {
  const detailsOnly = showDetails(944947, null, [episode()]);
  assert.deepEqual(detailsOnly, {
    key: 'tv:944947', type: 'tv', id: 944947, imdbId: 'tt0944947', slug: '', title: null, thumbnailPath: null, updatedAt: null, latestEpisode: null,
    releaseStatus: 'available', releaseCount: 1, seasons: [{season: 2, releaseCount: 1}],
  });
});

test('show details without their episode pages keep the header and say the releases are unavailable', () => {
  const header = showDetails(944947, show({imdbId: '0944947'}), null);
  assert.equal(header.title, show({imdbId: '0944947'}).title);
  assert.equal(header.latestEpisode?.id, show({imdbId: '0944947'}).latestEpisode.id);
  assert.deepEqual([header.releaseStatus, header.releaseCount, header.seasons], ['unavailable', 0, []]);
});

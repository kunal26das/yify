import type * as Recordings from '@/server/sources/fixtures/fixtureFetch';
import type * as Catalog from './catalog';
import type * as Providers from './providers';
import type * as Regions from './regions';

export const FIXTURES_EXCLUDED = 'This export carries no fixture data. Export it with YIFY_EXPORT_FIXTURES=1 to serve fixture mode.';

function excluded(): never {
  throw new Error(FIXTURES_EXCLUDED);
}

export const fixtureHome: typeof Catalog.fixtureHome = excluded;
export const fixtureList: typeof Catalog.fixtureList = excluded;
export const fixtureSearch: typeof Catalog.fixtureSearch = excluded;
export const fixtureMovie: typeof Catalog.fixtureMovie = excluded;
export const fixtureReleases: typeof Catalog.fixtureReleases = excluded;
export const fixtureShows: typeof Catalog.fixtureShows = excluded;
export const fixtureShow: typeof Catalog.fixtureShow = excluded;
export const fixtureSeason: typeof Catalog.fixtureSeason = excluded;
export const fixtureFind: typeof Catalog.fixtureFind = excluded;
export const fixtureAvailabilityResponse: typeof Catalog.fixtureAvailabilityResponse = excluded;
export const fixtureProviders: typeof Providers.fixtureProviders = excluded;
export const fixtureRegions: typeof Regions.fixtureRegions = excluded;
export const catalogRecording: typeof Recordings.catalogRecording = excluded;
export const recordingResponse: typeof Recordings.recordingResponse = excluded;
export const catalogFixtureFetch: typeof Recordings.catalogFixtureFetch = async () => excluded();

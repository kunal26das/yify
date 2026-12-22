export const TMDB_API_BASE_URL_DEFAULT = 'https://api.themoviedb.org/3';
export const FIREBASE_AUTH_HOST_DEFAULT = 'yify-2da67.firebaseapp.com';

const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['127.0.0.1', 'localhost', '[::1]']);

export type TmdbKeySource = 'env' | 'fixtures';

function clean(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export function fixturesEnabled(): boolean {
  return clean(process.env.YIFY_API_FIXTURES) === '1';
}

export function tmdbApiBaseUrl(): string {
  return (clean(process.env.TMDB_API_BASE_URL) ?? TMDB_API_BASE_URL_DEFAULT).replace(/\/+$/, '');
}

export function tmdbApiKey(): string | null {
  return clean(process.env.TMDB_API_KEY) ?? null;
}

export function tmdbKeySource(): TmdbKeySource | null {
  if (fixturesEnabled()) return 'fixtures';
  return tmdbApiKey() === null ? null : 'env';
}

export function legacyApiBaseOverride(): string | null {
  const override = clean(process.env.YIFY_LEGACY_API_BASE_URL);
  if (override === undefined || !URL.canParse(override)) return null;
  const url = new URL(override);
  const loopback = (url.protocol === 'http:' || url.protocol === 'https:') && LOOPBACK_HOSTS.has(url.hostname);
  return loopback && !url.username && !url.password && !url.search && !url.hash ? url.href.replace(/\/+$/, '') : null;
}

export function firebaseAuthHost(): string {
  return clean(process.env.FIREBASE_AUTH_HOST) ?? FIREBASE_AUTH_HOST_DEFAULT;
}

export interface CatalogEnvironment {
  YIFY_CATALOG_YTS_BASE_URL?: string;
  YIFY_CATALOG_EZTV_BASE_URL?: string;
}

export function catalogEnvironment(): CatalogEnvironment {
  return {
    YIFY_CATALOG_YTS_BASE_URL: process.env.YIFY_CATALOG_YTS_BASE_URL,
    YIFY_CATALOG_EZTV_BASE_URL: process.env.YIFY_CATALOG_EZTV_BASE_URL,
  };
}

export function subscriberFirebaseProjectId(): string | undefined {
  return process.env.YIFY_SUBSCRIBER_FIREBASE_PROJECT_ID;
}

export function subscriberOwnerUid(): string | undefined {
  return process.env.YIFY_SUBSCRIBER_OWNER_UID;
}

export function subscriberRevenueCatApiKey(): string | undefined {
  return process.env.YIFY_SUBSCRIBER_REVENUECAT_API_KEY;
}

export function subscriberRevenueCatProductIds(): string | undefined {
  return process.env.YIFY_SUBSCRIBER_REVENUECAT_PRODUCT_IDS;
}

export interface AvailabilityEnvironment {
  AVAILABILITY_ALERTS_PILOT_ENABLED?: string;
  TMDB_COMMERCIAL_LICENSE_CONFIRMED?: string;
  AVAILABILITY_ALERTS_PILOT_UIDS?: string;
  YIFY_SUBSCRIBER_FIREBASE_PROJECT_ID?: string;
  YIFY_SUBSCRIBER_REVENUECAT_API_KEY?: string;
  YIFY_SUBSCRIBER_REVENUECAT_PRODUCT_IDS?: string;
}

export function availabilityEnvironment(): AvailabilityEnvironment {
  return {
    AVAILABILITY_ALERTS_PILOT_ENABLED: process.env.AVAILABILITY_ALERTS_PILOT_ENABLED,
    TMDB_COMMERCIAL_LICENSE_CONFIRMED: process.env.TMDB_COMMERCIAL_LICENSE_CONFIRMED,
    AVAILABILITY_ALERTS_PILOT_UIDS: process.env.AVAILABILITY_ALERTS_PILOT_UIDS,
    YIFY_SUBSCRIBER_FIREBASE_PROJECT_ID: process.env.YIFY_SUBSCRIBER_FIREBASE_PROJECT_ID,
    YIFY_SUBSCRIBER_REVENUECAT_API_KEY: process.env.YIFY_SUBSCRIBER_REVENUECAT_API_KEY,
    YIFY_SUBSCRIBER_REVENUECAT_PRODUCT_IDS: process.env.YIFY_SUBSCRIBER_REVENUECAT_PRODUCT_IDS,
  };
}

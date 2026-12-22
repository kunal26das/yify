import {fixturesEnabled} from '@/server/env';
import {catalogFixtureFetch} from '@/server/sources/fixtures/fixtureFetch';

export function upstreamFetch(): typeof fetch | undefined {
  return fixturesEnabled() ? catalogFixtureFetch : undefined;
}

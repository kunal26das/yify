import {deviceRegion} from '@/core/platform/locale';
import {getQueryClient} from '@/core/query/client';
import {geoQueryOptions} from '@/core/query/options';
import type {DetectedRegion} from '@/core/storage/keys';
import type {RegionProbe} from '../regionDetection';

export const regionProbe: RegionProbe = {
  geo: async () => (await getQueryClient().fetchQuery(geoQueryOptions())).country,
  device: deviceRegion,
};

export function initialDetection(now: number): DetectedRegion | null {
  return null;
}

import {deviceRegion} from '@/core/platform/locale';
import type {DetectedRegion} from '@/core/storage/keys';
import type {RegionProbe} from '../regionDetection';

export const regionProbe: RegionProbe = {geo: null, device: deviceRegion};

export function initialDetection(now: number): DetectedRegion | null {
  return {code: deviceRegion(), source: 'locale', at: now};
}

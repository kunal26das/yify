import type {Preferences} from '@/core/domain/preferences';
import type {RegionCode} from '@/core/domain/providers';
import type {DetectedRegion} from '@/core/storage/keys';
import {kv} from '@/core/storage/kv';
import {useStore} from '@/core/store/createStore';
import {initialDetection, regionProbe} from '../platform/regionProbe';
import type {RegionSource} from '../regionDetection';
import {createDetectedRegionStore, effectiveRegion, regionSource} from '../regionDetection';
import {getPreferences, usePreferences} from './preferences';

const detected = createDetectedRegionStore({kv, probe: regionProbe, initial: initialDetection});

function selectManual(preferences: Preferences): RegionCode | null {
  return preferences.region;
}

function selectDetected(value: DetectedRegion | null): DetectedRegion | null {
  return value;
}

export function useDetectedRegion(): DetectedRegion | null {
  return useStore(detected.store, selectDetected);
}

export function useEffectiveRegion(): RegionCode {
  const manual = usePreferences(selectManual);
  const automatic = useDetectedRegion();
  return effectiveRegion(manual, automatic?.code ?? null);
}

export function useResolvedRegion(): RegionCode | null {
  const manual = usePreferences(selectManual);
  const automatic = useDetectedRegion();
  return manual ?? automatic?.code ?? null;
}

export function getEffectiveRegion(): RegionCode {
  return effectiveRegion(getPreferences().region, detected.get()?.code ?? null);
}

export function useRegionSource(): RegionSource {
  return regionSource(usePreferences(selectManual), useDetectedRegion());
}

export function startRegionDetection(): void {
  void detected.start();
}

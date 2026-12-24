import assert from 'node:assert/strict';
import {test} from 'node:test';
import {React, createKit, findByProp, render, spy, texts} from '../../../core/ui/testing/kit.mts';
import type {RenderResult} from '../../../../tests/helpers/render.mts';

function setup(hydrated: boolean): RenderResult {
  const kit = createKit({web: true});
  const {WhereToWatch} = kit.load<typeof import('@/features/title/components/WhereToWatch')>('src/features/title/components/WhereToWatch.tsx', {
    '@/core/ui/layout/useWindowClass': {useHydrated: () => hydrated, useWindowClass: () => (hydrated ? 'compact' : null)},
    '@/core/platform/telemetry/events': {track: spy(), contentId: (type: string, id: number) => `${type}:${id}`},
    '@/core/platform/openUrl': {openUrl: spy(() => Promise.resolve(true))},
    '@/features/settings/public/region': {useEffectiveRegion: () => 'IN'},
    '@/features/settings/public/streaming': {useMyServices: () => [], useRegions: () => ({regions: [{code: 'IN', name: 'India'}], status: 'ready', retry: () => undefined})},
    '@/features/settings/public/CountryPickerSheet': {CountryPickerSheet: () => null},
    '@/features/settings/public/ServicesPickerSheet': {ServicesPickerSheet: () => null},
  });
  return render(React.createElement(WhereToWatch, {type: 'movie', id: 603, availability: null, status: 'loading', onRetry: spy()}));
}

test('the server render names no country, because the region lives on the device, so hydration sees the same text', () => {
  const server = setup(false);
  assert.equal(texts(server.root).includes('India'), false);
  assert.ok(texts(server.root).includes('Country'));
  assert.equal(findByProp(server.root, 'aria-label', 'Change country').length, 1);
  const client = setup(true);
  assert.ok(texts(client.root).includes('India'));
  assert.equal(findByProp(client.root, 'aria-label', 'Country: India. Change country').length, 1);
});

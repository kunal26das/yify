import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {Preferences} from '@/core/domain/preferences';
import type {CatalogProvider, Region, RegionCode} from '@/core/domain/providers';
import type {RegionSource} from '@/features/settings/regionDetection';
import {React, act, createKit, hosts, render, spy, texts} from '../../../core/ui/testing/kit.mts';
import type {TestInstance} from '../../../../tests/helpers/render.mts';

interface StreamingOptions {
  region?: RegionCode;
  source?: RegionSource;
  manual?: RegionCode | null;
  selected?: number[];
  catalog?: {providers: CatalogProvider[]; status: string};
  saveResult?: boolean;
}

const REGIONS: Region[] = [{code: 'US', name: 'United States'}, {code: 'IN', name: 'India'}, {code: 'GB', name: 'United Kingdom'}];
const PROVIDERS: CatalogProvider[] = [
  {id: 119, name: 'Prime Video', logoPath: '/prime.png', priority: 2, types: ['movie', 'tv']},
  {id: 8, name: 'Netflix', logoPath: '/netflix.png', priority: 1, types: ['movie', 'tv']},
  {id: 337, name: 'Disney Plus', logoPath: null, priority: 3, types: ['movie']},
];

function pressable(root: TestInstance, label: string): TestInstance | undefined {
  return root.findAll((node) => node.type === 'Pressable' && texts(node).includes(label)).at(-1);
}

function loadStreaming({region = 'IN', source = 'locale', manual = null, selected = [8], catalog = {providers: PROVIDERS, status: 'success'}, saveResult = true}: StreamingOptions = {}) {
  const kit = createKit();
  const state = {selected};
  const saveMyServices = spy((code: RegionCode, ids: number[]) => {
    if (saveResult) state.selected = ids;
    return saveResult;
  });
  const retry = spy();
  const setPreference = spy();
  const showSnackbar = spy();
  const trackSettingChange = spy();
  const streaming = {
    MAX_SERVICES_PER_REGION: 64,
    saveMyServices,
    useMyServices: () => state.selected,
    useProviderCatalog: () => ({...catalog, retry}),
    useRegions: () => ({regions: REGIONS, status: 'success', retry}),
  };
  const region$ = {useEffectiveRegion: () => region, useRegionSource: () => source, useDetectedRegion: () => ({code: 'IN', source: 'device', at: 0})};
  const {StreamingSettingsScreen} = kit.load<typeof import('@/features/settings/screens/StreamingSettingsScreen')>('src/features/settings/screens/StreamingSettingsScreen.tsx', {
    '../public/streaming': streaming,
    './streaming': streaming,
    '../public/region': region$,
    './region': region$,
    './preferences': {usePreferences: <Selected,>(select: (preferences: Pick<Preferences, 'region'>) => Selected) => select({region: manual}), setPreference},
    '../settingChanges': {trackSettingChange},
    '@/core/ui/components/SnackbarHost': {showSnackbar},
  });
  return {StreamingSettingsScreen, state, saveMyServices, setPreference, showSnackbar, trackSettingChange, retry};
}

test('the country row shows the effective country and whether it is automatic', () => {
  const auto = loadStreaming();
  const view = render(React.createElement(auto.StreamingSettingsScreen));
  const row = pressable(view.root, 'Country');
  assert.ok(texts(row!).includes('India'));
  assert.ok(texts(row!).includes('Based on your device'));
  view.unmount();
  const chosen = loadStreaming({region: 'GB', source: 'manual', manual: 'GB'});
  const other = render(React.createElement(chosen.StreamingSettingsScreen));
  const manualRow = pressable(other.root, 'Country');
  assert.ok(texts(manualRow!).includes('United Kingdom'));
  assert.equal(texts(manualRow!).includes('Based on your device'), false);
  other.unmount();
});

test('the country picker starts with the device country, then A to Z, and closes on a choice', () => {
  const {StreamingSettingsScreen, setPreference} = loadStreaming({region: 'GB', source: 'manual', manual: 'GB'});
  const view = render(React.createElement(StreamingSettingsScreen));
  const sheet = () => hosts(view.root, 'Modal')[0];
  assert.equal(sheet().props.visible, false);
  act(() => pressable(view.root, 'Country')!.props.onPress({}));
  assert.equal(sheet().props.visible, true);
  const rows = sheet().findAll((node) => node.type === 'Pressable' && node.props.role === 'checkbox');
  assert.deepEqual(rows.map((node) => texts(node).join('')), ['Use device country (India)', 'India', 'United Kingdom', 'United States']);
  assert.deepEqual(rows.map((node) => node.props['aria-checked']), [false, false, true, false]);
  act(() => rows[3].props.onPress({}));
  assert.deepEqual(setPreference.calls, [['region', 'US']]);
  assert.equal(view.root.findAll((node) => typeof node.type === 'function' && node.type.name === 'Sheet')[0].props.open, false);
  act(() => pressable(view.root, 'Country')!.props.onPress({}));
  act(() => sheet().findAll((node) => node.type === 'Pressable' && node.props.role === 'checkbox')[0].props.onPress({}));
  assert.deepEqual(setPreference.calls.at(-1), ['region', null]);
  view.unmount();
});

test('the country search filters and says when nothing matches', () => {
  const {StreamingSettingsScreen} = loadStreaming();
  const view = render(React.createElement(StreamingSettingsScreen));
  act(() => pressable(view.root, 'Country')!.props.onPress({}));
  const sheet = hosts(view.root, 'Modal')[0];
  const [input] = sheet.findAll((node) => node.type === 'TextInput');
  act(() => input.props.onChangeText('united'));
  assert.deepEqual(sheet.findAll((node) => node.type === 'Pressable' && node.props.role === 'checkbox').map((node) => texts(node).join('')), ['Use device country (India)', 'United Kingdom', 'United States']);
  act(() => input.props.onChangeText('zz'));
  assert.ok(texts(sheet).includes('No countries match “zz”'));
  view.unmount();
});

test('provider tiles are sorted checkboxes that save at once and announce after 2 s', (t) => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const {StreamingSettingsScreen, saveMyServices, showSnackbar, trackSettingChange} = loadStreaming();
  const view = render(React.createElement(StreamingSettingsScreen));
  const tiles = () => view.root.findAll((node) => node.type === 'Pressable' && node.props.role === 'checkbox' && ['Netflix', 'Prime Video', 'Disney Plus'].includes(node.props['aria-label']));
  assert.deepEqual(tiles().map((node) => [node.props['aria-label'], node.props['aria-checked']]), [['Netflix', true], ['Prime Video', false], ['Disney Plus', false]]);
  act(() => tiles()[1].props.onPress({}));
  assert.deepEqual(saveMyServices.calls.at(-1), ['IN', [8, 119]]);
  view.update(React.createElement(StreamingSettingsScreen));
  assert.deepEqual(tiles().map((node) => node.props['aria-checked']), [true, true, false]);
  act(() => t.mock.timers.tick(1500));
  act(() => tiles()[0].props.onPress({}));
  assert.deepEqual(saveMyServices.calls.at(-1), ['IN', [119]]);
  act(() => t.mock.timers.tick(1999));
  assert.equal(showSnackbar.calls.length, 0);
  act(() => t.mock.timers.tick(1));
  assert.deepEqual(showSnackbar.calls, [[{message: 'Services updated', duration: 'short', key: 'services-updated'}]]);
  assert.deepEqual(trackSettingChange.calls, [['services', '1']]);
  assert.ok(texts(view.root).includes('Streaming data from JustWatch'));
  view.unmount();
});

test('leaving the page flushes a pending announcement', (t) => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const {StreamingSettingsScreen, showSnackbar, trackSettingChange} = loadStreaming();
  const view = render(React.createElement(StreamingSettingsScreen));
  act(() => pressable(view.root, 'Disney Plus')!.props.onPress({}));
  view.unmount();
  assert.equal(showSnackbar.calls.length, 1);
  assert.deepEqual(trackSettingChange.calls, [['services', '2']]);
});

test('the service filter narrows the grid and explains an empty result', () => {
  const {StreamingSettingsScreen} = loadStreaming();
  const view = render(React.createElement(StreamingSettingsScreen));
  const [input] = view.root.findAll((node) => node.type === 'TextInput');
  act(() => input.props.onChangeText('pri'));
  assert.deepEqual(view.root.findAll((node) => node.type === 'Pressable' && node.props.role === 'checkbox' && node.props['aria-label']).map((node) => node.props['aria-label']), ['Prime Video']);
  act(() => input.props.onChangeText('xyz'));
  assert.ok(texts(view.root).includes('No services match “xyz”'));
  view.unmount();
});

test('the limit refuses a save with a snackbar, and loading and errors have their own states', () => {
  const full = loadStreaming({saveResult: false});
  const view = render(React.createElement(full.StreamingSettingsScreen));
  act(() => pressable(view.root, 'Prime Video')!.props.onPress({}));
  assert.deepEqual(full.showSnackbar.calls, [[{message: 'You can pick up to 64 services.'}]]);
  view.unmount();
  const loading = loadStreaming({catalog: {providers: [], status: 'loading'}});
  const busy = render(React.createElement(loading.StreamingSettingsScreen));
  assert.equal(busy.root.findAll((node) => node.type === 'View' && node.props['aria-busy'] === true).length, 1);
  busy.unmount();
  const failed = loadStreaming({catalog: {providers: [], status: 'error'}});
  const error = render(React.createElement(failed.StreamingSettingsScreen));
  assert.ok(texts(error.root).includes("Couldn't load streaming services"));
  error.unmount();
});

import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {TestContext} from 'node:test';
import type {AlertPreferences} from '@/core/domain/alerts';
import type {Preferences} from '@/core/domain/preferences';
import type {AlertPermission} from '@/features/alerts/platform/notifications';
import type {RenderResult, TestInstance} from '../../../../tests/helpers/render.mts';
import type {Spy} from '../../../../tests/helpers/rnMock.mts';
import {React, act, createKit, render, spy, texts} from '../../../core/ui/testing/kit.mts';
import {loadTs} from '../../../../tests/helpers/loadTs.mts';

interface ScreenOptions {
  alerts?: AlertPreferences;
  enabled?: boolean;
  status?: AlertPermission;
  error?: string | null;
  accepted?: boolean;
}

const {APP_NAME} = loadTs<typeof import('@/core/config/app')>('src/core/config/app.ts');
const {DEFAULT_ALERT_PREFERENCES} = loadTs<typeof import('@/core/domain/alerts')>('src/core/domain/alerts.ts');

function pressable(root: TestInstance, label: string): TestInstance | undefined {
  return root.findAll((node) => node.type === 'Pressable' && texts(node).includes(label)).at(-1);
}

function switchFor(view: RenderResult, label: string): TestInstance | undefined {
  return view.byRole('switch').find((node) => texts(node).includes(label));
}

function insideModal(node: TestInstance): boolean {
  for (let parent = node.parent; parent !== null; parent = parent.parent) {
    if (parent.type === 'Modal') return true;
  }
  return false;
}

function screenTexts(view: RenderResult): string[] {
  return view.root.findAll((node) => node.type === 'Text' && !insideModal(node)).map((node) => texts(node).join(''));
}

function visibleSheets(view: RenderResult): TestInstance[] {
  return view.root.findAll((node) => node.type === 'Modal' && node.props.visible === true);
}

function choose(t: TestContext, view: RenderResult, row: string, option: string) {
  act(() => pressable(view.root, row)!.props.onPress({}));
  const sheets = visibleSheets(view).filter((node) => texts(node).includes(row));
  assert.equal(sheets.length, 1, row);
  act(() => pressable(sheets[0], option)!.props.onPress({}));
  act(() => t.mock.timers.tick(1000));
  assert.equal(visibleSheets(view).length, 0, row);
}

function loadScreen({alerts = DEFAULT_ALERT_PREFERENCES, enabled = true, status = 'granted', error = null, accepted = true}: ScreenOptions = {}) {
  const kit = createKit();
  if (!enabled) kit.kv.data.set('v2.alerts', JSON.stringify({v: 1, d: {enabled: false}}));
  const toggle = spy(async () => undefined);
  const savePreference = spy(() => accepted);
  const track = spy();
  const {AlertsSettingsScreen} = kit.load<typeof import('@/features/alerts/screens/AlertsSettingsScreen')>('src/features/alerts/screens/AlertsSettingsScreen.tsx', {
    '@/features/settings/public/preferences': {
      usePreferences: (select: (preferences: Pick<Preferences, 'alerts'>) => unknown) => select({alerts}),
      getPreferences: () => ({alerts}),
      savePreference,
    },
    '@/core/platform/telemetry/events': {track, contentId: (type: string, id: number) => `${type}:${id}`},
    '../hooks/useAlertPermission': {useAlertPermission: () => ({status, error, toggle})},
  });
  return {AlertsSettingsScreen, toggle, savePreference, track};
}

function settingChanges(track: Spy) {
  return track.calls.map(([event]) => {
    assert.equal(event.name, 'setting_change');
    return [event.params.setting, event.params.value];
  });
}

test('the screen carries v1 rows: the switch, daily picks with their time, the filters and quiet hours', () => {
  const {AlertsSettingsScreen} = loadScreen();
  const view = render(React.createElement(AlertsSettingsScreen));
  const lines = screenTexts(view);
  for (const line of ['Notifications', 'Movie notifications', 'Daily picks', 'One film a day from your watchlist or the catalogue.', 'Delivery time', '7 PM',
    'Quality', 'Minimum rating', 'Any', 'Genre', 'All', 'Quiet hours', 'Keep alerts outside your quiet hours.']) {
    assert.ok(lines.includes(line), line);
  }
  assert.equal(lines.includes('One alert per title'), false);
  assert.equal(lines.includes('Quiet from'), false);
  assert.equal(switchFor(view, 'Movie notifications')!.props['aria-checked'], true);
  view.unmount();
});

test('the main switch goes through the permission flow, which asks only when turning alerts on', async () => {
  const {AlertsSettingsScreen, toggle} = loadScreen();
  const view = render(React.createElement(AlertsSettingsScreen));
  await act(async () => switchFor(view, 'Movie notifications')!.props.onPress({}));
  assert.deepEqual(toggle.calls, [[false]]);
  view.unmount();
  const off = loadScreen({enabled: false});
  const hidden = render(React.createElement(off.AlertsSettingsScreen));
  assert.equal(screenTexts(hidden).includes('Daily picks'), false);
  await act(async () => switchFor(hidden, 'Movie notifications')!.props.onPress({}));
  assert.deepEqual(off.toggle.calls, [[true]]);
  hidden.unmount();
});

test('switches and choices save the synced alert preferences and keep the other filters', (t) => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const {AlertsSettingsScreen, savePreference} = loadScreen();
  const view = render(React.createElement(AlertsSettingsScreen));
  act(() => switchFor(view, 'Daily picks')!.props.onPress({}));
  assert.deepEqual(savePreference.calls.at(-1), ['alerts', {...DEFAULT_ALERT_PREFERENCES, dailyPicks: false}]);
  choose(t, view, 'Delivery time', '9 PM');
  assert.deepEqual(savePreference.calls.at(-1), ['alerts', {...DEFAULT_ALERT_PREFERENCES, dailyHour: 21}]);
  choose(t, view, 'Genre', 'Sci-Fi');
  assert.deepEqual(savePreference.calls.at(-1), ['alerts', {...DEFAULT_ALERT_PREFERENCES, genre: 'sci-fi'}]);
  choose(t, view, 'Minimum rating', '7+');
  assert.deepEqual(savePreference.calls.at(-1), ['alerts', {...DEFAULT_ALERT_PREFERENCES, minimumRating: 7}]);
  choose(t, view, 'Quality', 'All');
  assert.deepEqual(savePreference.calls.at(-1), ['alerts', {...DEFAULT_ALERT_PREFERENCES, quality: null}]);
  assert.equal(savePreference.calls.length, 5);
  view.unmount();
});

test('the main switch reports alerts on and off as v1\'s notifications setting, and the permission prompt alone reports nothing', async () => {
  const on = loadScreen();
  const view = render(React.createElement(on.AlertsSettingsScreen));
  await act(async () => switchFor(view, 'Movie notifications')!.props.onPress({}));
  assert.deepEqual(settingChanges(on.track), [['notifications', 'off']]);
  view.unmount();
  const off = loadScreen({enabled: false});
  const hidden = render(React.createElement(off.AlertsSettingsScreen));
  await act(async () => switchFor(hidden, 'Movie notifications')!.props.onPress({}));
  assert.deepEqual(settingChanges(off.track), [['notifications', 'on']]);
  hidden.unmount();
  const unasked = loadScreen({status: 'undetermined'});
  const prompt = render(React.createElement(unasked.AlertsSettingsScreen));
  await act(async () => pressable(prompt.root, 'Allow notifications')!.props.onPress({}));
  assert.deepEqual(unasked.track.calls, []);
  prompt.unmount();
});

test('every saved alert preference reports v1\'s setting name with a value and no personal data, and a refused save reports nothing', (t) => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const {AlertsSettingsScreen, track} = loadScreen();
  const view = render(React.createElement(AlertsSettingsScreen));
  act(() => switchFor(view, 'Daily picks')!.props.onPress({}));
  choose(t, view, 'Delivery time', '9 PM');
  choose(t, view, 'Genre', 'Sci-Fi');
  choose(t, view, 'Minimum rating', '7+');
  choose(t, view, 'Quality', 'All');
  act(() => switchFor(view, 'Quiet hours')!.props.onPress({}));
  assert.deepEqual(settingChanges(track), [
    ['notifications_daily_picks', 'off'],
    ['notifications_daily_hour', '21'],
    ['notifications_genre', 'sci-fi'],
    ['notifications_minimum_rating', '7'],
    ['notifications_quality', 'any'],
    ['notifications_quiet_hours', 'on'],
  ]);
  view.unmount();
  const quiet = loadScreen({alerts: {...DEFAULT_ALERT_PREFERENCES, dailyPicks: false, quietHours: true}});
  const hours = render(React.createElement(quiet.AlertsSettingsScreen));
  choose(t, hours, 'Quiet from', '11 PM');
  choose(t, hours, 'Quiet until', '7 AM');
  act(() => switchFor(hours, 'One alert per title')!.props.onPress({}));
  assert.deepEqual(settingChanges(quiet.track), [['notifications_quiet_start', '23'], ['notifications_quiet_end', '7'], ['notifications_per_title', 'on']]);
  hours.unmount();
  const refused = loadScreen({accepted: false});
  const same = render(React.createElement(refused.AlertsSettingsScreen));
  act(() => switchFor(same, 'Daily picks')!.props.onPress({}));
  assert.equal(refused.savePreference.calls.length, 1);
  assert.deepEqual(refused.track.calls, []);
  same.unmount();
});

test('arrival mode offers one alert per title and quiet hours reveal their hours', () => {
  const {AlertsSettingsScreen, savePreference} = loadScreen({alerts: {...DEFAULT_ALERT_PREFERENCES, dailyPicks: false, quietHours: true}});
  const view = render(React.createElement(AlertsSettingsScreen));
  const lines = screenTexts(view);
  for (const line of ['One alert per title', 'Quiet from', '10 PM', 'Quiet until', '8 AM']) assert.ok(lines.includes(line), line);
  assert.equal(lines.includes('Delivery time'), false);
  act(() => switchFor(view, 'One alert per title')!.props.onPress({}));
  assert.deepEqual(savePreference.calls.at(-1), ['alerts', {...DEFAULT_ALERT_PREFERENCES, dailyPicks: false, quietHours: true, perTitle: true}]);
  view.unmount();
});

test('a blocked permission explains where to allow it and an unasked one offers the prompt', async () => {
  const blocked = loadScreen({status: 'denied'});
  const view = render(React.createElement(blocked.AlertsSettingsScreen));
  assert.ok(screenTexts(view).includes(`Allow notifications for ${APP_NAME} in your device settings.`));
  assert.equal(screenTexts(view).includes('Allow notifications'), false);
  view.unmount();
  const unasked = loadScreen({status: 'undetermined'});
  const prompt = render(React.createElement(unasked.AlertsSettingsScreen));
  await act(async () => pressable(prompt.root, 'Allow notifications')!.props.onPress({}));
  assert.deepEqual(unasked.toggle.calls, [[true]]);
  prompt.unmount();
  const failed = loadScreen({status: 'granted', error: 'Could not enable alerts. Please try again.'});
  const retry = render(React.createElement(failed.AlertsSettingsScreen));
  assert.ok(screenTexts(retry).includes('Could not enable alerts. Please try again.'));
  await act(async () => pressable(retry.root, 'Retry alerts')!.props.onPress({}));
  assert.deepEqual(failed.toggle.calls, [[true]]);
  retry.unmount();
});

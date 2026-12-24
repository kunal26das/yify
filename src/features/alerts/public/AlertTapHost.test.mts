import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {AlertTapListener} from '@/features/alerts/platform/notifications';
import {React, act, createKit, render, spy} from '../../../core/ui/testing/kit.mts';

function loadHost() {
  const kit = createKit();
  const listeners: AlertTapListener[] = [];
  const track = spy();
  const {AlertTapHost} = kit.load<typeof import('@/features/alerts/public/AlertTapHost')>('src/features/alerts/public/AlertTapHost.tsx', {
    '@/core/platform/telemetry/events': {track, contentId: (type: string, id: number) => `${type}:${id}`},
    '../platform/notifications': {subscribeAlertTaps: (listener: AlertTapListener) => {
      listeners.push(listener);
      return () => listeners.splice(listeners.indexOf(listener), 1);
    }},
  });
  return {kit, listeners, track, AlertTapHost};
}

test('opening an alert reports alert_open with its kind and title, then opens the title, as v1 reported notification opens', () => {
  const {kit, listeners, track, AlertTapHost} = loadHost();
  const view = render(React.createElement(AlertTapHost));
  assert.equal(listeners.length, 1);
  act(() => listeners[0]({movieId: 80691, kind: 'daily-pick', dateKey: '2026-12-23'}));
  act(() => listeners[0]({movieId: 7}));
  act(() => listeners[0]({movieId: 42, kind: 'availability'}));
  act(() => listeners[0]({count: 4}));
  act(() => listeners[0]({count: 2, kind: 'availability'}));
  assert.deepEqual(track.calls.map(([event]) => [event.name, event.params]), [
    ['alert_open', {alert_kind: 'daily_pick', content_id: 'movie:80691'}],
    ['alert_open', {alert_kind: 'new_release', content_id: 'movie:7'}],
    ['alert_open', {alert_kind: 'availability', content_id: 'movie:42'}],
    ['alert_open', {alert_kind: 'new_release'}],
    ['alert_open', {alert_kind: 'availability'}],
  ]);
  assert.deepEqual(kit.router.push.calls, [['/title/movie/80691'], ['/title/movie/7'], ['/title/movie/42'], ['/search'], ['/library']]);
  view.unmount();
  assert.equal(listeners.length, 0);
});

test('a tap whose data names no title or count reports and opens nothing', () => {
  const {kit, listeners, track, AlertTapHost} = loadHost();
  const view = render(React.createElement(AlertTapHost));
  for (const data of [null, undefined, 'movie', [], {}, {movieId: 0}, {movieId: -3}, {count: 0}, {count: 2, kind: 'daily-pick'}]) act(() => listeners[0](data));
  assert.deepEqual(track.calls, []);
  assert.deepEqual(kit.router.push.calls, []);
  view.unmount();
});

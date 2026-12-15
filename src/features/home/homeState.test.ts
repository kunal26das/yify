import assert from 'node:assert/strict';
import {test} from 'node:test';
import {APP_NAME} from '@/core/config/app';
import {homeNoticeMessage, relativeTime, servicesSubtitle} from './copy';
import type {HomeQuerySignals} from './homeState';
import {homeNoticeKind, homePage, refreshFailed} from './homeState';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

function signals(overrides: Partial<HomeQuerySignals> = {}): HomeQuerySignals {
  return {hasData: false, fromSnapshot: false, failed: false, paused: false, online: true, ...overrides};
}

test('the page shows content whenever there is data, otherwise offline, error or loading', () => {
  assert.equal(homePage(signals({hasData: true, fromSnapshot: true, online: false})), 'content');
  assert.equal(homePage(signals({hasData: true, failed: true})), 'content');
  assert.equal(homePage(signals({online: false})), 'offline');
  assert.equal(homePage(signals({paused: true})), 'offline');
  assert.equal(homePage(signals({failed: true, online: false})), 'offline');
  assert.equal(homePage(signals({failed: true})), 'error');
  assert.equal(homePage(signals()), 'loading');
});

test('the notice appears only over the saved snapshot: offline when paused or offline, outage when the fetch failed', () => {
  assert.equal(homeNoticeKind(signals({hasData: true, fromSnapshot: true, online: false})), 'offline');
  assert.equal(homeNoticeKind(signals({hasData: true, fromSnapshot: true, paused: true})), 'offline');
  assert.equal(homeNoticeKind(signals({hasData: true, fromSnapshot: true, failed: true, online: false})), 'offline');
  assert.equal(homeNoticeKind(signals({hasData: true, fromSnapshot: true, failed: true})), 'outage');
  assert.equal(homeNoticeKind(signals({hasData: true, fromSnapshot: true})), null);
  assert.equal(homeNoticeKind(signals({hasData: true, failed: true})), null);
  assert.equal(homeNoticeKind(signals({failed: true})), null);
});

test('a failed refresh of fetched data asks for the snackbar, never over a snapshot or while offline', () => {
  assert.equal(refreshFailed(signals({hasData: true, failed: true})), true);
  assert.equal(refreshFailed(signals({hasData: true, fromSnapshot: true, failed: true})), false);
  assert.equal(refreshFailed(signals({hasData: true, failed: true, online: false})), false);
  assert.equal(refreshFailed(signals({hasData: true, failed: true, paused: true})), false);
  assert.equal(refreshFailed(signals({failed: true})), false);
});

test('relative times read naturally', () => {
  const now = 100 * 365 * DAY;
  assert.equal(relativeTime(now - 20_000, now), 'a moment ago');
  assert.equal(relativeTime(now + 5_000, now), 'a moment ago');
  assert.equal(relativeTime(now - MINUTE, now), 'a minute ago');
  assert.equal(relativeTime(now - 25 * MINUTE, now), '25 minutes ago');
  assert.equal(relativeTime(now - HOUR, now), 'an hour ago');
  assert.equal(relativeTime(now - 3 * HOUR, now), '3 hours ago');
  assert.equal(relativeTime(now - 30 * HOUR, now), 'yesterday');
  assert.equal(relativeTime(now - 4 * DAY, now), '4 days ago');
  assert.equal(relativeTime(now - 8 * DAY, now), 'a week ago');
  assert.equal(relativeTime(now - 20 * DAY, now), '2 weeks ago');
  assert.equal(relativeTime(now - 65 * DAY, now), '2 months ago');
  assert.equal(relativeTime(now - 400 * DAY, now), 'a year ago');
});

test('the A4.5 offline and outage copy carries the app name and the snapshot age', () => {
  const now = 50 * DAY;
  assert.equal(homeNoticeMessage('offline', now - 3 * HOUR, now), "You're offline. Showing picks from 3 hours ago.");
  assert.equal(homeNoticeMessage('outage', now - 30 * HOUR, now), `${APP_NAME} can't reach its catalog right now. Showing picks from yesterday.`);
});

test('the services subtitle names up to two services and counts the rest', () => {
  assert.equal(servicesSubtitle([], 0), null);
  assert.equal(servicesSubtitle([], 2), null);
  assert.equal(servicesSubtitle(['Netflix'], 1), 'From Netflix');
  assert.equal(servicesSubtitle(['Netflix', 'JioHotstar'], 2), 'From Netflix and JioHotstar');
  assert.equal(servicesSubtitle(['Netflix', 'JioHotstar', 'Apple TV'], 3), 'From Netflix, JioHotstar and Apple TV');
  assert.equal(servicesSubtitle(['Netflix', 'JioHotstar', 'Apple TV', 'Amazon Prime Video'], 4), 'From Netflix, JioHotstar and 2 more');
  assert.equal(servicesSubtitle(['Netflix'], 3), 'From Netflix and 2 more');
});

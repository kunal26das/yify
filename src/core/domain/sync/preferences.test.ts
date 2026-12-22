import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {PreferencesSectionState} from '../preferences';
import {clamp, decode, empty, encode, merge, zeroStamps} from './preferences';

function prefs(patch: Partial<PreferencesSectionState['values']>, stamps: Partial<PreferencesSectionState['stamps']>): PreferencesSectionState {
  const base = empty();
  return {values: {...base.values, ...patch}, stamps: {...zeroStamps(), ...stamps}};
}

test('each field merges on its own stamp, and a tie keeps the local value', () => {
  const local = prefs({theme: 'light', region: 'IN'}, {theme: 50, region: 10});
  const remote = prefs({theme: 'system', region: 'US', recentPaused: true}, {theme: 40, region: 20, recentPaused: 5});
  const merged = merge(local, remote);
  assert.equal(merged.values.theme, 'light');
  assert.equal(merged.values.region, 'US');
  assert.equal(merged.values.recentPaused, true);
  const tie = merge(prefs({theme: 'light'}, {theme: 7}), prefs({theme: 'dark'}, {theme: 7}));
  assert.equal(tie.values.theme, 'light');
});

test('a field missing from the remote document is no opinion and never resets the local value', () => {
  const remote = decode(JSON.stringify({v: 1, values: {theme: 'light'}, stamps: {theme: 9}}));
  assert.ok(remote);
  const local = prefs({region: 'IN', services: {IN: [8]}}, {region: 3, services: 3});
  const merged = merge(local, remote);
  assert.equal(merged.values.region, 'IN');
  assert.deepEqual(merged.values.services, {IN: [8]});
  assert.equal(merged.values.theme, 'light');
});

test('unknown accents decode to the default accent and invalid services are no opinion', () => {
  const decoded = decode(JSON.stringify({v: 1, values: {accent: 'accent4', services: {IN: 'netflix'}}, stamps: {accent: 4, services: 4}}));
  assert.ok(decoded);
  assert.equal(decoded.values.accent, 'default');
  assert.equal(decoded.stamps.accent, 4);
  assert.deepEqual(decoded.values.services, {});
  assert.equal(decoded.stamps.services, 0);
  assert.equal(decode('{"v":2}'), null);
});

test('services keep at most 64 distinct providers per region and a malformed region is no opinion', () => {
  const ids = Array.from({length: 80}, (_, index) => index + 1);
  const decoded = decode(JSON.stringify({v: 1, values: {services: {IN: [...ids, 1, 2, -4], US: [3]}}, stamps: {services: 2}}));
  assert.equal(decoded?.values.services.IN?.length, 64);
  assert.deepEqual(decoded?.values.services.US, [3]);
  const malformed = decode(JSON.stringify({v: 1, values: {services: {IN: [8], us: [3]}}, stamps: {services: 2}}));
  assert.equal(malformed?.stamps.services, 0);
});

test('encoding is canonical and clamping lowers stamps from a clock that runs ahead', () => {
  const state = prefs({theme: 'light'}, {theme: 9000});
  assert.equal(encode(state).startsWith('{"stamps":{"accent":0,'), true);
  assert.deepEqual(decode(encode(state)), state);
  assert.equal(clamp(state, 100).stamps.theme, 100);
});

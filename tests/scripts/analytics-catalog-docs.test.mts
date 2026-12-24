import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';
import type {AnalyticsEventName} from '@/core/platform/telemetry/events';
import {loadTs} from '../helpers/loadTs.mts';

const root = path.resolve(import.meta.dirname, '../..');
const noop = (): undefined => undefined;
const {ANALYTICS_EVENT_NAMES} = loadTs<typeof import('@/core/platform/telemetry/events')>('src/core/platform/telemetry/events.ts', {
  './analytics': {logAnalyticsEvent: noop, logAnalyticsScreen: noop, setAnalyticsUserProperties: noop},
});
const COUNT = ANALYTICS_EVENT_NAMES.length;

const PRIVACY_PHRASES: readonly (readonly [string, readonly AnalyticsEventName[]])[] = [
  ['screens viewed', ['screen_view', 'insights_view']],
  ['titles opened', ['select_content']],
  ['A search is recorded only as the length of the query and the number of results', ['search']],
  ['trailers started', ['trailer_start']],
  ['watchlist, diary and list actions', ['watchlist_add', 'watchlist_remove', 'watched_add', 'list_create', 'list_item_add']],
  ['where-to-watch links opened', ['watch_provider_open']],
  ['shares', ['share']],
  ['sign-ins', ['login', 'sign_up']],
  ['visits to the Plus page and purchase steps', ['paywall_view', 'purchase_start', 'purchase_result', 'restore_result', 'web_checkout_open']],
  ['ads shown or skipped', ['ad_shown', 'ad_skipped']],
  ['notifications opened', ['alert_open']],
  ['file listings tapped on a movie page and their notice closed', ['release_tap', 'release_notice_dismiss']],
  ['how many series the Shows page showed or that it failed to load', ['shows_impression', 'shows_unavailable']],
  ['changed settings, including notification settings', ['setting_change']],
];

function read(file: string): string {
  return fs.readFileSync(path.join(root, file), 'utf8');
}

function section(markdown: string, heading: string): string {
  const start = markdown.indexOf(`\n${heading}\n`);
  assert.notEqual(start, -1, `no "${heading}" heading`);
  const next = markdown.indexOf('\n#', start + heading.length + 2);
  return markdown.slice(start, next === -1 ? undefined : next);
}

function tableEvents(markdown: string): string[] {
  return [...markdown.matchAll(/^\| `([a-z_]+)` \|/gm)].map((match) => match[1]);
}

test('the privacy policy describes every analytics event the app sends', () => {
  const described = PRIVACY_PHRASES.flatMap(([, events]) => events);
  assert.deepEqual([...described].sort(), [...ANALYTICS_EVENT_NAMES].sort(), 'each catalog event maps to one phrase of the privacy policy');
  for (const file of ['public/privacy.html', 'public/privacy/index.html']) {
    const paragraph = read(file).match(/<p>Usage analytics are off until you allow them[\s\S]*?<\/p>/);
    assert.ok(paragraph, `${file} has the analytics paragraph`);
    const text = paragraph[0].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');
    for (const [phrase, events] of PRIVACY_PHRASES) assert.ok(text.includes(phrase), `${file} names ${events.join(', ')} as "${phrase}"`);
  }
});

test('the telemetry notes, the specification and the register list the catalog the code defines', () => {
  assert.equal(new Set(ANALYTICS_EVENT_NAMES).size, COUNT);
  const telemetry = section(read('docs/telemetry.md'), '## Google Analytics events');
  assert.ok(telemetry.includes(`\n${COUNT} events, snake_case`), 'docs/telemetry.md gives the event count');
  assert.deepEqual(tableEvents(telemetry), [...ANALYTICS_EVENT_NAMES]);

  const spec = read('docs/v2/SPEC.md');
  const heading = `### C5.5 GA4 event catalog (v2): ${COUNT} events`;
  assert.deepEqual(tableEvents(section(spec, heading)), [...ANALYTICS_EVENT_NAMES]);
  assert.ok(spec.includes(`The catalog has ${COUNT} events.`));
  assert.ok(spec.includes(`the ${COUNT} events of C5.5`));
  const counts = [...spec.matchAll(/\((\d+) events\)/g)].map((match) => Number(match[1]));
  assert.ok(counts.length >= 3);
  assert.deepEqual(counts.filter((count) => count !== COUNT), [], 'every "(N events)" in the specification is the catalog size');

  assert.ok(read('docs/privacy-processing-register.md').includes(`the ${COUNT}-event catalog`));
  assert.ok(read('docs/v2/handoff.md').includes(`the ${COUNT}-event catalog`));
});

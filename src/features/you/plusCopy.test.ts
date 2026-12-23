import assert from 'node:assert/strict';
import {test} from 'node:test';
import {APP_NAME} from '@/core/config/app';
import {manageUrl, PLUS_CARD_BENEFITS, PLUS_CARD_COPY, plusStatusLine} from './plusCopy.ts';

process.env.TZ = 'UTC';

test('every surface lists the same four benefits', () => {
  assert.deepEqual(PLUS_CARD_BENEFITS, [`No ${APP_NAME} ads`, 'Unlimited lists', 'Your year in review', 'Accent themes']);
});

test('the member line says renews or until with a long date', () => {
  assert.equal(plusStatusLine({expiresAt: '2027-01-15T10:00:00.000Z', willRenew: true}, 'en-US'), 'Plus is active. Renews on January 15, 2027.');
  assert.equal(plusStatusLine({expiresAt: '2027-01-15T10:00:00.000Z', willRenew: false}, 'en-US'), 'Plus is active until January 15, 2027.');
  assert.equal(plusStatusLine({expiresAt: null, willRenew: false}, 'en-US'), 'Plus is active.');
  assert.equal(plusStatusLine({expiresAt: 'not a date', willRenew: true}, 'en-US'), 'Plus is active.');
});

test('the manage link is the account management URL when it is safe, and nothing else', () => {
  assert.equal(manageUrl({managementUrl: 'https://billing.example.com/manage'}), 'https://billing.example.com/manage');
  assert.equal(manageUrl({managementUrl: 'http://billing.example.com/manage'}), null);
  assert.equal(manageUrl({managementUrl: 'https://user:secret@billing.example.com/'}), null);
  assert.equal(manageUrl({managementUrl: 'javascript:alert(1)'}), null);
  assert.equal(manageUrl({managementUrl: 'not a url'}), null);
  assert.equal(manageUrl({managementUrl: null}), null);
});

test('the card copy names no store', () => {
  for (const line of Object.values(PLUS_CARD_COPY)) assert.doesNotMatch(line, /google|\bplay\b/i);
});

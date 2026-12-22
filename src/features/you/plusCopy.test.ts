import assert from 'node:assert/strict';
import {test} from 'node:test';
import {APP_NAME} from '@/core/config/app';
import {manageUrl, playSubscriptionsUrl, plusBenefits, plusStatusLine} from './plusCopy.ts';

process.env.TZ = 'UTC';

const PLAY_FALLBACK = 'https://play.google.com/store/account/subscriptions?sku=yify_plus&package=io.github.kunal26das.yify';

test('only the Android benefits make an ad-free claim', () => {
  assert.deepEqual(plusBenefits('android'), [`No ${APP_NAME} ads`, 'Unlimited lists', 'Your year in review', 'Accent themes']);
  assert.deepEqual(plusBenefits('web'), ['Unlimited lists', 'Your year in review', 'Accent themes']);
  assert.ok(plusBenefits('web').every((line) => !/ads/i.test(line)));
});

test('the member line says renews or until with a long date', () => {
  assert.equal(plusStatusLine({expiresAt: '2027-01-15T10:00:00.000Z', willRenew: true}, 'en-US'), 'Plus is active. Renews on January 15, 2027.');
  assert.equal(plusStatusLine({expiresAt: '2027-01-15T10:00:00.000Z', willRenew: false}, 'en-US'), 'Plus is active until January 15, 2027.');
  assert.equal(plusStatusLine({expiresAt: null, willRenew: false}, 'en-US'), 'Plus is active.');
  assert.equal(plusStatusLine({expiresAt: 'not a date', willRenew: true}, 'en-US'), 'Plus is active.');
});

test('the Play subscriptions fallback drops the base plan', () => {
  assert.equal(playSubscriptionsUrl('yify_plus:monthly'), PLAY_FALLBACK);
  assert.equal(playSubscriptionsUrl(null), 'https://play.google.com/store/account/subscriptions?package=io.github.kunal26das.yify');
});

test('Android manages only Play purchases and only through Play URLs', () => {
  assert.equal(manageUrl({managementUrl: null, store: 'play_store', productId: 'yify_plus:monthly'}, 'android'), PLAY_FALLBACK);
  assert.equal(manageUrl({managementUrl: 'https://play.google.com/store/account/subscriptions', store: 'play_store', productId: null}, 'android'), 'https://play.google.com/store/account/subscriptions');
  assert.equal(manageUrl({managementUrl: 'https://billing.example.com/manage', store: 'play_store', productId: 'yify_plus:monthly'}, 'android'), PLAY_FALLBACK);
  assert.equal(manageUrl({managementUrl: 'https://billing.example.com/manage', store: 'rc_billing', productId: null}, 'android'), null);
  assert.equal(manageUrl({managementUrl: null, store: 'other', productId: null}, 'android'), null);
});

test('the web uses a safe management URL, then the Play fallback', () => {
  assert.equal(manageUrl({managementUrl: 'https://billing.example.com/manage', store: 'rc_billing', productId: null}, 'web'), 'https://billing.example.com/manage');
  assert.equal(manageUrl({managementUrl: 'http://billing.example.com/manage', store: 'rc_billing', productId: null}, 'web'), null);
  assert.equal(manageUrl({managementUrl: 'https://user:secret@billing.example.com/', store: 'rc_billing', productId: null}, 'web'), null);
  assert.equal(manageUrl({managementUrl: 'not a url', store: 'play_store', productId: 'yify_plus:yearly'}, 'web'), PLAY_FALLBACK);
  assert.equal(manageUrl({managementUrl: null, store: null, productId: null}, 'web'), null);
});

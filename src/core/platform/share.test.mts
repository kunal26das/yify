import assert from 'node:assert/strict';
import {afterEach, test} from 'node:test';
import type {ShareInput} from '@/core/platform/share';
import {loadTs} from '../../../tests/helpers/loadTs.mts';

interface FakeNavigator {
  share?: () => Promise<unknown>;
  clipboard?: {writeText: (text: string) => Promise<unknown>};
}

type ShareCall = [{message: string}, {dialogTitle: string}];

const INPUT: ShareInput = {title: 'The Matrix', message: 'Watch The Matrix', url: 'https://yify.expo.app/title/movie/603-the-matrix'};
const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

afterEach(() => {
  if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator);
});

function setNavigator(value: FakeNavigator): void {
  Object.defineProperty(globalThis, 'navigator', {value, configurable: true, writable: true});
}

test('native shares the link inside the message and reports the outcome', async () => {
  const calls: ShareCall[] = [];
  let result: {action: string} | Error = {action: 'sharedAction'};
  const Share = {sharedAction: 'sharedAction', dismissedAction: 'dismissedAction', share: async (...args: ShareCall) => {
    calls.push(args);
    if (result instanceof Error) throw result;
    return result;
  }};
  const {shareLink} = loadTs<typeof import('@/core/platform/share')>('src/core/platform/share.ts', {'react-native': {Share}});
  assert.equal(await shareLink(INPUT), 'shared');
  assert.equal(calls[0][0].message, `${INPUT.message} ${INPUT.url}`);
  assert.deepEqual(calls[0][1], {dialogTitle: INPUT.title});
  result = {action: 'dismissedAction'};
  assert.equal(await shareLink({...INPUT, message: `See ${INPUT.url}`}), 'dismissed');
  assert.equal(calls[1][0].message, `See ${INPUT.url}`);
  result = new Error('no activity');
  assert.equal(await shareLink(INPUT), 'failed');
});

test('web uses the share sheet, treats a cancel as dismissed and otherwise copies the link', async () => {
  const copied: string[] = [];
  setNavigator({share: async () => {
    const error = new Error('cancel');
    error.name = 'AbortError';
    throw error;
  }, clipboard: {writeText: async (text) => copied.push(text)}});
  const {shareLink} = loadTs<typeof import('@/core/platform/share.web')>('src/core/platform/share.web.ts');
  assert.equal(await shareLink(INPUT), 'dismissed');
  setNavigator({clipboard: {writeText: async (text) => copied.push(text)}});
  assert.equal(await shareLink(INPUT), 'copied');
  assert.deepEqual(copied, [INPUT.url]);
  setNavigator({share: async () => undefined});
  assert.equal(await shareLink(INPUT), 'shared');
  setNavigator({});
  assert.equal(await shareLink(INPUT), 'failed');
});

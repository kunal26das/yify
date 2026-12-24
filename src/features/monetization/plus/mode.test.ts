import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {plusMode} from './mode';

describe('Plus mode', () => {
  it('the website sells Plus with web checkout by default', () => {
    assert.equal(plusMode('web', false), 'web_checkout');
  });

  it('the Android app and the desktop app link to the website checkout instead', () => {
    assert.equal(plusMode('android', false), 'web_link');
    assert.equal(plusMode('android', true), 'web_link');
    assert.equal(plusMode('web', true), 'web_link');
  });
});

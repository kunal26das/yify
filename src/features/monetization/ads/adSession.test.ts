import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {memoryStore} from '../testing/memoryStore';
import {SESSION_IDLE_RESET_MS} from './adPolicy';
import {createAdSession} from './adSession';

function session(entries: Record<string, string> = {}) {
  let now = 1_000_000;
  const storage = memoryStore(entries);
  const value = createAdSession({storage, now: () => now});
  return {storage, session: value, advance: (ms: number) => {
    now += ms;
  }, now: () => now};
}

describe('ad session (C2.3)', () => {
  it('counts tap opens only', () => {
    const {session: ads} = session();
    assert.equal(ads.recordTitleOpen('tap'), 1);
    assert.equal(ads.recordTitleOpen('deep_link'), 1);
    assert.equal(ads.recordTitleOpen('tap'), 2);
    assert.deepEqual(ads.snapshot(), {openOrdinal: 2, lastAdOrdinal: null});
  });

  it('an opened ad records its ordinal and persists ads.lastShownAt', () => {
    const {session: ads, storage, now} = session();
    ads.recordTitleOpen('tap');
    ads.markAdShown(1);
    assert.equal(ads.snapshot().lastAdOrdinal, 1);
    assert.equal(storage.data.get('ads.lastShownAt'), String(now()));
    assert.equal(ads.lastShownAt(), now());
  });

  it('a stored time in the future is clamped to now; garbage is ignored', () => {
    const future = session({'ads.lastShownAt': String(5_000_000)});
    assert.equal(future.session.lastShownAt(), future.now());
    assert.equal(future.storage.data.get('ads.lastShownAt'), String(future.now()));
    for (const text of ['', 'soon', '-5', '1e9', '12345678901234567']) {
      assert.equal(session({'ads.lastShownAt': text}).session.lastShownAt(), null, text);
    }
  });

  it('returning after 30 minutes in the background starts a new session; a shorter break does not', () => {
    const {session: ads, advance} = session();
    ads.recordTitleOpen('tap');
    ads.markAdShown(1);
    ads.foregroundChanged(false);
    advance(SESSION_IDLE_RESET_MS - 1);
    ads.foregroundChanged(true);
    assert.deepEqual(ads.snapshot(), {openOrdinal: 1, lastAdOrdinal: 1});
    ads.foregroundChanged(false);
    advance(SESSION_IDLE_RESET_MS);
    ads.foregroundChanged(true);
    assert.deepEqual(ads.snapshot(), {openOrdinal: 0, lastAdOrdinal: null});
  });
});

import assert from 'node:assert/strict';
import {test} from 'node:test';
import {AUTOPLAY_BLOCKED_MS, PLAYER_START_OPERATION, playerStartOutcome, playerStartResult} from './playerStart';

test('player.start reports the C3.7 results: playing, blocked, error_{code} and api_timeout', () => {
  assert.equal(PLAYER_START_OPERATION, 'player.start');
  assert.equal(AUTOPLAY_BLOCKED_MS, 4000);
  assert.equal(playerStartResult({kind: 'playing'}), 'playing');
  assert.equal(playerStartResult({kind: 'blocked'}), 'blocked');
  assert.equal(playerStartResult({kind: 'api_timeout'}), 'api_timeout');
  assert.equal(playerStartResult({kind: 'error', code: 'embed_not_allowed'}), 'error_embed_not_allowed');
  assert.equal(playerStartResult({kind: 'error', code: 'unknown'}), 'error_unknown');
});

test('a started, blocked or timed-out player and unplayable videos are expected outcomes; player faults are not', () => {
  assert.equal(playerStartOutcome({kind: 'playing'}), 'ok');
  assert.equal(playerStartOutcome({kind: 'blocked'}), 'blocked');
  assert.equal(playerStartOutcome({kind: 'api_timeout'}), 'timeout');
  assert.equal(playerStartOutcome({kind: 'error', code: 'video_not_found'}), 'http_404');
  assert.equal(playerStartOutcome({kind: 'error', code: 'embed_not_allowed'}), 'blocked');
  for (const code of ['invalid_parameter', 'html5_error', 'missing_client_identity', 'handshake_timeout', 'unknown'] as const) {
    assert.equal(playerStartOutcome({kind: 'error', code}), 'unknown', code);
  }
});

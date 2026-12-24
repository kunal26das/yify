import assert from 'node:assert/strict';
import {test} from 'node:test';
import {isExpectedYouTubeError, YOUTUBE_ERRORS, youtubeErrorCode} from './youtubeErrors';

test('the ported table maps every IFrame API code and every react-native-youtube-iframe name to one error code', () => {
  assert.deepEqual({...YOUTUBE_ERRORS}, {
    '2': 'invalid_parameter', invalid_parameter: 'invalid_parameter',
    '5': 'html5_error', HTML5_error: 'html5_error',
    '100': 'video_not_found', video_not_found: 'video_not_found',
    '101': 'embed_not_allowed', '150': 'embed_not_allowed', embed_not_allowed: 'embed_not_allowed',
    '153': 'missing_client_identity', handshake_timeout: 'handshake_timeout',
  });
});

test('web numeric codes and Android error names resolve to the same code', () => {
  assert.equal(youtubeErrorCode(2), 'invalid_parameter');
  assert.equal(youtubeErrorCode('invalid_parameter'), 'invalid_parameter');
  assert.equal(youtubeErrorCode(5), 'html5_error');
  assert.equal(youtubeErrorCode('HTML5_error'), 'html5_error');
  assert.equal(youtubeErrorCode(100), 'video_not_found');
  assert.equal(youtubeErrorCode('video_not_found'), 'video_not_found');
  assert.equal(youtubeErrorCode(101), 'embed_not_allowed');
  assert.equal(youtubeErrorCode(150), 'embed_not_allowed');
  assert.equal(youtubeErrorCode('150'), 'embed_not_allowed');
  assert.equal(youtubeErrorCode('embed_not_allowed'), 'embed_not_allowed');
  assert.equal(youtubeErrorCode(153), 'missing_client_identity');
});

test('anything outside the table is unknown, including the undefined Android reports for unmapped codes', () => {
  for (const value of [undefined, null, '', 0, 1, 99, 'html5_error', 'toString', '__proto__', {}, [], NaN, true]) {
    assert.equal(youtubeErrorCode(value), 'unknown', String(value));
  }
});

test('only a missing video and a blocked embed are expected outcomes', () => {
  assert.equal(isExpectedYouTubeError('video_not_found'), true);
  assert.equal(isExpectedYouTubeError('embed_not_allowed'), true);
  for (const code of ['invalid_parameter', 'html5_error', 'missing_client_identity', 'handshake_timeout', 'unknown'] as const) {
    assert.equal(isExpectedYouTubeError(code), false, code);
  }
});

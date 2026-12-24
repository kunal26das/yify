import assert from 'node:assert/strict';
import {test} from 'node:test';
import {assertMetadataOnly, BLOCKED_FIELDS, metadataViolations} from './metadataOnly';

test('the validator blocks the v1 client field list at any depth', () => {
  assert.deepEqual([...BLOCKED_FIELDS].sort(), [
    'download_count', 'hash', 'infoHash', 'info_hash', 'magnetUrl', 'magnet_url', 'size_bytes', 'torrent', 'torrentUrl', 'torrent_url', 'url',
  ]);
  for (const key of BLOCKED_FIELDS) {
    assert.deepEqual(metadataViolations({items: [{nested: {[key]: 1}}]}), [`$.items[0].nested.${key}`], key);
  }
});

test('the validator rejects magnet, info-hash and .torrent strings the way v1 did', () => {
  for (const value of ['See magnet:?xt=urn:btih:example', 'MAGNET : link', 'urn:btih:abc', 'movie.torrent', 'movie.torrent?x=1', 'a.torrent file',
    'x.torrent#y']) {
    assert.deepEqual(metadataViolations({synopsis: value}), ['$.synopsis'], value);
  }
});

test('the validator accepts the v2 DTO field names and ordinary text', () => {
  const dto = {
    downloadCount: 3, sizeBytes: 10, seeds: 1, peers: 2, posterPath: 'https://img.example.org/a.jpg',
    overview: 'A torrential storm, a file.torrents archive and urn:isbn:123', nested: [[null, 1, true, {name: 'ok'}]],
  };
  assert.deepEqual(metadataViolations(dto), []);
  assert.doesNotThrow(() => assertMetadataOnly(dto));
});

test('a violation fails with the v1 message and names every offending path', () => {
  assert.throws(() => assertMetadataOnly({releases: [{hash: 'x', name: 'magnet:?x'}]}),
    {message: 'The catalog returned an invalid metadata response: $.releases[0].hash, $.releases[0].name'});
});

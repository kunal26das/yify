import assert from 'node:assert/strict';
import {test} from 'node:test';
import {isImageRef, isSafeImageUrl, isTmdbImagePath, isTmdbRasterPath, isTmdbVectorPath, MAX_IMAGE_URL_LENGTH} from './artwork';

const HOST = 'https://images.filmhost.net';
const COVER = `${HOST}/assets/images/movies/the_matrix_1999/medium-cover.jpg`;

test('TMDB paths are raster or vector files with a short token name', () => {
  assert.equal(isTmdbRasterPath('/dXNAPwY7VrqMAo51EKhhCJfaGb5.jpg'), true);
  assert.equal(isTmdbRasterPath('/abcdef.png'), true);
  assert.equal(isTmdbVectorPath('/wwemzKWzjKYJFfCeiB57q3r4Bcm.svg'), true);
  assert.equal(isTmdbImagePath('/wwemzKWzjKYJFfCeiB57q3r4Bcm.svg'), true);
  for (const path of ['/short.jpg', '/../etc/passwd', 'dXNAPwY7VrqMAo51EKhhCJfaGb5.jpg', '/dXNAPwY7VrqMAo51.gif', COVER]) {
    assert.equal(isTmdbImagePath(path), false, path);
  }
});

test('absolute https image URLs on a public host pass unchanged', () => {
  for (const url of [
    COVER,
    `${HOST}/a.webp`,
    `${HOST}/covers/The%20Matrix/large-cover.JPEG`,
    'https://img.catalog-cdn.co.uk/x/y_z/poster~1.avif',
  ]) {
    assert.equal(isSafeImageUrl(url), true, url);
    assert.equal(isImageRef(url), true, url);
  }
  const longest = `${HOST}/${'a'.repeat(MAX_IMAGE_URL_LENGTH - HOST.length - 5)}.jpg`;
  assert.equal(longest.length, MAX_IMAGE_URL_LENGTH);
  assert.equal(isSafeImageUrl(longest), true);
  assert.equal(isSafeImageUrl(`${HOST}/${'a'.repeat(MAX_IMAGE_URL_LENGTH - HOST.length - 4)}.jpg`), false);
});

test('other schemes, credentials, ports, queries and fragments are refused', () => {
  for (const url of [
    'http://images.filmhost.net/assets/medium-cover.jpg',
    'javascript:alert(1)//x.jpg',
    'JavaScript:alert(document.domain)',
    'data:image/png;base64,iVBORw0KGgo=',
    '//images.filmhost.net/x.jpg',
    'https://user:secret@images.filmhost.net/x.jpg',
    'https://user@images.filmhost.net/x.jpg',
    'https://images.filmhost.net:8443/x.jpg',
    `${COVER}?w=300`,
    `${COVER}#top`,
    `${HOST}/x.jpg?`,
  ]) {
    assert.equal(isSafeImageUrl(url), false, url);
    assert.equal(isImageRef(url), false, url);
  }
});

test('hosts must be public names and paths must name an image file in canonical form', () => {
  for (const url of [
    'https://192.168.1.10/x.jpg',
    'https://[::1]/x.jpg',
    'https://localhost/x.jpg',
    'https://cdn.localhost/x.jpg',
    'https://images.local/x.jpg',
    'https://media.internal/x.jpg',
    'https://img.example/x.jpg',
    'https://evil.example/x.jpg',
    'https://cdn.test/x.jpg',
    'https://Images.filmhost.net/x.jpg',
    `${HOST}`,
    `${HOST}/`,
    `${HOST}/poster.svg`,
    `${HOST}/poster.html`,
    `${HOST}/poster.jpg/`,
    `${HOST}//poster.jpg`,
    `${HOST}/a/../poster.jpg`,
    `${HOST}/a/%2e%2E/poster.jpg`,
    `${HOST}/a b.jpg`,
    `${HOST}/a\\b.jpg`,
    `${HOST}/a%zz.jpg`,
    `${HOST}/café.jpg`,
  ]) {
    assert.equal(isSafeImageUrl(url), false, url);
  }
});

test('the release-link filter from v1 still applies after entity and percent decoding', () => {
  for (const url of [
    `${HOST}/magnet:/x.jpg`,
    `${HOST}/mag%6eet%3a/x.jpg`,
    `${HOST}/magnet&colon;x.jpg`,
    `${HOST}/urn:btih/x.jpg`,
    `${HOST}/btmh/x.jpg`,
    `${HOST}/downloads/x.jpg`,
    `${HOST}/files/download.jpg`,
    `${HOST}/${'a1b2c3d4'.repeat(5)}.jpg`,
    `${HOST}/${'abcdefgh'.repeat(4)}.jpg`,
    `${HOST}/a%2525252e.jpg`,
    `${HOST}/m%00agnet:/x.jpg`,
  ]) {
    assert.equal(isSafeImageUrl(url), false, url);
  }
});

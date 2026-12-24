import assert from 'node:assert/strict';
import {test} from 'node:test';

test('the desktop app sends API and image proxy requests to the origin its preload hands over', async () => {
  (globalThis as {yifyDesktop?: unknown}).yifyDesktop = {isDesktop: true, apiOrigin: 'https://yify.expo.app'};
  const base = await import('./baseUrl.web.ts');
  const images = await import('../ui/media/imageOrigin.web.ts');
  assert.equal(base.API_ORIGIN, 'https://yify.expo.app');
  assert.equal(base.apiUrl('/home?region=IN'), 'https://yify.expo.app/api/v2/home?region=IN');
  assert.equal(base.CLIENT_HEADER, 'web/2.0.1');
  assert.equal(images.IMAGE_PROXY_ORIGIN, 'https://yify.expo.app');
});

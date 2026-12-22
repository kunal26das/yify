import assert from 'node:assert/strict';
import {test} from 'node:test';
import {desktopApiOrigin} from './desktop';

test('browsers without the desktop bridge keep same-origin API calls', () => {
  assert.equal(desktopApiOrigin(undefined), '');
  assert.equal(desktopApiOrigin(null), '');
  assert.equal(desktopApiOrigin({isDesktop: true}), '');
  assert.equal(desktopApiOrigin('https://yify.expo.app'), '');
});

test('the desktop bridge supplies an https origin or a loopback test server', () => {
  assert.equal(desktopApiOrigin({apiOrigin: 'https://yify.expo.app'}), 'https://yify.expo.app');
  assert.equal(desktopApiOrigin({apiOrigin: 'https://yify--v2.expo.app/api/v2/'}), 'https://yify--v2.expo.app');
  assert.equal(desktopApiOrigin({apiOrigin: 'http://127.0.0.1:18790'}), 'http://127.0.0.1:18790');
  assert.equal(desktopApiOrigin({apiOrigin: 'http://localhost:8081'}), 'http://localhost:8081');
});

test('unsafe or malformed desktop origins fall back to same-origin calls', () => {
  for (const apiOrigin of ['http://yify.expo.app', 'http://10.0.0.2:8081', 'javascript:alert(1)', 'file:///etc', 'https://u:p@yify.expo.app', 'nope', '', 42]) {
    assert.equal(desktopApiOrigin({apiOrigin}), '', String(apiOrigin));
  }
});

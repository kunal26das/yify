import assert from 'node:assert/strict';
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {desktopShell, exportDesktop} from '../../scripts/export-desktop.mts';

const CLIENT_ID = '000000000000-fakedesktopclientfortests.apps.googleusercontent.com';
const CLIENT_SECRET = 'fake-desktop-client-secret-for-tests';

const HEAD = '<!DOCTYPE html><html lang="en"><head><meta charSet="utf-8"/><title>Yify</title>'
  + '<style id="web-theme">:root{--c-surface:#0B0D13}html,body{background-color:var(--c-surface)}</style>'
  + '<script>(function(c){try{var d=document.documentElement;d.dataset.theme="dark"}catch(e){}})()</script>'
  + '<link rel="preload" as="font" type="font/woff2" href="/fonts/Archivo-800.latin.woff2" crossorigin="anonymous"/>'
  + '<link rel="preload" as="image" href="https://image.example/poster.jpg" fetchPriority="high"/>'
  + '<link rel="preload" href="/_expo/static/js/web/entry-abc.js" as="script"/></head>';
const SCRIPTS = '<script defer="" src="/_expo/static/js/web/entry-abc.js"></script><script defer="" src="/_expo/static/js/web/index-def.js"></script>';
const FLAG = '<script id="_R_">globalThis.__EXPO_ROUTER_HYDRATE__=true;</script>';

function render({root = '<div class="css-1"><h1>Just Added</h1><img src="https://image.example/poster.jpg"/></div>', flag = FLAG, extra = ''}: {root?: string; flag?: string; extra?: string} = {}): string {
  return `${HEAD}<body><div id="root">${root}</div>${SCRIPTS}${extra}${flag}</body></html>`;
}

test('the desktop shell keeps the document head and bundles but drops the server markup and the hydration flag', () => {
  const shell = desktopShell(render());
  assert.equal(shell, `${HEAD.replace('<link rel="preload" as="image" href="https://image.example/poster.jpg" fetchPriority="high"/>', '')}<body><div id="root"></div>${SCRIPTS}</body></html>`);
  assert.ok(shell.includes('--c-surface:#0B0D13'));
  assert.ok(shell.includes('d.dataset.theme'));
  assert.ok(!shell.includes('__EXPO_ROUTER_HYDRATE__'));
  assert.ok(!shell.includes('Just Added'));
  assert.ok(!shell.includes('image.example'));
});

test('renders the shell cannot trust are refused', () => {
  assert.throws(() => desktopShell(render({extra: '<script>globalThis.__EXPO_ROUTER_LOADER_DATA__={}</script>'})), /loader data/);
  assert.throws(() => desktopShell(render({flag: ''})), /exactly one hydration flag/);
  assert.throws(() => desktopShell(render({flag: FLAG + FLAG})), /exactly one hydration flag/);
  assert.throws(() => desktopShell(render().replace('<div id="root">', '<div id="root"><div id="root">')), /exactly one root element/);
  assert.throws(() => desktopShell(render({root: '<p>open'}).replace('</div><script defer', '<script defer')), /close right before/);
  assert.throws(() => desktopShell(`${HEAD}<body><div id="root"></div>${FLAG}</body></html>`), /deferred bundle scripts/);
  assert.throws(() => desktopShell(`${HEAD}<body>${FLAG}<div id="root"></div></body></html>`), /bundle scripts after the root/);
});

test('the desktop export never writes outside the repository or into the web export', async () => {
  await assert.rejects(exportDesktop('dist', 'dist/client/desktop'), /must not overlap/);
  await assert.rejects(exportDesktop('dist', 'dist'), /must not overlap/);
  await assert.rejects(exportDesktop('dist/client', 'dist'), /must not overlap/);
  await assert.rejects(exportDesktop('dist', '../elsewhere'), /Refusing to write/);
  await assert.rejects(exportDesktop('dist', '.'), /Refusing to write/);
});

test('the desktop build writes the Google client from the environment before reading the web export', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'yify-export-google-'));
  const file = join(directory, 'google-sign-in.json');
  try {
    const env = {YIFY_DESKTOP_GOOGLE_CLIENT_ID: CLIENT_ID, YIFY_DESKTOP_GOOGLE_CLIENT_SECRET: CLIENT_SECRET};
    await assert.rejects(exportDesktop('dist-missing-for-test', 'dist-desktop-missing-for-test', {env, configDirectory: directory}), /is missing/);
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), {clientId: CLIENT_ID, clientSecret: CLIENT_SECRET});

    await assert.rejects(exportDesktop('dist-missing-for-test', 'dist-desktop-missing-for-test', {env: {}, configDirectory: directory}), /is missing/);
    assert.equal(existsSync(file), false, 'a build without the variables removes the stale client');
  } finally {
    rmSync(directory, {recursive: true, force: true});
  }
});

test('a half-set Google client fails the desktop build, removes any stale client and names only the variables', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'yify-export-google-'));
  const file = join(directory, 'google-sign-in.json');
  try {
    writeFileSync(file, JSON.stringify({clientId: CLIENT_ID, clientSecret: CLIENT_SECRET}));
    await assert.rejects(exportDesktop('dist-missing-for-test', 'dist-desktop-missing-for-test', {env: {YIFY_DESKTOP_GOOGLE_CLIENT_ID: CLIENT_ID}, configDirectory: directory}), (error: Error) => {
      assert.match(error.message, /YIFY_DESKTOP_GOOGLE_CLIENT_ID/);
      assert.match(error.message, /YIFY_DESKTOP_GOOGLE_CLIENT_SECRET/);
      assert.equal(error.message.includes(CLIENT_ID), false);
      return true;
    });
    assert.equal(existsSync(file), false);
  } finally {
    rmSync(directory, {recursive: true, force: true});
  }
});

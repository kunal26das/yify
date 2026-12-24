import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createRequire} from 'node:module';
import {test} from 'node:test';
import type {HardenedSession, SecurityModule, WindowOpenResponse} from './security.cts';

const require = createRequire(import.meta.url);
const security: SecurityModule = require('./security.cts');

const APP = 'http://127.0.0.1:41783';

type OpenHandler = (details: {url: string}) => WindowOpenResponse;
type RequestHandler = Parameters<HardenedSession['setPermissionRequestHandler']>[0];
type CheckHandler = Parameters<HardenedSession['setPermissionCheckHandler']>[0];

interface FakeNavigation {
    url: string;
    isMainFrame: boolean;
    prevented: boolean;
    preventDefault(): void;
}

class FakeContents extends EventEmitter {
    declare setWindowOpenHandler: (handler: OpenHandler) => void;
    declare openHandler: OpenHandler;
}

function fakeContents(): FakeContents {
    const contents = new FakeContents();
    contents.setWindowOpenHandler = (handler) => {
        contents.openHandler = handler;
    };
    return contents;
}

function navigation(url: string, extra: Partial<FakeNavigation> = {}): FakeNavigation {
    return {url, isMainFrame: true, prevented: false, preventDefault() {
        this.prevented = true;
    }, ...extra};
}

function harden() {
    const contents = fakeContents();
    const opened: string[] = [];
    security.hardenWebContents(contents, {
        appOrigin: () => APP,
        openExternal: (url) => {
            opened.push(url);
            return Promise.resolve();
        },
        childWindowOptions: () => ({show: true}),
    });
    return {contents, opened};
}

test('the API origin defaults to the canonical site and accepts only https or loopback http origins', () => {
    assert.equal(security.apiOriginFrom(undefined), 'https://yify.expo.app');
    assert.equal(security.apiOriginFrom(''), 'https://yify.expo.app');
    assert.equal(security.apiOriginFrom('https://yify--v2.expo.app/'), 'https://yify--v2.expo.app');
    assert.equal(security.apiOriginFrom('https://yify.expo.app/api/v2?x=1'), 'https://yify.expo.app');
    assert.equal(security.apiOriginFrom('http://127.0.0.1:18790'), 'http://127.0.0.1:18790');
    assert.equal(security.apiOriginFrom('http://localhost:8081'), 'http://localhost:8081');
    assert.equal(security.apiOriginFrom('http://[::1]:8081'), 'http://[::1]:8081');
    for (const value of ['http://yify.expo.app', 'http://192.168.1.4:8081', 'file:///etc/passwd', 'javascript:alert(1)', 'https://user:pw@yify.expo.app', 'not a url']) {
        assert.equal(security.apiOriginFrom(value), null, value);
    }
});

test('only the exact loopback app origin counts as the app', () => {
    assert.equal(security.isAppUrl(`${APP}/movie/42`, APP), true);
    assert.equal(security.isAppUrl(`${APP}/`, APP), true);
    for (const url of ['http://127.0.0.1:41784/', 'http://localhost:41783/', 'https://127.0.0.1:41783/', 'https://yify.expo.app/', 'file:///index.html', 'data:text/html,hi', '']) {
        assert.equal(security.isAppUrl(url, APP), false, url);
    }
    assert.equal(security.isAppUrl(`${APP}/`, ''), false);
});

test('external links open only for http, https and mailto URLs without credentials', () => {
    assert.equal(security.externalUrl('https://www.youtube.com/watch?v=abc'), 'https://www.youtube.com/watch?v=abc');
    assert.equal(security.externalUrl('mailto:hello@example.com'), 'mailto:hello@example.com');
    for (const url of ['file:///etc/passwd', 'javascript:alert(1)', 'smb://share/x', 'https://user:pw@example.com/', 'chrome://settings', '']) {
        assert.equal(security.externalUrl(url), null, url);
    }
});

test('in-app navigation stays, other web pages open in the browser and other schemes are blocked', () => {
    const {contents, opened} = harden();
    const inside = navigation(`${APP}/title/movie/tt0133093-the-matrix-1999`);
    contents.emit('will-navigate', inside);
    assert.equal(inside.prevented, false);

    const outside = navigation('https://www.themoviedb.org/movie/603');
    contents.emit('will-navigate', outside);
    assert.equal(outside.prevented, true);

    const file = navigation('file:///etc/passwd');
    contents.emit('will-navigate', file);
    assert.equal(file.prevented, true);
    assert.deepEqual(opened, ['https://www.themoviedb.org/movie/603']);
});

test('main-frame redirects away from the app are cancelled and subframe redirects are left alone', () => {
    const {contents} = harden();
    const away = navigation('https://evil.example/');
    contents.emit('will-redirect', away);
    assert.equal(away.prevented, true);
    const subframe = navigation('https://www.youtube-nocookie.com/embed/abc', {isMainFrame: false});
    contents.emit('will-redirect', subframe);
    assert.equal(subframe.prevented, false);
    const inside = navigation(`${APP}/search`);
    contents.emit('will-redirect', inside);
    assert.equal(inside.prevented, false);
});

test('new windows open in-app only for the app origin and everything else goes to the browser', () => {
    const {contents, opened} = harden();
    assert.deepEqual(contents.openHandler({url: `${APP}/library`}), {action: 'allow', overrideBrowserWindowOptions: {show: true}});
    assert.deepEqual(contents.openHandler({url: 'https://accounts.google.com/o/oauth2/auth'}), {action: 'deny'});
    assert.deepEqual(contents.openHandler({url: 'javascript:alert(1)'}), {action: 'deny'});
    assert.deepEqual(opened, ['https://accounts.google.com/o/oauth2/auth']);
});

test('webview tags are never attached', () => {
    const {contents} = harden();
    const event = navigation('');
    contents.emit('will-attach-webview', event);
    assert.equal(event.prevented, true);
});

test('the renderer runs isolated, sandboxed and without Node', () => {
    const preferences = security.secureWebPreferences({preload: '/app/desktop/preload.js', apiOrigin: 'https://yify.expo.app', appOrigin: APP});
    assert.equal(preferences.contextIsolation, true);
    assert.equal(preferences.sandbox, true);
    assert.equal(preferences.nodeIntegration, false);
    assert.equal(preferences.nodeIntegrationInSubFrames, false);
    assert.equal(preferences.nodeIntegrationInWorker, false);
    assert.equal(preferences.webSecurity, true);
    assert.equal(preferences.allowRunningInsecureContent, false);
    assert.equal(preferences.webviewTag, false);
    assert.deepEqual(preferences.additionalArguments, ['--yify-api-origin=https://yify.expo.app', `--yify-app-origin=${APP}`]);
    const signIn = security.secureWebPreferences({preload: '/app/desktop/preload.js', apiOrigin: 'https://yify.expo.app', appOrigin: APP, googleSignIn: true});
    assert.deepEqual(signIn.additionalArguments, ['--yify-api-origin=https://yify.expo.app', `--yify-app-origin=${APP}`, '--yify-google-sign-in=1']);
});

test('permissions: notifications and clipboard writes for the app, fullscreen for players, nothing else', () => {
    assert.equal(security.permissionAllowed('notifications', `${APP}/`, APP), true);
    assert.equal(security.permissionAllowed('clipboard-sanitized-write', APP, APP), true);
    assert.equal(security.permissionAllowed('fullscreen', 'https://www.youtube-nocookie.com/embed/abc', APP), true);
    assert.equal(security.permissionAllowed('notifications', 'https://www.youtube-nocookie.com/', APP), false);
    for (const permission of ['media', 'geolocation', 'openExternal', 'clipboard-read', 'midi', 'hid', 'serial', 'usb']) {
        assert.equal(security.permissionAllowed(permission, `${APP}/`, APP), false, permission);
    }
});

test('session handlers apply the permission policy to requests and checks', () => {
    const handlers: {request?: RequestHandler; check?: CheckHandler} = {};
    security.hardenSession({
        setPermissionRequestHandler: (handler) => {
            handlers.request = handler;
        },
        setPermissionCheckHandler: (handler) => {
            handlers.check = handler;
        },
    }, () => APP);
    const answers: boolean[] = [];
    handlers.request!({getURL: () => `${APP}/`}, 'notifications', (allowed) => answers.push(allowed), {requestingUrl: `${APP}/`});
    handlers.request!({getURL: () => `${APP}/`}, 'media', (allowed) => answers.push(allowed), {requestingUrl: `${APP}/`});
    handlers.request!({getURL: () => 'https://evil.example/'}, 'notifications', (allowed) => answers.push(allowed), {});
    assert.deepEqual(answers, [true, false, false]);
    assert.equal(handlers.check!(null, 'notifications', APP), true);
    assert.equal(handlers.check!(null, 'geolocation', APP), false);
});

test('settings messages are trusted only from a frame on the app origin', () => {
    assert.equal(security.isTrustedSender({senderFrame: {url: `${APP}/settings`}}, APP), true);
    assert.equal(security.isTrustedSender({senderFrame: {url: 'https://www.youtube-nocookie.com/embed/abc'}}, APP), false);
    assert.equal(security.isTrustedSender({senderFrame: null}, APP), false);
    assert.equal(security.isTrustedSender({}, APP), false);
});

test('sign-in requests are trusted only from the top frame of the app origin', () => {
    assert.equal(security.isTrustedTopFrame({senderFrame: {url: `${APP}/you`, parent: null}}, APP), true);
    assert.equal(security.isTrustedTopFrame({senderFrame: {url: `${APP}/you`, parent: {url: `${APP}/`}}}, APP), false);
    assert.equal(security.isTrustedTopFrame({senderFrame: {url: 'https://evil.example/', parent: null}}, APP), false);
    assert.equal(security.isTrustedTopFrame({senderFrame: {url: 'http://localhost:41783/you', parent: null}}, APP), false);
    assert.equal(security.isTrustedTopFrame({senderFrame: null}, APP), false);
    assert.equal(security.isTrustedTopFrame(undefined, APP), false);
});

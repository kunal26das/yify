const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {test} = require('node:test');
const vm = require('node:vm');

const security = require('./security');

const SOURCE = fs.readFileSync(path.join(__dirname, 'preload.js'), 'utf8');
const APP = 'http://127.0.0.1:41783';

function runPreload(origin, extraArguments = []) {
    const exposed = {};
    const sent = [];
    const invoked = [];
    const electron = {
        contextBridge: {exposeInMainWorld: (key, value) => {
            exposed[key] = value;
        }},
        ipcRenderer: {
            send: (...args) => sent.push(args),
            invoke: async (...args) => {
                invoked.push(args);
                return {status: 'cancelled'};
            },
        },
    };
    const context = vm.createContext({
        location: {origin},
        process: {platform: 'darwin', argv: ['electron', '--type=renderer', '--yify-api-origin=https://yify.expo.app', `--yify-app-origin=${APP}`, ...extraArguments]},
    });
    context.globalThis = context;
    const run = vm.runInContext(`(function (require) { ${SOURCE}\n})`, context);
    run((name) => {
        assert.equal(name, 'electron');
        return electron;
    });
    return {exposed, sent, invoked};
}

test('the preload repeats the main-process channel names, because a sandboxed preload cannot require them', () => {
    for (const name of ['API_ORIGIN_ARGUMENT', 'APP_ORIGIN_ARGUMENT', 'GOOGLE_SIGN_IN_ARGUMENT', 'SETTINGS_CHANNEL', 'GOOGLE_SIGN_IN_CHANNEL', 'GOOGLE_SIGN_IN_CANCEL_CHANNEL']) {
        assert.ok(SOURCE.includes(`const ${name} = '${security[name]}';`), name);
    }
});

test('the app page gets the v1 bridge plus the API origin', () => {
    const {exposed, sent} = runPreload(APP);
    assert.deepEqual(Object.keys(exposed), ['yifyDesktop']);
    const bridge = exposed.yifyDesktop;
    assert.equal(bridge.isDesktop, true);
    assert.equal(bridge.platform, 'darwin');
    assert.equal(bridge.apiOrigin, 'https://yify.expo.app');
    bridge.setNotificationSettings('{"enabled":true}');
    assert.deepEqual(sent, [['yify:notification-settings', '{"enabled":true}']]);
    assert.equal('signInWithGoogle' in bridge, false, 'sign-in stays hidden without a configured client');
    assert.equal('cancelGoogleSignIn' in bridge, false);
});

test('with a configured client the app page can start and cancel Google sign-in, and passes nothing to the main process', async () => {
    const {exposed, sent, invoked} = runPreload(APP, ['--yify-google-sign-in=1']);
    const bridge = exposed.yifyDesktop;
    assert.deepEqual(Object.keys(bridge), ['isDesktop', 'platform', 'apiOrigin', 'setNotificationSettings', 'signInWithGoogle', 'cancelGoogleSignIn']);
    assert.deepEqual(await bridge.signInWithGoogle('https://evil.example', {redirect: 'x'}), {status: 'cancelled'});
    assert.deepEqual(invoked, [['yify:google-sign-in']]);
    bridge.cancelGoogleSignIn('ignored');
    assert.deepEqual(sent, [['yify:google-sign-in-cancel']]);
    assert.equal('signInWithGoogle' in runPreload(APP, ['--yify-google-sign-in=0']).exposed.yifyDesktop, false);
    assert.deepEqual(runPreload('https://evil.example', ['--yify-google-sign-in=1']).exposed, {});
});

test('pages on any other origin get no bridge', () => {
    for (const origin of ['https://yify.expo.app', 'http://127.0.0.1:41784', 'null']) {
        assert.deepEqual(runPreload(origin).exposed, {}, origin);
    }
});

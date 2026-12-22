const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {test} = require('node:test');
const vm = require('node:vm');

const SOURCE = fs.readFileSync(path.join(__dirname, 'preload.js'), 'utf8');
const APP = 'http://127.0.0.1:41783';

function runPreload(origin) {
    const exposed = {};
    const sent = [];
    const electron = {
        contextBridge: {exposeInMainWorld: (key, value) => {
            exposed[key] = value;
        }},
        ipcRenderer: {send: (...args) => sent.push(args)},
    };
    const context = vm.createContext({
        location: {origin},
        process: {platform: 'darwin', argv: ['electron', '--type=renderer', '--yify-api-origin=https://yify.expo.app', `--yify-app-origin=${APP}`]},
    });
    context.globalThis = context;
    const run = vm.runInContext(`(function (require) { ${SOURCE}\n})`, context);
    run((name) => {
        assert.equal(name, 'electron');
        return electron;
    });
    return {exposed, sent};
}

test('the app page gets the v1 bridge plus the API origin', () => {
    const {exposed, sent} = runPreload(APP);
    assert.deepEqual(Object.keys(exposed), ['yifyDesktop']);
    const bridge = exposed.yifyDesktop;
    assert.equal(bridge.isDesktop, true);
    assert.equal(bridge.platform, 'darwin');
    assert.equal(bridge.apiOrigin, 'https://yify.expo.app');
    bridge.setNotificationSettings('{"enabled":true}');
    assert.deepEqual(sent, [['yify:notification-settings', '{"enabled":true}']]);
});

test('pages on any other origin get no bridge', () => {
    for (const origin of ['https://yify.expo.app', 'http://127.0.0.1:41784', 'null']) {
        assert.deepEqual(runPreload(origin).exposed, {}, origin);
    }
});

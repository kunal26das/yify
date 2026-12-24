const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {test} = require('node:test');
const vm = require('node:vm');

const SOURCE = fs.readFileSync(path.join(__dirname, 'screenshot.js'), 'utf8');

test('the screenshot tool installs crash handlers before it loads Electron or any app code', () => {
    const events = [];
    const handlers = {};
    const logged = [];
    const fakeProcess = {
        env: {},
        on: (name, handler) => {
            events.push(`on:${name}`);
            handlers[name] = handler;
        },
        exit: (code) => events.push(`exit:${code}`),
    };
    const stop = new Error('stop before Electron loads');
    const run = vm.runInNewContext(`(function (require, process, console) { ${SOURCE}\n})`, {});
    assert.throws(() => run((name) => {
        events.push(`require:${name}`);
        throw stop;
    }, fakeProcess, {error: (...args) => logged.push(args.join(' '))}), (error) => error === stop);
    assert.deepEqual(events, ['on:uncaughtException', 'on:unhandledRejection', 'require:electron']);

    handlers.uncaughtException(new Error('renderer crashed'));
    handlers.unhandledRejection('no window');
    assert.deepEqual(events.slice(3), ['exit:1', 'exit:1']);
    assert.match(logged[0], /^SCREENSHOT_UNCAUGHT Error: renderer crashed/);
    assert.equal(logged[1], 'SCREENSHOT_UNHANDLED_REJECTION no window');
});

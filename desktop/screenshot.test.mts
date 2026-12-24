import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';
import vm from 'node:vm';
import {transpileTs} from '../tests/helpers/loadTs.mts';

type Handler = (reason: unknown) => void;

interface FakeProcess {
    env: Record<string, string | undefined>;
    on(name: string, handler: Handler): void;
    exit(code: number): void;
}

type ScreenshotRun = (require: (name: string) => never, process: FakeProcess, console: {error(...args: unknown[]): void}) => void;

const FILE = path.join(import.meta.dirname, 'screenshot.cts');
const SOURCE = transpileTs(fs.readFileSync(FILE, 'utf8'), FILE);

test('the screenshot tool installs crash handlers before it loads Electron or any app code', () => {
    const events: string[] = [];
    const handlers: Record<string, Handler> = {};
    const logged: string[] = [];
    const fakeProcess: FakeProcess = {
        env: {},
        on: (name, handler) => {
            events.push(`on:${name}`);
            handlers[name] = handler;
        },
        exit: (code) => events.push(`exit:${code}`),
    };
    const stop = new Error('stop before Electron loads');
    const run: ScreenshotRun = vm.runInNewContext(`(function (require, process, console) { ${SOURCE}\n})`, {});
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

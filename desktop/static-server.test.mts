import assert from 'node:assert/strict';
import fs from 'node:fs';
import type {Server} from 'node:http';
import {createRequire} from 'node:module';
import net from 'node:net';
import type {AddressInfo} from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import type {TestContext} from 'node:test';
import type {StaticServerModule} from './static-server.cts';

const require = createRequire(import.meta.url);
const {DESKTOP_PORT, resolveRequestPath, startStaticServer}: StaticServerModule = require('./static-server.cts');

function fixtureRoot(t: TestContext): string {
    const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'yify-desktop-'));
    t.after(() => fs.rmSync(parent, {recursive: true, force: true}));
    const root = path.join(parent, 'dist');
    fs.mkdirSync(path.join(root, '_expo', 'static', 'js', 'web'), {recursive: true});
    fs.mkdirSync(path.join(root, 'guide'), {recursive: true});
    fs.mkdirSync(path.join(parent, 'dist-private'), {recursive: true});
    fs.writeFileSync(path.join(root, 'index.html'), '<div id="root"></div>');
    fs.writeFileSync(path.join(root, 'guide', 'index.html'), '<h1>Guide</h1>');
    fs.writeFileSync(path.join(root, 'about.html'), '<h1>About</h1>');
    fs.writeFileSync(path.join(root, '_expo', 'static', 'js', 'web', 'entry-abc.js'), 'console.log(1)');
    fs.writeFileSync(path.join(root, 'manifest.json'), '{}');
    fs.writeFileSync(path.join(parent, 'dist-private', 'secret.txt'), 'secret');
    fs.writeFileSync(path.join(parent, 'secret.txt'), 'secret');
    return root;
}

function closeServer(server: Server): Promise<void> {
    return new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
}

function rawGet(port: number, target: string): Promise<string> {
    return new Promise((resolve, reject) => {
        const socket = net.connect(port, '127.0.0.1', () => {
            socket.write(`GET ${target} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n`);
        });
        let data = '';
        socket.on('data', (chunk) => {
            data += chunk;
        });
        socket.on('end', () => resolve(data));
        socket.on('error', reject);
    });
}

test('the stable desktop port stays fixed because the origin keys saved data', () => {
    assert.equal(DESKTOP_PORT, 41783);
});

test('paths resolve to files, folder indexes, extensionless pages and the app shell', (t) => {
    const root = fixtureRoot(t);
    assert.deepEqual(resolveRequestPath(root, '/'), {status: 200, file: path.join(root, 'index.html')});
    assert.deepEqual(resolveRequestPath(root, '/guide/'), {status: 200, file: path.join(root, 'guide', 'index.html')});
    assert.deepEqual(resolveRequestPath(root, '/about'), {status: 200, file: path.join(root, 'about.html')});
    assert.deepEqual(resolveRequestPath(root, '/manifest.json'), {status: 200, file: path.join(root, 'manifest.json')});
    assert.deepEqual(resolveRequestPath(root, '/_expo/static/js/web/entry-abc.js'), {status: 200, file: path.join(root, '_expo', 'static', 'js', 'web', 'entry-abc.js')});
    assert.deepEqual(resolveRequestPath(root, '/movie/42'), {status: 200, file: path.join(root, 'index.html')});
    assert.deepEqual(resolveRequestPath(root, '/title/movie/tt0133093-the-matrix-1999'), {status: 200, file: path.join(root, 'index.html')});
    assert.deepEqual(resolveRequestPath(root, '/title/movie/tt0133093-the-matrix-2.5'), {status: 200, file: path.join(root, 'index.html')});
});

test('missing assets are 404 instead of the app shell', (t) => {
    const root = fixtureRoot(t);
    assert.deepEqual(resolveRequestPath(root, '/_expo/static/js/web/missing.js'), {status: 404});
    assert.deepEqual(resolveRequestPath(root, '/icons/missing.png'), {status: 404});
    assert.deepEqual(resolveRequestPath(root, '/api/v2/img/w342/abcdefghijk.jpg'), {status: 404});
});

test('paths outside the root, including sibling folders that share its prefix, are refused', (t) => {
    const root = fixtureRoot(t);
    assert.deepEqual(resolveRequestPath(root, '/../secret.txt'), {status: 403});
    assert.deepEqual(resolveRequestPath(root, '/../dist-private/secret.txt'), {status: 403});
    assert.deepEqual(resolveRequestPath(root, '/guide/../../dist-private/secret.txt'), {status: 403});
    assert.deepEqual(resolveRequestPath(root, '/index.html\0.png'), {status: 400});
});

test('the server answers loopback requests with the shell, assets and safe headers', async (t) => {
    const root = fixtureRoot(t);
    const {server, port} = await startStaticServer(root, 0);
    t.after(() => closeServer(server));
    assert.notEqual(port, 0);
    assert.equal((server.address() as AddressInfo).address, '127.0.0.1');
    const origin = `http://127.0.0.1:${port}`;

    const shell = await fetch(`${origin}/movie/42`);
    assert.equal(shell.status, 200);
    assert.equal(shell.headers.get('content-type'), 'text/html; charset=utf-8');
    assert.equal(shell.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(shell.headers.get('content-security-policy'), "frame-ancestors 'none'; base-uri 'self'; object-src 'none'");
    assert.equal(await shell.text(), '<div id="root"></div>');

    const script = await fetch(`${origin}/_expo/static/js/web/entry-abc.js`);
    assert.equal(script.headers.get('content-type'), 'text/javascript; charset=utf-8');
    assert.equal(await script.text(), 'console.log(1)');

    const head = await fetch(`${origin}/manifest.json`, {method: 'HEAD'});
    assert.equal(head.status, 200);
    assert.equal(await head.text(), '');

    assert.equal((await fetch(`${origin}/missing.js`)).status, 404);
    assert.equal((await fetch(`${origin}/`, {method: 'POST'})).status, 405);
    assert.equal((await fetch(`${origin}/%E0%A4%A`)).status, 400);
    assert.match(await rawGet(port, '/../secret.txt'), /^HTTP\/1\.1 404/);
    assert.match(await rawGet(port, '/..%2fsecret.txt'), /^HTTP\/1\.1 403/);
    assert.match(await rawGet(port, '/..%2fdist-private%2fsecret.txt'), /^HTTP\/1\.1 403/);
    assert.match(await rawGet(port, '/guide%2f..%2f..%2fdist-private%2fsecret.txt'), /^HTTP\/1\.1 403/);
});

test('an occupied port fails with EADDRINUSE and the port is reusable after a restart', async (t) => {
    const root = fixtureRoot(t);
    const first = await startStaticServer(root, 0);
    t.after(() => first.server.listening && closeServer(first.server));
    await assert.rejects(startStaticServer(root, first.port), {code: 'EADDRINUSE'});
    await closeServer(first.server);
    const restarted = await startStaticServer(root, first.port);
    t.after(() => closeServer(restarted.server));
    assert.equal(restarted.port, first.port);
    assert.equal(await (await fetch(`http://127.0.0.1:${restarted.port}/`)).text(), '<div id="root"></div>');
});

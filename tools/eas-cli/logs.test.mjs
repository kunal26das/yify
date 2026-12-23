import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, rmSync, statSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';

const require = createRequire(import.meta.url);
const easRequire = createRequire(require.resolve('eas-cli/package.json'));

test('EAS logging loads bunyan, whose log rotation removes paths through rimraf without glob expansion', async (t) => {
    assert.equal(typeof easRequire('@expo/logger').createLogger, 'function');
    const mvRequire = createRequire(createRequire(easRequire.resolve('bunyan')).resolve('mv'));
    const rimraf = mvRequire('rimraf');
    const root = mkdtempSync(join(tmpdir(), 'eas-rimraf-'));
    t.after(() => rmSync(root, {recursive: true, force: true}));
    const literal = join(root, 'build*[1]');
    const lookalike = join(root, 'build1');
    mkdirSync(join(literal, 'logs'), {recursive: true});
    mkdirSync(lookalike);
    await new Promise((resolve, reject) => rimraf(literal, {disableGlob: true}, (error) => error ? reject(error) : resolve()));
    assert.throws(() => statSync(literal), {code: 'ENOENT'});
    assert.ok(statSync(lookalike).isDirectory());
});

test('EAS realtime log sockets round-trip text and binary frames through its installed ws dependency', async (t) => {
    const WebSocket = easRequire('ws');
    const server = new WebSocket.WebSocketServer({host: '127.0.0.1', port: 0, perMessageDeflate: true});
    t.after(() => server.close());
    await new Promise(resolve => server.once('listening', resolve));
    server.on('connection', (socket) => socket.on('message', (data, isBinary) => socket.send(data, {binary: isBinary})));
    const client = new WebSocket(`ws://127.0.0.1:${server.address().port}/`);
    const payload = Buffer.alloc(300 * 1024, 7);
    const replies = [];
    await new Promise((resolve, reject) => {
        client.on('open', () => { client.send(JSON.stringify({type: 'subscribe'})); client.send(payload); });
        client.on('message', (data, isBinary) => { replies.push({data, isBinary}); if (replies.length === 2) resolve(); });
        client.on('error', reject);
    });
    assert.deepEqual(JSON.parse(replies[0].data.toString()), {type: 'subscribe'});
    assert.equal(replies[0].isBinary, false);
    assert.ok(replies[1].isBinary && replies[1].data.equals(payload));
    const closed = new Promise(resolve => client.once('close', (code) => resolve(code)));
    client.close(1000);
    assert.equal(await closed, 1000);
});

test('EAS analytics stamps log records with uuid v1 and queued events with uuid v4 through its installed uuid', () => {
    const rudderRequire = createRequire(easRequire.resolve('@expo/rudder-sdk-node'));
    const records = [];
    const logger = rudderRequire('@expo/bunyan').createLogger({name: 'fixture', streams: [{type: 'raw', level: 'info', stream: {write: (record) => records.push(record)}}]});
    logger.info('fixture');
    assert.equal(records.length, 1);
    assert.match(records[0].id, /^[0-9a-f]{8}-[0-9a-f]{4}-1[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    const Analytics = rudderRequire('@expo/rudder-sdk-node').default;
    const analytics = new Analytics('fixture-key', 'https://127.0.0.1');
    analytics.flush = async () => {};
    analytics.track({event: 'fixture', anonymousId: 'fixture'});
    assert.match(analytics.queue[0].message.messageId, /^node-[0-9a-f]{32}-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test('EAS realtime logs use the Centrifuge JSON client, which never loads the overridden protobufjs', () => {
    const consumer = easRequire.resolve('eas-cli/build/utils/centrifuge');
    const centrifuge = createRequire(consumer);
    const protobufjs = /[\\/]node_modules[\\/]protobufjs[\\/]/;
    assert.equal(typeof easRequire(consumer).createRealtimeLogsClient, 'function');
    assert.ok(require.cache[centrifuge.resolve('centrifuge')]);
    assert.equal(require.cache[centrifuge.resolve('centrifuge/build/protobuf')], undefined);
    assert.deepEqual(Object.keys(require.cache).filter((file) => protobufjs.test(file)), []);
});

const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {test} = require('node:test');
const {
    CLIENT_ID_ENV, CLIENT_SECRET_ENV, GOOGLE_CONFIG_FILE, googleClient, googleClientFromEnv, readGoogleClient, writeGoogleClient,
} = require('./google-config');

const ROOT = path.join(__dirname, '..');
const CLIENT_ID = '000000000000-fakedesktopclientfortests.apps.googleusercontent.com';
const CLIENT_SECRET = 'fake-desktop-client-secret-for-tests';

function tempDirectory() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'yify-google-config-'));
}

function spyLog() {
    const lines = [];
    return {lines, log: {warn: (...args) => lines.push(args.join(' '))}};
}

test('the generated client file is git-ignored and ships inside the packaged desktop app', () => {
    assert.equal(GOOGLE_CONFIG_FILE, 'google-sign-in.json');
    const ignored = spawnSync('git', ['check-ignore', '--no-index', '-q', `desktop/${GOOGLE_CONFIG_FILE}`], {cwd: ROOT});
    assert.equal(ignored.status, 0, 'desktop/google-sign-in.json must be git-ignored');
    const tracked = spawnSync('git', ['ls-files', '--', `desktop/${GOOGLE_CONFIG_FILE}`], {cwd: ROOT, encoding: 'utf8'});
    assert.equal(tracked.stdout.trim(), '');
    const config = require('../electron-builder.cjs');
    assert.ok(config.files.includes('desktop/**/*'));
    assert.equal(config.files.some((entry) => entry.startsWith('!') && entry.includes('google-sign-in')), false);
});

test('only a Desktop app client with both values is accepted', () => {
    assert.deepEqual(googleClient({clientId: CLIENT_ID, clientSecret: CLIENT_SECRET}), {clientId: CLIENT_ID, clientSecret: CLIENT_SECRET});
    assert.deepEqual(googleClient({clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, extra: true}), {clientId: CLIENT_ID, clientSecret: CLIENT_SECRET});
    for (const value of [
        null, undefined, [], 'text',
        {clientId: CLIENT_ID},
        {clientSecret: CLIENT_SECRET},
        {clientId: 'yify.apps.googleusercontent.com', clientSecret: CLIENT_SECRET},
        {clientId: `${CLIENT_ID}.evil.example`, clientSecret: CLIENT_SECRET},
        {clientId: CLIENT_ID.toUpperCase(), clientSecret: CLIENT_SECRET},
        {clientId: CLIENT_ID, clientSecret: 'short'},
        {clientId: CLIENT_ID, clientSecret: 'has spaces in it'},
        {clientId: CLIENT_ID, clientSecret: 'x'.repeat(129)},
        {clientId: 42, clientSecret: CLIENT_SECRET},
    ]) {
        assert.equal(googleClient(value), null, JSON.stringify(value));
    }
});

test('the build reads the client from the environment, needs both variables and never echoes a value', () => {
    assert.equal(googleClientFromEnv({}), null);
    assert.equal(googleClientFromEnv({[CLIENT_ID_ENV]: '', [CLIENT_SECRET_ENV]: '  '}), null);
    assert.deepEqual(googleClientFromEnv({[CLIENT_ID_ENV]: ` ${CLIENT_ID}\n`, [CLIENT_SECRET_ENV]: CLIENT_SECRET}), {clientId: CLIENT_ID, clientSecret: CLIENT_SECRET});
    for (const env of [
        {[CLIENT_ID_ENV]: CLIENT_ID},
        {[CLIENT_SECRET_ENV]: CLIENT_SECRET},
        {[CLIENT_ID_ENV]: 'not-a-client-id', [CLIENT_SECRET_ENV]: CLIENT_SECRET},
        {[CLIENT_ID_ENV]: CLIENT_ID, [CLIENT_SECRET_ENV]: 'bad secret value'},
    ]) {
        assert.throws(() => googleClientFromEnv(env), (error) => {
            assert.match(error.message, new RegExp(CLIENT_ID_ENV));
            assert.match(error.message, new RegExp(CLIENT_SECRET_ENV));
            for (const value of Object.values(env)) assert.equal(error.message.includes(value), false);
            return true;
        });
    }
});

test('writing the client creates an owner-only file, and an unset or broken environment removes a stale one', () => {
    const directory = tempDirectory();
    const file = path.join(directory, GOOGLE_CONFIG_FILE);
    try {
        assert.equal(writeGoogleClient(directory, {[CLIENT_ID_ENV]: CLIENT_ID, [CLIENT_SECRET_ENV]: CLIENT_SECRET}), true);
        assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), {clientId: CLIENT_ID, clientSecret: CLIENT_SECRET});
        if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
        assert.equal(writeGoogleClient(directory, {}), false);
        assert.equal(fs.existsSync(file), false);
        writeGoogleClient(directory, {[CLIENT_ID_ENV]: CLIENT_ID, [CLIENT_SECRET_ENV]: CLIENT_SECRET});
        assert.throws(() => writeGoogleClient(directory, {[CLIENT_ID_ENV]: CLIENT_ID}), /Set both/);
        assert.equal(fs.existsSync(file), false);
    } finally {
        fs.rmSync(directory, {recursive: true, force: true});
    }
});

test('the main process reads the generated client and treats anything else as not configured', () => {
    const directory = tempDirectory();
    const file = path.join(directory, GOOGLE_CONFIG_FILE);
    try {
        const missing = spyLog();
        assert.equal(readGoogleClient(directory, {log: missing.log}), null);
        assert.deepEqual(missing.lines, []);

        fs.writeFileSync(file, JSON.stringify({clientId: CLIENT_ID, clientSecret: CLIENT_SECRET}));
        assert.deepEqual(readGoogleClient(directory, {log: missing.log}), {clientId: CLIENT_ID, clientSecret: CLIENT_SECRET});

        for (const text of ['{', '[]', JSON.stringify({clientId: CLIENT_ID}), JSON.stringify({clientId: CLIENT_ID, clientSecret: 'bad secret value'}), ' '.repeat(5000)]) {
            fs.writeFileSync(file, text);
            const broken = spyLog();
            assert.equal(readGoogleClient(directory, {log: broken.log}), null);
            assert.deepEqual(broken.lines, ['[desktop] google-sign-in.json holds no valid Google OAuth client, so sign-in stays hidden']);
        }

        const unreadable = spyLog();
        const denied = () => {
            throw Object.assign(new Error(`EACCES ${CLIENT_SECRET}`), {code: 'EACCES'});
        };
        assert.equal(readGoogleClient(directory, {log: unreadable.log, readFile: denied}), null);
        assert.deepEqual(unreadable.lines, ['[desktop] could not read google-sign-in.json, so sign-in stays hidden']);
    } finally {
        fs.rmSync(directory, {recursive: true, force: true});
    }
});

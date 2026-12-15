import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {generateKeyPairSync, verify} from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {LIMITS, parseArgs, run, SCOPE, UsageError} from '../../scripts/play-release.mjs';

const repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PACKAGE = 'io.github.kunal26das.yify';
const APP = `/androidpublisher/v3/applications/${PACKAGE}`;
const EDIT = `${APP}/edits/edit-1`;
const UPLOAD = `/upload${EDIT}`;
const ACCESS_TOKEN = 'fixture-access-token';
const NOW = 1_765_000_000_000;
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const JPEG = Buffer.from('ffd8ffe000104a464946', 'hex');
const {publicKey, privateKey} = generateKeyPairSync('rsa', {modulusLength: 2048});
const PRIVATE_PEM = privateKey.export({type: 'pkcs8', format: 'pem'});
const LISTING = {title: 'Yify', shortDescription: 'Movies and TV to watch next.', fullDescription: 'Find something to watch.'};
const NOTES = 'Yify 2.0 is a new app.';
const CURRENT_LISTINGS = {
    kind: 'androidpublisher#listingsListResponse',
    listings: [{language: 'en-US', title: 'Old', shortDescription: 'Old', fullDescription: 'Old', video: 'https://www.youtube.com/watch?v=fixture'}],
};
const STAGED = {versionCodes: ['116'], status: 'inProgress', userFraction: 0.2, releaseNotes: [{language: 'en-US', text: NOTES}]};
const PREVIOUS = {versionCodes: ['107'], status: 'completed'};

function write(root, file, contents) {
    fs.mkdirSync(path.dirname(path.join(root, file)), {recursive: true});
    fs.writeFileSync(path.join(root, file), contents);
}

function project(t, {listings = {'en-US': LISTING}, notes = {'en-US': NOTES}} = {}) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'play-release-'));
    t.after(() => fs.rmSync(root, {recursive: true, force: true}));
    write(root, 'app.json', JSON.stringify({expo: {android: {package: PACKAGE}}}));
    write(root, 'store-listing/banned-words.json', JSON.stringify({'en-US': ['free']}));
    for (const [language, listing] of Object.entries(listings)) write(root, `store-listing/${language}.json`, JSON.stringify(listing));
    for (const [language, text] of Object.entries(notes)) write(root, `store-listing/release-notes/${language}.txt`, `${text}\n`);
    write(root, 'images/en-US/phoneScreenshots/1-home.png', PNG);
    write(root, 'images/en-US/phoneScreenshots/2-title.jpg', JPEG);
    write(root, 'images/en-US/featureGraphic.png', PNG);
    write(root, 'key/service-account.json', JSON.stringify({type: 'service_account', client_email: 'release@fixture.iam.gserviceaccount.com', private_key: PRIVATE_PEM}));
    return {root, images: path.join(root, 'images'), env: {PLAY_SERVICE_ACCOUNT_JSON: path.join(root, 'key/service-account.json')}};
}

async function play(t, {listings = CURRENT_LISTINGS, releases = [STAGED, PREVIOUS], fail = () => null} = {}) {
    const requests = [];
    const assertions = [];
    const server = http.createServer((request, response) => {
        const chunks = [];
        request.on('data', (chunk) => chunks.push(chunk));
        request.on('end', () => {
            const body = Buffer.concat(chunks);
            const route = `${request.method} ${request.url}`;
            const entry = {route, contentType: request.headers['content-type'], body};
            requests.push(entry);
            const send = (status, value) => {
                response.writeHead(status, value === undefined ? {} : {'Content-Type': 'application/json'});
                response.end(value === undefined ? undefined : JSON.stringify(value));
            };
            if (route === 'POST /token') {
                assertions.push(new URLSearchParams(body.toString()));
                send(200, {access_token: ACCESS_TOKEN, expires_in: 3599, token_type: 'Bearer'});
                return;
            }
            if (request.headers.authorization !== `Bearer ${ACCESS_TOKEN}`) {
                send(401, {error: {code: 401, message: 'Missing bearer token.'}});
                return;
            }
            const failure = fail(route, requests);
            if (failure) {
                send(failure.status, {error: {code: failure.status, message: failure.message}});
                return;
            }
            if (route === `POST ${APP}/edits`) send(200, {id: 'edit-1', expiryTimeSeconds: '1765003600'});
            else if (route === `GET ${EDIT}/listings`) send(200, listings);
            else if (route.startsWith(`PUT ${EDIT}/listings/`) || route === `PUT ${EDIT}/tracks/production`) send(200, JSON.parse(body.toString()));
            else if (route.startsWith(`DELETE ${EDIT}/listings/`)) send(200, {deleted: []});
            else if (route.startsWith(`POST ${UPLOAD}/listings/`)) send(200, {image: {id: `image-${requests.length}`}});
            else if (route === `GET ${EDIT}/tracks/production`) send(200, {track: 'production', releases});
            else if (route === `POST ${EDIT}:validate` || route === `POST ${EDIT}:commit`) send(200, {id: 'edit-1'});
            else if (route === `DELETE ${EDIT}`) send(204);
            else send(404, {error: {code: 404, message: `No fixture for ${route}`}});
        });
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise((resolve) => server.close(resolve)));
    const base = `http://127.0.0.1:${server.address().port}`;
    return {requests, assertions, endpoints: {token: `${base}/token`, api: base}, routes: () => requests.map((entry) => entry.route)};
}

async function release(t, argv, {fixture, server, privacy} = {}) {
    const output = [];
    const events = [];
    const result = await run(argv, {
        cwd: fixture.root,
        env: fixture.env,
        endpoints: server.endpoints,
        now: () => NOW,
        privacyCheck: privacy ?? (async () => events.push('privacy')),
        log: (line) => output.push(line),
        warn: (line) => output.push(line),
    }).catch((error) => ({error}));
    assert.equal(output.join('\n').includes(ACCESS_TOKEN), false);
    assert.equal(output.join('\n').includes('PRIVATE KEY'), false);
    return {result, output, events};
}

function json(entry) {
    return JSON.parse(entry.body.toString());
}

test('a release is one edit: listings, images, the production track, validate and commit', async (t) => {
    const fixture = project(t);
    const server = await play(t);
    const {result, events} = await release(t, ['--version-code', '116', '--user-fraction', '0.2', '--images', fixture.images], {fixture, server});
    assert.equal(result.error, undefined);
    assert.deepEqual(result, {mode: 'release', editId: 'edit-1', committed: true});
    assert.deepEqual(events, ['privacy']);
    assert.deepEqual(server.routes(), [
        'POST /token',
        `POST ${APP}/edits`,
        `GET ${EDIT}/listings`,
        `PUT ${EDIT}/listings/en-US`,
        `DELETE ${EDIT}/listings/en-US/phoneScreenshots`,
        `POST ${UPLOAD}/listings/en-US/phoneScreenshots?uploadType=media`,
        `POST ${UPLOAD}/listings/en-US/phoneScreenshots?uploadType=media`,
        `DELETE ${EDIT}/listings/en-US/featureGraphic`,
        `POST ${UPLOAD}/listings/en-US/featureGraphic?uploadType=media`,
        `PUT ${EDIT}/tracks/production`,
        `POST ${EDIT}:validate`,
        `POST ${EDIT}:commit`,
    ]);
    const [, , , listing, , png, jpeg, , feature, track] = server.requests;
    assert.deepEqual(json(listing), {language: 'en-US', ...LISTING, video: 'https://www.youtube.com/watch?v=fixture'});
    assert.deepEqual([png.contentType, png.body], ['image/png', PNG]);
    assert.deepEqual([jpeg.contentType, jpeg.body], ['image/jpeg', JPEG]);
    assert.deepEqual([feature.contentType, feature.body], ['image/png', PNG]);
    assert.deepEqual(json(track), {
        track: 'production',
        releases: [{versionCodes: ['116'], status: 'inProgress', userFraction: 0.2, releaseNotes: [{language: 'en-US', text: NOTES}]}],
    });
});

test('the token request is an RS256 service-account assertion for the androidpublisher scope', async (t) => {
    const fixture = project(t);
    const server = await play(t);
    await release(t, ['--list-languages'], {fixture, server});
    const [form] = server.assertions;
    assert.equal(form.get('grant_type'), 'urn:ietf:params:oauth:grant-type:jwt-bearer');
    const [header, claims, signature] = form.get('assertion').split('.');
    assert.deepEqual(JSON.parse(Buffer.from(header, 'base64url')), {alg: 'RS256', typ: 'JWT'});
    assert.deepEqual(JSON.parse(Buffer.from(claims, 'base64url')), {
        iss: 'release@fixture.iam.gserviceaccount.com',
        scope: SCOPE,
        aud: server.endpoints.token,
        iat: NOW / 1000,
        exp: NOW / 1000 + 3600,
    });
    assert.equal(verify('sha256', Buffer.from(`${header}.${claims}`), publicKey, Buffer.from(signature, 'base64url')), true);
});

test('a completed release, a dry run and a release without images', async (t) => {
    const fixture = project(t);
    const complete = await play(t);
    const full = await release(t, ['--version-code=116', '--user-fraction=1'], {fixture, server: complete});
    assert.equal(full.result.committed, true);
    assert.equal(complete.routes().some((route) => route.includes('/upload/') || route.startsWith('DELETE')), false);
    assert.deepEqual(json(complete.requests.find((entry) => entry.route.endsWith('/tracks/production'))).releases,
        [{versionCodes: ['116'], status: 'completed', releaseNotes: [{language: 'en-US', text: NOTES}]}]);
    const dry = await play(t);
    const rehearsal = await release(t, ['--version-code', '116', '--user-fraction', '0.2', '--images', fixture.images, '--dry-run'], {fixture, server: dry});
    assert.deepEqual(rehearsal.result, {mode: 'release', editId: 'edit-1', committed: false});
    assert.deepEqual(rehearsal.events, ['privacy']);
    assert.deepEqual(dry.routes().slice(-2), [`POST ${EDIT}:validate`, `DELETE ${EDIT}`]);
    assert.equal(dry.routes().some((route) => route.endsWith(':commit')), false);
});

test('any failure after the edit opens deletes the edit and commits nothing', async (t) => {
    const fixture = project(t);
    const failing = [
        `PUT ${EDIT}/listings/en-US`,
        `DELETE ${EDIT}/listings/en-US/phoneScreenshots`,
        `POST ${UPLOAD}/listings/en-US/phoneScreenshots?uploadType=media`,
        `PUT ${EDIT}/tracks/production`,
        `POST ${EDIT}:validate`,
        `POST ${EDIT}:commit`,
    ];
    for (const target of failing) {
        const server = await play(t, {fail: (route) => (route === target ? {status: 400, message: `Rejected ${target}`} : null)});
        const {result, output} = await release(t, ['--version-code', '116', '--user-fraction', '0.2', '--images', fixture.images], {fixture, server});
        assert.match(result.error.message, /HTTP 400: Rejected/, target);
        assert.equal(server.routes().at(-1), `DELETE ${EDIT}`, target);
        assert.equal(server.routes().filter((route) => route === `DELETE ${EDIT}`).length, 1, target);
        assert.ok(output.includes('Deleted edit edit-1; nothing was committed.'), target);
    }
    const unreachable = await play(t, {fail: (route) => (route === `DELETE ${EDIT}` || route === `POST ${EDIT}:validate` ? {status: 503, message: 'Unavailable'} : null)});
    const {result, output} = await release(t, ['--version-code', '116', '--user-fraction', '0.2'], {fixture, server: unreachable});
    assert.match(result.error.message, /validate failed: HTTP 503: Unavailable/);
    assert.ok(output.some((line) => line.startsWith('Could not delete edit edit-1')));
});

test('a language Play lists without a store-listing file stops the release before any change', async (t) => {
    const fixture = project(t);
    const server = await play(t, {listings: {listings: [...CURRENT_LISTINGS.listings, {language: 'de-DE', title: 'Yify'}]}});
    const {result} = await release(t, ['--version-code', '116', '--user-fraction', '0.2', '--images', fixture.images], {fixture, server});
    assert.match(result.error.message, /Play lists de-DE, but store-listing\/ has no file for it/);
    assert.deepEqual(server.routes(), ['POST /token', `POST ${APP}/edits`, `GET ${EDIT}/listings`, `DELETE ${EDIT}`]);
});

test('--list-languages reports the listing languages and deletes its edit without a privacy check', async (t) => {
    const fixture = project(t);
    const server = await play(t, {listings: {listings: [{language: 'fr-FR'}, {language: 'en-US'}]}});
    const {result, output, events} = await release(t, ['--list-languages'], {fixture, server});
    assert.deepEqual(result, {mode: 'languages', editId: 'edit-1', languages: ['en-US', 'fr-FR'], committed: false});
    assert.deepEqual(events, []);
    assert.deepEqual(output, ['Opened edit edit-1 for io.github.kunal26das.yify.', 'en-US', 'fr-FR', 'Deleted edit edit-1.']);
    assert.deepEqual(server.routes(), ['POST /token', `POST ${APP}/edits`, `GET ${EDIT}/listings`, `DELETE ${EDIT}`]);
});

test('--track-only moves, completes or halts only the staged production release', async (t) => {
    const fixture = project(t);
    const expand = await play(t);
    const half = await release(t, ['--track-only', '--user-fraction', '0.5'], {fixture, server: expand});
    assert.equal(half.result.committed, true);
    assert.deepEqual(half.events, ['privacy']);
    assert.deepEqual(expand.routes(), ['POST /token', `POST ${APP}/edits`, `GET ${EDIT}/tracks/production`, `PUT ${EDIT}/tracks/production`, `POST ${EDIT}:validate`, `POST ${EDIT}:commit`]);
    assert.deepEqual(json(expand.requests[3]), {track: 'production', releases: [{...STAGED, userFraction: 0.5}]});
    const complete = await play(t);
    await release(t, ['--track-only', '--user-fraction', '1', '--version-code', '116'], {fixture, server: complete});
    const {userFraction, ...rest} = STAGED;
    assert.equal(userFraction, 0.2);
    assert.deepEqual(json(complete.requests[3]).releases, [{...rest, status: 'completed'}]);
    const halt = await play(t);
    const halted = await release(t, ['--track-only', '--halt'], {fixture, server: halt});
    assert.equal(halted.result.committed, true);
    assert.deepEqual(halted.events, []);
    assert.deepEqual(json(halt.requests[3]).releases, [{...STAGED, status: 'halted'}]);
    const resume = await play(t, {releases: [{...STAGED, status: 'halted'}, PREVIOUS]});
    await release(t, ['--track-only', '--user-fraction', '0.3'], {fixture, server: resume});
    assert.deepEqual(json(resume.requests[3]).releases, [{...STAGED, status: 'inProgress', userFraction: 0.3}]);
});

test('--track-only refuses when there is no single staged release to change', async (t) => {
    const fixture = project(t);
    const cases = [
        [[PREVIOUS], ['--track-only', '--user-fraction', '0.5'], /Expected one inProgress or halted production release; Play reports 107 completed/],
        [[{...STAGED, status: 'halted'}, PREVIOUS], ['--track-only', '--halt'], /Expected one inProgress production release/],
        [[STAGED, PREVIOUS], ['--track-only', '--halt', '--version-code', '117'], /release of 117; Play reports 116 inProgress, 107 completed/],
    ];
    for (const [releases, argv, message] of cases) {
        const server = await play(t, {releases});
        const {result} = await release(t, argv, {fixture, server});
        assert.match(result.error.message, message);
        assert.deepEqual(server.routes(), ['POST /token', `POST ${APP}/edits`, `GET ${EDIT}/tracks/production`, `DELETE ${EDIT}`]);
    }
});

test('local inputs, the token and the privacy preflight are checked before any edit opens', async (t) => {
    const long = (limit) => 'x'.repeat(limit + 1);
    const invalid = [
        [{listings: {'en-US': {...LISTING, title: long(LIMITS.title)}}}, /title has 31 characters; Play allows 30/],
        [{listings: {'en-US': {...LISTING, shortDescription: long(LIMITS.shortDescription)}}}, /shortDescription has 81 characters/],
        [{listings: {'en-US': {...LISTING, fullDescription: long(LIMITS.fullDescription)}}}, /fullDescription has 4001 characters/],
        [{listings: {'en-US': {...LISTING, title: ''}}}, /needs a title/],
        [{listings: {'en-US': {...LISTING, promoText: 'x'}}}, /unknown fields: promoText/],
        [{notes: {'en-US': long(LIMITS.releaseNotes)}}, /release-notes\/en-US.txt has 501 characters/],
        [{notes: {'de-DE': NOTES}}, /release-notes\/de-DE.txt matches no store-listing/],
        [{listings: {}}, /store-listing\/ has no <language>.json listing file/],
    ];
    for (const [options, message] of invalid) {
        const fixture = project(t, options);
        const server = await play(t);
        const {result, events} = await release(t, ['--version-code', '116', '--user-fraction', '0.2'], {fixture, server});
        assert.match(result.error.message, message);
        assert.deepEqual([server.routes(), events], [[], []]);
    }
    const fixture = project(t);
    write(fixture.root, 'images/de-DE/icon.png', PNG);
    const images = await play(t);
    const wrongLanguage = await release(t, ['--version-code', '116', '--user-fraction', '0.2', '--images', fixture.images], {fixture, server: images});
    assert.match(wrongLanguage.result.error.message, /--images holds de-DE/);
    fs.rmSync(path.join(fixture.root, 'images/de-DE'), {recursive: true});
    write(fixture.root, 'images/en-US/phoneScreenshots/notes.txt', 'x');
    const wrongType = await release(t, ['--version-code', '116', '--user-fraction', '0.2', '--images', fixture.images], {fixture, server: images});
    assert.match(wrongType.result.error.message, /phoneScreenshots\/notes.txt must be a PNG or JPEG file/);
    assert.deepEqual(images.routes(), []);
    const blocked = await play(t);
    const privacy = await release(t, ['--version-code', '116', '--user-fraction', '0.2'], {fixture, server: blocked, privacy: async () => {
        throw new Error('Live privacy check failed.');
    }});
    assert.equal(privacy.result.error.message, 'Live privacy check failed.');
    assert.deepEqual(blocked.routes(), []);
    const refused = await play(t);
    const denied = await run(['--list-languages'], {
        cwd: fixture.root,
        env: fixture.env,
        endpoints: {...refused.endpoints, token: `${refused.endpoints.api}/denied`},
        log: () => undefined,
    }).catch((error) => error);
    assert.match(denied.message, /Google refused the service-account token: HTTP 401/);
    assert.deepEqual(refused.routes(), ['POST /denied']);
    const offline = await run(['--list-languages'], {
        cwd: fixture.root,
        env: fixture.env,
        fetch: async () => {
            throw new TypeError('fetch failed', {cause: Object.assign(new Error('connect'), {code: 'ETIMEDOUT'})});
        },
        log: () => undefined,
    }).catch((error) => error);
    assert.equal(offline.message, 'The service-account token request failed: fetch failed (ETIMEDOUT)');
    const missing = await run(['--list-languages'], {cwd: fixture.root, env: {}, log: () => undefined}).catch((error) => error);
    assert.ok(missing instanceof UsageError);
    assert.match(missing.message, /Set PLAY_SERVICE_ACCOUNT_JSON/);
});

test('arguments select exactly one mode', () => {
    assert.equal(parseArgs(['--version-code', '116', '--user-fraction', '.25']).userFraction, 0.25);
    assert.equal(parseArgs(['--track-only', '--halt']).mode, 'halt');
    assert.equal(parseArgs(['--track-only', '--user-fraction', '1', '--dry-run']).mode, 'rollout');
    assert.equal(parseArgs(['--list-languages']).mode, 'languages');
    assert.equal(parseArgs(['-h']).mode, 'help');
    const rejected = [
        [['--version-code', '116'], /needs --version-code <code> and --user-fraction/],
        [['--user-fraction', '0.2'], /needs --version-code <code> and --user-fraction/],
        [['--version-code', '0', '--user-fraction', '0.2'], /positive integer, not 0/],
        [['--version-code', '116', '--user-fraction', '0'], /above 0 and at most 1, not 0/],
        [['--version-code', '116', '--user-fraction', '1.5'], /not 1.5/],
        [['--version-code', '116', '--user-fraction', '20%'], /not 20%/],
        [['--version-code', '116', '--user-fraction'], /--user-fraction needs a value/],
        [['--halt'], /--halt needs --track-only/],
        [['--track-only'], /exactly one of --halt and --user-fraction/],
        [['--track-only', '--halt', '--user-fraction', '0.5'], /exactly one of --halt and --user-fraction/],
        [['--track-only', '--halt', '--images', 'shots'], /changes neither the listing nor the images/],
        [['--list-languages', '--dry-run'], /--list-languages takes no other option/],
        [['--dry-run=yes'], /--dry-run takes no value/],
        [['--track'], /Unknown argument: --track/],
    ];
    for (const [argv, message] of rejected) assert.throws(() => parseArgs(argv), (error) => error instanceof UsageError && message.test(error.message), argv.join(' '));
});

test('the command line prints usage and exits non-zero without a key file', () => {
    const env = {...process.env};
    delete env.PLAY_SERVICE_ACCOUNT_JSON;
    const help = spawnSync(process.execPath, ['scripts/play-release.mjs', '--help'], {cwd: repository, env, encoding: 'utf8'});
    assert.equal(help.status, 0);
    assert.match(help.stdout, /^Usage: PLAY_SERVICE_ACCOUNT_JSON=<key file> node scripts\/play-release.mjs <mode>/);
    const missing = spawnSync(process.execPath, ['scripts/play-release.mjs', '--list-languages'], {cwd: repository, env, encoding: 'utf8'});
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /^Set PLAY_SERVICE_ACCOUNT_JSON to the path of the Play service-account key file\.\n\nUsage:/);
    assert.equal(missing.stdout, '');
});

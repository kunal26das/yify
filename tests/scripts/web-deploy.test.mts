import assert from 'node:assert/strict';
import type {SpawnSyncOptions} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import type {TestContext} from 'node:test';
import {
  clientSourceMaps, deploymentTarget, entryScript, main, MATCHING_READS, PREVIEW_ORIGIN, PRODUCTION_ORIGIN,
  sentryTarget, sourceMapFailures, stripSourceMaps, uploadSourceMaps, waitForSite,
} from '../../scripts/web-deploy.mts';
import type {MainOptions} from '../../scripts/web-deploy.mts';

const DEBUG_ID = '5c1e7d2a-9b4f-4c3e-8a1d-2f6b0e9c7a41';
const OLD_ENTRY = 'entry-57f7936afad88fe123e32aa6fa6b2610.js';
const NEW_ENTRY = 'entry-0123456789abcdef0123456789abcdef.js';
const OLD_BUILD = 'a'.repeat(64);
const NEW_BUILD = '0123456789abcdef'.repeat(4);
const DEPLOYMENT = 'https://yify--abc123def4.expo.app';

interface ExportFixtureOptions {
  debugId?: string | null;
  bundleId?: string;
  bundle?: boolean;
  map?: boolean;
}

interface Route {
  status?: number;
  body?: string;
}

interface SpawnCall {
  command: string;
  args: readonly string[];
  options: SpawnSyncOptions;
}

function exportFixture(t: TestContext, {debugId = DEBUG_ID, bundleId = DEBUG_ID, bundle = true, map = true}: ExportFixtureOptions = {}): string {
  const directory = mkdtempSync(join(tmpdir(), 'web-deploy-'));
  t.after(() => rmSync(directory, {recursive: true, force: true}));
  const web = join(directory, 'client', '_expo', 'static', 'js', 'web');
  mkdirSync(web, {recursive: true});
  mkdirSync(join(directory, 'server', '_expo', 'functions'), {recursive: true});
  if (bundle) writeFileSync(join(web, NEW_ENTRY), `console.log(1);\n//# debugId=${bundleId}\n`);
  if (map) writeFileSync(join(web, `${NEW_ENTRY}.map`), JSON.stringify({version: 3, sources: [], mappings: '', ...(debugId ? {debugId} : {})}));
  writeFileSync(join(directory, 'client', 'index.html'), `<script src="/_expo/static/js/web/${NEW_ENTRY}" defer></script>`);
  writeFileSync(join(directory, 'client', 'styles.css.map'), '{}');
  writeFileSync(join(directory, 'server', '_expo', 'functions', 'route.js'), 'export {};');
  writeFileSync(join(directory, 'server', '_expo', 'functions', 'route.js.map'), '{}');
  return directory;
}

function html(entry: string): string {
  return `<!DOCTYPE html><html><head><script src="/_expo/static/js/web/${entry}" defer></script></head></html>`;
}

function buildFile(build: string): string {
  return `${JSON.stringify({build})}\n`;
}

function site(routes: (url: string, count: number) => Route | Error) {
  const requests: string[] = [];
  const fetchImpl = async (url: string) => {
    requests.push(url);
    const route = routes(url, requests.filter((value) => value === url).length);
    if (route instanceof Error) throw route;
    return new Response(route.body ?? '', {status: route.status ?? 200});
  };
  return {fetchImpl, requests};
}

test('the Sentry target comes from the app config, so the uploader never shells out to expo config', () => {
  assert.deepEqual(sentryTarget(), {SENTRY_URL: 'https://sentry.io/', SENTRY_ORG: 'kudos-labs', SENTRY_PROJECT: 'yify'});
  assert.throws(() => sentryTarget({expo: {plugins: ['expo-router']}}), /Sentry url, organization and project/);
});

test('client source maps must exist, pair with their bundle and carry the bundle\'s debug ID', (t) => {
  assert.equal(clientSourceMaps(exportFixture(t)).length, 1);
  for (const [options, message] of [
    [{map: false}, /has no \*\.js\.map/],
    [{debugId: null}, /matching bundle and a Sentry debug ID/],
    [{debugId: 'not-a-uuid'}, /matching bundle and a Sentry debug ID/],
    [{bundle: false}, /matching bundle and a Sentry debug ID/],
    [{bundleId: '00000000-0000-4000-8000-000000000000'}, /does not carry the debug ID/],
  ] satisfies [ExportFixtureOptions, RegExp][]) {
    assert.throws(() => clientSourceMaps(exportFixture(t, options)), message, JSON.stringify(options));
  }
  assert.throws(() => clientSourceMaps(join(tmpdir(), 'web-deploy-missing')), /client is missing/);
});

test('the upload needs a token, uploads only the client directory and fails when the uploader fails', (t) => {
  const directory = exportFixture(t);
  const calls: SpawnCall[] = [];
  const run = (command: string, args: readonly string[], options: SpawnSyncOptions) => {
    calls.push({command, args, options});
    return {status: 0};
  };
  assert.throws(() => uploadSourceMaps(directory, {env: {}, run}), /SENTRY_AUTH_TOKEN is required/);
  assert.equal(calls.length, 0);
  assert.equal(uploadSourceMaps(directory, {env: {SENTRY_AUTH_TOKEN: 'token', SENTRY_ORG: 'other-org'}, run}), 1);
  assert.equal(calls[0].command, process.execPath);
  assert.match(calls[0].args[0], /@sentry[/\\]react-native[/\\]scripts[/\\]expo-upload-sourcemaps\.js$/);
  assert.equal(calls[0].args[1], join(directory, 'client'));
  assert.equal(calls[0].options.env!.SENTRY_URL, 'https://sentry.io/');
  assert.equal(calls[0].options.env!.SENTRY_ORG, 'other-org');
  assert.equal(calls[0].options.env!.SENTRY_PROJECT, 'yify');
  assert.throws(() => uploadSourceMaps(directory, {env: {SENTRY_AUTH_TOKEN: 'token'}, run: () => ({status: 1})}), /exit code 1/);
  assert.throws(() => uploadSourceMaps(directory, {env: {SENTRY_AUTH_TOKEN: 'token'}, run: () => ({error: new Error('spawn failed')})}), /spawn failed/);
});

test('stripping removes every map in the client and server output and keeps everything else', (t) => {
  const directory = exportFixture(t);
  assert.equal(stripSourceMaps(directory), 3);
  assert.equal(stripSourceMaps(directory), 0);
  assert.ok(existsSync(join(directory, 'client', '_expo', 'static', 'js', 'web', NEW_ENTRY)));
  assert.ok(existsSync(join(directory, 'server', '_expo', 'functions', 'route.js')));
  assert.equal(existsSync(join(directory, 'server', '_expo', 'functions', 'route.js.map')), false);
  assert.throws(() => stripSourceMaps(join(tmpdir(), 'web-deploy-missing')), /client is missing/);
});

test('the deploy result must name a unique deployment assigned to the expected site', () => {
  const production = JSON.stringify({identifier: 'abc123def4', url: DEPLOYMENT, production: {id: 'p', url: PRODUCTION_ORIGIN}});
  const preview = JSON.stringify({identifier: 'abc123def4', url: DEPLOYMENT, aliases: [{id: 'a', url: PREVIEW_ORIGIN, name: 'v2'}]});
  assert.deepEqual(deploymentTarget(`warning first\n${production}\n`, PRODUCTION_ORIGIN), {identifier: 'abc123def4', deployment: DEPLOYMENT, origin: PRODUCTION_ORIGIN});
  assert.deepEqual(deploymentTarget(preview, `${PREVIEW_ORIGIN}/`), {identifier: 'abc123def4', deployment: DEPLOYMENT, origin: PREVIEW_ORIGIN});
  for (const [output, origin, message] of [
    [preview, PRODUCTION_ORIGIN, /not assigned to https:\/\/yify\.expo\.app/],
    [production, PREVIEW_ORIGIN, /not assigned to https:\/\/yify--v2\.expo\.app/],
    [production, 'https://example.org', /must be https:\/\/yify\.expo\.app or/],
    [production, 'http://yify.expo.app', /bare https origin/],
    ['deploy failed', PRODUCTION_ORIGIN, /no JSON result/],
    [JSON.stringify({url: 'https://example.org', production: {url: PRODUCTION_ORIGIN}}), PRODUCTION_ORIGIN, /not a unique deployment/],
    [JSON.stringify({url: PREVIEW_ORIGIN, aliases: [{url: PREVIEW_ORIGIN}]}), PREVIEW_ORIGIN, /not a unique deployment/],
  ] satisfies [string, string, RegExp][]) {
    assert.throws(() => deploymentTarget(output, origin), message);
  }
});

test('the entry script is read from the document', () => {
  assert.equal(entryScript(html(NEW_ENTRY)), NEW_ENTRY);
  assert.equal(entryScript('<html></html>'), null);
});

test('the site counts as switched only after four reads in a row serve the deployment\'s entry script', async () => {
  const target = {deployment: DEPLOYMENT, origin: PRODUCTION_ORIGIN};
  const sequence = [OLD_ENTRY, NEW_ENTRY, NEW_ENTRY, 'error', NEW_ENTRY, OLD_ENTRY, NEW_ENTRY, NEW_ENTRY, NEW_ENTRY, NEW_ENTRY];
  const {fetchImpl} = site((url, count) => {
    if (url.endsWith('/build.json')) return {body: buildFile(NEW_BUILD)};
    if (url === `${DEPLOYMENT}/`) return {body: html(NEW_ENTRY)};
    const entry = sequence[count - 1];
    return entry === 'error' ? new TypeError('fetch failed') : {body: html(entry)};
  });
  const sleeps: number[] = [];
  const lines: string[] = [];
  const result = await waitForSite(target, {fetchImpl, sleep: async (ms) => sleeps.push(ms), log: (line) => lines.push(line), intervalMs: 5});
  assert.deepEqual(result, {entry: NEW_ENTRY, build: NEW_BUILD, reads: 10});
  assert.equal(sleeps.length, 9);
  assert.equal(lines[0], `${DEPLOYMENT} serves ${NEW_ENTRY} and build ${NEW_BUILD}.`);
  assert.equal(lines.at(-1), `${PRODUCTION_ORIGIN} read 10: / 200 ${NEW_ENTRY}, /build.json 200 ${NEW_BUILD} (${MATCHING_READS}/${MATCHING_READS} in a row)`);
  assert.match(lines.find((line) => line.includes('read 4:'))!, /: \/ network error no entry script, \/build\.json 200 0123456789abcdef.* \(0\/4 in a row\)$/);
});

test('a server-only redeploy keeps the entry script, so the wait reads on until the site serves the deployment\'s build identifier', async () => {
  const target = {deployment: DEPLOYMENT, origin: PRODUCTION_ORIGIN};
  const builds: Route[] = [{body: buildFile(OLD_BUILD)}, {status: 404, body: html(OLD_ENTRY)}, {body: buildFile(NEW_BUILD)}, {body: buildFile(OLD_BUILD)}, {body: '{"build":"not-a-build"}'}, ...Array<Route>(4).fill({body: buildFile(NEW_BUILD)})];
  const {fetchImpl, requests} = site((url, count) => {
    if (url === `${DEPLOYMENT}/build.json`) return {body: buildFile(NEW_BUILD)};
    if (url === `${PRODUCTION_ORIGIN}/build.json`) return builds[count - 1];
    return {body: html(OLD_ENTRY)};
  });
  const lines: string[] = [];
  const result = await waitForSite(target, {fetchImpl, sleep: async () => {}, log: (line) => lines.push(line)});
  assert.deepEqual(result, {entry: OLD_ENTRY, build: NEW_BUILD, reads: 9});
  assert.deepEqual(requests.slice(0, 4), [`${DEPLOYMENT}/`, `${DEPLOYMENT}/build.json`, `${PRODUCTION_ORIGIN}/`, `${PRODUCTION_ORIGIN}/build.json`]);
  assert.equal(requests.length, 2 + 9 * 2);
  const reads = lines.slice(1).map((line) => line.replace(`${PRODUCTION_ORIGIN} read `, '').replace(`/ 200 ${OLD_ENTRY}, `, ''));
  assert.deepEqual(reads, [
    `1: /build.json 200 ${OLD_BUILD} (0/4 in a row)`,
    '2: /build.json 404 no build identifier (0/4 in a row)',
    `3: /build.json 200 ${NEW_BUILD} (1/4 in a row)`,
    `4: /build.json 200 ${OLD_BUILD} (0/4 in a row)`,
    '5: /build.json 200 no build identifier (0/4 in a row)',
    ...[1, 2, 3, 4].map((streak) => `${5 + streak}: /build.json 200 ${NEW_BUILD} (${streak}/4 in a row)`),
  ]);
  const stale = site((url) => (url.endsWith('/build.json') ? {body: buildFile(url.startsWith(DEPLOYMENT) ? NEW_BUILD : OLD_BUILD)} : {body: html(OLD_ENTRY)}));
  await assert.rejects(waitForSite(target, {fetchImpl: stale.fetchImpl, sleep: async () => {}, log: () => {}, reads: 6}), new RegExp(`did not serve ${OLD_ENTRY} and build ${NEW_BUILD} for 4 reads in a row within 6 reads`));
});

test('waiting gives up after its read budget and when the deployment itself serves no entry script or build identifier', async () => {
  const target = {deployment: DEPLOYMENT, origin: PREVIEW_ORIGIN};
  const stale = site((url) => (url.endsWith('/build.json') ? {body: buildFile(NEW_BUILD)} : {body: html(url === `${DEPLOYMENT}/` ? NEW_ENTRY : OLD_ENTRY)}));
  await assert.rejects(waitForSite(target, {fetchImpl: stale.fetchImpl, sleep: async () => {}, log: () => {}, reads: 6}), /did not serve .* for 4 reads in a row within 6 reads/);
  assert.equal(stale.requests.length, 2 + 6 * 2);
  const broken = site(() => ({status: 504, body: ''}));
  await assert.rejects(waitForSite(target, {fetchImpl: broken.fetchImpl, sleep: async () => {}, log: () => {}}), /answered 504 with no entry script/);
  const answers: (Route | Error)[] = [{status: 404, body: html(NEW_ENTRY)}, {body: '{"build":"0123"}'}, new TypeError('fetch failed')];
  for (const answer of answers) {
    const unnamed = site((url) => (url.endsWith('/build.json') ? answer : {body: html(NEW_ENTRY)}));
    await assert.rejects(waitForSite(target, {fetchImpl: unnamed.fetchImpl, sleep: async () => {}, log: () => {}}), new RegExp(`^Error: ${DEPLOYMENT}/build\\.json answered (?:404|200|network error) with no build identifier\\.$`));
    assert.equal(unnamed.requests.length, 2);
  }
});

test('the entry bundle is public and its source map is not, on the deployment and on the site', async () => {
  const target = {deployment: DEPLOYMENT, origin: PRODUCTION_ORIGIN};
  const clean = site((url) => (url.endsWith('.map') ? {status: 404} : {status: 200, body: 'console.log(1);'}));
  assert.deepEqual(await sourceMapFailures(target, NEW_ENTRY, {fetchImpl: clean.fetchImpl}), []);
  assert.equal(clean.requests.length, 4);
  const leaking = site((url) => (url.startsWith(PRODUCTION_ORIGIN) && url.endsWith('.js') ? {status: 404} : {status: 200}));
  assert.deepEqual(await sourceMapFailures(target, NEW_ENTRY, {fetchImpl: leaking.fetchImpl}), [
    `${DEPLOYMENT}/_expo/static/js/web/${NEW_ENTRY}.map answered 200, expected 404`,
    `${PRODUCTION_ORIGIN}/_expo/static/js/web/${NEW_ENTRY} answered 404, expected 200`,
    `${PRODUCTION_ORIGIN}/_expo/static/js/web/${NEW_ENTRY}.map answered 200, expected 404`,
  ]);
});

test('the CLI waits, checks the maps and reports each result with its exit code', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'web-deploy-cli-'));
  t.after(() => rmSync(directory, {recursive: true, force: true}));
  const output = join(directory, 'deployment.json');
  writeFileSync(output, JSON.stringify({identifier: 'abc123def4', url: DEPLOYMENT, aliases: [{url: PREVIEW_ORIGIN}]}));
  const lines: string[] = [];
  const errors: string[] = [];
  const io: MainOptions = {log: (line) => lines.push(line), error: (line) => errors.push(line), sleep: async () => {}, env: {}};
  const healthy = site((url) => (url.endsWith('.map') ? {status: 404} : {body: url.endsWith('/build.json') ? buildFile(NEW_BUILD) : html(NEW_ENTRY)}));
  const summary = join(directory, 'summary.md');
  assert.equal(await main(['wait', output, PREVIEW_ORIGIN], {...io, fetchImpl: healthy.fetchImpl, env: {GITHUB_STEP_SUMMARY: summary}}), 0);
  assert.equal(lines.at(-1), `${PREVIEW_ORIGIN} serves deployment abc123def4 (${NEW_ENTRY}, build ${NEW_BUILD}) with no public source map.`);
  const recorded = readFileSync(summary, 'utf8');
  assert.match(recorded, /Deployment `abc123def4` at https:\/\/yify--abc123def4\.expo\.app, assigned to https:\/\/yify--v2\.expo\.app\./);
  assert.match(recorded, new RegExp(`served \`${NEW_ENTRY}\` and build \`${NEW_BUILD}\` on 4 reads in a row after 4 reads\. Public source maps: none\.`));
  const leaking = site((url) => ({body: url.endsWith('/build.json') ? buildFile(NEW_BUILD) : html(NEW_ENTRY)}));
  assert.equal(await main(['wait', output, PREVIEW_ORIGIN], {...io, fetchImpl: leaking.fetchImpl}), 1);
  assert.match(errors.join('\n'), /\.map answered 200, expected 404/);
  assert.equal(await main(['wait', output, PRODUCTION_ORIGIN], {...io, fetchImpl: healthy.fetchImpl}), 1);
  assert.equal(await main(['deploy', output], io), 2);
  assert.equal(await main(['strip-maps'], io), 2);
  const exported = exportFixture(t);
  assert.equal(await main(['strip-maps', exported], io), 0);
  assert.match(lines.at(-1)!, /Removed 3 source maps/);
  assert.equal(await main(['upload-maps', exported], {...io, env: {}}), 1);
  assert.match(errors.at(-1)!, /SENTRY_AUTH_TOKEN is required/);
});

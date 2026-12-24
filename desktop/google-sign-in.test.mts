import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import type {IncomingMessage, Server} from 'node:http';
import {createRequire} from 'node:module';
import net from 'node:net';
import type {AddressInfo} from 'node:net';
import os from 'node:os';
import {afterEach, test} from 'node:test';
import type {GoogleSignIn, GoogleSignInModule, GoogleSignInOptions} from './google-sign-in.cts';

const require = createRequire(import.meta.url);
const {
    CLOSE_PAGE_HEADING, acceptableIdToken, authorizationUrl, createGoogleSignIn, loopbackPorts, pkcePair,
}: GoogleSignInModule = require('./google-sign-in.cts');

interface VisitResult {
    status: number;
    location?: string;
    headers?: Headers;
    body?: string;
}

interface SignInWithOptions<Visit> {
    browser?: (url: string) => Visit;
    overrides?: Partial<GoogleSignInOptions>;
}

const CLIENT = {clientId: '000000000000-fakedesktopclientfortests.apps.googleusercontent.com', clientSecret: 'fake-desktop-client-secret-for-tests'};
const HOUR_S = 3600;

const servers: Server[] = [];

afterEach(() => {
    while (servers.length > 0) {
        const server = servers.pop()!;
        server.close();
        server.closeAllConnections();
    }
});

function base64url(value: string | Uint8Array): string {
    return Buffer.from(value).toString('base64url');
}

function jwt(claims: Record<string, unknown>): string {
    return [base64url(JSON.stringify({alg: 'RS256', kid: 'test', typ: 'JWT'})), base64url(JSON.stringify(claims)), base64url(crypto.randomBytes(32))].join('.');
}

function googleClaims(extra: Record<string, unknown> = {}) {
    return {iss: 'https://accounts.google.com', aud: CLIENT.clientId, azp: CLIENT.clientId, sub: '1234567890', email: 'ada@example.com', exp: Math.floor(Date.now() / 1000) + HOUR_S, ...extra};
}

function readBody(req: IncomingMessage): Promise<string> {
    return new Promise((resolve, reject) => {
        const chunks: Buffer[] = [];
        req.on('data', (chunk) => chunks.push(chunk));
        req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
        req.on('error', reject);
    });
}

function listen(server: Server): Promise<number> {
    servers.push(server);
    return new Promise((resolve) => {
        server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port));
    });
}

async function fakeGoogle({deny = false, token = 'valid'}: {deny?: boolean; token?: string} = {}) {
    const grants = new Map<string | null, {challenge: string | null; redirectUri: string | null}>();
    const issued: {codes: string[]; idTokens: string[]; accessTokens: string[]; refreshTokens: string[]; verifiers: string[]; states: (string | null)[]} = {codes: [], idTokens: [], accessTokens: [], refreshTokens: [], verifiers: [], states: []};
    const seen: {authorizations: Record<string, string>[]; exchanges: {code: string | null; valid: boolean}[]; rejected: (string | null)[]} = {authorizations: [], exchanges: [], rejected: []};
    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url!, 'http://127.0.0.1');
        if (req.method === 'GET' && url.pathname === '/auth') {
            const params = url.searchParams;
            seen.authorizations.push(Object.fromEntries(params));
            issued.states.push(params.get('state'));
            const valid = params.get('client_id') === CLIENT.clientId && params.get('response_type') === 'code'
                && params.get('code_challenge_method') === 'S256' && /^[A-Za-z0-9_-]{43}$/.test(params.get('code_challenge') ?? '')
                && params.get('scope') === 'openid email profile' && params.get('state');
            if (!valid) {
                res.writeHead(400);
                return res.end('invalid_request');
            }
            const redirect = new URL(params.get('redirect_uri')!);
            if (deny) {
                redirect.search = new URLSearchParams({error: 'access_denied', state: params.get('state')!}).toString();
            } else {
                const code = `4/0A${crypto.randomBytes(24).toString('base64url')}`;
                issued.codes.push(code);
                grants.set(code, {challenge: params.get('code_challenge'), redirectUri: params.get('redirect_uri')});
                redirect.search = new URLSearchParams({state: params.get('state')!, code, scope: 'email profile openid', authuser: '0', prompt: 'consent'}).toString();
            }
            res.writeHead(302, {Location: redirect.href});
            return res.end();
        }
        if (req.method === 'POST' && url.pathname === '/token') {
            const body = new URLSearchParams(await readBody(req));
            const code = body.get('code');
            const verifier = body.get('code_verifier') ?? '';
            issued.verifiers.push(verifier);
            const grant = grants.get(code);
            grants.delete(code);
            const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
            const valid = grant !== undefined && body.get('grant_type') === 'authorization_code' && body.get('client_id') === CLIENT.clientId
                && body.get('client_secret') === CLIENT.clientSecret && body.get('redirect_uri') === grant.redirectUri && challenge === grant.challenge;
            seen.exchanges.push({code, valid});
            if (!valid || token === 'invalid_client') {
                seen.rejected.push(code);
                res.writeHead(400, {'Content-Type': 'application/json'});
                return res.end(JSON.stringify({error: valid ? 'invalid_client' : 'invalid_grant', error_description: `Bad code ${code}`}));
            }
            if (token === 'server_error') {
                res.writeHead(500, {'Content-Type': 'text/html'});
                return res.end(`<html>broken ${code}</html>`);
            }
            const idToken = jwt(googleClaims(token === 'wrong_audience' ? {aud: 'someone-else.apps.googleusercontent.com'} : {}));
            const accessToken = `ya29.${crypto.randomBytes(24).toString('base64url')}`;
            const refreshToken = `1//${crypto.randomBytes(24).toString('base64url')}`;
            issued.idTokens.push(idToken);
            issued.accessTokens.push(accessToken);
            issued.refreshTokens.push(refreshToken);
            res.writeHead(200, {'Content-Type': 'application/json'});
            const payload = {access_token: accessToken, expires_in: 3599, refresh_token: refreshToken, scope: 'openid email profile', token_type: 'Bearer'};
            return res.end(JSON.stringify(token === 'no_id_token' ? payload : {...payload, id_token: idToken}));
        }
        res.writeHead(404);
        return res.end();
    });
    const port = await listen(server);
    return {
        origin: `http://127.0.0.1:${port}`,
        authorizationEndpoint: `http://127.0.0.1:${port}/auth`,
        tokenEndpoint: `http://127.0.0.1:${port}/token`,
        issued,
        seen,
        secrets: () => [CLIENT.clientSecret, ...Object.values(issued).flat()].filter((value): value is string => typeof value === 'string' && value.length > 0),
    };
}

function spyLog() {
    const lines: string[] = [];
    const record = (level: string) => (...args: unknown[]) => lines.push([level, ...args.map((arg) => (arg instanceof Error ? `${arg.message} ${arg.stack}` : String(arg)))].join(' '));
    return {lines, log: {log: record('log'), info: record('info'), warn: record('warn'), error: record('error'), debug: record('debug')}};
}

function spyConsole() {
    const lines: string[] = [];
    const originals: Partial<Console> = {};
    for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
        originals[level] = console[level];
        console[level] = (...args: unknown[]) => lines.push(args.map(String).join(' '));
    }
    return {lines, restore: () => Object.assign(console, originals)};
}

function assertNoSecrets(lines: readonly string[], secrets: readonly string[]): void {
    for (const line of lines) {
        for (const secret of secrets) assert.equal(line.includes(secret), false, `a log line carries a secret: ${line.slice(0, 80)}`);
    }
}

async function visit(url: string): Promise<VisitResult> {
    const authorization = await fetch(url, {redirect: 'manual'});
    const location = authorization.headers.get('location');
    if (authorization.status !== 302 || location === null) return {status: authorization.status};
    const callback = await fetch(location);
    return {status: callback.status, location, headers: callback.headers, body: await callback.text()};
}

function connects(host: string, port: number): Promise<boolean> {
    return new Promise((resolve) => {
        const socket = net.connect({host, port});
        socket.setTimeout(1000);
        socket.once('connect', () => {
            socket.destroy();
            resolve(true);
        });
        socket.once('error', () => resolve(false));
        socket.once('timeout', () => {
            socket.destroy();
            resolve(false);
        });
    });
}

function signInWith<Visit>(google: Awaited<ReturnType<typeof fakeGoogle>>, options: SignInWithOptions<Visit> = {}) {
    const opened: string[] = [];
    const visits: Visit[] = [];
    const {lines, log} = spyLog();
    const signIn = createGoogleSignIn({
        config: CLIENT,
        authorizationEndpoint: google.authorizationEndpoint,
        tokenEndpoint: google.tokenEndpoint,
        log,
        openExternal: async (url) => {
            opened.push(url);
            if (options.browser) visits.push(options.browser(url));
        },
        ...options.overrides,
    });
    return {signIn, opened, visits, lines};
}

async function waitFor(check: () => boolean, label: string): Promise<void> {
    const deadline = Date.now() + 5000;
    while (!check()) {
        if (Date.now() > deadline) throw new Error(`timed out waiting for ${label}`);
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
}

test('PKCE uses S256 with a fresh 43-character verifier, and the consent URL asks for the code with state', () => {
    const first = pkcePair(crypto.randomBytes);
    const second = pkcePair(crypto.randomBytes);
    assert.match(first.verifier, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(first.challenge, crypto.createHash('sha256').update(first.verifier).digest('base64url'));
    assert.notEqual(first.verifier, second.verifier);
    const url = new URL(authorizationUrl('https://accounts.google.com/o/oauth2/v2/auth', {
        clientId: CLIENT.clientId, redirectUri: 'http://127.0.0.1:50123/', state: 'state-value', challenge: first.challenge,
    }));
    assert.equal(url.origin + url.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
    assert.deepEqual(Object.fromEntries(url.searchParams), {
        client_id: CLIENT.clientId,
        redirect_uri: 'http://127.0.0.1:50123/',
        response_type: 'code',
        scope: 'openid email profile',
        code_challenge: first.challenge,
        code_challenge_method: 'S256',
        state: 'state-value',
        prompt: 'select_account',
    });
});

test('the loopback port is random in the dynamic range and falls back to one the system picks', () => {
    const picks: number[][] = [];
    const ports = loopbackPorts((min, max) => {
        picks.push([min, max]);
        return 50000 + picks.length;
    });
    assert.deepEqual(ports, [50001, 50002, 50003, 0]);
    assert.deepEqual(picks, [[49152, 65536], [49152, 65536], [49152, 65536]]);
    for (const port of loopbackPorts().slice(0, -1)) assert.ok(port >= 49152 && port <= 65535, String(port));
});

test('only an unexpired Google ID token for this client is handed on', () => {
    const now = Date.now();
    assert.equal(acceptableIdToken(jwt(googleClaims()), CLIENT.clientId, now), true);
    assert.equal(acceptableIdToken(jwt(googleClaims({iss: 'accounts.google.com'})), CLIENT.clientId, now), true);
    assert.equal(acceptableIdToken(jwt(googleClaims({aud: [CLIENT.clientId, 'other']})), CLIENT.clientId, now), true);
    assert.equal(acceptableIdToken(jwt(googleClaims({aud: 'other.apps.googleusercontent.com'})), CLIENT.clientId, now), false);
    assert.equal(acceptableIdToken(jwt(googleClaims({iss: 'https://evil.example'})), CLIENT.clientId, now), false);
    assert.equal(acceptableIdToken(jwt(googleClaims({exp: Math.floor(now / 1000) - 1})), CLIENT.clientId, now), false);
    for (const token of [undefined, null, 42, '', 'a.b', 'a.b.c.d', 'a.!!.c', `${'a'.repeat(20000)}.b.c`, `x.${base64url('[1]')}.y`, `x.${base64url('nope')}.y`]) {
        assert.equal(acceptableIdToken(token, CLIENT.clientId, now), false, String(token).slice(0, 20));
    }
});

test('a successful browser sign-in exchanges the code with the verifier and returns only the ID token', async () => {
    const google = await fakeGoogle();
    const console = spyConsole();
    try {
        const {signIn, opened, visits, lines} = signInWith(google, {browser: visit});
        assert.equal(signIn.available, true);
        const result = await signIn.start();
        assert.deepEqual(Object.keys(result).sort(), ['idToken', 'status']);
        assert.equal(result.status, 'ok');
        assert.equal(result.idToken, google.issued.idTokens[0]);
        assert.equal(opened.length, 1);
        const consent = new URL(opened[0]);
        assert.equal(consent.searchParams.get('code_challenge_method'), 'S256');
        assert.match(consent.searchParams.get('state')!, /^[A-Za-z0-9_-]{43}$/);
        const redirect = new URL(consent.searchParams.get('redirect_uri')!);
        assert.equal(redirect.protocol, 'http:');
        assert.equal(redirect.hostname, '127.0.0.1');
        assert.equal(redirect.pathname, '/');
        assert.deepEqual(google.seen.exchanges, [{code: google.issued.codes[0], valid: true}]);
        const page = await visits[0];
        assert.equal(page.status, 200);
        assert.match(page.headers!.get('content-type')!, /^text\/html/);
        assert.equal(page.headers!.get('cache-control'), 'no-store');
        assert.equal(page.headers!.get('referrer-policy'), 'no-referrer');
        assert.match(page.headers!.get('content-security-policy')!, /default-src 'none'; style-src 'sha256-[A-Za-z0-9+/=]+'/);
        assert.ok(page.body!.includes(`<h1>${CLOSE_PAGE_HEADING}</h1>`));
        assert.equal(CLOSE_PAGE_HEADING, 'You can close this tab and return to Yify');
        assert.ok(page.body!.includes('#0B0D13') && page.body!.includes('#C8F03C'), 'the page uses the Lights Down tokens');
        assert.equal(page.body!.includes(google.issued.codes[0]), false);
        assert.equal(await connects('127.0.0.1', Number(redirect.port)), false, 'the listener closes after the callback');
        assert.equal(signIn.isOpen(), false);
        assertNoSecrets([...lines, ...console.lines], google.secrets());
    } finally {
        console.restore();
    }
});

test('the listener binds 127.0.0.1 only, checks the Host header and accepts nothing but the one callback', async () => {
    const google = await fakeGoogle();
    let consent: URL | null = null;
    const {signIn, lines} = signInWith(google, {browser: (url) => {
        consent = new URL(url);
    }});
    const result = signIn.start();
    await waitFor(() => consent !== null, 'the browser');
    const callback = new URL(consent!.searchParams.get('redirect_uri')!);
    const port = Number(callback.port);
    assert.equal(await connects('127.0.0.1', port), true);
    assert.equal(await connects('::1', port), false, 'IPv6 loopback is not bound');
    const external = Object.values(os.networkInterfaces()).flat().filter((entry) => entry && !entry.internal && entry.family === 'IPv4');
    for (const entry of external) assert.equal(await connects(entry!.address, port), false, `not reachable on ${entry!.address}`);
    const state = consent!.searchParams.get('state');
    const probe = async (path: string, init: RequestInit = {}) => (await fetch(`http://127.0.0.1:${port}${path}`, init)).status;
    assert.equal(await probe('/favicon.ico'), 404);
    assert.equal(await probe(`/?state=${state}&code=x`, {method: 'POST'}), 405);
    assert.equal(await probe('/?code=forged'), 400);
    assert.equal(await probe('/?state=forged&code=forged'), 400);
    assert.equal(await probe(`/?state=${state}&state=${state}&code=forged`), 400);
    assert.equal(await probe(`/?state=${state}&code=forged&iss=https%3A%2F%2Fevil.example`), 400);
    assert.equal(await new Promise((resolve) => {
        http.get({host: '127.0.0.1', port, path: `/?state=${state}&code=forged`, headers: {Host: `localhost:${port}`}}, (res) => {
            res.resume();
            resolve(res.statusCode);
        });
    }), 400);
    assert.equal(signIn.isOpen(), true, 'rejected requests leave the flow waiting');
    assert.deepEqual(google.seen.exchanges, []);
    const page = await visit(consent!.href.replace('https://accounts.google.com/o/oauth2/v2/auth', google.authorizationEndpoint));
    assert.equal(page.status, 200);
    assert.equal((await result).status, 'ok');
    assert.equal(google.seen.exchanges.length, 1);
    assert.equal(await connects('127.0.0.1', port), false, 'a second callback finds nobody listening');
    assertNoSecrets(lines, google.secrets());
});

test('a callback with the wrong state is refused and the flow keeps waiting for the real one', async () => {
    const google = await fakeGoogle();
    const forged: number[] = [];
    const {signIn, lines} = signInWith(google, {browser: async (url) => {
        const redirect = new URL(new URL(url).searchParams.get('redirect_uri')!);
        for (const state of ['', 'wrong', `${new URL(url).searchParams.get('state')}x`]) {
            forged.push((await fetch(`${redirect.origin}/?state=${state}&code=forged-${forged.length}`)).status);
        }
        return visit(url);
    }});
    const result = await signIn.start();
    assert.deepEqual(forged, [400, 400, 400]);
    assert.equal(result.status, 'ok');
    assert.deepEqual(google.seen.exchanges.map((exchange) => exchange.code), [google.issued.codes[0]]);
    assertNoSecrets(lines, google.secrets());
});

test('a timeout closes the listener and leaves the app signed out', async () => {
    const google = await fakeGoogle();
    let port = 0;
    const {signIn, lines} = signInWith(google, {
        browser: (url) => {
            port = Number(new URL(new URL(url).searchParams.get('redirect_uri')!).port);
        },
        overrides: {timeoutMs: 150},
    });
    assert.deepEqual(await signIn.start(), {status: 'timeout'});
    assert.ok(port > 0);
    assert.equal(await connects('127.0.0.1', port), false);
    assert.equal(signIn.isOpen(), false);
    assert.deepEqual(google.seen.exchanges, []);
    assertNoSecrets(lines, google.secrets());
});

test('a refused consent closes the tab page and never reaches the token endpoint', async () => {
    const google = await fakeGoogle({deny: true});
    const {signIn, visits, lines} = signInWith(google, {browser: visit});
    assert.deepEqual(await signIn.start(), {status: 'denied'});
    const page = await visits[0];
    assert.equal(page.status, 200);
    assert.ok(page.body!.includes(CLOSE_PAGE_HEADING));
    assert.deepEqual(google.seen.exchanges, []);
    assertNoSecrets(lines, google.secrets());
});

test('token endpoint errors fail the sign-in without logging the code, the secret or any token', async () => {
    for (const token of ['invalid_client', 'server_error', 'no_id_token', 'wrong_audience']) {
        const google = await fakeGoogle({token});
        const console = spyConsole();
        try {
            const {signIn, lines} = signInWith(google, {browser: visit});
            assert.deepEqual(await signIn.start(), {status: 'failed', reason: 'token'}, token);
            assert.equal(lines.length, 1, token);
            if (token === 'invalid_client') assert.match(lines[0], /HTTP 400 \(invalid_client\)/);
            if (token === 'server_error') assert.match(lines[0], /HTTP 500$/);
            assert.equal(google.seen.exchanges.length, 1, token);
            assertNoSecrets([...lines, ...console.lines], google.secrets());
        } finally {
            console.restore();
        }
    }
});

test('an unreachable token endpoint fails the sign-in as a network error', async () => {
    const google = await fakeGoogle();
    const closed = http.createServer();
    const closedPort = await listen(closed);
    closed.close();
    const {signIn, lines} = signInWith(google, {browser: visit, overrides: {tokenEndpoint: `http://127.0.0.1:${closedPort}/token`}});
    assert.deepEqual(await signIn.start(), {status: 'failed', reason: 'network'});
    assert.deepEqual(lines, ['warn [google-sign-in] the token request did not complete']);
    assertNoSecrets(lines, google.secrets());
});

test('a port collision moves to another port, and no free port fails before opening the browser', async () => {
    const google = await fakeGoogle();
    const busy = await listen(http.createServer());
    const moved = signInWith(google, {browser: visit, overrides: {ports: () => [busy, busy, 0]}});
    const result = await moved.signIn.start();
    assert.equal(result.status, 'ok');
    const redirect = new URL(new URL(moved.opened[0]).searchParams.get('redirect_uri')!);
    assert.notEqual(Number(redirect.port), busy);
    const stuck = signInWith(google, {browser: visit, overrides: {ports: () => [busy, busy, busy]}});
    assert.deepEqual(await stuck.signIn.start(), {status: 'failed', reason: 'port'});
    assert.deepEqual(stuck.opened, []);
    assert.deepEqual(stuck.lines, ['warn [google-sign-in] no loopback port was free for the browser to return to']);
    assert.equal(stuck.signIn.isOpen(), false);
});

test('a second click while a flow is open answers busy, and the next attempt uses a fresh verifier and state', async () => {
    const google = await fakeGoogle();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
        release = resolve;
    });
    const {signIn, opened, lines} = signInWith(google, {browser: async (url) => {
        await gate;
        return visit(url);
    }});
    const first = signIn.start();
    await waitFor(() => opened.length === 1, 'the first browser');
    assert.deepEqual(await signIn.start(), {status: 'busy'});
    assert.equal(opened.length, 1, 'the second click opens no browser');
    release();
    assert.equal((await first).status, 'ok');
    const second = await signIn.start();
    assert.equal(second.status, 'ok');
    assert.equal(opened.length, 2);
    const [one, two] = opened.map((url) => new URL(url).searchParams);
    assert.notEqual(one.get('state'), two.get('state'));
    assert.notEqual(one.get('code_challenge'), two.get('code_challenge'));
    assert.notEqual(one.get('redirect_uri'), two.get('redirect_uri'));
    assert.equal(new Set(google.issued.verifiers).size, 2);
    assertNoSecrets(lines, google.secrets());
});

test('cancelling closes the listener at once, and a browser that cannot open ends the flow', async () => {
    const google = await fakeGoogle();
    const waiting = signInWith(google, {browser: () => undefined});
    const pending = waiting.signIn.start();
    await waitFor(() => waiting.opened.length === 1, 'the browser');
    const port = Number(new URL(new URL(waiting.opened[0]).searchParams.get('redirect_uri')!).port);
    assert.equal(waiting.signIn.cancel(), true);
    assert.deepEqual(await pending, {status: 'cancelled'});
    assert.equal(await connects('127.0.0.1', port), false);
    assert.equal(waiting.signIn.cancel(), false);

    const {lines, log} = spyLog();
    let browserPort = 0;
    const broken = createGoogleSignIn({
        config: CLIENT,
        authorizationEndpoint: google.authorizationEndpoint,
        tokenEndpoint: google.tokenEndpoint,
        log,
        openExternal: async (url) => {
            browserPort = Number(new URL(new URL(url).searchParams.get('redirect_uri')!).port);
            throw new Error('no browser');
        },
    });
    assert.deepEqual(await broken.start(), {status: 'browser'});
    assert.equal(await connects('127.0.0.1', browserPort), false);
    assert.deepEqual(lines, ['warn [google-sign-in] the browser could not be opened']);
});

test('cancelling during the code exchange aborts it', async () => {
    const google = await fakeGoogle();
    let signIn: GoogleSignIn | null = null;
    const stalled = http.createServer((req) => {
        req.resume();
        signIn!.cancel();
    });
    const stalledPort = await listen(stalled);
    const flow = signInWith(google, {browser: visit, overrides: {tokenEndpoint: `http://127.0.0.1:${stalledPort}/token`}});
    signIn = flow.signIn;
    assert.deepEqual(await signIn.start(), {status: 'cancelled'});
    assert.deepEqual(flow.lines, []);
});

test('without a configured client the flow is unavailable and opens nothing', async () => {
    const opened: string[] = [];
    const signIn = createGoogleSignIn({config: null, openExternal: async (url) => opened.push(url)});
    assert.equal(signIn.available, false);
    assert.deepEqual(await signIn.start(), {status: 'unavailable'});
    assert.equal(signIn.cancel(), false);
    assert.deepEqual(opened, []);
});

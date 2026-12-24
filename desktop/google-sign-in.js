const crypto = require('crypto');
const http = require('http');
const brand = require('../config/brand.json');

const AUTHORIZATION_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const GOOGLE_ISSUER = 'https://accounts.google.com';
const ID_TOKEN_ISSUERS = new Set([GOOGLE_ISSUER, 'accounts.google.com']);
const SCOPE = 'openid email profile';
const LOOPBACK_HOST = '127.0.0.1';
const FLOW_TIMEOUT_MS = 5 * 60 * 1000;
const TOKEN_TIMEOUT_MS = 30 * 1000;
const DYNAMIC_PORT_MIN = 49152;
const DYNAMIC_PORT_MAX = 65535;
const RANDOM_PORT_ATTEMPTS = 3;
const RETRYABLE_LISTEN_ERRORS = new Set(['EADDRINUSE', 'EACCES']);
const MAX_ID_TOKEN_LENGTH = 16384;
const BASE64URL = /^[A-Za-z0-9_-]+$/;
const GOOGLE_ERROR_CODE = /^[a-z_]{1,64}$/;

function closePageStyle() {
    const {dark, light} = brand.colors;
    return [
        `:root{color-scheme:dark;--surface:${dark.surface};--text:${dark.onSurface};--muted:${dark.onSurfaceVariant};--accent:${dark.primaryContainer}}`,
        `@media (prefers-color-scheme:light){:root{color-scheme:light;--surface:${light.surface};--text:${light.onSurface};--muted:${light.onSurfaceVariant};--accent:${light.primaryContainer}}}`,
        '*{box-sizing:border-box}',
        'html,body{margin:0;min-height:100%}',
        'body{display:grid;place-items:center;min-height:100vh;padding:24px;background:var(--surface);color:var(--text);font:400 16px/1.5 Archivo,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}',
        'main{max-width:28rem}',
        '.brand{display:inline-block;margin:0 0 24px;padding-bottom:6px;border-bottom:4px solid var(--accent);font-weight:800;font-size:20px;letter-spacing:.02em}',
        'h1{margin:0;font-weight:600;font-size:28px;line-height:1.25}',
    ].join('');
}

const CLOSE_PAGE_STYLE = closePageStyle();
const CLOSE_PAGE_HEADING = `You can close this tab and return to ${brand.appName}`;
const CLOSE_PAGE = [
    '<!doctype html><html lang="en"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${brand.appName}</title><style>${CLOSE_PAGE_STYLE}</style></head>`,
    `<body><main><p class="brand">${brand.appName}</p><h1>${CLOSE_PAGE_HEADING}</h1></main></body></html>`,
].join('');
const CLOSE_PAGE_CSP = [
    "default-src 'none'",
    `style-src 'sha256-${crypto.createHash('sha256').update(CLOSE_PAGE_STYLE).digest('base64')}'`,
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
].join('; ');
const RESPONSE_HEADERS = {
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    Connection: 'close',
};

function base64url(bytes) {
    return Buffer.from(bytes).toString('base64url');
}

function pkcePair(randomBytes) {
    const verifier = base64url(randomBytes(32));
    return {verifier, challenge: base64url(crypto.createHash('sha256').update(verifier).digest())};
}

function loopbackPorts(randomInt = crypto.randomInt) {
    const random = Array.from({length: RANDOM_PORT_ATTEMPTS}, () => randomInt(DYNAMIC_PORT_MIN, DYNAMIC_PORT_MAX + 1));
    return [...random, 0];
}

function authorizationUrl(endpoint, {clientId, redirectUri, state, challenge}) {
    const url = new URL(endpoint);
    url.search = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: SCOPE,
        code_challenge: challenge,
        code_challenge_method: 'S256',
        state,
        prompt: 'select_account',
    }).toString();
    return url.href;
}

function sameSecret(value, expected) {
    if (typeof value !== 'string') return false;
    const given = Buffer.from(value);
    const wanted = Buffer.from(expected);
    return given.length === wanted.length && crypto.timingSafeEqual(given, wanted);
}

function idTokenClaims(token) {
    if (typeof token !== 'string' || token.length > MAX_ID_TOKEN_LENGTH) return null;
    const parts = token.split('.');
    if (parts.length !== 3 || !parts.every((part) => BASE64URL.test(part))) return null;
    try {
        const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
        return claims !== null && typeof claims === 'object' && !Array.isArray(claims) ? claims : null;
    } catch {
        return null;
    }
}

function acceptableIdToken(token, clientId, nowMs) {
    const claims = idTokenClaims(token);
    if (claims === null) return false;
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    return audiences.includes(clientId)
        && ID_TOKEN_ISSUERS.has(claims.iss)
        && typeof claims.exp === 'number'
        && claims.exp * 1000 > nowMs;
}

function googleErrorSuffix(payload) {
    const code = payload !== null && typeof payload === 'object' ? payload.error : undefined;
    return typeof code === 'string' && GOOGLE_ERROR_CODE.test(code) ? ` (${code})` : '';
}

function reply(res, status, text, extra = {}) {
    res.writeHead(status, {...RESPONSE_HEADERS, 'Content-Type': 'text/plain; charset=utf-8', ...extra});
    res.end(text);
}

function sendClosePage(res) {
    res.writeHead(200, {...RESPONSE_HEADERS, 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': CLOSE_PAGE_CSP});
    res.end(CLOSE_PAGE);
}

function closeServer(server) {
    server.close();
    server.closeIdleConnections();
}

function bindLoopback(handler, port) {
    return new Promise((resolve, reject) => {
        const server = http.createServer(handler);
        server.headersTimeout = 10000;
        server.requestTimeout = 15000;
        server.keepAliveTimeout = 1000;
        server.once('error', reject);
        server.listen({host: LOOPBACK_HOST, port, exclusive: true}, () => {
            server.removeListener('error', reject);
            server.on('error', () => undefined);
            server.unref();
            resolve(server);
        });
    });
}

async function listenOnLoopback(handler, ports) {
    let lastError = new Error('No loopback port was tried');
    for (const port of ports) {
        try {
            return await bindLoopback(handler, port);
        } catch (error) {
            if (!error || !RETRYABLE_LISTEN_ERRORS.has(error.code)) throw error;
            lastError = error;
        }
    }
    throw lastError;
}

function createGoogleSignIn({
    config,
    openExternal,
    log = console,
    fetch: request = globalThis.fetch,
    randomBytes = crypto.randomBytes,
    ports = loopbackPorts,
    timeoutMs = FLOW_TIMEOUT_MS,
    tokenTimeoutMs = TOKEN_TIMEOUT_MS,
    authorizationEndpoint = AUTHORIZATION_ENDPOINT,
    tokenEndpoint = TOKEN_ENDPOINT,
    now = Date.now,
}) {
    let open = null;

    function runFlow() {
        const pkce = pkcePair(randomBytes);
        const state = base64url(randomBytes(32));
        const flow = {server: null, host: '', redirectUri: '', timer: null, exchange: null, accepted: false, done: false};
        let settle;
        flow.result = new Promise((resolve) => {
            settle = resolve;
        });

        function finish(outcome) {
            if (flow.done) return;
            flow.done = true;
            clearTimeout(flow.timer);
            if (flow.exchange) flow.exchange.abort();
            if (flow.server && !flow.accepted) closeServer(flow.server);
            settle(outcome);
        }

        async function exchangeCode(code) {
            flow.exchange = new AbortController();
            let response;
            try {
                response = await request(tokenEndpoint, {
                    method: 'POST',
                    headers: {'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json'},
                    body: new URLSearchParams({
                        grant_type: 'authorization_code',
                        code,
                        client_id: config.clientId,
                        client_secret: config.clientSecret,
                        redirect_uri: flow.redirectUri,
                        code_verifier: pkce.verifier,
                    }).toString(),
                    redirect: 'error',
                    signal: AbortSignal.any([flow.exchange.signal, AbortSignal.timeout(tokenTimeoutMs)]),
                });
            } catch {
                if (!flow.done) log.warn('[google-sign-in] the token request did not complete');
                return {status: 'failed', reason: 'network'};
            }
            if (flow.done) return {status: 'cancelled'};
            let payload = null;
            try {
                payload = await response.json();
            } catch {
                payload = null;
            }
            if (flow.done) return {status: 'cancelled'};
            if (!response.ok) {
                log.warn(`[google-sign-in] the token request answered HTTP ${response.status}${googleErrorSuffix(payload)}`);
                return {status: 'failed', reason: 'token'};
            }
            const idToken = payload !== null && typeof payload === 'object' ? payload.id_token : undefined;
            if (!acceptableIdToken(idToken, config.clientId, now())) {
                log.warn('[google-sign-in] the token response held no usable ID token');
                return {status: 'failed', reason: 'token'};
            }
            return {status: 'ok', idToken};
        }

        function accept(res, params) {
            flow.accepted = true;
            clearTimeout(flow.timer);
            closeServer(flow.server);
            sendClosePage(res);
            const error = params.get('error');
            if (error !== null) {
                finish(error === 'access_denied' ? {status: 'denied'} : {status: 'failed', reason: 'authorization'});
                return;
            }
            const codes = params.getAll('code');
            if (codes.length !== 1 || codes[0] === '') {
                finish({status: 'failed', reason: 'callback'});
                return;
            }
            void exchangeCode(codes[0]).then(finish);
        }

        function handle(req, res) {
            if (flow.done || flow.accepted || req.headers.host !== flow.host) return reply(res, 400, 'Bad request');
            if (req.method !== 'GET') return reply(res, 405, 'Method not allowed', {Allow: 'GET'});
            let url;
            try {
                url = new URL(req.url, `http://${flow.host}`);
            } catch {
                return reply(res, 400, 'Bad request');
            }
            if (url.pathname !== '/') return reply(res, 404, 'Not found');
            const params = url.searchParams;
            const states = params.getAll('state');
            if (states.length !== 1 || !sameSecret(states[0], state)) return reply(res, 400, 'Bad request');
            const issuer = params.get('iss');
            if (issuer !== null && issuer !== GOOGLE_ISSUER) return reply(res, 400, 'Bad request');
            return accept(res, params);
        }

        flow.cancel = () => finish({status: 'cancelled'});

        void (async () => {
            let server;
            try {
                server = await listenOnLoopback(handle, ports());
            } catch {
                log.warn('[google-sign-in] no loopback port was free for the browser to return to');
                finish({status: 'failed', reason: 'port'});
                return;
            }
            if (flow.done) {
                closeServer(server);
                return;
            }
            flow.server = server;
            const {port} = server.address();
            flow.host = `${LOOPBACK_HOST}:${port}`;
            flow.redirectUri = `http://${flow.host}/`;
            flow.timer = setTimeout(() => finish({status: 'timeout'}), timeoutMs);
            if (typeof flow.timer.unref === 'function') flow.timer.unref();
            try {
                await openExternal(authorizationUrl(authorizationEndpoint, {
                    clientId: config.clientId, redirectUri: flow.redirectUri, state, challenge: pkce.challenge,
                }));
            } catch {
                if (!flow.done) log.warn('[google-sign-in] the browser could not be opened');
                finish({status: 'browser'});
            }
        })();

        return flow;
    }

    async function start() {
        if (config === null) return {status: 'unavailable'};
        if (open !== null) return {status: 'busy'};
        const flow = runFlow();
        open = flow;
        try {
            return await flow.result;
        } finally {
            open = null;
        }
    }

    function cancel() {
        if (open === null) return false;
        open.cancel();
        return true;
    }

    return {available: config !== null, start, cancel, isOpen: () => open !== null};
}

module.exports = {
    AUTHORIZATION_ENDPOINT,
    CLOSE_PAGE_HEADING,
    FLOW_TIMEOUT_MS,
    LOOPBACK_HOST,
    SCOPE,
    TOKEN_ENDPOINT,
    acceptableIdToken,
    authorizationUrl,
    createGoogleSignIn,
    loopbackPorts,
    pkcePair,
};

const CANONICAL_API_ORIGIN = 'https://yify.expo.app';
const API_ORIGIN_ARGUMENT = '--yify-api-origin=';
const APP_ORIGIN_ARGUMENT = '--yify-app-origin=';
const GOOGLE_SIGN_IN_ARGUMENT = '--yify-google-sign-in=';
const SETTINGS_CHANNEL = 'yify:notification-settings';
const GOOGLE_SIGN_IN_CHANNEL = 'yify:google-sign-in';
const GOOGLE_SIGN_IN_CANCEL_CHANNEL = 'yify:google-sign-in-cancel';
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);
const APP_PERMISSIONS = new Set(['notifications', 'clipboard-sanitized-write', 'fullscreen']);
const ANY_ORIGIN_PERMISSIONS = new Set(['fullscreen']);
const EXTERNAL_PROTOCOLS = new Set(['https:', 'http:', 'mailto:']);

function parseUrl(value) {
    if (typeof value !== 'string' || value === '') return null;
    try {
        return new URL(value);
    } catch {
        return null;
    }
}

function apiOriginFrom(value) {
    if (value === undefined || value === null || value === '') return CANONICAL_API_ORIGIN;
    const url = parseUrl(value);
    if (url === null || url.username !== '' || url.password !== '') return null;
    if (url.protocol === 'https:') return url.origin;
    if (url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname)) return url.origin;
    return null;
}

function isAppUrl(value, appOrigin) {
    const url = parseUrl(value);
    return url !== null && typeof appOrigin === 'string' && appOrigin !== '' && url.origin === appOrigin;
}

function externalUrl(value) {
    const url = parseUrl(value);
    if (url === null || url.username !== '' || url.password !== '') return null;
    return EXTERNAL_PROTOCOLS.has(url.protocol) ? url.href : null;
}

function isTrustedSender(event, appOrigin) {
    const frame = event && event.senderFrame;
    return Boolean(frame) && isAppUrl(frame.url, appOrigin);
}

function isTrustedTopFrame(event, appOrigin) {
    return isTrustedSender(event, appOrigin) && !event.senderFrame.parent;
}

function permissionAllowed(permission, requestingUrl, appOrigin) {
    if (ANY_ORIGIN_PERMISSIONS.has(permission)) return true;
    return APP_PERMISSIONS.has(permission) && isAppUrl(requestingUrl, appOrigin);
}

function secureWebPreferences({preload, apiOrigin, appOrigin, googleSignIn = false}) {
    return {
        preload,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        nodeIntegrationInSubFrames: false,
        nodeIntegrationInWorker: false,
        webSecurity: true,
        allowRunningInsecureContent: false,
        webviewTag: false,
        additionalArguments: [
            `${API_ORIGIN_ARGUMENT}${apiOrigin}`,
            `${APP_ORIGIN_ARGUMENT}${appOrigin}`,
            ...(googleSignIn ? [`${GOOGLE_SIGN_IN_ARGUMENT}1`] : []),
        ],
    };
}

function openOutside(openExternal, value) {
    const url = externalUrl(value);
    if (url !== null) void Promise.resolve(openExternal(url)).catch(() => undefined);
}

function hardenWebContents(contents, {appOrigin, openExternal, childWindowOptions}) {
    contents.setWindowOpenHandler(({url}) => {
        if (isAppUrl(url, appOrigin())) {
            return {action: 'allow', overrideBrowserWindowOptions: childWindowOptions()};
        }
        openOutside(openExternal, url);
        return {action: 'deny'};
    });
    contents.on('will-navigate', (event) => {
        if (isAppUrl(event.url, appOrigin())) return;
        event.preventDefault();
        openOutside(openExternal, event.url);
    });
    contents.on('will-redirect', (event) => {
        if (!event.isMainFrame || isAppUrl(event.url, appOrigin())) return;
        event.preventDefault();
    });
    contents.on('will-attach-webview', (event) => event.preventDefault());
}

function hardenSession(session, appOrigin) {
    session.setPermissionRequestHandler((contents, permission, callback, details) => {
        const requestingUrl = (details && details.requestingUrl) || (contents ? contents.getURL() : '');
        callback(permissionAllowed(permission, requestingUrl, appOrigin()));
    });
    session.setPermissionCheckHandler((contents, permission, requestingOrigin) => (
        permissionAllowed(permission, requestingOrigin, appOrigin())
    ));
}

module.exports = {
    API_ORIGIN_ARGUMENT,
    APP_ORIGIN_ARGUMENT,
    CANONICAL_API_ORIGIN,
    GOOGLE_SIGN_IN_ARGUMENT,
    GOOGLE_SIGN_IN_CANCEL_CHANNEL,
    GOOGLE_SIGN_IN_CHANNEL,
    SETTINGS_CHANNEL,
    apiOriginFrom,
    externalUrl,
    hardenSession,
    hardenWebContents,
    isAppUrl,
    isTrustedSender,
    isTrustedTopFrame,
    permissionAllowed,
    secureWebPreferences,
};

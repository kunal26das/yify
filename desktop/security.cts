import type {BrowserWindowConstructorOptions} from 'electron';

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

interface SenderFrame {
    readonly url: string;
    readonly parent?: unknown;
}

export interface SenderEvent {
    readonly senderFrame?: SenderFrame | null;
}

interface SecureWebPreferencesOptions {
    preload: string;
    apiOrigin: string;
    appOrigin: string;
    googleSignIn?: boolean;
}

export type OpenExternal = (url: string) => unknown;

interface WindowOpenDetails {
    readonly url: string;
}

export type WindowOpenResponse = {action: 'allow'; overrideBrowserWindowOptions: BrowserWindowConstructorOptions} | {action: 'deny'};

export interface NavigationEvent {
    readonly url: string;
    readonly isMainFrame: boolean;
    preventDefault(): void;
}

export interface HardenedContents {
    setWindowOpenHandler(handler: (details: WindowOpenDetails) => WindowOpenResponse): void;
    on(event: 'will-navigate' | 'will-redirect', listener: (event: NavigationEvent) => void): unknown;
    on(event: 'will-attach-webview', listener: (event: {preventDefault(): void}) => void): unknown;
}

interface HardenOptions {
    appOrigin: () => string;
    openExternal: OpenExternal;
    childWindowOptions: () => BrowserWindowConstructorOptions;
}

interface PermissionContents {
    getURL(): string;
}

export interface HardenedSession {
    setPermissionRequestHandler(handler: (contents: PermissionContents | null, permission: string, callback: (allowed: boolean) => void, details: {requestingUrl?: string}) => void): void;
    setPermissionCheckHandler(handler: (contents: PermissionContents | null, permission: string, requestingOrigin: string) => boolean): void;
}

function parseUrl(value: unknown): URL | null {
    if (typeof value !== 'string' || value === '') return null;
    try {
        return new URL(value);
    } catch {
        return null;
    }
}

function apiOriginFrom(value: string | null | undefined): string | null {
    if (value === undefined || value === null || value === '') return CANONICAL_API_ORIGIN;
    const url = parseUrl(value);
    if (url === null || url.username !== '' || url.password !== '') return null;
    if (url.protocol === 'https:') return url.origin;
    if (url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname)) return url.origin;
    return null;
}

function isAppUrl(value: unknown, appOrigin: string): boolean {
    const url = parseUrl(value);
    return url !== null && typeof appOrigin === 'string' && appOrigin !== '' && url.origin === appOrigin;
}

function externalUrl(value: unknown): string | null {
    const url = parseUrl(value);
    if (url === null || url.username !== '' || url.password !== '') return null;
    return EXTERNAL_PROTOCOLS.has(url.protocol) ? url.href : null;
}

function isTrustedSender(event: SenderEvent | null | undefined, appOrigin: string): boolean {
    const frame = event && event.senderFrame;
    return Boolean(frame) && isAppUrl(frame!.url, appOrigin);
}

function isTrustedTopFrame(event: SenderEvent | null | undefined, appOrigin: string): boolean {
    return isTrustedSender(event, appOrigin) && !event!.senderFrame!.parent;
}

function permissionAllowed(permission: string, requestingUrl: unknown, appOrigin: string): boolean {
    if (ANY_ORIGIN_PERMISSIONS.has(permission)) return true;
    return APP_PERMISSIONS.has(permission) && isAppUrl(requestingUrl, appOrigin);
}

function secureWebPreferences({preload, apiOrigin, appOrigin, googleSignIn = false}: SecureWebPreferencesOptions) {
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

function openOutside(openExternal: OpenExternal, value: unknown): void {
    const url = externalUrl(value);
    if (url !== null) void Promise.resolve(openExternal(url)).catch(() => undefined);
}

function hardenWebContents(contents: HardenedContents, {appOrigin, openExternal, childWindowOptions}: HardenOptions): void {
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

function hardenSession(session: HardenedSession, appOrigin: () => string): void {
    session.setPermissionRequestHandler((contents, permission, callback, details) => {
        const requestingUrl = (details && details.requestingUrl) || (contents ? contents.getURL() : '');
        callback(permissionAllowed(permission, requestingUrl, appOrigin()));
    });
    session.setPermissionCheckHandler((contents, permission, requestingOrigin) => (
        permissionAllowed(permission, requestingOrigin, appOrigin())
    ));
}

const security = {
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

module.exports = security;

export type SecurityModule = typeof security;
export type SecureWebPreferences = ReturnType<typeof secureWebPreferences>;

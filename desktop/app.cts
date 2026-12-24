import type {BrowserWindowConstructorOptions, MenuItemConstructorOptions, NativeImage} from 'electron';
import type {GoogleClient, GoogleConfigModule} from './google-config.cts';
import type {GoogleSignInModule, GoogleSignInOptions, SignInResult} from './google-sign-in.cts';
import type {MovieClick, NewMoviesNotifierModule, NotificationClass, NotifierOptions} from './new-movies-notifier.cts';
import type {HardenedContents, HardenedSession, SecurityModule, SenderEvent} from './security.cts';
import type {StaticChromeContents, StaticChromeModule} from './static-chrome.cts';
import type {StaticServerModule} from './static-server.cts';

const path: typeof import('path') = require('path');
const brand: typeof import('../config/brand.json') = require('../config/brand.json');
const staticServer: StaticServerModule = require('./static-server.cts');
const {readGoogleClient}: GoogleConfigModule = require('./google-config.cts');
const {createGoogleSignIn}: GoogleSignInModule = require('./google-sign-in.cts');
const {createNewMoviesNotifier}: NewMoviesNotifierModule = require('./new-movies-notifier.cts');
const {applyStaticChrome}: StaticChromeModule = require('./static-chrome.cts');
const {
    CANONICAL_API_ORIGIN, GOOGLE_SIGN_IN_CANCEL_CHANNEL, GOOGLE_SIGN_IN_CHANNEL, SETTINGS_CHANNEL,
    apiOriginFrom, hardenSession, hardenWebContents, isTrustedSender, isTrustedTopFrame, secureWebPreferences,
}: SecurityModule = require('./security.cts');

type WindowChrome = Pick<BrowserWindowConstructorOptions, 'titleBarStyle' | 'trafficLightPosition' | 'vibrancy' | 'visualEffectState' | 'backgroundMaterial' | 'backgroundColor'>;

interface WindowOptionsInput {
    platform: string;
    dark: boolean;
    apiOrigin: string;
    appOrigin: string;
    show?: boolean;
    offscreen?: boolean;
    googleSignIn?: boolean;
}

export interface DesktopMenuItem {
    label?: string;
    role?: MenuItemConstructorOptions['role'];
    type?: MenuItemConstructorOptions['type'];
    click?: () => void;
    submenu?: DesktopMenuItem[];
}

export interface DesktopDock {
    hide(): void;
    show(): Promise<void>;
    setIcon(image: string): void;
}

export interface DesktopApp {
    readonly isPackaged: boolean;
    readonly name: string;
    dock?: DesktopDock;
    requestSingleInstanceLock(): boolean;
    quit(): void;
    getPath(name: 'userData'): string;
    whenReady(): Promise<void>;
    on(event: 'web-contents-created', listener: (event: unknown, contents: DesktopContents) => void): unknown;
    on(event: 'second-instance' | 'activate' | 'window-all-closed' | 'before-quit' | 'quit', listener: () => void): unknown;
}

export type DesktopContents = HardenedContents & StaticChromeContents;

export interface DesktopWindow {
    once(event: 'ready-to-show', listener: () => void): unknown;
    on(event: 'close', listener: (event: {preventDefault(): void}) => void): unknown;
    on(event: 'closed', listener: () => void): unknown;
    loadURL(url: string): Promise<unknown>;
    show(): void;
    hide(): void;
    focus(): void;
    isMinimized(): boolean;
    restore(): void;
}

export interface DesktopTray {
    setToolTip(toolTip: string): void;
    setContextMenu(menu: unknown): void;
    on(event: 'click', listener: () => void): unknown;
}

export interface DesktopIpcMain {
    on(channel: string, listener: (event: SenderEvent, value: unknown) => void): unknown;
    handle(channel: string, listener: (event: SenderEvent) => Promise<SignInResult>): void;
}

export interface DesktopElectron {
    app: DesktopApp;
    BrowserWindow: new (options: WindowOptions) => DesktopWindow;
    ipcMain: DesktopIpcMain;
    shell: {openExternal(url: string): Promise<unknown>};
    Menu: {buildFromTemplate(template: DesktopMenuItem[]): unknown; setApplicationMenu(menu: unknown): void};
    Tray: new (image: NativeImage) => DesktopTray;
    nativeImage: {createFromPath(path: string): {resize(options: {width: number; height: number}): NativeImage}};
    nativeTheme: {readonly shouldUseDarkColors: boolean};
    dialog: {showErrorBox(title: string, content: string): void};
    Notification: NotificationClass;
    session: {readonly defaultSession: HardenedSession};
}

export interface DesktopProcess {
    platform: string;
    env: Record<string, string | undefined>;
    resourcesPath: string;
}

export interface StaticHandle {
    server: {close(): unknown};
    port: number;
}

export interface DesktopServer {
    DESKTOP_PORT: number;
    startStaticServer(root: string): Promise<StaticHandle>;
}

export interface DesktopNotifier {
    writeSettings(value: unknown): unknown;
    checkForNewMovies(onClick: MovieClick, force: boolean): Promise<unknown>;
    startNewMoviesNotifier(onClick: MovieClick): () => void;
}

export interface DesktopSignIn {
    readonly available: boolean;
    start(): Promise<SignInResult>;
    cancel(): unknown;
}

export interface DesktopLog {
    warn(...args: unknown[]): void;
}

export interface StartDesktopOptions {
    electron: DesktopElectron;
    processInfo?: DesktopProcess;
    server?: DesktopServer;
    createNotifier?: (options: NotifierOptions) => DesktopNotifier;
    createSignIn?: (options: GoogleSignInOptions) => DesktopSignIn;
    googleClient?: GoogleClient | null;
    dirname?: string;
    log?: DesktopLog;
}

const WINDOW_SIZE = {width: 1280, height: 832, minWidth: 720, minHeight: 480};
const ICON = path.join(__dirname, 'assets', 'icon.png');
const PRELOAD = path.join(__dirname, 'preload.js');
const TRAFFIC_LIGHTS = {x: 18, y: 22};
const TRANSPARENT = '#00000000';

function surfaceColor(dark: boolean): string {
    return dark ? brand.colors.dark.surface : brand.colors.light.surface;
}

function windowChrome(platform: string, dark: boolean): WindowChrome {
    if (platform === 'darwin') {
        return {
            titleBarStyle: 'hiddenInset',
            trafficLightPosition: TRAFFIC_LIGHTS,
            vibrancy: 'under-window',
            visualEffectState: 'active',
            backgroundColor: TRANSPARENT,
        };
    }
    if (platform === 'win32') return {backgroundMaterial: 'acrylic', backgroundColor: TRANSPARENT};
    return {backgroundColor: surfaceColor(dark)};
}

function windowOptions({platform, dark, apiOrigin, appOrigin, show = false, offscreen = false, googleSignIn = false}: WindowOptionsInput) {
    return {
        ...WINDOW_SIZE,
        show,
        title: brand.appName,
        ...(platform === 'darwin' ? {} : {icon: ICON}),
        ...windowChrome(platform, dark),
        webPreferences: {...secureWebPreferences({preload: PRELOAD, apiOrigin, appOrigin, googleSignIn}), ...(offscreen ? {offscreen: true} : {})},
    };
}

function distDirectory(app: Pick<DesktopApp, 'isPackaged'>, processInfo: Pick<DesktopProcess, 'resourcesPath'>, dirname: string): string {
    return app.isPackaged ? path.join(processInfo.resourcesPath, 'dist') : path.join(dirname, '..', 'dist-desktop');
}

function startDesktop({
    electron,
    processInfo = process,
    server = staticServer,
    createNotifier = createNewMoviesNotifier,
    createSignIn = createGoogleSignIn,
    googleClient,
    dirname = __dirname,
    log = console,
}: StartDesktopOptions) {
    const {app, BrowserWindow, ipcMain, shell, Menu, Tray, nativeImage, nativeTheme, dialog, Notification, session} = electron;
    const isDev = !app.isPackaged;
    const isMac = processInfo.platform === 'darwin';
    const hasSingleInstanceLock = app.requestSingleInstanceLock();
    if (!hasSingleInstanceLock) app.quit();

    const configuredApiOrigin = apiOriginFrom(processInfo.env.YIFY_DESKTOP_API_ORIGIN);
    if (configuredApiOrigin === null) log.warn(`[desktop] ignoring YIFY_DESKTOP_API_ORIGIN; using ${CANONICAL_API_ORIGIN}`);
    const apiOrigin = configuredApiOrigin ?? CANONICAL_API_ORIGIN;
    const distDir = distDirectory(app, processInfo, dirname);
    const notifier = createNotifier({Notification, apiOrigin, userDataPath: () => app.getPath('userData')});
    const googleSignIn = createSignIn({
        config: googleClient === undefined ? readGoogleClient(dirname, {log}) : googleClient,
        openExternal: (url) => shell.openExternal(url),
        log,
    });

    let mainWindow: DesktopWindow | null = null;
    let staticHandle: StaticHandle['server'] | null = null;
    let tray: DesktopTray | null = null;
    let currentPort: number | null = null;
    let stopNotifier: (() => void) | null = null;
    let isQuitting = false;
    let creatingWindow: Promise<void> | null = null;
    let startupFailed = false;

    const appOrigin = () => (currentPort === null ? '' : `http://127.0.0.1:${currentPort}`);
    const optionsFor = (show: boolean) => windowOptions({
        platform: processInfo.platform, dark: nativeTheme.shouldUseDarkColors, apiOrigin, appOrigin: appOrigin(), show, googleSignIn: googleSignIn.available,
    });

    function createWindow(): Promise<void> {
        if (mainWindow) return Promise.resolve();
        if (!creatingWindow) {
            creatingWindow = openWindow().finally(() => {
                creatingWindow = null;
            });
        }
        return creatingWindow;
    }

    async function openWindow(): Promise<void> {
        if (!staticHandle) {
            const {server: handle, port} = await server.startStaticServer(distDir);
            staticHandle = handle;
            currentPort = port;
        }

        mainWindow = new BrowserWindow(optionsFor(false));
        mainWindow.once('ready-to-show', () => mainWindow && mainWindow.show());

        mainWindow.on('close', (event) => {
            if (isQuitting) return;
            event.preventDefault();
            mainWindow!.hide();
            if (isMac && app.dock) app.dock.hide();
        });

        mainWindow.on('closed', () => {
            mainWindow = null;
        });

        await mainWindow.loadURL(appOrigin());
    }

    function handleWindowError(error: unknown): void {
        if (startupFailed) return;
        startupFailed = true;
        const message = error && (error as NodeJS.ErrnoException).code === 'EADDRINUSE'
            ? `${brand.appName}'s local port (${server.DESKTOP_PORT}) is already in use. Close the application using it and try again. ${brand.appName} must use the same port to keep your saved data accessible.`
            : `${brand.appName} could not open its window. ${error instanceof Error ? error.message : String(error)}`;
        dialog.showErrorBox(`Unable to start ${brand.appName}`, message);
        app.quit();
    }

    function showWindow(): void {
        if (isMac && app.dock) void app.dock.show();
        if (!mainWindow) {
            void createWindow().catch(handleWindowError);
            return;
        }
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
    }

    async function showMovie(movieId: number | undefined): Promise<void> {
        try {
            if (!mainWindow) await createWindow();
            showWindow();
            if (Number.isSafeInteger(movieId) && (movieId as number) > 0 && currentPort !== null) {
                await mainWindow!.loadURL(`${appOrigin()}/movie/${movieId}`);
            }
        } catch (error) {
            handleWindowError(error);
        }
    }

    function checkNow(): void {
        notifier.checkForNewMovies((id) => void showMovie(id), true).catch((e: unknown) => log.warn('[new-movies] manual check failed', e));
    }

    function quit(): void {
        isQuitting = true;
        app.quit();
    }

    function createTray(): void {
        const icon = nativeImage.createFromPath(ICON).resize({width: 18, height: 18});
        tray = new Tray(icon);
        tray.setToolTip(brand.appName);
        tray.setContextMenu(Menu.buildFromTemplate([
            {label: `Open ${brand.appName}`, click: () => showWindow()},
            {label: 'Check for new movies now', click: () => checkNow()},
            {type: 'separator'},
            {label: 'Quit', click: () => quit()},
        ]));
        tray.on('click', () => showWindow());
    }

    function buildMenu(): unknown {
        const template: DesktopMenuItem[] = [
            ...(isMac
                ? [{
                    label: app.name,
                    submenu: [
                        {role: 'about'},
                        {type: 'separator'},
                        {role: 'hide'},
                        {role: 'hideOthers'},
                        {role: 'unhide'},
                        {type: 'separator'},
                        {role: 'quit'},
                    ],
                }] satisfies DesktopMenuItem[]
                : []),
            {role: 'editMenu'},
            {
                label: 'View',
                submenu: [
                    {role: 'reload'},
                    {role: 'forceReload'},
                    {role: 'toggleDevTools'},
                    {type: 'separator'},
                    {role: 'resetZoom'},
                    {role: 'zoomIn'},
                    {role: 'zoomOut'},
                    {type: 'separator'},
                    {role: 'togglefullscreen'},
                ],
            },
            {role: 'windowMenu'},
        ];
        return Menu.buildFromTemplate(template);
    }

    app.on('web-contents-created', (_event, contents) => {
        hardenWebContents(contents, {
            appOrigin,
            openExternal: (url) => shell.openExternal(url),
            childWindowOptions: () => optionsFor(true),
        });
        applyStaticChrome(contents, {appOrigin, platform: processInfo.platform});
    });

    ipcMain.on(SETTINGS_CHANNEL, (event, value) => {
        if (!isTrustedSender(event, appOrigin())) return;
        notifier.writeSettings(value);
    });

    ipcMain.handle(GOOGLE_SIGN_IN_CHANNEL, async (event) => {
        if (!googleSignIn.available || !isTrustedTopFrame(event, appOrigin())) return {status: 'unavailable'};
        const result = await googleSignIn.start();
        if (result.status === 'ok' && !isTrustedTopFrame(event, appOrigin())) return {status: 'cancelled'};
        return result;
    });

    ipcMain.on(GOOGLE_SIGN_IN_CANCEL_CHANNEL, (event) => {
        if (isTrustedTopFrame(event, appOrigin())) googleSignIn.cancel();
    });

    app.on('second-instance', () => {
        void app.whenReady().then(() => showWindow());
    });

    const ready = app.whenReady().then(async () => {
        if (!hasSingleInstanceLock) return;
        hardenSession(session.defaultSession, appOrigin);
        if (isMac && isDev && app.dock) app.dock.setIcon(ICON);
        Menu.setApplicationMenu(buildMenu());
        await createWindow();
        createTray();
        stopNotifier = notifier.startNewMoviesNotifier((id) => void showMovie(id));
        app.on('activate', () => {
            showWindow();
        });
    }).catch(handleWindowError);

    app.on('window-all-closed', () => {
    });

    app.on('before-quit', () => {
        isQuitting = true;
    });

    app.on('quit', () => {
        googleSignIn.cancel();
        if (stopNotifier) stopNotifier();
        if (staticHandle) staticHandle.close();
    });

    return {ready, appOrigin, apiOrigin, distDir, showMovie, checkNow};
}

const desktopApp = {WINDOW_SIZE, distDirectory, startDesktop, surfaceColor, windowOptions};

module.exports = desktopApp;

export type AppModule = typeof desktopApp;
export type WindowOptions = ReturnType<typeof windowOptions>;
export type Desktop = ReturnType<typeof startDesktop>;

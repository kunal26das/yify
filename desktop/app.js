const path = require('path');
const brand = require('../config/brand.json');
const staticServer = require('./static-server');
const {readGoogleClient} = require('./google-config');
const {createGoogleSignIn} = require('./google-sign-in');
const {createNewMoviesNotifier} = require('./new-movies-notifier');
const {applyStaticChrome} = require('./static-chrome');
const {
    CANONICAL_API_ORIGIN, GOOGLE_SIGN_IN_CANCEL_CHANNEL, GOOGLE_SIGN_IN_CHANNEL, SETTINGS_CHANNEL,
    apiOriginFrom, hardenSession, hardenWebContents, isTrustedSender, isTrustedTopFrame, secureWebPreferences,
} = require('./security');

const WINDOW_SIZE = {width: 1280, height: 832, minWidth: 720, minHeight: 480};
const ICON = path.join(__dirname, 'assets', 'icon.png');
const PRELOAD = path.join(__dirname, 'preload.js');
const TRAFFIC_LIGHTS = {x: 18, y: 22};
const TRANSPARENT = '#00000000';

function surfaceColor(dark) {
    return dark ? brand.colors.dark.surface : brand.colors.light.surface;
}

function windowChrome(platform, dark) {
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

function windowOptions({platform, dark, apiOrigin, appOrigin, show = false, offscreen = false, googleSignIn = false}) {
    return {
        ...WINDOW_SIZE,
        show,
        title: brand.appName,
        ...(platform === 'darwin' ? {} : {icon: ICON}),
        ...windowChrome(platform, dark),
        webPreferences: {...secureWebPreferences({preload: PRELOAD, apiOrigin, appOrigin, googleSignIn}), ...(offscreen ? {offscreen: true} : {})},
    };
}

function distDirectory(app, processInfo, dirname) {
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
}) {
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

    let mainWindow = null;
    let staticHandle = null;
    let tray = null;
    let currentPort = null;
    let stopNotifier = null;
    let isQuitting = false;
    let creatingWindow = null;
    let startupFailed = false;

    const appOrigin = () => (currentPort === null ? '' : `http://127.0.0.1:${currentPort}`);
    const optionsFor = (show) => windowOptions({
        platform: processInfo.platform, dark: nativeTheme.shouldUseDarkColors, apiOrigin, appOrigin: appOrigin(), show, googleSignIn: googleSignIn.available,
    });

    function createWindow() {
        if (mainWindow) return Promise.resolve();
        if (!creatingWindow) {
            creatingWindow = openWindow().finally(() => {
                creatingWindow = null;
            });
        }
        return creatingWindow;
    }

    async function openWindow() {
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
            mainWindow.hide();
            if (isMac && app.dock) app.dock.hide();
        });

        mainWindow.on('closed', () => {
            mainWindow = null;
        });

        await mainWindow.loadURL(appOrigin());
    }

    function handleWindowError(error) {
        if (startupFailed) return;
        startupFailed = true;
        const message = error && error.code === 'EADDRINUSE'
            ? `${brand.appName}'s local port (${server.DESKTOP_PORT}) is already in use. Close the application using it and try again. ${brand.appName} must use the same port to keep your saved data accessible.`
            : `${brand.appName} could not open its window. ${error instanceof Error ? error.message : String(error)}`;
        dialog.showErrorBox(`Unable to start ${brand.appName}`, message);
        app.quit();
    }

    function showWindow() {
        if (isMac && app.dock) void app.dock.show();
        if (!mainWindow) {
            void createWindow().catch(handleWindowError);
            return;
        }
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
    }

    async function showMovie(movieId) {
        try {
            if (!mainWindow) await createWindow();
            showWindow();
            if (Number.isSafeInteger(movieId) && movieId > 0 && currentPort !== null) {
                await mainWindow.loadURL(`${appOrigin()}/movie/${movieId}`);
            }
        } catch (error) {
            handleWindowError(error);
        }
    }

    function checkNow() {
        notifier.checkForNewMovies((id) => void showMovie(id), true).catch((e) => log.warn('[new-movies] manual check failed', e));
    }

    function quit() {
        isQuitting = true;
        app.quit();
    }

    function createTray() {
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

    function buildMenu() {
        const template = [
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
                }]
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

module.exports = {WINDOW_SIZE, distDirectory, startDesktop, surfaceColor, windowOptions};

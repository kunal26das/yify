const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const {test} = require('node:test');
const {distDirectory, startDesktop, windowOptions} = require('./app');
const {DESKTOP_PORT} = require('./static-server');

const flush = () => new Promise((resolve) => setImmediate(resolve));
const APP = `http://127.0.0.1:${DESKTOP_PORT}`;
const CLIENT = {clientId: '000000000000-fakedesktopclientfortests.apps.googleusercontent.com', clientSecret: 'fake-desktop-client-secret-for-tests'};
const SIGN_IN = 'yify:google-sign-in';
const CANCEL_SIGN_IN = 'yify:google-sign-in-cancel';

function topFrame(url = `${APP}/you`) {
    return {senderFrame: {url, parent: null}};
}

async function waitFor(check, label) {
    const deadline = Date.now() + 5000;
    while (!check()) {
        if (Date.now() > deadline) throw new Error(`timed out waiting for ${label}`);
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
}

function launchDesktop({ownsLock = true, startServer, env = {}, platform = 'linux', packaged = false, googleClient, createSignIn} = {}) {
    const app = new EventEmitter();
    const windows = [];
    const serverCalls = [];
    const errors = [];
    const warnings = [];
    const written = [];
    const checks = [];
    const opened = [];
    const notifierOptions = [];
    const menus = {};
    const permissionHandlers = {};
    let quits = 0;
    let trays = 0;
    let stops = 0;
    let closes = 0;
    let finishReady;
    const ready = new Promise((resolve) => {
        finishReady = resolve;
    });
    app.isPackaged = packaged;
    app.name = 'Yify';
    app.requestSingleInstanceLock = () => ownsLock;
    app.whenReady = () => ready;
    app.quit = () => {
        quits += 1;
    };
    app.getPath = (name) => `/user/${name}`;

    class BrowserWindow extends EventEmitter {
        constructor(options) {
            super();
            this.options = options;
            this.urls = [];
            this.shows = 0;
            this.hides = 0;
            this.focuses = 0;
            this.webContents = new EventEmitter();
            windows.push(this);
        }
        async loadURL(url) {
            this.urls.push(url);
        }
        show() {
            this.shows += 1;
        }
        hide() {
            this.hides += 1;
        }
        focus() {
            this.focuses += 1;
        }
        isMinimized() {
            return false;
        }
    }

    class Tray extends EventEmitter {
        constructor() {
            super();
            trays += 1;
        }
        setToolTip(value) {
            this.tooltip = value;
        }
        setContextMenu(menu) {
            menus.tray = menu;
        }
    }

    const ipcMain = new EventEmitter();
    const invokeHandlers = new Map();
    ipcMain.handle = (channel, handler) => {
        assert.equal(invokeHandlers.has(channel), false, `${channel} is handled once`);
        invokeHandlers.set(channel, handler);
    };
    const electron = {
        app,
        BrowserWindow,
        ipcMain,
        shell: {openExternal: async (url) => opened.push(url)},
        Menu: {
            setApplicationMenu: (menu) => {
                menus.app = menu;
            },
            buildFromTemplate: (items) => items,
        },
        Tray,
        nativeImage: {createFromPath: () => ({resize: () => ({})})},
        nativeTheme: {shouldUseDarkColors: true},
        dialog: {showErrorBox: (...args) => errors.push(args)},
        Notification: class {},
        session: {
            defaultSession: {
                setPermissionRequestHandler: (handler) => {
                    permissionHandlers.request = handler;
                },
                setPermissionCheckHandler: (handler) => {
                    permissionHandlers.check = handler;
                },
            },
        },
    };

    let clickHandler = null;
    const desktop = startDesktop({
        electron,
        processInfo: {platform, env, resourcesPath: '/Applications/Yify.app/Contents/Resources'},
        dirname: '/repo/desktop',
        googleClient,
        ...(createSignIn ? {createSignIn} : {}),
        log: {warn: (...args) => warnings.push(args.join(' '))},
        server: {
            DESKTOP_PORT,
            startStaticServer: async (...args) => {
                serverCalls.push(args);
                if (startServer) return startServer();
                return {server: {close: () => {
                    closes += 1;
                }}, port: DESKTOP_PORT};
            },
        },
        createNotifier: (options) => {
            notifierOptions.push(options);
            return {
                writeSettings: (value) => written.push(value),
                checkForNewMovies: async (onClick, force) => {
                    checks.push(force);
                    clickHandler = onClick;
                    return 0;
                },
                startNewMoviesNotifier: (onClick) => {
                    clickHandler = onClick;
                    return () => {
                        stops += 1;
                    };
                },
            };
        },
    });

    return {
        app, desktop, windows, serverCalls, errors, warnings, written, checks, opened, notifierOptions, menus, permissionHandlers, ipcMain, finishReady,
        click: (id) => clickHandler(id),
        invoke: async (channel, event) => invokeHandlers.get(channel)(event),
        get quits() {
            return quits;
        },
        get trays() {
            return trays;
        },
        get stops() {
            return stops;
        },
        get closes() {
            return closes;
        },
    };
}

test('a second desktop process quits before starting a server or opening a window', async () => {
    const desktop = launchDesktop({ownsLock: false});
    desktop.finishReady();
    await flush();
    assert.equal(desktop.quits, 1);
    assert.equal(desktop.serverCalls.length, 0);
    assert.equal(desktop.windows.length, 0);
    assert.equal(desktop.trays, 0);
});

test('second-instance requests share startup and reopening reuses the same server', async () => {
    let finishServer;
    const serverStarted = new Promise((resolve) => {
        finishServer = resolve;
    });
    const desktop = launchDesktop({startServer: () => serverStarted});
    desktop.finishReady();
    await flush();
    desktop.app.emit('second-instance');
    await flush();
    assert.equal(desktop.serverCalls.length, 1);
    assert.deepEqual(desktop.serverCalls[0], ['/repo/dist-desktop'], 'production uses the stable default port');

    finishServer({server: {close() {}}, port: DESKTOP_PORT});
    await flush();
    assert.equal(desktop.windows.length, 1);
    desktop.app.emit('second-instance');
    await flush();
    assert.equal(desktop.windows[0].focuses, 1);

    desktop.windows[0].emit('closed');
    desktop.app.emit('activate');
    await flush();
    assert.equal(desktop.windows.length, 2);
    assert.equal(desktop.serverCalls.length, 1);
    assert.equal(desktop.windows[1].urls[0], desktop.windows[0].urls[0]);
});

test('an occupied desktop port shows one actionable error and quits without a fallback origin', async () => {
    const desktop = launchDesktop({
        startServer: async () => {
            throw Object.assign(new Error('Address in use'), {code: 'EADDRINUSE'});
        },
    });
    desktop.finishReady();
    desktop.app.emit('second-instance');
    await flush();
    await flush();
    assert.equal(desktop.serverCalls.length, 1);
    assert.equal(desktop.windows.length, 0);
    assert.equal(desktop.trays, 0);
    assert.equal(desktop.quits, 1);
    assert.equal(desktop.errors.length, 1);
    assert.equal(desktop.errors[0][0], 'Unable to start Yify');
    assert.match(desktop.errors[0][1], /already in use/);
    assert.match(desktop.errors[0][1], new RegExp(String(DESKTOP_PORT)));
});

test('the window loads the local app hidden until ready, hardened and on the brand surface', async () => {
    const desktop = launchDesktop();
    desktop.finishReady();
    await flush();
    const [window] = desktop.windows;
    assert.deepEqual(window.urls, [APP]);
    assert.equal(window.options.show, false);
    assert.equal(window.options.title, 'Yify');
    assert.equal(window.options.backgroundColor, '#0B0D13');
    assert.equal(window.options.width, 1280);
    assert.equal(window.options.height, 832);
    assert.equal(window.options.minWidth, 720);
    assert.equal(window.options.minHeight, 480);
    assert.equal(window.options.webPreferences.contextIsolation, true);
    assert.equal(window.options.webPreferences.sandbox, true);
    assert.equal(window.options.webPreferences.nodeIntegration, false);
    assert.equal(window.options.webPreferences.preload, path.join(__dirname, 'preload.js'));
    assert.deepEqual(window.options.webPreferences.additionalArguments, ['--yify-api-origin=https://yify.expo.app', `--yify-app-origin=${APP}`]);
    assert.equal(window.shows, 0);
    window.emit('ready-to-show');
    assert.equal(window.shows, 1);
    assert.equal(typeof desktop.permissionHandlers.request, 'function');
    assert.equal(typeof desktop.permissionHandlers.check, 'function');
});

test('closing hides the window to the tray until the app quits', async () => {
    const desktop = launchDesktop({platform: 'darwin'});
    let dockHides = 0;
    desktop.app.dock = {hide: () => {
        dockHides += 1;
    }, show: async () => undefined, setIcon: () => undefined};
    desktop.finishReady();
    await flush();
    const [window] = desktop.windows;
    let prevented = false;
    window.emit('close', {preventDefault: () => {
        prevented = true;
    }});
    assert.equal(prevented, true);
    assert.equal(window.hides, 1);
    assert.equal(dockHides, 1);
    desktop.app.emit('before-quit');
    let preventedOnQuit = false;
    window.emit('close', {preventDefault: () => {
        preventedOnQuit = true;
    }});
    assert.equal(preventedOnQuit, false);
    desktop.app.emit('quit');
    assert.equal(desktop.stops, 1);
    assert.equal(desktop.closes, 1);
});

test('the tray and the application menu keep v1 entries', async () => {
    const desktop = launchDesktop({platform: 'darwin'});
    desktop.finishReady();
    await flush();
    assert.deepEqual(desktop.menus.tray.map((item) => item.label ?? item.type), ['Open Yify', 'Check for new movies now', 'separator', 'Quit']);
    desktop.menus.tray[1].click();
    assert.deepEqual(desktop.checks, [true]);
    assert.deepEqual(desktop.menus.app.map((item) => item.label ?? item.role), ['Yify', 'editMenu', 'View', 'windowMenu']);
    assert.deepEqual(desktop.menus.app[2].submenu.map((item) => item.role ?? item.type),
        ['reload', 'forceReload', 'toggleDevTools', 'separator', 'resetZoom', 'zoomIn', 'zoomOut', 'separator', 'togglefullscreen']);
    desktop.menus.tray[3].click();
    assert.equal(desktop.quits, 1);
});

test('a notification click opens the v1 movie link in the window', async () => {
    const desktop = launchDesktop();
    desktop.finishReady();
    await flush();
    desktop.click(80691);
    await flush();
    assert.deepEqual(desktop.windows[0].urls, [APP, `${APP}/movie/80691`]);
    desktop.click(undefined);
    await flush();
    assert.equal(desktop.windows[0].urls.length, 2);
});

test('every web contents gets the navigation allowlist', async () => {
    const desktop = launchDesktop();
    desktop.finishReady();
    await flush();
    const contents = new EventEmitter();
    contents.setWindowOpenHandler = (handler) => {
        contents.openHandler = handler;
    };
    desktop.app.emit('web-contents-created', {}, contents);
    const outside = {url: 'https://www.themoviedb.org/', isMainFrame: true, preventDefault() {
        this.prevented = true;
    }};
    contents.emit('will-navigate', outside);
    assert.equal(outside.prevented, true);
    assert.deepEqual(contents.openHandler({url: 'https://www.youtube.com/watch?v=abc'}), {action: 'deny'});
    await flush();
    assert.deepEqual(desktop.opened, ['https://www.themoviedb.org/', 'https://www.youtube.com/watch?v=abc']);
    assert.equal(contents.openHandler({url: `${APP}/library`}).action, 'allow');
});

test('without a Google client the window offers no sign-in and the channel refuses to start one', async () => {
    const desktop = launchDesktop();
    desktop.finishReady();
    await flush();
    assert.deepEqual(desktop.windows[0].options.webPreferences.additionalArguments, ['--yify-api-origin=https://yify.expo.app', `--yify-app-origin=${APP}`]);
    assert.deepEqual(await desktop.invoke(SIGN_IN, topFrame()), {status: 'unavailable'});
    desktop.ipcMain.emit(CANCEL_SIGN_IN, topFrame());
    assert.deepEqual(desktop.opened, []);
    assert.deepEqual(desktop.warnings, []);
});

test('with a Google client only the app top frame can start or cancel sign-in, and the token goes back only to it', async () => {
    const starts = [];
    const cancels = [];
    const configs = [];
    const createSignIn = ({config, openExternal, log}) => {
        configs.push({config, openExternal: typeof openExternal, log: typeof log.warn});
        return {
            available: config !== null,
            start: () => new Promise((resolve) => starts.push(resolve)),
            cancel: () => {
                cancels.push(true);
                return true;
            },
        };
    };
    const desktop = launchDesktop({googleClient: CLIENT, createSignIn});
    desktop.finishReady();
    await flush();
    assert.deepEqual(configs, [{config: CLIENT, openExternal: 'function', log: 'function'}]);
    assert.deepEqual(desktop.windows[0].options.webPreferences.additionalArguments, ['--yify-api-origin=https://yify.expo.app', `--yify-app-origin=${APP}`, '--yify-google-sign-in=1']);

    for (const event of [topFrame('https://evil.example/'), topFrame('http://localhost:41783/you'), {senderFrame: {url: `${APP}/you`, parent: {url: APP}}}, {senderFrame: null}, {}]) {
        assert.deepEqual(await desktop.invoke(SIGN_IN, event), {status: 'unavailable'});
    }
    assert.equal(starts.length, 0);

    const trusted = desktop.invoke(SIGN_IN, topFrame());
    await flush();
    assert.equal(starts.length, 1);
    starts[0]({status: 'ok', idToken: 'header.payload.signature'});
    assert.deepEqual(await trusted, {status: 'ok', idToken: 'header.payload.signature'});

    const moved = topFrame();
    const leaving = desktop.invoke(SIGN_IN, moved);
    await flush();
    moved.senderFrame.url = 'https://evil.example/';
    starts[1]({status: 'ok', idToken: 'header.payload.signature'});
    assert.deepEqual(await leaving, {status: 'cancelled'}, 'a page that left the app never receives the token');

    const gone = {senderFrame: {url: `${APP}/you`, parent: null}};
    const destroyed = desktop.invoke(SIGN_IN, gone);
    await flush();
    gone.senderFrame = null;
    starts[2]({status: 'timeout'});
    assert.deepEqual(await destroyed, {status: 'timeout'});

    desktop.ipcMain.emit(CANCEL_SIGN_IN, topFrame('https://evil.example/'));
    desktop.ipcMain.emit(CANCEL_SIGN_IN, {senderFrame: {url: `${APP}/you`, parent: {url: APP}}});
    assert.equal(cancels.length, 0);
    desktop.ipcMain.emit(CANCEL_SIGN_IN, topFrame());
    assert.equal(cancels.length, 1);
    desktop.app.emit('quit');
    assert.equal(cancels.length, 2, 'quitting closes any open sign-in');
});

test('the real browser flow opens Google outside the app, listens on loopback and stops when cancelled', async () => {
    const desktop = launchDesktop({googleClient: CLIENT});
    desktop.finishReady();
    await flush();
    const pending = desktop.invoke(SIGN_IN, topFrame());
    await waitFor(() => desktop.opened.length === 1, 'the browser');
    const consent = new URL(desktop.opened[0]);
    assert.equal(`${consent.origin}${consent.pathname}`, 'https://accounts.google.com/o/oauth2/v2/auth');
    assert.equal(consent.searchParams.get('client_id'), CLIENT.clientId);
    assert.equal(consent.searchParams.get('client_secret'), null);
    const redirect = new URL(consent.searchParams.get('redirect_uri'));
    assert.equal(redirect.hostname, '127.0.0.1');
    assert.equal((await fetch(`${redirect.origin}/?code=forged`)).status, 400);
    assert.deepEqual(await desktop.invoke(SIGN_IN, topFrame()), {status: 'busy'});
    assert.equal(desktop.opened.length, 1);
    desktop.ipcMain.emit(CANCEL_SIGN_IN, topFrame());
    assert.deepEqual(await pending, {status: 'cancelled'});
    await assert.rejects(fetch(`${redirect.origin}/`));
    assert.deepEqual(desktop.warnings, []);
});

test('on macOS every page the app opens gets the static page title bar chrome', async () => {
    const desktop = launchDesktop({platform: 'darwin'});
    desktop.app.dock = {hide: () => undefined, show: async () => undefined, setIcon: () => undefined};
    desktop.finishReady();
    await flush();
    const contents = new EventEmitter();
    contents.setWindowOpenHandler = () => undefined;
    contents.getURL = () => `${APP}/privacy`;
    const injected = [];
    contents.insertCSS = async (css) => injected.push(['css', css]);
    contents.executeJavaScript = async (code) => injected.push(['js', code]);
    desktop.app.emit('web-contents-created', {}, contents);
    contents.emit('dom-ready');
    await flush();
    await flush();
    assert.deepEqual(injected.map(([kind]) => kind), ['css', 'js']);
    assert.match(injected[0][1], /-webkit-app-region:drag/);
});

test('notification settings are accepted only from the app origin', async () => {
    const desktop = launchDesktop();
    desktop.finishReady();
    await flush();
    desktop.ipcMain.emit('yify:notification-settings', {senderFrame: {url: `${APP}/settings`}}, '{"enabled":false}');
    desktop.ipcMain.emit('yify:notification-settings', {senderFrame: {url: 'https://www.youtube-nocookie.com/embed/x'}}, '{"enabled":true}');
    desktop.ipcMain.emit('yify:notification-settings', {senderFrame: null}, '{"enabled":true}');
    assert.deepEqual(desktop.written, ['{"enabled":false}']);
});

test('the API origin can point at a test server, and unsafe overrides fall back to the canonical site', async () => {
    const local = launchDesktop({env: {YIFY_DESKTOP_API_ORIGIN: 'http://127.0.0.1:18790'}});
    assert.equal(local.desktop.apiOrigin, 'http://127.0.0.1:18790');
    const unsafe = launchDesktop({env: {YIFY_DESKTOP_API_ORIGIN: 'http://evil.example'}});
    assert.equal(unsafe.desktop.apiOrigin, 'https://yify.expo.app');
    assert.match(unsafe.warnings[0], /ignoring YIFY_DESKTOP_API_ORIGIN/);
});

test('the notifier reads the newest movies through the same API origin as the window', () => {
    const local = launchDesktop({env: {YIFY_DESKTOP_API_ORIGIN: 'http://127.0.0.1:18790'}});
    assert.equal(local.notifierOptions.length, 1);
    assert.equal(local.notifierOptions[0].apiOrigin, 'http://127.0.0.1:18790');
    assert.equal(local.notifierOptions[0].userDataPath(), '/user/userData');
    const canonical = launchDesktop();
    assert.equal(canonical.notifierOptions[0].apiOrigin, 'https://yify.expo.app');
});

test('macOS gets the hidden inset title bar with vibrancy, Windows gets acrylic and Linux keeps the brand surface', () => {
    const options = (platform, dark = true) => windowOptions({platform, dark, apiOrigin: 'https://yify.expo.app', appOrigin: APP});
    const mac = options('darwin');
    assert.equal(mac.titleBarStyle, 'hiddenInset');
    assert.deepEqual(mac.trafficLightPosition, {x: 18, y: 22});
    assert.equal(mac.vibrancy, 'under-window');
    assert.equal(mac.visualEffectState, 'active');
    assert.equal(mac.backgroundColor, '#00000000');
    assert.equal(mac.icon, undefined);
    assert.equal(mac.backgroundMaterial, undefined);
    const windows = options('win32', false);
    assert.equal(windows.backgroundMaterial, 'acrylic');
    assert.equal(windows.backgroundColor, '#00000000');
    assert.equal(windows.icon, path.join(__dirname, 'assets', 'icon.png'));
    assert.equal(windows.titleBarStyle, undefined);
    assert.equal(windows.vibrancy, undefined);
    const linux = options('linux', false);
    assert.equal(linux.backgroundColor, '#F5F6F9');
    assert.equal(options('linux').backgroundColor, '#0B0D13');
    for (const key of ['titleBarStyle', 'trafficLightPosition', 'vibrancy', 'visualEffectState', 'backgroundMaterial']) assert.equal(linux[key], undefined, key);
    for (const value of [mac, windows, linux]) {
        assert.equal(value.width, 1280);
        assert.equal(value.webPreferences.sandbox, true);
        assert.equal(value.webPreferences.contextIsolation, true);
    }
});

test('a macOS launch opens the window with the restored chrome', async () => {
    const desktop = launchDesktop({platform: 'darwin'});
    desktop.app.dock = {hide: () => undefined, show: async () => undefined, setIcon: () => undefined};
    desktop.finishReady();
    await flush();
    const [window] = desktop.windows;
    assert.equal(window.options.titleBarStyle, 'hiddenInset');
    assert.equal(window.options.vibrancy, 'under-window');
    assert.equal(window.options.backgroundColor, '#00000000');
});

test('packaged builds serve the export from resources and development serves dist-desktop', () => {
    const processInfo = {resourcesPath: '/Applications/Yify.app/Contents/Resources'};
    assert.equal(distDirectory({isPackaged: true}, processInfo, '/repo/desktop'), '/Applications/Yify.app/Contents/Resources/dist');
    assert.equal(distDirectory({isPackaged: false}, processInfo, '/repo/desktop'), '/repo/dist-desktop');
    const light = windowOptions({platform: 'linux', dark: false, apiOrigin: 'https://yify.expo.app', appOrigin: APP, offscreen: true});
    assert.equal(light.backgroundColor, '#F5F6F9');
    assert.equal(light.icon, path.join(__dirname, 'assets', 'icon.png'));
    assert.equal(light.webPreferences.offscreen, true);
});

test('the desktop icon is the approved app icon', () => {
    assert.deepEqual(fs.readFileSync(path.join(__dirname, 'assets', 'icon.png')), fs.readFileSync(path.join(__dirname, '..', 'public', 'icons', 'icon-512.png')));
});

test('the desktop package ships the main process, brand and headers, but no node_modules, tests or screenshot tool', async () => {
    const config = require('../electron-builder.cjs');
    assert.equal(config.productName, 'Yify');
    assert.equal(config.extraMetadata.main, 'desktop/main.js');
    assert.deepEqual(config.files, ['desktop/**/*', '!desktop/**/*.test.cjs', '!desktop/screenshot.js', 'config/brand.json', 'config/webHeaders.cjs', 'package.json']);
    assert.deepEqual(config.extraResources, [{from: 'dist-desktop', to: 'dist'}]);
    assert.equal(config.directories.output, 'desktop-dist');
    assert.equal(await config.beforeBuild(), false);
});

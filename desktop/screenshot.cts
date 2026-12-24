import type {AppModule} from './app.cts';
import type {SecurityModule} from './security.cts';
import type {StaticChromeModule} from './static-chrome.cts';
import type {StaticServerModule} from './static-server.cts';

declare const setTimeout: (callback: () => void, delay: number) => NodeJS.Timeout;

interface DomState {
    url?: string;
    title?: string;
    rootChildren?: number;
    bodyTextLen?: number;
    imgCount?: number;
    desktop?: boolean;
    apiOrigin?: string | null;
}

function abort(label: string, error: unknown): void {
    console.error(label, error instanceof Error ? error.stack || error.message : String(error));
    process.exit(1);
}

process.on('uncaughtException', (error) => abort('SCREENSHOT_UNCAUGHT', error));
process.on('unhandledRejection', (reason) => abort('SCREENSHOT_UNHANDLED_REJECTION', reason));

const {app, BrowserWindow, nativeTheme}: typeof import('electron') = require('electron');
const fs: typeof import('fs') = require('fs');
const os: typeof import('os') = require('os');
const path: typeof import('path') = require('path');
const {startStaticServer}: StaticServerModule = require('./static-server.cts');
const {windowOptions, WINDOW_SIZE}: AppModule = require('./app.cts');
const {applyStaticChrome}: StaticChromeModule = require('./static-chrome.cts');
const {CANONICAL_API_ORIGIN, apiOriginFrom, hardenWebContents}: SecurityModule = require('./security.cts');

const SHOT = process.env.SHOT_PATH || path.join(os.tmpdir(), 'yify-desktop.png');
const NAV = process.env.NAV;
const ROUTE = process.env.SHOT_ROUTE || '/';
const DIST = process.env.DIST || path.join(__dirname, '..', 'dist-desktop');
const API_ORIGIN = apiOriginFrom(process.env.YIFY_DESKTOP_API_ORIGIN) ?? CANONICAL_API_ORIGIN;
const RENDER_TIMEOUT_MS = 20000;
const RUN_TIMEOUT_MS = 90000;

if (process.env.YIFY_DESKTOP_OFFLINE === '1') {
    app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND , EXCLUDE 127.0.0.1');
}

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'yify-desktop-shot-'));
app.setPath('userData', PROFILE);

if (app.dock) app.dock.hide();
setTimeout(() => {
    console.error('SCREENSHOT_TIMEOUT');
    app.exit(1);
}, RUN_TIMEOUT_MS).unref();

app.whenReady().then(async () => {
    if (app.dock) app.dock.hide();
    const {server, port} = await startStaticServer(DIST, 0);
    const appOrigin = `http://127.0.0.1:${port}`;
    const finish = (code: number) => {
        server.close();
        fs.rmSync(PROFILE, {recursive: true, force: true});
        app.exit(code);
    };

    const win = new BrowserWindow(windowOptions({
        platform: process.platform, dark: nativeTheme.shouldUseDarkColors, apiOrigin: API_ORIGIN, appOrigin, show: false, offscreen: true,
    }));
    hardenWebContents(win.webContents, {
        appOrigin: () => appOrigin,
        openExternal: (url) => console.log('EXTERNAL', url),
        childWindowOptions: () => ({show: false}),
    });
    applyStaticChrome(win.webContents, {appOrigin: () => appOrigin, platform: process.platform});

    win.webContents.on('console-message', (event) => {
        if (event.level === 'error' || event.level === 'warning') console.log('CONSOLE', event.level, event.message);
    });

    win.webContents.on('did-fail-load', (_event, code, description, url, isMainFrame) => {
        if (!isMainFrame) return;
        console.log('FAIL_LOAD', code, description, url);
        finish(1);
    });

    await win.loadURL(`${appOrigin}${ROUTE}`);

    const state = (): Promise<DomState> => win.webContents.executeJavaScript(`(() => {
        const root = document.getElementById('root');
        return {
            url: location.pathname,
            title: document.title,
            rootChildren: root ? root.childElementCount : -1,
            bodyTextLen: document.body.innerText.trim().length,
            imgCount: document.querySelectorAll('img').length,
            desktop: Boolean(window.yifyDesktop && window.yifyDesktop.isDesktop),
            apiOrigin: window.yifyDesktop ? window.yifyDesktop.apiOrigin : null,
        };
    })()`);

    const waitForRender = async () => {
        const deadline = Date.now() + RENDER_TIMEOUT_MS;
        let info: DomState = {};
        while (Date.now() < deadline) {
            info = await state();
            if (info.rootChildren! > 0 && info.bodyTextLen! > 0) break;
            await delay(500);
        }
        return info;
    };

    let info = await waitForRender();
    await delay(Number(process.env.SHOT_SETTLE_MS || 4000));

    if (NAV === 'movie') {
        const clicked: unknown = await win.webContents.executeJavaScript(`(() => {
            const link = document.querySelector('a[href*="/movie/"]');
            if (link) { link.click(); return 'link:' + link.getAttribute('href'); }
            return 'NO_TARGET';
        })()`);
        console.log('NAV_CLICK', clicked);
        await delay(Number(process.env.SHOT_SETTLE_MS || 4000));
    }

    info = await state();
    const image = await win.webContents.capturePage({x: 0, y: 0, width: WINDOW_SIZE.width, height: WINDOW_SIZE.height});
    fs.mkdirSync(path.dirname(SHOT), {recursive: true});
    fs.writeFileSync(SHOT, image.toPNG());
    console.log('DOM_STATE', JSON.stringify(info));
    console.log('SCREENSHOT', SHOT, JSON.stringify(image.getSize()));
    finish(0);
}).catch((error) => {
    console.error('SCREENSHOT_FAILED', error);
    app.exit(1);
});

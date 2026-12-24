import type {SecurityModule} from './security.cts';

const {isAppUrl}: SecurityModule = require('./security.cts');

const DRAG_REGION_HEIGHT = 48;
const STATIC_PAGE_ATTRIBUTE = 'data-desktop-static';
const DRAG_REGION_CLASS = 'yify-drag-region';

const STATIC_PAGE_CSS = [
    `html[${STATIC_PAGE_ATTRIBUTE}] .${DRAG_REGION_CLASS}{position:fixed;top:0;left:0;right:0;height:${DRAG_REGION_HEIGHT}px;`,
    '-webkit-app-region:drag;app-region:drag;z-index:2147483647;background:transparent;pointer-events:auto}',
    `html[${STATIC_PAGE_ATTRIBUTE}] body{padding-top:${DRAG_REGION_HEIGHT}px}`,
].join('');

const MARK_STATIC_PAGE = `(() => {
    const root = document.documentElement;
    if (!root || !document.body || document.getElementById('root') !== null) return false;
    if (!root.hasAttribute('${STATIC_PAGE_ATTRIBUTE}')) {
        const strip = document.createElement('div');
        strip.className = '${DRAG_REGION_CLASS}';
        strip.setAttribute('aria-hidden', 'true');
        document.body.prepend(strip);
        root.setAttribute('${STATIC_PAGE_ATTRIBUTE}', '');
    }
    return true;
})()`;

export interface StaticChromeContents {
    on(event: 'dom-ready', listener: () => void): unknown;
    getURL(): string;
    insertCSS(css: string): Promise<unknown>;
    executeJavaScript(code: string): Promise<unknown>;
}

interface StaticChromeOptions {
    appOrigin: () => string;
    platform: string;
}

function applyStaticChrome(contents: StaticChromeContents, {appOrigin, platform}: StaticChromeOptions): void {
    if (platform !== 'darwin') return;
    contents.on('dom-ready', () => {
        if (!isAppUrl(contents.getURL(), appOrigin())) return;
        void Promise.resolve()
            .then(() => contents.insertCSS(STATIC_PAGE_CSS))
            .then(() => contents.executeJavaScript(MARK_STATIC_PAGE))
            .catch(() => undefined);
    });
}

const staticChrome = {DRAG_REGION_HEIGHT, MARK_STATIC_PAGE, STATIC_PAGE_CSS, applyStaticChrome};

module.exports = staticChrome;

export type StaticChromeModule = typeof staticChrome;

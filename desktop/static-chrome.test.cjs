const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const {test} = require('node:test');
const vm = require('node:vm');
const {DRAG_REGION_HEIGHT, MARK_STATIC_PAGE, STATIC_PAGE_CSS, applyStaticChrome} = require('./static-chrome');

const APP = 'http://127.0.0.1:41783';
const flush = () => new Promise((resolve) => setImmediate(resolve));

function fakeDocument({spa = false} = {}) {
    const attributes = new Map();
    const children = [];
    const root = {
        hasAttribute: (name) => attributes.has(name),
        setAttribute: (name, value) => attributes.set(name, value),
    };
    const body = {
        prepend: (node) => children.unshift(node),
    };
    return {
        attributes,
        children,
        document: {
            documentElement: root,
            body,
            getElementById: (id) => (spa && id === 'root' ? {} : null),
            createElement: (tag) => {
                const nodeAttributes = new Map();
                return {tag, className: '', attributes: nodeAttributes, setAttribute: (name, value) => nodeAttributes.set(name, value)};
            },
        },
    };
}

function fakeContents(url) {
    const contents = new EventEmitter();
    contents.css = [];
    contents.scripts = [];
    contents.url = url;
    contents.getURL = () => contents.url;
    contents.insertCSS = async (css) => {
        contents.css.push(css);
        return 'key';
    };
    contents.executeJavaScript = async (code) => {
        contents.scripts.push(code);
        return true;
    };
    return contents;
}

test('a static page gets one hidden drag strip and is marked, and the app shell is left alone', () => {
    const page = fakeDocument();
    assert.equal(vm.runInNewContext(MARK_STATIC_PAGE, {document: page.document}), true);
    assert.equal(vm.runInNewContext(MARK_STATIC_PAGE, {document: page.document}), true);
    assert.equal(page.children.length, 1, 'running twice adds one strip');
    assert.equal(page.children[0].tag, 'div');
    assert.equal(page.children[0].className, 'yify-drag-region');
    assert.equal(page.children[0].attributes.get('aria-hidden'), 'true');
    assert.ok(page.attributes.has('data-desktop-static'));

    const shell = fakeDocument({spa: true});
    assert.equal(vm.runInNewContext(MARK_STATIC_PAGE, {document: shell.document}), false);
    assert.equal(shell.children.length, 0);
    assert.equal(shell.attributes.size, 0);
});

test('the strip covers the macOS title bar and pushes static content below it so links stay clickable', () => {
    assert.equal(DRAG_REGION_HEIGHT, 48);
    assert.match(STATIC_PAGE_CSS, /html\[data-desktop-static\] \.yify-drag-region\{position:fixed;top:0;left:0;right:0;height:48px;-webkit-app-region:drag;app-region:drag;/);
    assert.match(STATIC_PAGE_CSS, /html\[data-desktop-static\] body\{padding-top:48px\}/);
    const selectors = STATIC_PAGE_CSS.split('}').filter(Boolean).map((rule) => rule.split('{')[0]);
    assert.deepEqual(selectors, ['html[data-desktop-static] .yify-drag-region', 'html[data-desktop-static] body'], 'every rule is scoped to marked static pages');
    const webCss = fs.readFileSync(path.join(__dirname, '..', 'src', 'core', 'ui', 'theme', 'webCss.ts'), 'utf8');
    assert.match(webCss, new RegExp(`MAC_TITLE_BAR_HEIGHT = ${DRAG_REGION_HEIGHT}\\b`), 'the strip matches the app shell title bar');
});

test('on macOS every app-origin page load gets the chrome, other origins and platforms get nothing', async () => {
    const contents = fakeContents(`${APP}/privacy`);
    applyStaticChrome(contents, {appOrigin: () => APP, platform: 'darwin'});
    contents.emit('dom-ready');
    await flush();
    assert.deepEqual(contents.css, [STATIC_PAGE_CSS]);
    assert.deepEqual(contents.scripts, [MARK_STATIC_PAGE]);

    contents.url = 'https://accounts.google.com/';
    contents.emit('dom-ready');
    await flush();
    assert.equal(contents.css.length, 1);

    const other = fakeContents(`${APP}/guide`);
    applyStaticChrome(other, {appOrigin: () => APP, platform: 'win32'});
    other.emit('dom-ready');
    await flush();
    assert.deepEqual(other.css, []);
    assert.equal(other.listenerCount('dom-ready'), 0);
});

test('a page that navigates away mid-injection does not raise', async () => {
    const contents = fakeContents(`${APP}/terms`);
    contents.insertCSS = async () => {
        throw new Error('Render frame was disposed');
    };
    const rejections = [];
    const onRejection = (reason) => rejections.push(reason);
    process.on('unhandledRejection', onRejection);
    try {
        applyStaticChrome(contents, {appOrigin: () => APP, platform: 'darwin'});
        contents.emit('dom-ready');
        await flush();
        await flush();
    } finally {
        process.off('unhandledRejection', onRejection);
    }
    assert.deepEqual(rejections, []);
    assert.deepEqual(contents.scripts, []);
});

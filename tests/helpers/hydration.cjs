const assert = require('node:assert/strict');
const {format} = require('node:util');
const React = require('react');
const {renderToString} = require('react-dom/server');
const {hydrateRoot} = require('react-dom/client');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const ELEMENT = 1;
const TEXT = 3;
const COMMENT = 8;
const DOCUMENT = 9;
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const ESCAPES = {'"': '&quot;', '&': '&amp;', "'": '&#x27;', '<': '&lt;', '>': '&gt;'};

function escape(text) {
    return text.replace(/["&'<>]/g, (character) => ESCAPES[character]);
}

function decode(text) {
    return text.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (whole, code) => {
        const lower = code.toLowerCase();
        if (lower === 'amp') return '&';
        if (lower === 'lt') return '<';
        if (lower === 'gt') return '>';
        if (lower === 'quot') return '"';
        if (lower === 'apos') return "'";
        if (lower === 'nbsp') return ' ';
        if (lower.startsWith('#x')) return String.fromCodePoint(Number.parseInt(lower.slice(2), 16));
        return String.fromCodePoint(Number.parseInt(lower.slice(1), 10));
    });
}

function record(element, name, value) {
    const log = element.ownerDocument?.mutations;
    if (log) log.push({target: element, name, value});
}

function dataAttribute(key) {
    return `data-${key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
}

function datasetKey(name) {
    return name.slice(5).replace(/-([a-z])/g, (whole, letter) => letter.toUpperCase());
}

function datasetOf(element) {
    return new Proxy({}, {
        get: (target, key) => (typeof key === 'string' ? element.getAttribute(dataAttribute(key)) ?? undefined : undefined),
        set: (target, key, value) => {
            element.setAttribute(dataAttribute(String(key)), String(value));
            return true;
        },
        deleteProperty: (target, key) => {
            element.removeAttribute(dataAttribute(String(key)));
            return true;
        },
        has: (target, key) => typeof key === 'string' && element.hasAttribute(dataAttribute(key)),
        ownKeys: () => element.attributes.filter((attribute) => attribute.name.startsWith('data-')).map((attribute) => datasetKey(attribute.name)),
        getOwnPropertyDescriptor: (target, key) => {
            const value = typeof key === 'string' ? element.getAttribute(dataAttribute(key)) : null;
            return value === null ? undefined : {value, writable: true, enumerable: true, configurable: true};
        },
    });
}

function matcher(selector) {
    const match = /^([a-zA-Z][\w-]*)?(?:#([\w-]+))?(?:\[([\w-]+)(?:="([^"]*)")?\])?$/.exec(selector.trim());
    if (!match) throw new Error(`The hydration DOM does not support the selector ${selector}`);
    const [, tag, id, attribute, value] = match;
    return (element) => (tag === undefined || element.localName === tag.toLowerCase())
        && (id === undefined || element.getAttribute('id') === id)
        && (attribute === undefined || (value === undefined ? element.hasAttribute(attribute) : element.getAttribute(attribute) === value));
}

function queryAll(node, selector) {
    const accepts = selector.split(',').map(matcher);
    const found = [];
    const visit = (parent) => {
        for (const child of parent.childNodes) {
            if (child.nodeType !== ELEMENT) continue;
            if (accepts.some((accept) => accept(child))) found.push(child);
            visit(child);
        }
    };
    visit(node);
    return found;
}

class Node {
    constructor(nodeType, nodeName, ownerDocument) {
        this.nodeType = nodeType;
        this.nodeName = nodeName;
        this.ownerDocument = ownerDocument;
        this.parentNode = null;
        this.childNodes = [];
    }

    get firstChild() {
        return this.childNodes[0] ?? null;
    }

    get lastChild() {
        return this.childNodes[this.childNodes.length - 1] ?? null;
    }

    get nextSibling() {
        if (!this.parentNode) return null;
        const siblings = this.parentNode.childNodes;
        return siblings[siblings.indexOf(this) + 1] ?? null;
    }

    get previousSibling() {
        if (!this.parentNode) return null;
        const siblings = this.parentNode.childNodes;
        return siblings[siblings.indexOf(this) - 1] ?? null;
    }

    get parentElement() {
        return this.parentNode && this.parentNode.nodeType === ELEMENT ? this.parentNode : null;
    }

    appendChild(child) {
        return this.insertBefore(child, null);
    }

    insertBefore(child, reference) {
        if (child.parentNode) child.parentNode.removeChild(child);
        const index = reference === null || reference === undefined ? this.childNodes.length : this.childNodes.indexOf(reference);
        this.childNodes.splice(index, 0, child);
        child.parentNode = this;
        return child;
    }

    removeChild(child) {
        const index = this.childNodes.indexOf(child);
        if (index >= 0) this.childNodes.splice(index, 1);
        child.parentNode = null;
        return child;
    }

    contains(other) {
        for (let node = other; node; node = node.parentNode) if (node === this) return true;
        return false;
    }

    getRootNode() {
        let node = this;
        while (node.parentNode) node = node.parentNode;
        return node;
    }

    addEventListener() {}

    removeEventListener() {}

    get textContent() {
        if (this.nodeType === TEXT || this.nodeType === COMMENT) return this.data;
        return this.childNodes.filter((child) => child.nodeType !== COMMENT).map((child) => child.textContent).join('');
    }

    set textContent(value) {
        for (const child of [...this.childNodes]) this.removeChild(child);
        if (value !== '' && value !== null && value !== undefined) this.appendChild(this.ownerDocument.createTextNode(String(value)));
    }
}

class CharacterData extends Node {
    constructor(nodeType, nodeName, data, ownerDocument) {
        super(nodeType, nodeName, ownerDocument);
        this.data = data;
    }

    get nodeValue() {
        return this.data;
    }

    set nodeValue(value) {
        this.data = String(value);
    }
}

class Element extends Node {
    constructor(tag, ownerDocument) {
        super(ELEMENT, tag.toUpperCase(), ownerDocument);
        this.localName = tag.toLowerCase();
        this.tagName = tag.toUpperCase();
        this.namespaceURI = 'http://www.w3.org/1999/xhtml';
        this.attributes = [];
        const properties = new Map();
        this.style = {
            setProperty: (name, value) => properties.set(name, String(value)),
            removeProperty: (name) => properties.delete(name),
            getPropertyValue: (name) => properties.get(name) ?? '',
        };
    }

    get dataset() {
        return datasetOf(this);
    }

    get id() {
        return this.getAttribute('id') ?? '';
    }

    getAttribute(name) {
        return this.attributes.find((attribute) => attribute.name === name)?.value ?? null;
    }

    hasAttribute(name) {
        return this.attributes.some((attribute) => attribute.name === name);
    }

    setAttribute(name, value) {
        record(this, name, String(value));
        const found = this.attributes.find((attribute) => attribute.name === name);
        if (found) found.value = String(value);
        else this.attributes.push({name, value: String(value)});
    }

    removeAttribute(name) {
        record(this, name, null);
        this.attributes = this.attributes.filter((attribute) => attribute.name !== name);
    }

    querySelectorAll(selector) {
        return queryAll(this, selector);
    }

    querySelector(selector) {
        return queryAll(this, selector)[0] ?? null;
    }

    focus() {}

    blur() {}
}

class Document extends Node {
    constructor() {
        super(DOCUMENT, '#document', null);
        this.readyState = 'complete';
        this.mutations = null;
        this.documentElement = this.createElement('html');
        this.appendChild(this.documentElement);
        this.head = this.createElement('head');
        this.body = this.createElement('body');
        this.documentElement.appendChild(this.head);
        this.documentElement.appendChild(this.body);
        this.activeElement = this.body;
    }

    createElement(tag) {
        return new Element(tag, this);
    }

    createElementNS(namespace, tag) {
        return this.createElement(tag);
    }

    createTextNode(text) {
        return new CharacterData(TEXT, '#text', text, this);
    }

    createComment(text) {
        return new CharacterData(COMMENT, '#comment', text, this);
    }

    querySelectorAll(selector) {
        return queryAll(this, selector);
    }

    querySelector(selector) {
        return queryAll(this, selector)[0] ?? null;
    }

    getElementById(id) {
        return queryAll(this, `#${id}`)[0] ?? null;
    }
}

function parseInto(container, html) {
    const document = container.ownerDocument;
    const stack = [container];
    let index = 0;
    while (index < html.length) {
        const parent = stack[stack.length - 1];
        if (html.startsWith('<!--', index)) {
            const end = html.indexOf('-->', index + 4);
            parent.appendChild(document.createComment(html.slice(index + 4, end)));
            index = end + 3;
        } else if (html.startsWith('</', index)) {
            stack.pop();
            index = html.indexOf('>', index) + 1;
        } else if (html[index] === '<') {
            const match = /^<([a-zA-Z][\w:.-]*)((?:\s+[^\s=>/]+(?:="[^"]*")?)*)\s*(\/?)>/.exec(html.slice(index));
            if (!match) throw new Error(`The hydration DOM cannot parse ${html.slice(index, index + 40)}`);
            const element = document.createElement(match[1]);
            for (const attribute of match[2].matchAll(/([^\s=>/]+)(?:="([^"]*)")?/g)) element.attributes.push({name: attribute[1], value: decode(attribute[2] ?? '')});
            parent.appendChild(element);
            if (!match[3] && !VOID.has(element.localName)) stack.push(element);
            index += match[0].length;
        } else {
            const end = html.indexOf('<', index);
            const stop = end < 0 ? html.length : end;
            parent.appendChild(document.createTextNode(decode(html.slice(index, stop))));
            index = stop;
        }
    }
}

function serialize(node) {
    if (node.nodeType === TEXT) return escape(node.data);
    if (node.nodeType === COMMENT) return `<!--${node.data}-->`;
    const attributes = node.attributes.map((attribute) => ` ${attribute.name}="${escape(attribute.value)}"`).join('');
    if (VOID.has(node.localName)) return `<${node.localName}${attributes}/>`;
    return `<${node.localName}${attributes}>${node.childNodes.map(serialize).join('')}</${node.localName}>`;
}

function createStorage(entries) {
    const data = new Map(Object.entries(entries).map(([key, value]) => [key, typeof value === 'string' ? value : JSON.stringify(value)]));
    return {
        data,
        get length() {
            return data.size;
        },
        key: (index) => [...data.keys()][index] ?? null,
        getItem: (key) => (data.has(key) ? data.get(key) : null),
        setItem: (key, value) => {
            data.set(key, String(value));
        },
        removeItem: (key) => {
            data.delete(key);
        },
        clear: () => data.clear(),
    };
}

function mediaQuery(query, colorScheme) {
    const scheme = /prefers-color-scheme:\s*(light|dark)/.exec(query)?.[1];
    return {
        media: query,
        matches: scheme !== undefined && scheme === colorScheme,
        addEventListener() {},
        removeEventListener() {},
        addListener() {},
        removeListener() {},
    };
}

function createWindow(document, options) {
    const window = {
        document,
        event: undefined,
        HTMLIFrameElement: class HTMLIFrameElement {},
        localStorage: createStorage(options.storage),
        location: new URL(options.url),
        matchMedia: (query) => mediaQuery(query, options.colorScheme),
        addEventListener() {},
        removeEventListener() {},
        setTimeout,
        clearTimeout,
    };
    window.window = window;
    window.self = window;
    document.defaultView = window;
    return window;
}

function messageOf(error) {
    return error instanceof Error ? error.message : String(error);
}

const GLOBALS = ['window', 'document'];

function swapGlobals(values) {
    const previous = Object.fromEntries(GLOBALS.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
    for (const name of GLOBALS) {
        if (values[name] === undefined) delete globalThis[name];
        else Object.defineProperty(globalThis, name, {value: values[name], configurable: true, writable: true, enumerable: true});
    }
    return () => {
        for (const name of GLOBALS) {
            if (previous[name] === undefined) delete globalThis[name];
            else Object.defineProperty(globalThis, name, previous[name]);
        }
    };
}

async function renderHydration(options) {
    const {render, storage = {}, colorScheme = 'dark', url = 'https://yify.expo.app/', htmlAttributes = {}, head = ''} = options;
    const restoreServer = swapGlobals({});
    let serverHtml;
    try {
        serverHtml = renderToString(render('server'));
    } finally {
        restoreServer();
    }
    const document = new Document();
    for (const [name, value] of Object.entries(htmlAttributes)) document.documentElement.attributes.push({name, value});
    parseInto(document.head, head);
    const window = createWindow(document, {storage, colorScheme, url});
    const container = document.createElement('div');
    container.attributes.push({name: 'id', value: 'root'});
    document.body.appendChild(container);
    parseInto(container, serverHtml);
    const restoreClient = swapGlobals({window, document});
    const errors = [];
    const warnings = [];
    const consoleError = console.error;
    let root = null;
    let finished = false;
    const finish = () => {
        if (finished) return;
        finished = true;
        console.error = consoleError;
        restoreClient();
    };
    let hydrationHtml;
    try {
        hydrationHtml = renderToString(render('client'));
        console.error = (...args) => warnings.push(format(...args));
        document.mutations = [];
        await React.act(async () => {
            root = hydrateRoot(container, render('client'), {
                onRecoverableError: (error) => errors.push(messageOf(error)),
                onCaughtError: (error) => errors.push(messageOf(error)),
                onUncaughtError: (error) => errors.push(messageOf(error)),
            });
        });
    } catch (error) {
        finish();
        throw error;
    }
    return {
        serverHtml,
        hydrationHtml,
        errors,
        warnings,
        window,
        document,
        container,
        html: () => container.childNodes.map(serialize).join(''),
        mutations: (target) => document.mutations.filter((entry) => target === undefined || entry.target === target).map(({target: element, name, value}) => ({element: element.localName, name, value})),
        async act(work = () => new Promise((resolve) => setTimeout(resolve, 0))) {
            await React.act(async () => {
                await work();
            });
        },
        settle() {
            return this.act();
        },
        unmount() {
            if (finished) return;
            const restoreUnmount = swapGlobals({window, document});
            try {
                if (root !== null) React.act(() => root.unmount());
            } finally {
                restoreUnmount();
                finish();
            }
        },
    };
}

async function assertHydrates(options) {
    const view = await renderHydration(options);
    try {
        assert.equal(view.hydrationHtml, view.serverHtml, 'The client hydration render must equal the server render.');
        assert.deepEqual(view.errors, [], 'Hydration must not report recoverable or uncaught errors.');
        assert.deepEqual(view.warnings, [], 'Hydration must not log errors or mismatch warnings.');
    } catch (error) {
        view.unmount();
        throw error;
    }
    return view;
}

module.exports = {assertHydrates, parseInto, renderHydration, serialize};

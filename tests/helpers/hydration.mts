import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {format} from 'node:util';
import React from 'react';
import type {ReactElement, ReactNode} from 'react';

declare global {
    var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

interface HydrationRoot {
    unmount: () => void;
}

interface HydrationRootOptions {
    onRecoverableError: (error: unknown) => void;
    onCaughtError: (error: unknown) => void;
    onUncaughtError: (error: unknown) => void;
}

const require = createRequire(import.meta.url);
const {renderToString}: {renderToString: (node: ReactNode) => string} = require('react-dom/server');
const {hydrateRoot}: {hydrateRoot: (container: Element, initialChildren: ReactNode, options: HydrationRootOptions) => HydrationRoot} = require('react-dom/client');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const ELEMENT = 1;
const TEXT = 3;
const COMMENT = 8;
const DOCUMENT = 9;
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const ESCAPES: Readonly<Record<string, string>> = {'"': '&quot;', '&': '&amp;', "'": '&#x27;', '<': '&lt;', '>': '&gt;'};

interface Attribute {
    name: string;
    value: string;
}

interface Mutation {
    target: Element;
    name: string;
    value: string | null;
}

type ChildNode = CharacterData | Element;

function escape(text: string): string {
    return text.replace(/["&'<>]/g, (character) => ESCAPES[character]);
}

function decode(text: string): string {
    return text.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (whole, code: string) => {
        const lower = code.toLowerCase();
        if (lower === 'amp') return '&';
        if (lower === 'lt') return '<';
        if (lower === 'gt') return '>';
        if (lower === 'quot') return '"';
        if (lower === 'apos') return "'";
        if (lower === 'nbsp') return '\u00a0';
        if (lower.startsWith('#x')) return String.fromCodePoint(Number.parseInt(lower.slice(2), 16));
        return String.fromCodePoint(Number.parseInt(lower.slice(1), 10));
    });
}

function record(element: Element, name: string, value: string | null): void {
    const log = element.ownerDocument?.mutations;
    if (log) log.push({target: element, name, value});
}

function dataAttribute(key: string): string {
    return `data-${key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
}

function datasetKey(name: string): string {
    return name.slice(5).replace(/-([a-z])/g, (whole, letter: string) => letter.toUpperCase());
}

function datasetOf(element: Element): Record<string, string | undefined> {
    return new Proxy<Record<string, string | undefined>>({}, {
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

function matcher(selector: string): (element: Element) => boolean {
    const match = /^([a-zA-Z][\w-]*)?(?:#([\w-]+))?(?:\[([\w-]+)(?:="([^"]*)")?\])?$/.exec(selector.trim());
    if (!match) throw new Error(`The hydration DOM does not support the selector ${selector}`);
    const [, tag, id, attribute, value] = match;
    return (element) => (tag === undefined || element.localName === tag.toLowerCase())
        && (id === undefined || element.getAttribute('id') === id)
        && (attribute === undefined || (value === undefined ? element.hasAttribute(attribute) : element.getAttribute(attribute) === value));
}

function queryAll(node: Node, selector: string): Element[] {
    const accepts = selector.split(',').map(matcher);
    const found: Element[] = [];
    const visit = (parent: Node) => {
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
    declare nodeType: number;
    declare nodeName: string;
    declare ownerDocument: Document | null;
    declare parentNode: Element | Document | null;
    declare childNodes: ChildNode[];

    constructor(nodeType: number, nodeName: string, ownerDocument: Document | null) {
        this.nodeType = nodeType;
        this.nodeName = nodeName;
        this.ownerDocument = ownerDocument;
        this.parentNode = null;
        this.childNodes = [];
    }

    get firstChild(): ChildNode | null {
        return this.childNodes[0] ?? null;
    }

    get lastChild(): ChildNode | null {
        return this.childNodes[this.childNodes.length - 1] ?? null;
    }

    get nextSibling(): ChildNode | null {
        if (!this.parentNode) return null;
        const siblings = this.parentNode.childNodes;
        return siblings[(siblings as Node[]).indexOf(this) + 1] ?? null;
    }

    get previousSibling(): ChildNode | null {
        if (!this.parentNode) return null;
        const siblings = this.parentNode.childNodes;
        return siblings[(siblings as Node[]).indexOf(this) - 1] ?? null;
    }

    get parentElement(): Element | null {
        return this.parentNode && this.parentNode.nodeType === ELEMENT ? this.parentNode as Element : null;
    }

    appendChild<Child extends ChildNode>(child: Child): Child {
        return this.insertBefore(child, null);
    }

    insertBefore<Child extends ChildNode>(child: Child, reference: ChildNode | null | undefined): Child {
        if (child.parentNode) child.parentNode.removeChild(child);
        const index = reference === null || reference === undefined ? this.childNodes.length : this.childNodes.indexOf(reference);
        this.childNodes.splice(index, 0, child);
        child.parentNode = this as Node as Element | Document;
        return child;
    }

    removeChild<Child extends ChildNode>(child: Child): Child {
        const index = this.childNodes.indexOf(child);
        if (index >= 0) this.childNodes.splice(index, 1);
        child.parentNode = null;
        return child;
    }

    contains(other: Node | null): boolean {
        for (let node = other; node; node = node.parentNode) if (node === this) return true;
        return false;
    }

    getRootNode(): Node {
        let node: Node = this;
        while (node.parentNode) node = node.parentNode;
        return node;
    }

    addEventListener(): void {}

    removeEventListener(): void {}

    get textContent(): string {
        if (this.nodeType === TEXT || this.nodeType === COMMENT) return (this as Node as CharacterData).data;
        return this.childNodes.filter((child) => child.nodeType !== COMMENT).map((child) => child.textContent).join('');
    }

    set textContent(value: unknown) {
        for (const child of [...this.childNodes]) this.removeChild(child);
        if (value !== '' && value !== null && value !== undefined) this.appendChild((this.ownerDocument as Document).createTextNode(String(value)));
    }
}

class CharacterData extends Node {
    declare nodeType: typeof TEXT | typeof COMMENT;
    declare ownerDocument: Document;
    declare data: string;

    constructor(nodeType: typeof TEXT | typeof COMMENT, nodeName: string, data: string, ownerDocument: Document) {
        super(nodeType, nodeName, ownerDocument);
        this.data = data;
    }

    get nodeValue(): string {
        return this.data;
    }

    set nodeValue(value: unknown) {
        this.data = String(value);
    }
}

class Element extends Node {
    declare nodeType: typeof ELEMENT;
    declare ownerDocument: Document;
    declare localName: string;
    declare tagName: string;
    declare namespaceURI: string;
    declare attributes: Attribute[];
    declare style: {
        setProperty: (name: string, value: unknown) => Map<string, string>;
        removeProperty: (name: string) => boolean;
        getPropertyValue: (name: string) => string;
    };

    constructor(tag: string, ownerDocument: Document) {
        super(ELEMENT, tag.toUpperCase(), ownerDocument);
        this.localName = tag.toLowerCase();
        this.tagName = tag.toUpperCase();
        this.namespaceURI = 'http://www.w3.org/1999/xhtml';
        this.attributes = [];
        const properties = new Map<string, string>();
        this.style = {
            setProperty: (name, value) => properties.set(name, String(value)),
            removeProperty: (name) => properties.delete(name),
            getPropertyValue: (name) => properties.get(name) ?? '',
        };
    }

    get dataset(): Record<string, string | undefined> {
        return datasetOf(this);
    }

    get id(): string {
        return this.getAttribute('id') ?? '';
    }

    getAttribute(name: string): string | null {
        return this.attributes.find((attribute) => attribute.name === name)?.value ?? null;
    }

    hasAttribute(name: string): boolean {
        return this.attributes.some((attribute) => attribute.name === name);
    }

    setAttribute(name: string, value: unknown): void {
        record(this, name, String(value));
        const found = this.attributes.find((attribute) => attribute.name === name);
        if (found) found.value = String(value);
        else this.attributes.push({name, value: String(value)});
    }

    removeAttribute(name: string): void {
        record(this, name, null);
        this.attributes = this.attributes.filter((attribute) => attribute.name !== name);
    }

    querySelectorAll(selector: string): Element[] {
        return queryAll(this, selector);
    }

    querySelector(selector: string): Element | null {
        return queryAll(this, selector)[0] ?? null;
    }

    focus(): void {}

    blur(): void {}
}

class Document extends Node {
    declare nodeType: typeof DOCUMENT;
    declare readyState: string;
    declare mutations: Mutation[] | null;
    declare documentElement: Element;
    declare head: Element;
    declare body: Element;
    declare activeElement: Element;
    declare defaultView: HydrationWindow;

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

    createElement(tag: string): Element {
        return new Element(tag, this);
    }

    createElementNS(namespace: string, tag: string): Element {
        return this.createElement(tag);
    }

    createTextNode(text: string): CharacterData {
        return new CharacterData(TEXT, '#text', text, this);
    }

    createComment(text: string): CharacterData {
        return new CharacterData(COMMENT, '#comment', text, this);
    }

    querySelectorAll(selector: string): Element[] {
        return queryAll(this, selector);
    }

    querySelector(selector: string): Element | null {
        return queryAll(this, selector)[0] ?? null;
    }

    getElementById(id: string): Element | null {
        return queryAll(this, `#${id}`)[0] ?? null;
    }
}

interface HydrationStorage {
    data: Map<string, string>;
    readonly length: number;
    key: (index: number) => string | null;
    getItem: (key: string) => string | null;
    setItem: (key: string, value: unknown) => void;
    removeItem: (key: string) => void;
    clear: () => void;
}

interface HydrationWindow {
    document: Document;
    event: undefined;
    HTMLIFrameElement: new () => object;
    localStorage: HydrationStorage;
    location: URL;
    matchMedia: (query: string) => ReturnType<typeof mediaQuery>;
    addEventListener: () => void;
    removeEventListener: () => void;
    setTimeout: typeof setTimeout;
    clearTimeout: typeof clearTimeout;
    window?: HydrationWindow;
    self?: HydrationWindow;
}

export interface HydrationOptions {
    render: (phase: 'server' | 'client') => ReactElement;
    storage?: Record<string, unknown>;
    colorScheme?: string;
    url?: string;
    htmlAttributes?: Record<string, string>;
    head?: string;
}

export function parseInto(container: Element, html: string): void {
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

export function serialize(node: ChildNode): string {
    if (node.nodeType === TEXT) return escape(node.data);
    if (node.nodeType === COMMENT) return `<!--${node.data}-->`;
    const element = node as Element;
    const attributes = element.attributes.map((attribute) => ` ${attribute.name}="${escape(attribute.value)}"`).join('');
    if (VOID.has(element.localName)) return `<${element.localName}${attributes}/>`;
    return `<${element.localName}${attributes}>${element.childNodes.map(serialize).join('')}</${element.localName}>`;
}

function createStorage(entries: Record<string, unknown>): HydrationStorage {
    const data = new Map(Object.entries(entries).map(([key, value]) => [key, typeof value === 'string' ? value : JSON.stringify(value)]));
    return {
        data,
        get length() {
            return data.size;
        },
        key: (index) => [...data.keys()][index] ?? null,
        getItem: (key) => (data.has(key) ? data.get(key) as string : null),
        setItem: (key, value) => {
            data.set(key, String(value));
        },
        removeItem: (key) => {
            data.delete(key);
        },
        clear: () => data.clear(),
    };
}

function mediaQuery(query: string, colorScheme: string) {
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

function createWindow(document: Document, options: {storage: Record<string, unknown>; colorScheme: string; url: string}): HydrationWindow {
    const window: HydrationWindow = {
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

function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

const GLOBALS = ['window', 'document'] as const;

function swapGlobals(values: {window?: HydrationWindow; document?: Document}): () => void {
    const scope = globalThis as Record<string, unknown>;
    const previous = Object.fromEntries(GLOBALS.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
    for (const name of GLOBALS) {
        if (values[name] === undefined) delete scope[name];
        else Object.defineProperty(globalThis, name, {value: values[name], configurable: true, writable: true, enumerable: true});
    }
    return () => {
        for (const name of GLOBALS) {
            const descriptor = previous[name];
            if (descriptor === undefined) delete scope[name];
            else Object.defineProperty(globalThis, name, descriptor);
        }
    };
}

export async function renderHydration(options: HydrationOptions) {
    const {render, storage = {}, colorScheme = 'dark', url = 'https://yify.expo.app/', htmlAttributes = {}, head = ''} = options;
    const restoreServer = swapGlobals({});
    let serverHtml: string;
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
    const errors: string[] = [];
    const warnings: string[] = [];
    const consoleError = console.error;
    let root: HydrationRoot | null = null;
    let finished = false;
    const finish = () => {
        if (finished) return;
        finished = true;
        console.error = consoleError;
        restoreClient();
    };
    let hydrationHtml: string;
    try {
        hydrationHtml = renderToString(render('client'));
        console.error = (...args: unknown[]) => warnings.push(format(...args));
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
        mutations: (target?: Element) => (document.mutations as Mutation[]).filter((entry) => target === undefined || entry.target === target).map(({target: element, name, value}) => ({element: element.localName, name, value})),
        async act(work: () => unknown = () => new Promise((resolve) => setTimeout(resolve, 0))) {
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
                const current: HydrationRoot | null = root;
                if (current !== null) React.act(() => current.unmount());
            } finally {
                restoreUnmount();
                finish();
            }
        },
    };
}

export type HydrationView = Awaited<ReturnType<typeof renderHydration>>;

export async function assertHydrates(options: HydrationOptions): Promise<HydrationView> {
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

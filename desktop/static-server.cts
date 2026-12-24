import type {Server, ServerResponse} from 'http';
import type {AddressInfo} from 'net';

const http: typeof import('http') = require('http');
const fs: typeof import('fs') = require('fs');
const path: typeof import('path') = require('path');
const {ENFORCED_CSP}: typeof import('../config/webHeaders.cjs') = require('../config/webHeaders.cjs');

const DESKTOP_PORT = 41783;

const MIME: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.txt': 'text/plain; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.webp': 'image/webp',
    '.ico': 'image/x-icon',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
    '.map': 'application/json; charset=utf-8',
};

const BASE_HEADERS = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Content-Security-Policy': ENFORCED_CSP,
};

export type RequestPathResult = {status: 400} | {status: 403} | {status: 404} | {status: 200; file: string};

export interface StaticServerHandle {
    server: Server;
    port: number;
}

function send(res: ServerResponse, status: number, body: string, extra: Record<string, string> = {}): void {
    res.writeHead(status, {...BASE_HEADERS, 'Content-Type': 'text/plain; charset=utf-8', ...extra});
    res.end(body);
}

function isFile(file: string): boolean {
    try {
        return fs.statSync(file).isFile();
    } catch {
        return false;
    }
}

function insideRoot(rootDir: string, file: string): boolean {
    const relative = path.relative(rootDir, file);
    return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

function resolveRequestPath(rootDir: string, urlPath: string): RequestPathResult {
    if (urlPath.includes('\0')) return {status: 400};
    const root = path.resolve(rootDir);
    const resolved = path.resolve(path.join(root, urlPath));
    if (resolved !== root && !insideRoot(root, resolved)) return {status: 403};
    const index = path.join(root, 'index.html');
    const candidates: string[] = [];
    if (urlPath === '/' || urlPath.endsWith('/')) {
        candidates.push(path.join(resolved, 'index.html'));
    } else {
        candidates.push(resolved);
        if (!path.extname(resolved)) candidates.push(`${resolved}.html`);
    }
    const asset = Object.hasOwn(MIME, path.extname(resolved).toLowerCase()) && path.extname(resolved).toLowerCase() !== '.html';
    if (!asset) candidates.push(index);
    const file = candidates.find((candidate) => (candidate === index || insideRoot(root, candidate)) && isFile(candidate));
    return file === undefined ? {status: 404} : {status: 200, file};
}

function startStaticServer(rootDir: string, port = DESKTOP_PORT): Promise<StaticServerHandle> {
    return new Promise((resolve, reject) => {
        const server = http.createServer((req, res) => {
            if (req.method !== 'GET' && req.method !== 'HEAD') {
                return send(res, 405, 'Method not allowed', {Allow: 'GET, HEAD'});
            }
            let urlPath: string;
            try {
                urlPath = decodeURIComponent(new URL(req.url!, 'http://localhost').pathname);
            } catch {
                return send(res, 400, 'Bad request');
            }
            const result = resolveRequestPath(rootDir, urlPath);
            if (result.status === 400) return send(res, 400, 'Bad request');
            if (result.status === 403) return send(res, 403, 'Forbidden');
            if (result.status === 404) return send(res, 404, 'Not found');
            const type = MIME[path.extname(result.file).toLowerCase()] || 'application/octet-stream';
            res.writeHead(200, {...BASE_HEADERS, 'Content-Type': type, 'Cache-Control': 'no-cache'});
            if (req.method === 'HEAD') return res.end();
            fs.createReadStream(result.file).pipe(res);
        });

        server.on('error', reject);
        server.listen(port, '127.0.0.1', () => {
            const {port} = server.address() as AddressInfo;
            resolve({server, port});
        });
    });
}

const staticServer = {startStaticServer, resolveRequestPath, DESKTOP_PORT, MIME};

module.exports = staticServer;

export type StaticServerModule = typeof staticServer;

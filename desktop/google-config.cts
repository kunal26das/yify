const fs: typeof import('fs') = require('fs');
const path: typeof import('path') = require('path');

const GOOGLE_CONFIG_FILE = 'google-sign-in.json';
const CLIENT_ID_ENV = 'YIFY_DESKTOP_GOOGLE_CLIENT_ID';
const CLIENT_SECRET_ENV = 'YIFY_DESKTOP_GOOGLE_CLIENT_SECRET';
const CLIENT_ID = /^\d{1,40}-[a-z0-9]{1,64}\.apps\.googleusercontent\.com$/;
const CLIENT_SECRET = /^[A-Za-z0-9_-]{8,128}$/;
const MAX_CONFIG_BYTES = 4096;

export interface GoogleClient {
    clientId: string;
    clientSecret: string;
}

export type Environment = Record<string, string | undefined>;

interface WarnLog {
    warn(message: string): void;
}

interface ReadOptions {
    log?: WarnLog;
    readFile?: (file: string, encoding: 'utf8') => string;
}

interface WriteOptions {
    writeFile?: (file: string, data: string, options: {mode: number}) => void;
    removeFile?: (file: string, options: {force: boolean}) => void;
}

function googleClient(value: unknown): GoogleClient | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const {clientId, clientSecret}: {clientId?: unknown; clientSecret?: unknown} = value;
    if (typeof clientId !== 'string' || !CLIENT_ID.test(clientId)) return null;
    if (typeof clientSecret !== 'string' || !CLIENT_SECRET.test(clientSecret)) return null;
    return {clientId, clientSecret};
}

function googleClientFromEnv(env: Environment): GoogleClient | null {
    const clientId = typeof env[CLIENT_ID_ENV] === 'string' ? env[CLIENT_ID_ENV].trim() : '';
    const clientSecret = typeof env[CLIENT_SECRET_ENV] === 'string' ? env[CLIENT_SECRET_ENV].trim() : '';
    if (clientId === '' && clientSecret === '') return null;
    if (clientId === '' || clientSecret === '') {
        throw new Error(`Set both ${CLIENT_ID_ENV} and ${CLIENT_SECRET_ENV} for desktop sign-in, or neither.`);
    }
    const client = googleClient({clientId, clientSecret});
    if (client === null) {
        throw new Error(`${CLIENT_ID_ENV} and ${CLIENT_SECRET_ENV} must hold a Google OAuth client of type "Desktop app".`);
    }
    return client;
}

function readGoogleClient(directory: string, {log = console, readFile = fs.readFileSync}: ReadOptions = {}): GoogleClient | null {
    let text: string;
    try {
        text = readFile(path.join(directory, GOOGLE_CONFIG_FILE), 'utf8');
    } catch (error) {
        if (!error || (error as NodeJS.ErrnoException).code !== 'ENOENT') log.warn(`[desktop] could not read ${GOOGLE_CONFIG_FILE}, so sign-in stays hidden`);
        return null;
    }
    let parsed: unknown = null;
    if (typeof text === 'string' && text.length <= MAX_CONFIG_BYTES) {
        try {
            parsed = JSON.parse(text);
        } catch {
            parsed = null;
        }
    }
    const client = googleClient(parsed);
    if (client === null) log.warn(`[desktop] ${GOOGLE_CONFIG_FILE} holds no valid Google OAuth client, so sign-in stays hidden`);
    return client;
}

function writeGoogleClient(directory: string, env: Environment, {writeFile = fs.writeFileSync, removeFile = fs.rmSync}: WriteOptions = {}): boolean {
    const file = path.join(directory, GOOGLE_CONFIG_FILE);
    removeFile(file, {force: true});
    const client = googleClientFromEnv(env);
    if (client === null) return false;
    writeFile(file, `${JSON.stringify(client)}\n`, {mode: 0o600});
    return true;
}

const googleConfig = {
    CLIENT_ID_ENV,
    CLIENT_SECRET_ENV,
    GOOGLE_CONFIG_FILE,
    googleClient,
    googleClientFromEnv,
    readGoogleClient,
    writeGoogleClient,
};

module.exports = googleConfig;

export type GoogleConfigModule = typeof googleConfig;

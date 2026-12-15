import {sign} from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {checkLivePrivacy} from './check-live-privacy.mjs';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const SCOPE = 'https://www.googleapis.com/auth/androidpublisher';
export const DEFAULT_ENDPOINTS = {token: 'https://oauth2.googleapis.com/token', api: 'https://androidpublisher.googleapis.com'};
export const TRACK = 'production';
export const SCREENSHOT_TYPES = ['phoneScreenshots', 'sevenInchScreenshots', 'tenInchScreenshots'];
export const SINGLE_IMAGE_TYPES = ['featureGraphic', 'icon'];
export const IMAGE_TYPES = [...SCREENSHOT_TYPES, ...SINGLE_IMAGE_TYPES];
export const LIMITS = {title: 30, shortDescription: 80, fullDescription: 4000, releaseNotes: 500, screenshots: 8};

const LISTING_FIELDS = ['title', 'shortDescription', 'fullDescription'];
const LANGUAGE = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;
const CONTENT_TYPES = {'.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg'};
const MAX_VERSION_CODE = 2_100_000_000;

export const USAGE = `Usage: PLAY_SERVICE_ACCOUNT_JSON=<key file> node scripts/play-release.mjs <mode>

Modes:
  --list-languages
      Open an edit, print the listing languages Play reports, delete the edit.
  --version-code <code> --user-fraction <f> [--images <dir>] [--dry-run]
      One edit: every store-listing/<language>.json, the images in <dir>, and the
      production release of <code> at <f> (1 completes it) with the release notes of
      store-listing/release-notes/<language>.txt; validated, then committed.
      <dir> holds one folder per language with phoneScreenshots/, sevenInchScreenshots/,
      tenInchScreenshots/, featureGraphic.png and icon.png; each type present replaces
      that type, each type absent stays as it is.
  --track-only --user-fraction <f> [--version-code <code>] [--dry-run]
      Move the staged production release to <f>, or complete it with 1.
  --track-only --halt [--version-code <code>] [--dry-run]
      Halt the staged production release.

--dry-run validates the edit and deletes it instead of committing. Any failure
deletes the edit. Releases and rollouts first run the live privacy preflight.`;

export class UsageError extends Error {}

class PlayError extends Error {}

function count(value) {
    return [...value].length;
}

function parseVersionCode(value) {
    const code = Number(value);
    if (!/^[1-9]\d*$/.test(value) || code > MAX_VERSION_CODE) throw new UsageError(`--version-code must be a positive integer, not ${value}.`);
    return code;
}

function parseUserFraction(value) {
    const fraction = Number(value);
    if (!/^(?:\d+\.?\d*|\.\d+)$/.test(value) || !(fraction > 0 && fraction <= 1)) {
        throw new UsageError(`--user-fraction must be above 0 and at most 1, not ${value}.`);
    }
    return fraction;
}

export function parseArgs(argv) {
    const options = {help: false, listLanguages: false, dryRun: false, trackOnly: false, halt: false, versionCode: null, userFraction: null, images: null};
    for (let index = 0; index < argv.length; index += 1) {
        const arg = argv[index];
        const split = arg.startsWith('--') ? arg.indexOf('=') : -1;
        const name = split > 0 ? arg.slice(0, split) : arg;
        const inline = split > 0 ? arg.slice(split + 1) : undefined;
        const value = () => {
            if (inline !== undefined) return inline;
            const next = argv[index + 1];
            if (next === undefined || next.startsWith('--')) throw new UsageError(`${name} needs a value.`);
            index += 1;
            return next;
        };
        const flag = () => {
            if (inline !== undefined) throw new UsageError(`${name} takes no value.`);
            return true;
        };
        if (name === '--help' || name === '-h') options.help = flag();
        else if (name === '--list-languages') options.listLanguages = flag();
        else if (name === '--dry-run') options.dryRun = flag();
        else if (name === '--track-only') options.trackOnly = flag();
        else if (name === '--halt') options.halt = flag();
        else if (name === '--version-code') options.versionCode = parseVersionCode(value());
        else if (name === '--user-fraction') options.userFraction = parseUserFraction(value());
        else if (name === '--images') options.images = value();
        else throw new UsageError(`Unknown argument: ${arg}`);
    }
    if (options.help) return {...options, mode: 'help'};
    if (options.listLanguages) {
        if (options.dryRun || options.trackOnly || options.halt || options.versionCode !== null || options.userFraction !== null || options.images !== null) {
            throw new UsageError('--list-languages takes no other option.');
        }
        return {...options, mode: 'languages'};
    }
    if (options.trackOnly) {
        if (options.images !== null) throw new UsageError('--track-only changes neither the listing nor the images.');
        if (options.halt === (options.userFraction !== null)) throw new UsageError('--track-only needs exactly one of --halt and --user-fraction <f>.');
        return {...options, mode: options.halt ? 'halt' : 'rollout'};
    }
    if (options.halt) throw new UsageError('--halt needs --track-only.');
    if (options.versionCode === null || options.userFraction === null) throw new UsageError('A release needs --version-code <code> and --user-fraction <f>.');
    return {...options, mode: 'release'};
}

function readJson(file, what) {
    try {
        return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (error) {
        throw new Error(`${what} is not readable JSON (${error.code ?? error.name}).`);
    }
}

export function readServiceAccount(env) {
    const file = env.PLAY_SERVICE_ACCOUNT_JSON;
    if (!file) throw new UsageError('Set PLAY_SERVICE_ACCOUNT_JSON to the path of the Play service-account key file.');
    const account = readJson(file, 'The file named by PLAY_SERVICE_ACCOUNT_JSON');
    if (account?.type !== 'service_account' || typeof account.client_email !== 'string' || typeof account.private_key !== 'string') {
        throw new Error('The file named by PLAY_SERVICE_ACCOUNT_JSON is not a service-account key.');
    }
    return {clientEmail: account.client_email, privateKey: account.private_key};
}

function readPackageName(cwd) {
    const packageName = readJson(path.join(cwd, 'app.json'), 'app.json')?.expo?.android?.package;
    if (typeof packageName !== 'string' || !/^[a-zA-Z][\w]*(?:\.[a-zA-Z][\w]*)+$/.test(packageName)) throw new Error('app.json has no expo.android.package.');
    return packageName;
}

function listingBody(language, data, name) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error(`store-listing/${name} must hold an object.`);
    const unknown = Object.keys(data).filter((key) => ![...LISTING_FIELDS, 'video'].includes(key));
    if (unknown.length > 0) throw new Error(`store-listing/${name} has unknown fields: ${unknown.join(', ')}.`);
    for (const field of LISTING_FIELDS) {
        const value = data[field];
        if (typeof value !== 'string' || value.trim() === '') throw new Error(`store-listing/${name} needs a ${field}.`);
        if (count(value) > LIMITS[field]) throw new Error(`store-listing/${name} ${field} has ${count(value)} characters; Play allows ${LIMITS[field]}.`);
    }
    if (data.video !== undefined && typeof data.video !== 'string') throw new Error(`store-listing/${name} video must be a URL string.`);
    return {language, title: data.title, shortDescription: data.shortDescription, fullDescription: data.fullDescription, ...(data.video === undefined ? {} : {video: data.video})};
}

export function readListings(cwd) {
    const dir = path.join(cwd, 'store-listing');
    const names = fs.existsSync(dir) ? fs.readdirSync(dir).filter((name) => name.endsWith('.json') && name !== 'banned-words.json').sort() : [];
    if (names.length === 0) throw new Error('store-listing/ has no <language>.json listing file.');
    const listings = new Map();
    for (const name of names) {
        const language = name.slice(0, -'.json'.length);
        if (!LANGUAGE.test(language)) throw new Error(`store-listing/${name} is not named after a BCP-47 language code.`);
        listings.set(language, listingBody(language, readJson(path.join(dir, name), `store-listing/${name}`), name));
    }
    return listings;
}

export function readReleaseNotes(cwd, languages) {
    const dir = path.join(cwd, 'store-listing', 'release-notes');
    if (!fs.existsSync(dir)) return [];
    const notes = [];
    for (const name of fs.readdirSync(dir).filter((file) => !file.startsWith('.')).sort()) {
        const language = name.endsWith('.txt') ? name.slice(0, -'.txt'.length) : '';
        if (!languages.has(language)) throw new Error(`store-listing/release-notes/${name} matches no store-listing/<language>.json.`);
        const text = fs.readFileSync(path.join(dir, name), 'utf8').trim();
        if (text === '') throw new Error(`store-listing/release-notes/${name} is empty.`);
        if (count(text) > LIMITS.releaseNotes) throw new Error(`store-listing/release-notes/${name} has ${count(text)} characters; Play allows ${LIMITS.releaseNotes}.`);
        notes.push({language, text});
    }
    return notes;
}

function imageFile(file, label) {
    const contentType = CONTENT_TYPES[path.extname(file).toLowerCase()];
    if (!contentType || !fs.statSync(file).isFile()) throw new Error(`${label} must be a PNG or JPEG file.`);
    return {file, contentType};
}

export function readImages(dir, languages) {
    if (dir === null) return [];
    const root = path.resolve(dir);
    if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw new Error(`--images ${dir} is not a folder.`);
    const plans = [];
    for (const language of fs.readdirSync(root).filter((name) => !name.startsWith('.')).sort()) {
        const languageDir = path.join(root, language);
        if (!fs.statSync(languageDir).isDirectory() || !languages.has(language)) {
            throw new Error(`--images holds ${language}, which is not a folder named after a store-listing language.`);
        }
        const entries = fs.readdirSync(languageDir).filter((name) => !name.startsWith('.'));
        const known = new Set(SCREENSHOT_TYPES);
        for (const type of SINGLE_IMAGE_TYPES) for (const extension of Object.keys(CONTENT_TYPES)) known.add(`${type}${extension}`);
        const unknown = entries.filter((name) => !known.has(name));
        if (unknown.length > 0) throw new Error(`--images ${language}/ has unknown entries: ${unknown.join(', ')}.`);
        for (const type of IMAGE_TYPES) {
            let files;
            if (SCREENSHOT_TYPES.includes(type)) {
                if (!entries.includes(type)) continue;
                const folder = path.join(languageDir, type);
                files = fs.readdirSync(folder).filter((name) => !name.startsWith('.')).sort().map((name) => imageFile(path.join(folder, name), `${language}/${type}/${name}`));
                if (files.length === 0 || files.length > LIMITS.screenshots) throw new Error(`${language}/${type} needs 1 to ${LIMITS.screenshots} images, not ${files.length}.`);
            } else {
                const matches = entries.filter((name) => name.startsWith(`${type}.`));
                if (matches.length === 0) continue;
                if (matches.length > 1) throw new Error(`${language} has more than one ${type} file.`);
                files = [imageFile(path.join(languageDir, matches[0]), `${language}/${matches[0]}`)];
            }
            plans.push({language, type, files});
        }
    }
    return plans;
}

export function buildRelease(versionCode, userFraction, releaseNotes) {
    return {
        versionCodes: [String(versionCode)],
        status: userFraction === 1 ? 'completed' : 'inProgress',
        ...(userFraction === 1 ? {} : {userFraction}),
        ...(releaseNotes.length > 0 ? {releaseNotes} : {}),
    };
}

export function signJwt({clientEmail, privateKey, audience, now}) {
    const issuedAt = Math.floor(now / 1000);
    const header = Buffer.from(JSON.stringify({alg: 'RS256', typ: 'JWT'})).toString('base64url');
    const claims = Buffer.from(JSON.stringify({iss: clientEmail, scope: SCOPE, aud: audience, iat: issuedAt, exp: issuedAt + 3600})).toString('base64url');
    const input = `${header}.${claims}`;
    return `${input}.${sign('sha256', Buffer.from(input), privateKey).toString('base64url')}`;
}

function networkError(error) {
    const code = error?.cause?.code;
    return typeof code === 'string' ? `${error.message} (${code})` : error.message;
}

function googleError(text) {
    try {
        const body = JSON.parse(text);
        const message = body?.error?.message ?? body?.error_description ?? body?.error;
        if (typeof message === 'string' && message !== '') return message;
    } catch {
        return text.slice(0, 300).trim() || 'no response body';
    }
    return 'no error message';
}

async function accessToken({fetch, endpoints, now}, account) {
    let response;
    try {
        response = await fetch(endpoints.token, {
            method: 'POST',
            headers: {'Content-Type': 'application/x-www-form-urlencoded'},
            body: new URLSearchParams({
                grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
                assertion: signJwt({...account, audience: endpoints.token, now: now()}),
            }).toString(),
            signal: AbortSignal.timeout(30_000),
        });
    } catch (error) {
        throw new Error(`The service-account token request failed: ${networkError(error)}`);
    }
    const text = await response.text();
    if (!response.ok) throw new Error(`Google refused the service-account token: HTTP ${response.status}: ${googleError(text)}`);
    let token;
    try {
        token = JSON.parse(text).access_token;
    } catch {
        token = undefined;
    }
    if (typeof token !== 'string' || token === '') throw new Error('Google returned no access token.');
    return token;
}

function createPlay({fetch, endpoints, packageName, token}) {
    const application = `/androidpublisher/v3/applications/${encodeURIComponent(packageName)}`;
    const editPath = (editId) => `${application}/edits/${encodeURIComponent(editId)}`;
    async function call(method, route, {json, bytes, contentType, upload = false, timeout = 60_000} = {}) {
        const headers = {Authorization: `Bearer ${token}`};
        let body;
        if (json !== undefined) {
            headers['Content-Type'] = 'application/json';
            body = JSON.stringify(json);
        } else if (bytes !== undefined) {
            headers['Content-Type'] = contentType;
            body = bytes;
        }
        const url = `${endpoints.api}${upload ? '/upload' : ''}${route}`;
        let response;
        try {
            response = await fetch(url, {method, headers, body, signal: AbortSignal.timeout(timeout)});
        } catch (error) {
            throw new PlayError(`${method} ${route} failed: ${networkError(error)}`);
        }
        const text = await response.text();
        if (!response.ok) throw new PlayError(`${method} ${route} failed: HTTP ${response.status}: ${googleError(text)}`);
        if (text.trim() === '') return {};
        try {
            return JSON.parse(text);
        } catch {
            throw new PlayError(`${method} ${route} returned a body that is not JSON.`);
        }
    }
    return {
        insertEdit: () => call('POST', `${application}/edits`),
        deleteEdit: (editId) => call('DELETE', editPath(editId)),
        listListings: (editId) => call('GET', `${editPath(editId)}/listings`),
        updateListing: (editId, listing) => call('PUT', `${editPath(editId)}/listings/${encodeURIComponent(listing.language)}`, {json: listing}),
        deleteImages: (editId, language, type) => call('DELETE', `${editPath(editId)}/listings/${encodeURIComponent(language)}/${type}`),
        uploadImage: (editId, language, type, image) => call('POST', `${editPath(editId)}/listings/${encodeURIComponent(language)}/${type}?uploadType=media`, {
            bytes: fs.readFileSync(image.file),
            contentType: image.contentType,
            upload: true,
            timeout: 300_000,
        }),
        getTrack: (editId) => call('GET', `${editPath(editId)}/tracks/${TRACK}`),
        updateTrack: (editId, releases) => call('PUT', `${editPath(editId)}/tracks/${TRACK}`, {json: {track: TRACK, releases}}),
        validate: (editId) => call('POST', `${editPath(editId)}:validate`),
        commit: (editId) => call('POST', `${editPath(editId)}:commit`),
    };
}

function listedLanguages(response) {
    return (response?.listings ?? []).map((listing) => listing?.language).filter((language) => typeof language === 'string').sort();
}

function describeRelease(release) {
    return `${release.status}${typeof release.userFraction === 'number' ? ` at ${release.userFraction}` : ''}`;
}

async function release(play, editId, plan, log) {
    const current = (await play.listListings(editId))?.listings ?? [];
    const missing = listedLanguages({listings: current}).filter((language) => !plan.listings.has(language));
    if (missing.length > 0) {
        throw new Error(`Play lists ${missing.join(', ')}, but store-listing/ has no file for ${missing.length === 1 ? 'it' : 'them'}: add store-listing/<language>.json for every listed language.`);
    }
    for (const listing of plan.listings.values()) {
        const video = listing.video ?? current.find((entry) => entry?.language === listing.language)?.video;
        await play.updateListing(editId, video ? {...listing, video} : listing);
        log(`Updated the ${listing.language} listing.`);
    }
    for (const {language, type, files} of plan.images) {
        await play.deleteImages(editId, language, type);
        for (const image of files) await play.uploadImage(editId, language, type, image);
        log(`Replaced the ${language} ${type} with ${files.length} image${files.length === 1 ? '' : 's'}.`);
    }
    await play.updateTrack(editId, [plan.release]);
    log(`Set ${TRACK} to ${plan.release.versionCodes[0]}, ${describeRelease(plan.release)}.`);
}

async function moveRollout(play, editId, options, log) {
    const releases = (await play.getTrack(editId))?.releases ?? [];
    const statuses = options.halt ? ['inProgress'] : ['inProgress', 'halted'];
    const staged = releases.filter((entry) => statuses.includes(entry?.status) &&
        (options.versionCode === null || (entry.versionCodes ?? []).map(String).includes(String(options.versionCode))));
    if (staged.length !== 1) {
        const found = releases.map((entry) => `${(entry?.versionCodes ?? []).join('+') || '?'} ${entry?.status}`).join(', ') || 'no release';
        throw new Error(`Expected one ${statuses.join(' or ')} ${TRACK} release${options.versionCode === null ? '' : ` of ${options.versionCode}`}; Play reports ${found}.`);
    }
    const [previous] = staged;
    const next = {...previous};
    if (options.halt) {
        next.status = 'halted';
    } else if (options.userFraction === 1) {
        next.status = 'completed';
        delete next.userFraction;
    } else {
        next.status = 'inProgress';
        next.userFraction = options.userFraction;
    }
    await play.updateTrack(editId, [next]);
    log(`Set ${TRACK} ${(previous.versionCodes ?? []).join('+')} from ${describeRelease(previous)} to ${describeRelease(next)}.`);
}

async function abandon(play, editId, warn) {
    try {
        await play.deleteEdit(editId);
        warn(`Deleted edit ${editId}; nothing was committed.`);
    } catch (error) {
        warn(`Could not delete edit ${editId} (${error.message}); it expires unused.`);
    }
}

export async function run(argv, {
    cwd = projectRoot,
    env = process.env,
    fetch = globalThis.fetch,
    endpoints = DEFAULT_ENDPOINTS,
    now = Date.now,
    privacyCheck = checkLivePrivacy,
    log = (line) => console.log(line),
    warn = (line) => console.error(line),
} = {}) {
    const options = parseArgs(argv);
    if (options.mode === 'help') {
        log(USAGE);
        return {mode: 'help'};
    }
    const account = readServiceAccount(env);
    const packageName = readPackageName(cwd);
    let plan = null;
    if (options.mode === 'release') {
        const listings = readListings(cwd);
        const languages = new Set(listings.keys());
        plan = {listings, images: readImages(options.images, languages), release: buildRelease(options.versionCode, options.userFraction, readReleaseNotes(cwd, languages))};
    }
    if (options.mode === 'release' || options.mode === 'rollout') {
        await privacyCheck();
        log('Live privacy policy links passed.');
    }
    const token = await accessToken({fetch, endpoints, now}, account);
    const play = createPlay({fetch, endpoints, packageName, token});
    const editId = (await play.insertEdit())?.id;
    if (typeof editId !== 'string' || editId === '') throw new Error('Play opened no edit.');
    log(`Opened edit ${editId} for ${packageName}.`);
    try {
        if (options.mode === 'languages') {
            const languages = listedLanguages(await play.listListings(editId));
            for (const language of languages) log(language);
            await play.deleteEdit(editId);
            log(`Deleted edit ${editId}.`);
            return {mode: options.mode, editId, languages, committed: false};
        }
        if (options.mode === 'release') await release(play, editId, plan, log);
        else await moveRollout(play, editId, options, log);
        await play.validate(editId);
        log(`Play validated edit ${editId}.`);
        if (options.dryRun) {
            await play.deleteEdit(editId);
            log(`Dry run: deleted edit ${editId} without committing.`);
            return {mode: options.mode, editId, committed: false};
        }
        await play.commit(editId);
        log(`Committed edit ${editId}.`);
        return {mode: options.mode, editId, committed: true};
    } catch (error) {
        await abandon(play, editId, warn);
        throw error;
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    net.setDefaultAutoSelectFamilyAttemptTimeout(5000);
    try {
        await run(process.argv.slice(2));
    } catch (error) {
        console.error(error instanceof UsageError ? `${error.message}\n\n${USAGE}` : error.message);
        process.exitCode = 1;
    }
}

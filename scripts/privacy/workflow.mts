import {createHash} from 'node:crypto';
import type {Stats} from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {SECTION_NAMES, validateIdentity} from './firebase.mts';
import type {AccountReader, FirestoreDocument, FirestoreValue} from './firebase.mts';

export type RequestRight = 'access' | 'portability' | 'erasure' | 'correction';
export type Jurisdiction = 'GDPR' | 'DPDP' | 'GDPR+DPDP' | 'other';

export type PrivacyRequest = {
    requestId: string;
    project: string;
    uid: string;
    right: RequestRight;
    jurisdiction: Jurisdiction;
    receivedAt: string;
    ownershipVerifiedAt: string;
};

export interface DeadlineReview {
    gdprInitialResponseReviewBy: string | null;
    internalReviewTarget: string;
    note: string;
}

export interface ExportedDocument extends FirestoreDocument {
    data: Record<string, unknown>;
}

export interface ErasureResource {
    path: string;
    exists: boolean;
    observedUpdateTime: string | null;
    reviewAction: string;
}

export interface AccountBundle {
    schemaVersion: number;
    request: PrivacyRequest;
    provenance: {
        startedAt: string;
        completedAt: string;
        scope: string[];
        consistentSnapshot: boolean;
        providerWrites: number;
        requests: number | null;
        note: string;
    };
    completeness: {status: string; providerGaps: string[]};
    deadlines: DeadlineReview;
    account: Record<string, unknown> | null;
    documents: ExportedDocument[];
    erasureReview: {
        status: string;
        ownershipEvidence: string;
        prerequisites: string[];
        resources: ErasureResource[];
        authAction: string;
        providerGaps: string[];
        subscriptionNotice: string;
    };
}

export interface CollectOptions {
    request: PrivacyRequest;
    reader: AccountReader;
    now?: () => number;
    maxDocuments?: number;
    maxBytes?: number;
}

export interface BundleReceipt {
    schemaVersion: number;
    requestId: string;
    createdAt: string;
    providerWrites: number;
    documents: number;
    sha256: string;
    file: string;
    disclosureStatus: string;
    purgeReviewBy: string;
}

export function validateRequest(value: PrivacyRequest & Readonly<Record<string, string>>, now = Date.now()): PrivacyRequest {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('invalid_request');
    const keys = ['requestId', 'project', 'uid', 'right', 'jurisdiction', 'receivedAt', 'ownershipVerifiedAt'];
    if (Object.keys(value).some(key => !keys.includes(key)) || keys.some(key => typeof value[key] !== 'string')) throw new Error('invalid_request');
    validateIdentity(value.project, value.uid);
    if (!/^[A-Z0-9][A-Z0-9-]{3,63}$/.test(value.requestId)
        || !['access', 'portability', 'erasure', 'correction'].includes(value.right)
        || !['GDPR', 'DPDP', 'GDPR+DPDP', 'other'].includes(value.jurisdiction)) throw new Error('invalid_request');
    for (const key of ['receivedAt', 'ownershipVerifiedAt']) {
        if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(value[key]) || !Number.isFinite(Date.parse(value[key]))
            || Date.parse(value[key]) > now) throw new Error('invalid_request_date');
        if (new Date(value[key]).toISOString() !== (value[key].includes('.') ? value[key] : value[key].replace('Z', '.000Z'))) throw new Error('invalid_request_date');
    }
    if (Date.parse(value.ownershipVerifiedAt) < Date.parse(value.receivedAt)) throw new Error('invalid_verification_date');
    return {...value};
}

export function deadlineReview(request: Pick<PrivacyRequest, 'receivedAt' | 'jurisdiction'>): DeadlineReview {
    const received = new Date(request.receivedAt);
    const nextMonth = new Date(received);
    nextMonth.setUTCDate(1); nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
    const lastDay = new Date(Date.UTC(nextMonth.getUTCFullYear(), nextMonth.getUTCMonth() + 1, 0)).getUTCDate();
    nextMonth.setUTCDate(Math.min(received.getUTCDate(), lastDay));
    return {gdprInitialResponseReviewBy: request.jurisdiction.includes('GDPR') ? nextMonth.toISOString() : null,
        internalReviewTarget: new Date(received.getTime() + 7 * 86400000).toISOString(),
        note: 'Review local deadline rules and act without undue delay. No extension is assumed. The internal target is not a statutory DPDP deadline.'};
}

function decoded(value: FirestoreValue): unknown {
    if ('stringValue' in value) return value.stringValue;
    if ('booleanValue' in value) return value.booleanValue;
    if ('nullValue' in value) return null;
    if ('doubleValue' in value) return value.doubleValue;
    if ('integerValue' in value) {
        const number = Number(value.integerValue);
        return Number.isSafeInteger(number) ? number : {integer: value.integerValue};
    }
    if ('mapValue' in value) return Object.fromEntries(Object.entries(value.mapValue.fields ?? {}).map(([key, item]) => [key, decoded(item)]));
    if ('arrayValue' in value) return (value.arrayValue.values ?? []).map(decoded);
    return value;
}

function reviewAction(documentPath: string, uid: string): string {
    if (documentPath === `journals/${uid}`) return 'establish-empty-deletion-barrier-first-and-retain';
    const section = documentPath.startsWith(`users/${uid}/sections/`) ? documentPath.slice(`users/${uid}/sections/`.length) : null;
    if (section !== null && SECTION_NAMES.includes(section)) return 'delete-section-after-barrier';
    if (documentPath === `users/${uid}`) return 'delete-v1-document-after-barrier';
    return 'review-for-erasure';
}

export async function collectAccount({request, reader, now = Date.now, maxDocuments = 5000, maxBytes = 64_000_000}: CollectOptions): Promise<AccountBundle> {
    request = validateRequest(request, now());
    const startedAt = new Date(now()).toISOString();
    const documents: ExportedDocument[] = []; const visited = new Set<string>(); let bytes = 0;
    async function visit(documentPath: string, source: FirestoreDocument | null | undefined, depth: number): Promise<void> {
        if (depth > 20 || visited.has(documentPath) || visited.size >= maxDocuments) throw new Error('document_limit');
        visited.add(documentPath);
        const doc = source === undefined ? await reader.readDocument(documentPath) : source;
        const row: FirestoreDocument = doc ?? {path: documentPath, exists: false};
        const data: Record<string, unknown> = Object.fromEntries(Object.entries(row.fields ?? {}).map(([key, value]) => [key, decoded(value)]));
        for (const key of ['watchlist', 'history', 'preferences', 'library', 'availabilityAlerts', 'payload']) {
            if (typeof data[key] === 'string') {try {data[key] = JSON.parse(data[key]);} catch {}}
        }
        bytes += Buffer.byteLength(JSON.stringify({...row, data}));
        if (bytes > maxBytes) throw new Error('export_limit');
        documents.push({...row, data});
        for (const collection of await reader.collections(documentPath)) {
            for (const child of await reader.documents(documentPath, collection)) await visit(child.path, child, depth + 1);
        }
    }
    const account = await reader.account();
    for (const root of reader.roots) await visit(root, undefined, 0);
    const completedAt = new Date(now()).toISOString();
    const providerGaps = [
        'RevenueCat customer and purchase records, Stripe payment records, and Google Play billing and retention for purchases in Yify 1.8 and earlier, require separate requests.',
        'Google Analytics for Firebase, Sentry, AdMob and its consent records, EAS Update install IDs and EAS Hosting request logs are not exported here; Crashlytics only for 1.8.x installs.',
        'Support mail, backups, local device data (unsynced library, recent searches, consent choices, caches, desktop alert files) and the entitlement cache on each device need separate assessment.',
        'Auth password hashes, salts, session credentials, MFA recovery material and unrecognized Auth fields are intentionally excluded.',
        'Only the default Firebase Auth tenant, the default Firestore database and the account roots users/{uid} (with its sections subcollection and any other child collection) and journals/{uid} are covered; other schemas require inventory review.',
    ];
    return {schemaVersion: 1, request, provenance: {startedAt, completedAt, scope: [...reader.roots],
        consistentSnapshot: false, providerWrites: 0, requests: reader.requestCount?.() ?? null,
        note: 'Paginated reads are not a transaction. Data may change during collection; updateTime is retained per document. Missing parents are traversed.'},
        completeness: {status: 'covered-sources-collected-provider-review-required', providerGaps},
        deadlines: deadlineReview(request), account, documents,
        erasureReview: {status: 'plan-only-no-deletion-performed', ownershipEvidence: 'Review verification record outside this bundle before any action.',
            prerequisites: ['Verify identity and request scope.', 'Review lawful retention and third-party data before release or erasure.',
                'Prevent stale-client restoration: establish the empty journals/{uid} deletion barrier (deleting: true) before removing any content.',
                'Then delete every users/{uid}/sections document and users/{uid}, and only then the Firebase Auth user, in the order of the in-app deletion.',
                'Re-read every resource and compare updateTime before approved mutation; this export is not an executable deletion batch.'],
            resources: documents.map(doc => ({path: doc.path, exists: doc.exists, observedUpdateTime: doc.updateTime ?? null,
                reviewAction: reviewAction(doc.path, request.uid)})),
            authAction: account ? 'review-auth-deletion-and-session-revocation' : 'no-account-found',
            providerGaps, subscriptionNotice: 'Erasure does not cancel a subscription or establish a right to a refund.'}};
}

export async function validateOutputDirectory(directory: unknown): Promise<string> {
    if (typeof directory !== 'string' || !path.isAbsolute(directory)) throw new Error('output_requires_absolute_path');
    const target = path.resolve(directory);
    const parent = path.dirname(target);
    if (await fs.realpath(parent) !== parent) throw new Error('output_parent_symlink');
    if (!(await fs.stat(parent)).isDirectory()) throw new Error('output_parent_not_directory');
    for (let ancestor = parent; ; ancestor = path.dirname(ancestor)) {
        let gitEntry: Stats | undefined;
        try {gitEntry = await fs.lstat(path.join(ancestor, '.git'));} catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        }
        if (gitEntry) throw new Error('output_inside_git_worktree');
        if (path.dirname(ancestor) === ancestor) break;
    }
    let existing: Stats | undefined;
    try {existing = await fs.lstat(target);} catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    if (existing) throw new Error('EEXIST: output directory must be new');
    return target;
}

export async function writeBundle(directory: string, bundle: AccountBundle): Promise<BundleReceipt> {
    const target = await validateOutputDirectory(directory);
    await fs.mkdir(target, {mode: 0o700});
    const payload = `${JSON.stringify(bundle, null, 2)}\n`;
    const receipt: BundleReceipt = {schemaVersion: 1, requestId: bundle.request.requestId, createdAt: bundle.provenance.completedAt,
        providerWrites: 0, documents: bundle.documents.filter(doc => doc.exists).length,
        sha256: createHash('sha256').update(payload).digest('hex'), file: 'account-export.json',
        disclosureStatus: 'restricted-operator-review-required', purgeReviewBy: new Date(Date.parse(bundle.provenance.completedAt) + 7 * 86400000).toISOString()};
    try {
        await fs.writeFile(path.join(target, 'account-export.json'), payload, {encoding: 'utf8', mode: 0o600, flag: 'wx'});
        await fs.writeFile(path.join(target, 'receipt.json'), `${JSON.stringify(receipt, null, 2)}\n`, {encoding: 'utf8', mode: 0o600, flag: 'wx'});
    } catch (error) {
        await fs.rm(target, {recursive: true, force: true});
        throw error;
    }
    return receipt;
}

import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import {join, relative} from 'node:path';
import {test} from 'node:test';

interface SourceFile {
  file: string;
  text: string;
}

const ROOT = join(import.meta.dirname, '../..');

const VERDICTS: Readonly<Record<string, string>> = {
  private: 'the response varies with the header and is private, no-store, so no shared cache keeps it',
  'rate-limit': 'keys the per-client admission bucket; a refusal is a 429 with no-store',
  'post-body': 'validates a POST body; no shared cache reuses a POST response',
  preflight: 'answers a CORS preflight with no-store',
  log: 'reaches only request logs and error reports, never the response',
  proxy: 'forwarded to the Firebase Auth helper, whose answer is private to the browser and no-store',
  upstream: 'reads an upstream response, not the client request',
  'legacy-301': 'a refused or failed lookup drops the slug from the legacy 301 Location; that URL opens the same movie and the client restores the canonical URL in place',
};

const READS: Readonly<Record<string, string>> = {
  'src/server/auth/firebaseProxy.ts request.headers content-length': 'post-body',
  'src/server/auth/firebaseProxy.ts request.headers eas-colo': 'log',
  'src/server/auth/firebaseProxy.ts request.headers *': 'proxy',
  'src/server/catalog/admission.ts request.headers x-real-ip': 'rate-limit',
  'src/server/catalog/availabilityAccess.ts request.headers authorization': 'private',
  'src/server/catalog/handler.ts request.headers access-control-request-method': 'preflight',
  'src/server/catalog/handler.ts request.headers access-control-request-headers': 'preflight',
  'src/server/catalog/handler.ts admission x-real-ip': 'rate-limit',
  'src/server/catalog/subscribers/authorizer.ts request.headers authorization': 'private',
  'src/server/catalog/subscribers/firebase.ts response.headers cache-control': 'upstream',
  'src/server/catalog/subscribers/firebase.ts response.headers age': 'upstream',
  'src/server/endpoints/geo.ts request.headers eas-ip-country': 'private',
  'src/server/http/admission.ts request.headers x-real-ip': 'rate-limit',
  'src/server/http/body.ts headers content-length': 'post-body',
  'src/server/http/params.ts request.headers content-type': 'post-body',
  'src/server/http/params.ts request.headers *': 'post-body',
  'src/server/http/respond.ts request.headers x-forwarded-host': 'log',
  'src/server/http/respond.ts request.headers eas-colo': 'log',
  'src/server/http/respond.ts admission x-real-ip': 'rate-limit',
  'src/server/middleware/legacyRedirects.ts admission x-real-ip': 'legacy-301',
  'src/server/sources/nyaa/nyaa.ts response.headers retry-after': 'upstream',
  'src/server/sources/nyaa/nyaa.ts response.headers content-length': 'upstream',
  'src/server/sources/nyaa/nyaa.ts response.headers content-type': 'upstream',
  'src/server/tmdb/client.ts response.headers retry-after': 'upstream',
  'src/server/tmdb/images.ts response.headers retry-after': 'upstream',
  'src/server/tmdb/images.ts result.headers content-type': 'upstream',
};

function walk(directory: string, keep: (name: string) => boolean, files: string[] = []): string[] {
  for (const entry of readdirSync(directory, {withFileTypes: true})) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (!['fixtures', 'testing'].includes(entry.name)) walk(path, keep, files);
    } else if (keep(entry.name)) {
      files.push(path);
    }
  }
  return files;
}

const SOURCE = (name: string): boolean => /\.tsx?$/.test(name) && !/\.test\./.test(name);

function requestCode(): SourceFile[] {
  const routes = walk(join(ROOT, 'app'), (name) => /\+(?:api|middleware)\.ts$/.test(name));
  return [...walk(join(ROOT, 'src/server'), SOURCE), ...routes].map((file) => ({file: relative(ROOT, file).split('\\').join('/'), text: readFileSync(file, 'utf8')}));
}

function headerReads(file: string, text: string): Set<string> {
  const reads = new Set<string>();
  for (const match of text.matchAll(/([\w$.]*headers)\.(?:get|has)\(\s*['"]([^'"]+)['"]/gi)) reads.add(`${file} ${match[1]} ${match[2].toLowerCase()}`);
  for (const match of text.matchAll(/(?<!\.\.\.)\brequest\.headers\b(?!\.(?:get|has)\()/g)) reads.add(`${file} ${match[0]} *`);
  if (/\.acquire\(\s*request\b/.test(text)) reads.add(`${file} admission x-real-ip`);
  return reads;
}

test('every request header read in per-request code has a recorded verdict, and none lets a shared cache keep a header-dependent answer', () => {
  const found = new Set(requestCode().flatMap(({file, text}) => [...headerReads(file, text)]));
  const unknown = [...found].filter((read) => !(read in READS)).sort();
  const stale = Object.keys(READS).filter((read) => !found.has(read)).sort();
  assert.deepEqual(unknown, [], `record a verdict for each new header read: ${unknown.join('; ')}`);
  assert.deepEqual(stale, [], `remove the verdicts for reads that are gone: ${stale.join('; ')}`);
  for (const [read, verdict] of Object.entries(READS)) assert.ok(verdict in VERDICTS, `${read}: ${verdict}`);
});

test('the scanner sees direct reads, whole-header forwarding and admission keys, and skips spread upstream headers', () => {
  const text = [
    "const a = request.headers.get('Accept');",
    "if (req.headers.has('Cookie')) {}",
    'forward(request.headers);',
    "fetch(url, {headers: {...request.headers}});",
    'admission.acquire(request, pool, 1);',
  ].join('\n');
  assert.deepEqual([...headerReads('x.ts', text)].sort(), ['x.ts admission x-real-ip', 'x.ts req.headers cookie', 'x.ts request.headers *', 'x.ts request.headers accept']);
});

test('no API handler reads the forwarded host: publicHost stays inside the response helper', () => {
  const users = requestCode().filter(({text}) => /\bpublicHost\b/.test(text)).map(({file}) => file);
  assert.deepEqual(users, ['src/server/http/respond.ts']);
});

test('no page reads request headers: pages are prerendered files chosen by path alone', () => {
  const pages = walk(join(ROOT, 'app'), (name) => SOURCE(name) && !/\+(?:api|middleware)\.ts$/.test(name));
  assert.ok(pages.length > 20);
  for (const file of pages) {
    const text = readFileSync(file, 'utf8');
    assert.doesNotMatch(text, /\bheaders\b|\bcookies?\b|\brequest\b/i, relative(ROOT, file));
  }
});

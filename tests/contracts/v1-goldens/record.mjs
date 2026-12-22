import {execFileSync} from 'node:child_process';
import {existsSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {dirname, extname, join, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../../..');
const USAGE = `Usage, from the repository root:
  git -C <main checkout> worktree add --detach <v1 path> v1-baseline
  node --experimental-transform-types --disable-warning=ExperimentalWarning --disable-warning=MODULE_TYPELESS_PACKAGE_JSON tests/contracts/v1-goldens/record.mjs <v1 path>
  git -C <main checkout> worktree remove <v1 path>`;

const v1Root = process.argv[2] === undefined ? '' : resolve(process.argv[2]);
if (!v1Root || !existsSync(join(v1Root, 'data/server/catalog/handler.ts'))) {
  console.error(USAGE);
  process.exit(1);
}

const SOURCE_EXTENSIONS = ['.ts', '.tsx'];

function findSource(base) {
  if (extname(base) && existsSync(base) && statSync(base).isFile()) return base;
  for (const extension of SOURCE_EXTENSIONS) {
    if (existsSync(base + extension)) return base + extension;
  }
  if (existsSync(base) && statSync(base).isDirectory()) {
    for (const extension of SOURCE_EXTENSIONS) {
      const index = join(base, `index${extension}`);
      if (existsSync(index)) return index;
    }
  }
  return null;
}

const V1_URL = pathToFileURL(`${v1Root}/`).href;
const PACKAGE_PARENT = pathToFileURL(join(ROOT, 'package.json')).href;

registerHooks({
  resolve(specifier, context, nextResolve) {
    const fromV1 = context.parentURL?.startsWith(V1_URL) === true;
    let base = null;
    if (fromV1 && specifier.startsWith('@/')) base = join(v1Root, specifier.slice(2));
    else if (fromV1 && (specifier.startsWith('./') || specifier.startsWith('../')) && !extname(specifier)) {
      base = resolve(dirname(fileURLToPath(context.parentURL)), specifier);
    }
    if (base !== null) {
      const file = findSource(base);
      if (file !== null) return nextResolve(pathToFileURL(file).href, context);
    }
    if (fromV1 && !specifier.startsWith('.') && !specifier.startsWith('/') && !specifier.includes(':')) {
      return nextResolve(specifier, {...context, parentURL: PACKAGE_PARENT});
    }
    return nextResolve(specifier, context);
  },
});

const {ROUTES, createIdentity, createUpstream, installClock, moduleExports, runCases} = await import('./harness.mjs');
const identity = await createIdentity();

const recordings = JSON.parse(readFileSync(join(ROOT, 'src/server/sources/fixtures/recordings.json'), 'utf8'));
const clock = installClock();
const upstream = createUpstream({recordings, identity});
globalThis.fetch = upstream.fetch;

const modules = {};
for (const [route, {file}] of Object.entries(ROUTES)) modules[route] = await import(pathToFileURL(join(v1Root, file)).href);

const cases = await runCases(modules, {upstream, clock, identity});
clock.restore();
if (upstream.misses.length > 0) {
  console.error(`Unrecorded upstream requests:\n${upstream.misses.join('\n')}`);
  process.exit(1);
}

const commit = execFileSync('git', ['-C', v1Root, 'rev-parse', '--short=12', 'HEAD'], {encoding: 'utf8'}).trim();
writeFileSync(join(HERE, 'goldens.json'), `${JSON.stringify({source: `v1-baseline ${commit}`, exports: moduleExports(modules), cases}, null, 1)}\n`);
console.log(`Recorded ${cases.length} cases from v1-baseline ${commit}`);

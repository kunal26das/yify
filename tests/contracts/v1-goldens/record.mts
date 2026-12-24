import {execFileSync} from 'node:child_process';
import {existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {tmpdir} from 'node:os';
import {dirname, extname, join, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import type {CaseResult, RouteModule, SerializedResponse, UpstreamOptions} from './harness.mts';

type PassName = 'documented' | 'legacy';

interface PassResult {
  exports: Record<string, string[]>;
  cases: CaseResult[];
  subscribed: string[];
}

interface MergedGoldens {
  exports: Record<string, string[]>;
  cases: (CaseResult & {v1?: SerializedResponse})[];
  ownerDecisions: number;
}

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../../..');
const PASSES: readonly string[] = ['documented', 'legacy'];
const USAGE = `Usage, from the repository root:
  git -C <main checkout> worktree add --detach <v1 path> v1-baseline
  node --experimental-transform-types --disable-warning=ExperimentalWarning --disable-warning=MODULE_TYPELESS_PACKAGE_JSON tests/contracts/v1-goldens/record.mts <v1 path>
  git -C <main checkout> worktree remove <v1 path>`;

const [target, flag, pass, outFlag, out] = process.argv.slice(2);
const v1Root = target === undefined ? '' : resolve(target);
const passMode = flag === '--pass' && PASSES.includes(pass) && outFlag === '--out' && out !== undefined;
if (!v1Root || !existsSync(join(v1Root, 'data/server/catalog/handler.ts')) || (flag !== undefined && !passMode)) {
  console.error(USAGE);
  process.exit(1);
}

const SOURCE_EXTENSIONS = ['.ts', '.tsx'];

function findSource(base: string): string | null {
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

async function recordPass(name: PassName, file: string): Promise<void> {
  const v1Url = pathToFileURL(`${v1Root}/`).href;
  const packageParent = pathToFileURL(join(ROOT, 'package.json')).href;
  registerHooks({
    resolve(specifier, context, nextResolve) {
      const fromV1 = context.parentURL?.startsWith(v1Url) === true;
      let base: string | null = null;
      if (fromV1 && specifier.startsWith('@/')) base = join(v1Root, specifier.slice(2));
      else if (fromV1 && (specifier.startsWith('./') || specifier.startsWith('../')) && !extname(specifier)) {
        base = resolve(dirname(fileURLToPath(context.parentURL!)), specifier);
      }
      if (base !== null) {
        const source = findSource(base);
        if (source !== null) return nextResolve(pathToFileURL(source).href, context);
      }
      if (fromV1 && !specifier.startsWith('.') && !specifier.startsWith('/') && !specifier.includes(':')) {
        return nextResolve(specifier, {...context, parentURL: packageParent});
      }
      return nextResolve(specifier, context);
    },
  });
  const {ENTITLEMENT_PROJECT_IDS, ROUTES, createIdentity, createUpstream, installClock, moduleExports, runCases} = await import('./harness.mts');
  const identity = await createIdentity();
  const recordings: UpstreamOptions['recordings'] = JSON.parse(readFileSync(join(ROOT, 'src/server/sources/fixtures/recordings.json'), 'utf8'));
  const clock = installClock();
  const upstream = createUpstream({recordings, identity, entitlementProjectId: ENTITLEMENT_PROJECT_IDS[name]});
  globalThis.fetch = upstream.fetch;
  const modules: Record<string, RouteModule> = {};
  for (const [route, {file: routeFile}] of Object.entries(ROUTES)) modules[route] = await import(pathToFileURL(join(v1Root, routeFile)).href);
  const cases = await runCases(modules, {upstream, clock, identity});
  clock.restore();
  if (upstream.misses.length > 0) throw new Error(`Unrecorded upstream requests in the ${name} pass:\n${upstream.misses.join('\n')}`);
  writeFileSync(file, JSON.stringify({exports: moduleExports(modules), cases, subscribed: [...upstream.subscribed].sort()}));
}

function sameNames(left: readonly string[], right: readonly string[]): boolean {
  return isDeepStrictEqual([...left].sort(), [...right].sort());
}

function merge({documented, legacy}: Record<string, PassResult>): MergedGoldens {
  if (!isDeepStrictEqual(documented.exports, legacy.exports)) throw new Error('The two passes saw different route exports');
  if (!isDeepStrictEqual(documented.cases.map((entry) => entry.name), legacy.cases.map((entry) => entry.name))) throw new Error('The two passes ran different cases');
  if (!sameNames(documented.subscribed, legacy.subscribed)) throw new Error('RevenueCat reported the subscription in different cases in the two passes');
  const differing = documented.cases.filter((entry, index) => !isDeepStrictEqual(entry, legacy.cases[index])).map((entry) => entry.name);
  if (!sameNames(differing, documented.subscribed)) {
    throw new Error(`The passes must differ exactly where RevenueCat reports the paying subscription.\nDiffering: ${differing.join(', ')}\nSubscribed: ${documented.subscribed.join(', ')}`);
  }
  const cases = legacy.cases.map((entry, index) => {
    if (!differing.includes(entry.name)) return entry;
    const v1 = documented.cases[index].response!;
    if (v1.status !== 403) throw new Error(`${entry.name}: v1-baseline answered ${v1.status} to the documented payload, expected its 403 refusal`);
    return {...entry, v1};
  });
  return {exports: legacy.exports, cases, ownerDecisions: differing.length};
}

if (passMode) {
  await recordPass(pass as PassName, out);
} else {
  const scratch = mkdtempSync(join(tmpdir(), 'v1-goldens-'));
  try {
    const results: Record<string, PassResult> = {};
    for (const name of PASSES) {
      const file = join(scratch, `${name}.json`);
      execFileSync(process.execPath, [...process.execArgv, fileURLToPath(import.meta.url), v1Root, '--pass', name, '--out', file], {cwd: ROOT, stdio: 'inherit'});
      results[name] = JSON.parse(readFileSync(file, 'utf8'));
    }
    const {exports, cases, ownerDecisions} = merge(results);
    const commit = execFileSync('git', ['-C', v1Root, 'rev-parse', '--short=12', 'HEAD'], {encoding: 'utf8'}).trim();
    writeFileSync(join(HERE, 'goldens.json'), `${JSON.stringify({source: `v1-baseline ${commit}`, exports, cases}, null, 1)}\n`);
    console.log(`Recorded ${cases.length} cases from v1-baseline ${commit}; ${ownerDecisions} carry v1's answer to RevenueCat's documented payload beside the answer v2 owes paying subscribers`);
  } finally {
    rmSync(scratch, {recursive: true, force: true});
  }
}

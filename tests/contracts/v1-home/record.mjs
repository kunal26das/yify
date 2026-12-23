import {execFileSync} from 'node:child_process';
import {existsSync, statSync, writeFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {dirname, extname, join, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {SELECTION_CASES} from './cases.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../../..');
const USAGE = `Usage, from the repository root:
  git -C <main checkout> worktree add --detach <v1 path> v1-baseline
  node --experimental-transform-types --disable-warning=ExperimentalWarning --disable-warning=MODULE_TYPELESS_PACKAGE_JSON tests/contracts/v1-home/record.mjs <v1 path>
  git -C <main checkout> worktree remove <v1 path>`;
const SHELVES_FILE = 'presentation/movies/constants/homeShelves.ts';
const SELECTION_FILE = 'presentation/movies/homeShelfSelection.ts';

const v1Root = process.argv[2] === undefined ? '' : resolve(process.argv[2]);
if (!v1Root || !existsSync(join(v1Root, SHELVES_FILE)) || !existsSync(join(v1Root, SELECTION_FILE))) {
  console.error(USAGE);
  process.exit(1);
}

function findSource(base) {
  if (extname(base) && existsSync(base) && statSync(base).isFile()) return base;
  for (const extension of ['.ts', '.tsx']) {
    if (existsSync(base + extension)) return base + extension;
  }
  for (const extension of ['.ts', '.tsx']) {
    const index = join(base, `index${extension}`);
    if (existsSync(index)) return index;
  }
  return null;
}

const V1_URL = pathToFileURL(`${v1Root}/`).href;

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
    return nextResolve(specifier, context);
  },
});

const shelves = await import(pathToFileURL(join(v1Root, SHELVES_FILE)).href);
const selection = await import(pathToFileURL(join(v1Root, SELECTION_FILE)).href);

function movie(id) {
  return {id, title: `Movie ${id}`};
}

function runCase(testCase) {
  const select = selection.createHomeShelfSelector();
  return testCase.steps.map((step) => {
    const result = select(step.shelves.map((shelf) => ({...shelf, movies: shelf.movies.map(movie)})), step.hero.map(movie));
    return {
      shelves: result.shelves.map((shelf) => ({key: shelf.key, ids: shelf.movies.map((item) => item.id), status: shelf.status, needsRequest: shelf.needsRequest})),
      needsMore: result.needsMore,
    };
  });
}

const commit = execFileSync('git', ['-C', v1Root, 'rev-parse', '--short=12', 'HEAD'], {encoding: 'utf8'}).trim();
const goldens = {
  source: `v1-baseline ${commit}`,
  files: [SHELVES_FILE, SELECTION_FILE],
  heroQuery: shelves.HERO_QUERY,
  heroLimit: shelves.HERO_LIMIT,
  apiMaxLimit: shelves.API_MAX_LIMIT,
  minShelfMovies: selection.MIN_SHELF_MOVIES,
  shelves: shelves.HOME_SHELVES,
  selection: SELECTION_CASES.map((testCase) => ({name: testCase.name, steps: runCase(testCase)})),
};
writeFileSync(join(HERE, 'goldens.json'), `${JSON.stringify(goldens, null, 1)}\n`);
console.log(`Recorded ${goldens.shelves.length} shelves and ${goldens.selection.length} selection cases from v1-baseline ${commit} into ${join(HERE, 'goldens.json').slice(ROOT.length + 1)}`);

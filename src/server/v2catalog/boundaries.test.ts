import assert from 'node:assert/strict';
import {existsSync, readdirSync, readFileSync, statSync} from 'node:fs';
import {dirname, join, posix, relative} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const HERE = 'src/server/v2catalog';
const TEST_FILE = /\.test\.[cm]?[jt]sx?$/;

function walk(directory: string): string[] {
  const absolute = join(ROOT, directory);
  if (!existsSync(absolute)) return [];
  return readdirSync(absolute).flatMap((name) => {
    const path = posix.join(directory, name);
    return statSync(join(ROOT, path)).isDirectory() ? walk(path) : [path];
  });
}

function valueImports(path: string): string[] {
  const text = readFileSync(join(ROOT, path), 'utf8');
  const specifiers: string[] = [];
  for (const match of text.matchAll(/\b(?:import|export)\s+(type\s+)?(?:[^'";]*?\s+from\s+)?['"]([^'"]+)['"]/g)) {
    if (match[1] === undefined) specifiers.push(match[2]);
  }
  for (const match of text.matchAll(/\b(?:import|require)\(\s*['"]([^'"]+)['"]\s*\)/g)) specifiers.push(match[1]);
  return specifiers;
}

function resolveLocal(from: string, specifier: string): string | null {
  const base = specifier.startsWith('@/') ? `src/${specifier.slice(2)}`
    : specifier.startsWith('.') ? relative(ROOT, join(ROOT, dirname(from), specifier)).split('\\').join('/') : null;
  if (base === null) return null;
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`]) {
    if (existsSync(join(ROOT, candidate)) && statSync(join(ROOT, candidate)).isFile()) return candidate;
  }
  return base;
}

function reach(entry: string): {files: Set<string>; packages: Set<string>} {
  const files = new Set<string>();
  const packages = new Set<string>();
  const queue = [entry];
  while (queue.length > 0) {
    const file = queue.pop() as string;
    if (files.has(file)) continue;
    files.add(file);
    if (!/\.tsx?$/.test(file)) continue;
    for (const specifier of valueImports(file)) {
      const local = resolveLocal(file, specifier);
      if (local === null) packages.add(specifier);
      else queue.push(local);
    }
  }
  return {files, packages};
}

const MODULES = walk(HERE).filter((path) => path.endsWith('.ts') && !TEST_FILE.test(path));

test('only the API endpoints, the legacy redirects and the fixtures import the v2 catalog loaders', () => {
  const importers = [...walk('app'), ...walk('src')]
    .filter((path) => /\.(?:ts|tsx|cts|mts|js|cjs|mjs)$/.test(path) && !TEST_FILE.test(path) && !path.startsWith(`${HERE}/`) && !path.includes('/testing/'))
    .filter((path) => /v2catalog/.test(readFileSync(join(ROOT, path), 'utf8')))
    .sort();
  assert.deepEqual(importers.filter((path) => !path.startsWith('src/server/')), []);
  assert.deepEqual(importers, [
    'src/server/endpoints/anime.ts',
    'src/server/endpoints/availability.ts',
    'src/server/endpoints/catalogList.ts',
    'src/server/endpoints/facts.ts',
    'src/server/endpoints/find.ts',
    'src/server/endpoints/findBatch.ts',
    'src/server/endpoints/home.ts',
    'src/server/endpoints/releases.ts',
    'src/server/endpoints/search.ts',
    'src/server/endpoints/season.ts',
    'src/server/endpoints/shows.ts',
    'src/server/endpoints/title.ts',
    'src/server/fixtures/catalog.ts',
    'src/server/middleware/legacyRedirects.ts',
  ]);
});

test('only the anime loader reaches the Nyaa parser, and no loader reaches jose or the v1 route handler', () => {
  assert.deepEqual(MODULES.map((path) => posix.basename(path)).sort(), ['anime.ts', 'availability.ts', 'context.ts', 'find.ts', 'home.ts', 'keys.ts', 'movies.ts', 'project.ts', 'shows.ts']);
  for (const module of MODULES) {
    const {files, packages} = reach(module);
    assert.deepEqual([...files].filter((file) => !existsSync(join(ROOT, file))), [], module);
    const nyaa = [...files].filter((file) => file.startsWith('src/server/sources/nyaa/'));
    assert.deepEqual([...packages].filter((name) => name === 'jose'), [], module);
    assert.ok(!files.has('src/server/catalog/repositories.ts') && !files.has('src/server/catalog/handler.ts'), module);
    if (module.endsWith('/anime.ts')) {
      assert.deepEqual(nyaa, ['src/server/sources/nyaa/nyaa.ts'], module);
    } else {
      assert.deepEqual(nyaa, [], module);
      assert.deepEqual([...packages], [], module);
    }
  }
});

test('the anime access route reaches the subscriber check but no loader, release parser or upstream fixture', () => {
  const {files, packages} = reach('app/api/v2/anime/access+api.ts');
  assert.deepEqual([...files].filter((file) => !existsSync(join(ROOT, file))), []);
  assert.ok(files.has('src/server/catalog/subscribers/authorizer.ts'));
  assert.deepEqual([...files].filter((file) => file.startsWith(`${HERE}/`) || file.startsWith('src/server/sources/') || file.startsWith('src/server/fixtures/') || file === 'src/server/catalog/routes/upstream.ts'), []);
  assert.deepEqual([...packages].filter((name) => name.startsWith('@xmldom/')), []);
});

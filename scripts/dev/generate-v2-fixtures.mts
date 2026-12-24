import {mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

await import('../../tests/setup/register.mts');

export const FIXTURE_DIR = fileURLToPath(new URL('../../src/server/fixtures/v2/', import.meta.url));

function read(name: string): string | null {
  try {
    return readFileSync(join(FIXTURE_DIR, name), 'utf8');
  } catch {
    return null;
  }
}

const {buildFixtures} = await import('../../src/server/testing/fixtureGenerator.ts');
const files = await buildFixtures();
const present = readdirSync(FIXTURE_DIR, {withFileTypes: true}).filter((entry) => entry.isFile()).map((entry) => entry.name);
const stale = present.filter((name) => !files.has(name));
const changed = [...files].filter(([name, text]) => read(name) !== text).map(([name]) => name);

if (process.argv.includes('--check')) {
  if (stale.length > 0 || changed.length > 0) {
    console.error(`src/server/fixtures/v2 is out of date: ${[...changed.map((name) => `changed ${name}`), ...stale.map((name) => `stale ${name}`)].join(', ')}`);
    console.error('Run node scripts/dev/generate-v2-fixtures.mts to regenerate it.');
    process.exit(1);
  }
  console.log(`src/server/fixtures/v2 matches the generator (${files.size} files).`);
} else {
  mkdirSync(FIXTURE_DIR, {recursive: true});
  for (const name of stale) rmSync(join(FIXTURE_DIR, name));
  for (const [name, text] of files) writeFileSync(join(FIXTURE_DIR, name), text);
  console.log(`Wrote ${files.size} fixtures to src/server/fixtures/v2 (${changed.length} changed, ${stale.length} removed).`);
}

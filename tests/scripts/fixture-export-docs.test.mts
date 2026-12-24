import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dirname, join, relative} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {DEFAULT_FIXTURE_BUILD} from '../../scripts/dev/serve-api.mts';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const read = (file: string) => readFileSync(join(root, file), 'utf8');
const scripts: Record<string, string> = JSON.parse(read('package.json')).scripts;
const FIXTURE_EXPORT = scripts['export:web:fixtures'].match(/--output-dir (\S+)/)![1];
const SERVE_FIXTURES = `YIFY_API_FIXTURES=1 npx expo serve ${FIXTURE_EXPORT} --port 8790`;
const SERVE_PRODUCTION_IN_FIXTURE_MODE = /YIFY_API_FIXTURES=1 (?:npx )?expo serve dist(?![-\w])/;

function section(markdown: string, heading: string): string {
  const start = markdown.indexOf(`\n${heading}\n`);
  assert.notEqual(start, -1, `no "${heading}" heading`);
  const level = heading.match(/^#+/)![0];
  const next = markdown.slice(start + heading.length + 2).search(new RegExp(`\\n#{1,${level.length}} `));
  return markdown.slice(start, next === -1 ? undefined : start + heading.length + 2 + next);
}

test('yarn export:web writes and finalizes the production export, then the fixture export that serve-api --fixtures reads', () => {
  assert.equal(FIXTURE_EXPORT, 'dist-fixtures');
  assert.match(scripts['export:web'], /--output-dir dist && node scripts\/finalize-web-export\.mts dist && yarn export:web:fixtures$/);
  assert.match(scripts['export:web:fixtures'], /^YIFY_EXPORT_FIXTURES=1 /);
  assert.match(scripts['export:web:fixtures'], /--output-dir dist-fixtures && node scripts\/finalize-web-export\.mts dist-fixtures$/);
  assert.equal(relative(root, DEFAULT_FIXTURE_BUILD), `${FIXTURE_EXPORT}/server`);
});

test('yarn deploy:web:preview runs the deploy workflow\'s preview steps: the checked production export, the derived preview checked against it, its maps stripped, then that folder deployed', () => {
  assert.equal(scripts['export:web:preview'], 'node scripts/finalize-web-export.mts dist --preview dist-preview && node scripts/check-web-export.mts dist-preview --preview-of dist');
  assert.equal(scripts['deploy:web:preview'], 'yarn export:web && yarn check:web && yarn export:web:preview && node scripts/check-web-export.mts dist-preview --preview-of dist && node scripts/web-deploy.mts strip-maps dist-preview && bash scripts/eas.sh deploy --export-dir dist-preview --environment production --alias v2');
  assert.doesNotMatch(scripts['deploy:web:preview'], /--prod\b|--no-source-maps|--export-dir dist(?![-\w])/);
  assert.match(read('.gitignore'), /^dist-preview\/$/m);
});

test('the docs serve fixture mode from the fixture export, never from the production export', () => {
  const development = read('docs/development.md');
  const claude = read('CLAUDE.md');
  const spec = read('docs/v2/SPEC.md');
  const partQ = section(spec, '# Part Q — QA plan');
  for (const [name, text] of [['docs/development.md', development], ['CLAUDE.md', claude]]) {
    assert.ok(text.includes(`\`${FIXTURE_EXPORT}/server\` with \`--fixtures\``), `${name} says serve-api --fixtures reads ${FIXTURE_EXPORT}/server`);
  }
  assert.ok(development.includes(SERVE_FIXTURES));
  assert.ok(section(partQ, '## Q2. Web: local run and screenshots').includes(SERVE_FIXTURES));
  const acceptance = section(spec, '### C3.8 Web acceptance (checked by `scripts/check-web-export.mjs`, rewritten, §6.4)');
  assert.ok(acceptance.includes(`measures and scans \`dist\`, the production export`));
  assert.ok(acceptance.includes(`serves \`${FIXTURE_EXPORT}\`, the fixture export`));
  assert.ok(section(spec, '### C3.6 Initial-JS budget: ≤ 750 KB brotli per route (phase 1)').includes(`Serve the fixture export (\`${FIXTURE_EXPORT}\``));
  for (const [name, text] of [['docs/development.md', development], ['CLAUDE.md', claude], ['README.md', read('README.md')], ['Part Q of the specification', partQ]]) {
    assert.doesNotMatch(text, SERVE_PRODUCTION_IN_FIXTURE_MODE, `${name} serves fixture mode from the production export, which carries no fixture data`);
  }
});

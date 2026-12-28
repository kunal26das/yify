import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync, readdirSync, readFileSync} from 'node:fs';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {changedPaths, DEPLOY_JOB, DEPLOY_WORKFLOW, deployScope, lastPromotion, main, needsNoDeploy, NO_DEPLOY, PROMOTE_STEP, SERVED_STEP} from '../../scripts/deploy-scope.mts';
import {REPOSITORY} from '../../scripts/main-ci.mts';
import type {GitHubApi} from '../../scripts/main-ci.mts';

const PROMOTED = 'a'.repeat(40);
const HEAD = 'b'.repeat(40);
const OLDER = 'c'.repeat(40);
const BROKEN = 'd'.repeat(40);
const ROOT = `repos/${REPOSITORY}`;
const CHECKOUT = join(import.meta.dirname, '..', '..');
const DEPLOY_INPUT_FOLDERS = ['app', 'src', 'public', 'assets', 'plugins', 'config', 'scripts', 'tooling', 'patches', 'tools/eas-cli', 'tests/contracts', 'tests/policy'];
const DEPLOY_INPUT_FILES = ['app.config.js', 'app.json', 'babel.config.js', 'metro.config.cts', 'entry.ts', 'package.json', 'eas.json', 'sentry.options.json', '.github/workflows/deploy-hosting.yml'];
const NEVER_RUN_BY_A_DEPLOY = /^scripts\/(?:agents\/|deploy-scope\.mts$)|\.test\.[cm]?[jt]sx?$/;
const NAMES_THE_OPENSPEC_CLI: Record<string, string[]> = {
  'package.json': ['"openspec": "OPENSPEC_TELEMETRY=0 tools/openspec/node_modules/.bin/openspec",'],
  'scripts/check-dependency-pins.mts': [
    "export type ToolSection = 'easCli' | 'openspec';",
    "export const openspecManifest = 'tools/openspec/package.json';",
    "return checkToolOverrides(pkg, record, 'openspec', filename);",
  ],
  'scripts/security-overrides.json': ['"openspec": ['],
};
const TEXT = /\.(?:[cm]?[jt]sx?|json|html|css|svg|txt|xml|webmanifest|ya?ml|md|sh)$/;
const RUNS = `${ROOT}/actions/workflows/${DEPLOY_WORKFLOW}/runs?branch=main&per_page=50`;
const jobsOf = (run: number) => `${ROOT}/actions/runs/${run}/jobs?filter=all&per_page=100`;
const filesOf = (commit: string) => `${ROOT}/git/trees/${commit}?recursive=1`;

interface Run {
  id: number;
  run_number: number;
  status: string | null;
  head_sha: string;
}

interface Step {
  name: string;
  conclusion: string | null;
}

interface Job {
  name: string;
  conclusion: string | null;
  steps?: Step[];
}

interface Deploy {
  run: Run;
  jobs: Job[];
}

interface Entry {
  path: string;
  mode: string;
  type: string;
  sha: string;
}

interface Listing {
  tree: Entry[];
  truncated: boolean;
}

type Files = Record<string, string>;

interface State {
  runs: unknown;
  jobs: Record<number, unknown>;
  trees: Record<string, unknown>;
  calls: {method: string; path: string}[];
  api: GitHubApi;
}

const SHIPPED: Files = {
  'README.md': 'r1',
  'CLAUDE.md': 'c1',
  'docs/releases.md': 'd1',
  'docs/sprints/backlog.md': 's1',
  'openspec/config.yaml': 'o1',
  'openspec/specs/library/spec.md': 'l1',
  '.agents/kit.json': 'k1',
  '.claude/settings.json': 'p1',
  '.codex/config.toml': 'x1',
  '.github/pull_request_template.md': 't1',
  '.github/dependabot.yml': 'y1',
  '.github/workflows/deploy-hosting.yml': 'w1',
  'src/core/config/app.ts': 'a1',
  'app/index.tsx': 'i1',
  'public/privacy.html': 'h1',
  'scripts/eas.sh': 'e1',
  'tools/openspec/package.json': 'q1',
  'package.json': 'j1',
};

function listing(files: Files, special: Record<string, Partial<Entry>> = {}): Listing {
  const folders = new Set<string>();
  for (const path of Object.keys(files)) {
    const parts = path.split('/');
    for (let depth = 1; depth < parts.length; depth += 1) folders.add(parts.slice(0, depth).join('/'));
  }
  const digest = (folder: string) => Object.entries(files).filter(([path]) => path.startsWith(`${folder}/`)).map(([, sha]) => sha).join('');
  return {
    truncated: false,
    tree: [
      ...[...folders].map((path) => ({path, mode: '040000', type: 'tree', sha: digest(path)})),
      ...Object.entries(files).map(([path, sha]) => ({path, mode: '100644', type: 'blob', sha, ...special[path]})),
    ],
  };
}

function textUnder(folder: string): string[] {
  return readdirSync(join(CHECKOUT, folder), {withFileTypes: true}).flatMap((entry) => {
    const path = `${folder}/${entry.name}`;
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : textUnder(path);
    return entry.isFile() && TEXT.test(entry.name) ? [path] : [];
  });
}

function edited(changes: Record<string, string | null>): Files {
  const files: Files = {...SHIPPED};
  for (const [path, sha] of Object.entries(changes)) {
    if (sha === null) delete files[path];
    else files[path] = sha;
  }
  return files;
}

function deployJob(promotion: string | null, conclusion = 'success', served: string | null = promotion === 'success' ? 'success' : 'skipped'): Job {
  return {
    name: DEPLOY_JOB,
    conclusion,
    steps: [
      {name: 'Set up job', conclusion: 'success'},
      {name: 'Recheck current main before production promotion', conclusion: 'success'},
      {name: PROMOTE_STEP, conclusion: promotion},
      {name: 'Deploy to the preview alias', conclusion: 'skipped'},
      {name: SERVED_STEP, conclusion: served},
      {name: 'Live web checks', conclusion: served === 'success' ? 'success' : 'skipped'},
    ],
  };
}

function failedAfterServing(conclusion = 'failure'): Job {
  const job = deployJob('success', conclusion);
  job.steps![5].conclusion = conclusion;
  return job;
}

function previewJob(): Job {
  const job = deployJob('skipped', 'success', 'success');
  job.steps![3].conclusion = 'success';
  return job;
}

function supersededJob(): Job {
  const job = deployJob('skipped', 'failure');
  job.steps![1].conclusion = 'failure';
  return job;
}

function promoted(number: number, head: string): Deploy {
  return {
    run: {id: number * 10, run_number: number, status: 'completed', head_sha: head},
    jobs: [
      {name: 'Verify deployment source', conclusion: 'success', steps: [{name: 'Verify the exact successful main CI attempt', conclusion: 'success'}]},
      deployJob('success'),
    ],
  };
}

function withoutDeploy(number: number, head: string): Deploy {
  const entry = promoted(number, head);
  entry.jobs[1] = {name: DEPLOY_JOB, conclusion: 'skipped', steps: []};
  return entry;
}

function history(state: State, deploys: Deploy[]): void {
  state.runs = {workflow_runs: deploys.map(({run}) => run)};
  state.jobs = Object.fromEntries(deploys.map(({run, jobs}) => [run.id, {jobs}]));
}

function fixture(head: Files = SHIPPED, special: Record<string, Partial<Entry>> = {}): State {
  const state: State = {
    runs: {},
    jobs: {},
    trees: {[PROMOTED]: listing(SHIPPED), [HEAD]: listing(head, special)},
    calls: [],
    api: async (method, path) => {
      state.calls.push({method, path});
      if (path === RUNS) return structuredClone(state.runs);
      const run = path.match(new RegExp(`^${ROOT}/actions/runs/(\\d+)/jobs\\?filter=all&per_page=100$`));
      if (run && Object.hasOwn(state.jobs, run[1])) return structuredClone(state.jobs[Number(run[1])]);
      const tree = path.match(new RegExp(`^${ROOT}/git/trees/([^/?]+)\\?recursive=1$`));
      if (tree && Object.hasOwn(state.trees, tree[1])) return structuredClone(state.trees[tree[1]]);
      throw new Error(`Unexpected API request: ${method} ${path}`);
    },
  };
  history(state, [promoted(305, PROMOTED)]);
  return state;
}

function scope(state: State): ReturnType<typeof deployScope> {
  return deployScope({api: state.api, env: {HEAD_SHA: HEAD}});
}

function paths(state: State): string[] {
  return state.calls.map(({path}) => path);
}

test('the job and the steps that mark a production deploy keep the names the workflow gives them', () => {
  assert.equal(DEPLOY_WORKFLOW, 'deploy-hosting.yml');
  assert.equal(DEPLOY_JOB, 'Export, check and deploy');
  assert.equal(PROMOTE_STEP, 'Deploy and promote to production');
  assert.equal(SERVED_STEP, 'Wait for the site to serve the deployment, with no public source map');
});

test('the paths that need no deploy are the docs and OpenSpec folders, Markdown at the root, the agent folders, the pull request template and the Dependabot settings', () => {
  for (const path of ['docs/releases.md', 'docs/v2/handoff.md', 'docs/sprints/2026-12-24.md', 'docs/evidence/home.png', 'README.md', 'CLAUDE.md', 'AGENTS.md',
    'openspec/config.yaml', 'openspec/specs/library/spec.md', 'openspec/changes/add-list-export/proposal.md', 'openspec/changes/archive/.gitkeep',
    '.agents/kit.json', '.agents/skills/yify-qa/SKILL.md', '.claude/agents/engineer.md', '.claude/settings.json', '.codex/config.toml', '.github/pull_request_template.md', '.github/dependabot.yml']) {
    assert.equal(needsNoDeploy(path), true, path);
  }
  for (const path of ['src/core/config/app.ts', 'app/index.tsx', 'public/privacy.html', 'public/README.md', 'tooling/README.md', 'src/docs/guide.md', 'docsite/page.md', 'docs',
    'package.json', 'yarn.lock', 'app.json', 'firestore.rules', 'scripts/eas.sh', 'scripts/agents/guidance.mts', 'tests/agents/guidance.test.mts', 'config/brand.json',
    '.github/workflows/deploy-hosting.yml', '.github/workflows/notes.md', '.vscode/settings.json', '.gitignore', '.env.example', '.agentsx/kit.json', 'README.md/x', 'LICENSE',
    '.github/dependabot.yaml', '.github/dependabot.yml.bak', '.github/dependabot.yml/x', '.github/workflows/dependabot.yml', '.github/CODEOWNERS', 'dependabot.yml', 'config/.github/dependabot.yml',
    'tools/openspec/package.json', 'tools/openspec/yarn.lock', 'tools/openspec/generated.test.mjs', 'openspec', 'openspec.yaml', 'openspecs/library/spec.md', '.openspec/config.yaml', 'src/openspec/spec.md']) {
    assert.equal(needsNoDeploy(path), false, path);
  }
});

test('nothing that a deploy loads, copies or runs names a path that needs no deploy, which would make that path an input of the deploy, apart from the listed lines that name the OpenSpec CLI', () => {
  const rootMarkdown = readdirSync(CHECKOUT).filter((name) => name.endsWith('.md'));
  assert.ok(rootMarkdown.includes('README.md') && rootMarkdown.every(needsNoDeploy));
  assert.deepEqual(NO_DEPLOY.map(String),
    ['/^docs\\//', '/^openspec\\//', '/^[^/]+\\.md$/', '/^\\.agents\\//', '/^\\.claude\\//', '/^\\.codex\\//', '/^\\.github\\/pull_request_template\\.md$/', '/^\\.github\\/dependabot\\.yml$/']);
  const folders = '(?:docs|openspec|\\.agents|\\.claude|\\.codex)';
  const files = `(?:${[...rootMarkdown, 'pull_request_template.md', 'dependabot.yml'].map((name) => name.replaceAll('.', '\\.')).join('|')})`;
  const named = new RegExp(`(?<![\\w.-])${folders}/|[\'"\`]${folders}[\'"\`]|(?<![\\w.-])${files}(?![\\w.-])`);
  for (const folder of DEPLOY_INPUT_FOLDERS) assert.ok(existsSync(join(CHECKOUT, folder)), folder);
  for (const file of DEPLOY_INPUT_FILES) assert.ok(existsSync(join(CHECKOUT, file)), file);
  const inputs = [...DEPLOY_INPUT_FILES, ...DEPLOY_INPUT_FOLDERS.flatMap(textUnder)];
  assert.ok(inputs.length > 500, `${inputs.length} deploy inputs`);
  for (const input of ['scripts/eas.sh', 'scripts/finalize-web-export.mts', 'scripts/brand/stamp-public.mts', 'scripts/agents/guidance.mts', 'tooling/babel.cts', 'tools/eas-cli/package.json',
    'public/privacy.html', 'patches/expo-native/manifest.json', 'tests/contracts/v1-goldens/harness.mts', 'tests/policy/bannedStrings.mts']) {
    assert.ok(inputs.includes(input), input);
  }
  assert.ok(inputs.every((input) => !input.includes('node_modules')));
  for (const input of ['scripts/agents/guidance.mts', 'scripts/deploy-scope.mts', 'src/core/domain/slug.test.ts', 'tests/contracts/server-credential.test.ts', 'tools/eas-cli/commands.test.mjs']) {
    assert.match(input, NEVER_RUN_BY_A_DEPLOY, input);
  }
  for (const input of ['scripts/eas.sh', 'scripts/agents.mts', 'scripts/deploy-scope-check.mts', 'src/core/ui/testing/kit.mts', 'tests/contracts/v1-goldens/harness.mts', 'src/features/home/latest.ts']) {
    assert.doesNotMatch(input, NEVER_RUN_BY_A_DEPLOY, input);
  }
  const naming = Object.fromEntries(inputs.filter((input) => !NEVER_RUN_BY_A_DEPLOY.test(input))
    .map((input) => [input, readFileSync(join(CHECKOUT, input), 'utf8').replace(/https?:\/\/\S+/g, '').split('\n').filter((line) => named.test(line)).map((line) => line.trim())] as const)
    .filter(([, lines]) => lines.length > 0));
  assert.deepEqual(naming, NAMES_THE_OPENSPEC_CLI);
  const {compilerOptions} = JSON.parse(readFileSync(join(CHECKOUT, 'tsconfig.json'), 'utf8')) as {compilerOptions: {paths: Record<string, string[]>}};
  assert.ok(Object.keys(compilerOptions.paths).includes('@/*'));
  assert.deepEqual(Object.values(compilerOptions.paths).flat().filter((target) => named.test(target)), []);
  for (const sample of ["readFileSync('docs/journal.md')", 'require("../../.agents/kit.json")', "join(root, '.claude/settings.json')", '`${root}/README.md`', "'.codex/config.toml'",
    "join(root, 'docs', name)", 'join(root, ".claude", "settings.json")', 'path.join(root, `.agents`)', "join(root, 'AGENTS.md')", "join(root, '.github', 'pull_request_template.md')", './docs/*', './.agents/*',
    "readFileSync('.github/dependabot.yml')", "join(root, '.github', 'dependabot.yml')",
    "readFileSync('openspec/config.yaml')", "join(root, 'openspec', 'changes')", './openspec/*', "'tools/openspec/package.json'"]) {
    assert.match(sample, named, sample);
  }
  for (const sample of ['const docs = 1;', "'/api/v2/docs'", "import x from './mydocs/a'", "'public/guide/README.mdx'", "'notes/OTHER.md'", "t('docs.title')", './src/*', './assets/*', "'DEPENDABOT_'", 'Dependabot does not propose updates', "'.github/dependabot.yaml'",
    'OPENSPEC_TELEMETRY=0', 'yarn -s openspec validate', "'@fission-ai/openspec'", "'openspec-cli'", "import x from './myopenspec/a'", 'const openspec = 1;',
    'https://example.com/docs/'.replace(/https?:\/\/\S+/g, '')]) {
    assert.doesNotMatch(sample, named, sample);
  }
});

test('skips the deploy when every file that changed since the last production deploy is documentation or the Dependabot settings', async () => {
  const state = fixture(edited({
    'README.md': 'r2',
    'CLAUDE.md': 'c2',
    'docs/releases.md': 'd2',
    'docs/sprints/backlog.md': null,
    'docs/sprints/2026-12-24.md': 'n1',
    'openspec/config.yaml': 'o2',
    'openspec/specs/library/spec.md': null,
    'openspec/changes/add-list-export/proposal.md': 'n2',
    '.agents/kit.json': 'k2',
    '.claude/settings.json': 'p2',
    '.codex/config.toml': 'x2',
    '.github/pull_request_template.md': 't2',
    '.github/dependabot.yml': 'y2',
  }));
  assert.deepEqual(await scope(state), {deploy: false, base: PROMOTED, reason: 'Only documentation or the Dependabot settings changed since the last production deploy: 13 files.'});
  assert.ok(state.calls.every(({method}) => method === 'GET'));
  assert.deepEqual(paths(state).sort(), [RUNS, jobsOf(3050), filesOf(PROMOTED), filesOf(HEAD)].sort());
});

test('skips the deploy when nothing changed since the last production deploy', async () => {
  assert.deepEqual(await scope(fixture()), {deploy: false, base: PROMOTED, reason: 'Nothing changed since the last production deploy.'});
  assert.deepEqual(await scope(fixture(edited({'docs/releases.md': 'd2'}))), {deploy: false, base: PROMOTED, reason: 'Only documentation or the Dependabot settings changed since the last production deploy: 1 file.'});
});

for (const [label, changes, count] of [
  ['changed', {'.github/dependabot.yml': 'y2'}, 1],
  ['changed together with a root Markdown file', {'.github/dependabot.yml': 'y2', 'CLAUDE.md': 'c2'}, 2],
  ['removed', {'.github/dependabot.yml': null}, 1],
] satisfies [string, Record<string, string | null>, number][]) {
  test(`skips the deploy when only the Dependabot settings were ${label}`, async () => {
    assert.deepEqual(await scope(fixture(edited(changes))),
      {deploy: false, base: PROMOTED, reason: `Only documentation or the Dependabot settings changed since the last production deploy: ${count === 1 ? '1 file' : `${count} files`}.`});
  });
}

for (const [label, changes, count] of [
  ['a new change', {'openspec/changes/add-list-export/proposal.md': 'n1', 'openspec/changes/add-list-export/design.md': 'n2', 'openspec/changes/add-list-export/tasks.md': 'n3',
    'openspec/changes/add-list-export/specs/library/spec.md': 'n4'}, 4],
  ['an archived change and the spec it rewrote', {'openspec/changes/archive/2026-12-28-add-list-export/proposal.md': 'n1', 'openspec/specs/library/spec.md': 'l2'}, 2],
  ['the project configuration together with a root Markdown file', {'openspec/config.yaml': 'o2', 'CLAUDE.md': 'c2'}, 2],
  ['a removed spec', {'openspec/specs/library/spec.md': null}, 1],
] satisfies [string, Record<string, string | null>, number][]) {
  test(`skips the deploy when only the OpenSpec folder changed: ${label}`, async () => {
    assert.deepEqual(await scope(fixture(edited(changes))),
      {deploy: false, base: PROMOTED, reason: `Only documentation or the Dependabot settings changed since the last production deploy: ${count === 1 ? '1 file' : `${count} files`}.`});
  });
}

for (const [label, changes, named] of [
  ['a changed source file', {'src/core/config/app.ts': 'a2'}, ['src/core/config/app.ts']],
  ['a new source file', {'src/features/home/screens/HomeScreen.tsx': 'n1'}, ['src/features/home/screens/HomeScreen.tsx']],
  ['a removed route', {'app/index.tsx': null}, ['app/index.tsx']],
  ['a changed static page', {'public/privacy.html': 'h2'}, ['public/privacy.html']],
  ['a changed workflow', {'.github/workflows/deploy-hosting.yml': 'w2'}, ['.github/workflows/deploy-hosting.yml']],
  ['a changed manifest', {'package.json': 'j2'}, ['package.json']],
  ['a source file moved into the docs folder', {'src/core/config/app.ts': null, 'docs/app.ts': 'a1'}, ['src/core/config/app.ts']],
  ['Markdown outside the root and the docs folder', {'public/README.md': 'n1', 'tooling/README.md': 'n2'}, ['public/README.md', 'tooling/README.md']],
  ['a folder whose name only starts like the docs folder', {'docsite/page.md': 'n1'}, ['docsite/page.md']],
  ['agent tooling, which is code', {'scripts/agents/guidance.mts': 'n1', 'tests/agents/guidance.test.mts': 'n2'}, ['scripts/agents/guidance.mts', 'tests/agents/guidance.test.mts']],
  ['documentation together with one source file', {'docs/releases.md': 'd2', 'README.md': 'r2', 'src/core/config/app.ts': 'a2'}, ['src/core/config/app.ts']],
  ['the Dependabot settings together with a manifest', {'.github/dependabot.yml': 'y2', 'package.json': 'j2'}, ['package.json']],
  ['files whose names only resemble the Dependabot settings', {'.github/dependabot.yaml': 'n1', '.github/workflows/dependabot.yml': 'n2', 'dependabot.yml': 'n3'},
    ['.github/dependabot.yaml', '.github/workflows/dependabot.yml', 'dependabot.yml']],
  ['an OpenSpec change together with the code it describes', {'openspec/changes/add-list-export/tasks.md': 'n1', 'src/core/config/app.ts': 'a2'}, ['src/core/config/app.ts']],
  ['the pinned OpenSpec CLI, which is tooling', {'tools/openspec/package.json': 'q2', 'tools/openspec/yarn.lock': 'n1'}, ['tools/openspec/package.json', 'tools/openspec/yarn.lock']],
  ['files and folders whose names only resemble the OpenSpec folder', {'openspecs/library/spec.md': 'n1', 'src/openspec/spec.md': 'n2', '.openspec/config.yaml': 'n3', 'openspec.yaml': 'n4'},
    ['.openspec/config.yaml', 'openspec.yaml', 'openspecs/library/spec.md', 'src/openspec/spec.md']],
] satisfies [string, Record<string, string | null>, string[]][]) {
  test(`deploys for ${label}`, async () => {
    const result = await scope(fixture(edited(changes)));
    assert.deepEqual(result, {deploy: true, base: PROMOTED,
      reason: `${named.length === 1 ? '1 file' : `${named.length} files`} outside the documentation and the Dependabot settings changed since the last production deploy: ${named.map((path) => JSON.stringify(path)).join(', ')}.`});
  });
}

test('deploys when only the mode or the kind of a shipped file changed', async () => {
  const executable = await scope(fixture(SHIPPED, {'scripts/eas.sh': {mode: '100755'}}));
  assert.equal(executable.deploy, true);
  assert.match(executable.reason, /^1 file outside the documentation and the Dependabot settings changed since the last production deploy: "scripts\/eas\.sh"\.$/);
  const module = await scope(fixture(SHIPPED, {'package.json': {mode: '160000', type: 'commit'}}));
  assert.equal(module.deploy, true);
  assert.match(module.reason, /"package\.json"/);
});

test('names five changed files and says that there are more', async () => {
  const changes = Object.fromEntries(Array.from({length: 7}, (_, index) => [`src/file${index}.ts`, `n${index}`]));
  const result = await scope(fixture(edited(changes)));
  assert.equal(result.deploy, true);
  assert.equal(result.reason, '7 files outside the documentation and the Dependabot settings changed since the last production deploy: "src/file0.ts", "src/file1.ts", "src/file2.ts", "src/file3.ts", "src/file4.ts" and others.');
});

test('lists the files that differ between two commits, whichever side holds them', () => {
  const before = new Map([['a', '1'], ['b', '1'], ['c', '1']]);
  const after = new Map([['b', '2'], ['c', '1'], ['d', '1']]);
  assert.deepEqual(changedPaths(before, after), ['a', 'b', 'd']);
  assert.deepEqual(changedPaths(after, before), ['a', 'b', 'd']);
  assert.deepEqual(changedPaths(before, new Map(before)), []);
});

test('compares with the newest run that put its commit on the site, whatever order GitHub lists the runs in, and leaves its own run out', async () => {
  const state = fixture(edited({'docs/releases.md': 'd2'}));
  const own = promoted(311, HEAD);
  own.run.status = 'in_progress';
  own.jobs = [];
  const skipped = withoutDeploy(310, HEAD);
  const superseded = promoted(309, OLDER);
  superseded.jobs[1] = supersededJob();
  const preview = promoted(308, HEAD);
  preview.jobs[1] = previewJob();
  const served = promoted(307, PROMOTED);
  const earlier = promoted(306, OLDER);
  history(state, [earlier, preview, own, served, skipped, superseded]);
  assert.deepEqual(await lastPromotion({api: state.api, env: {GITHUB_RUN_ID: String(own.run.id)}}), {commit: PROMOTED});
  assert.deepEqual(paths(state), [RUNS, jobsOf(3100), jobsOf(3090), jobsOf(3080), jobsOf(3070)]);
  assert.deepEqual(await deployScope({api: state.api, env: {HEAD_SHA: HEAD, GITHUB_RUN_ID: String(own.run.id)}}),
    {deploy: false, base: PROMOTED, reason: 'Only documentation or the Dependabot settings changed since the last production deploy: 1 file.'});
});

for (const [label, mutate] of [
  ['finished green', () => {}],
  ['failed a live check after the site served its deployment', (entry) => { entry.jobs[1] = failedAfterServing(); }],
  ['was cancelled after the site served its deployment', (entry) => { entry.jobs[1] = failedAfterServing('cancelled'); }],
  ['put its commit on the site on the first attempt and failed the promotion on the second', (entry) => { entry.jobs.push(deployJob('failure', 'failure')); }],
  ['failed early on the first attempt and put its commit on the site on the second', (entry) => { entry.jobs.splice(1, 0, supersededJob()); }],
  ['never saw the site serve the first attempt and did on the second', (entry) => { entry.jobs.splice(1, 0, deployJob('success', 'failure', 'failure')); }],
] satisfies [string, (entry: Deploy) => void][]) {
  test(`takes a run that ${label} for the last production deploy`, async () => {
    const state = fixture();
    const newest = promoted(306, HEAD);
    mutate(newest);
    history(state, [newest, promoted(305, OLDER)]);
    assert.deepEqual(await lastPromotion({api: state.api, env: {}}), {commit: HEAD});
    assert.deepEqual(paths(state), [RUNS, jobsOf(3060)]);
  });
}

for (const [label, mutate] of [
  ['skipped its deploy job', (entry) => { entry.jobs[1] = {name: DEPLOY_JOB, conclusion: 'skipped', steps: []}; }],
  ['was skipped whole', (entry) => { entry.jobs = entry.jobs.map(({name}) => ({name, conclusion: 'skipped', steps: []})); }],
  ['failed before the promotion', (entry) => { entry.jobs[1] = supersededJob(); }],
  ['deployed a preview', (entry) => { entry.jobs[1] = previewJob(); }],
  ['failed before the promotion on both attempts', (entry) => { entry.jobs[1] = supersededJob(); entry.jobs.push(supersededJob()); }],
] satisfies [string, (entry: Deploy) => void][]) {
  test(`looks past a run that ${label}`, async () => {
    const state = fixture();
    const newest = promoted(306, HEAD);
    mutate(newest);
    history(state, [newest, promoted(305, OLDER)]);
    assert.deepEqual(await lastPromotion({api: state.api, env: {}}), {commit: OLDER});
    assert.deepEqual(paths(state), [RUNS, jobsOf(3060), jobsOf(3050)]);
  });
}

for (const [label, mutate] of [
  ['promoted and never saw the site serve the deployment', (entry) => { entry.jobs[1] = deployJob('success', 'failure', 'failure'); }],
  ['was cancelled while it waited for the site', (entry) => { entry.jobs[1] = deployJob('success', 'cancelled', 'cancelled'); }],
  ['promoted and skipped the wait for the site', (entry) => { entry.jobs[1] = deployJob('success', 'failure', 'skipped'); }],
  ['promoted and gives the wait for the site no conclusion', (entry) => { entry.jobs[1] = deployJob('success', 'success', null); }],
  ['names the wait for the site differently', (entry) => { entry.jobs[1].steps![4].name = 'Wait for the site'; }],
  ['lists the wait for the site twice', (entry) => { entry.jobs[1].steps!.push({name: SERVED_STEP, conclusion: 'success'}); }],
  ['lists the promotion twice', (entry) => { entry.jobs[1].steps!.push({name: PROMOTE_STEP, conclusion: 'skipped'}); }],
  ['failed in the promotion', (entry) => { entry.jobs[1] = deployJob('failure', 'failure'); }],
  ['was cancelled in the promotion', (entry) => { entry.jobs[1] = deployJob('cancelled', 'cancelled'); }],
  ['gives its promotion no conclusion', (entry) => { entry.jobs[1] = deployJob(null); }],
  ['failed before the promotion on one attempt and in it on another', (entry) => { entry.jobs[1] = supersededJob(); entry.jobs.push(deployJob('failure', 'failure')); }],
  ['has no deploy job', (entry) => { entry.jobs.splice(1, 1); }],
  ['has no jobs', (entry) => { entry.jobs = []; }],
  ['names its deploy job differently', (entry) => { entry.jobs[1].name = 'deploy'; }],
  ['names its promotion step differently', (entry) => { entry.jobs[1].steps![2].name = 'Deploy to production'; }],
  ['ran its deploy job without listing a step', (entry) => { entry.jobs[1].steps = []; }],
  ['cancelled its deploy job and lists no step of it', (entry) => { entry.jobs[1] = {name: DEPLOY_JOB, conclusion: 'cancelled', steps: []}; }],
  ['does not list the steps of its deploy job', (entry) => { delete entry.jobs[1].steps; }],
] satisfies [string, (entry: Deploy) => void][]) {
  test(`deploys rather than look past a run that ${label}`, async () => {
    const state = fixture(edited({'docs/releases.md': 'd2'}));
    const newest = promoted(306, PROMOTED);
    mutate(newest);
    history(state, [newest, promoted(305, PROMOTED)]);
    assert.deepEqual(await scope(state), {deploy: true, reason: 'Deploy run 306 does not show whether production serves its commit.'});
    assert.deepEqual(paths(state), [RUNS, jobsOf(3060)]);
  });
}

for (const status of ['in_progress', 'queued', 'waiting', 'pending', 'requested', null]) {
  test(`deploys while another deploy run is ${status ?? 'in an unknown state'}`, async () => {
    const state = fixture(edited({'docs/releases.md': 'd2'}));
    const running = promoted(306, PROMOTED);
    running.run.status = status;
    history(state, [running, promoted(305, PROMOTED)]);
    assert.deepEqual(await scope(state), {deploy: true, reason: 'Another deploy run on main has not finished.'});
    assert.deepEqual(paths(state), [RUNS]);
  });
}

test('deploys the code of a merge whose own deploy never promoted, when a documentation merge follows it', async () => {
  const state = fixture(edited({'src/core/config/app.ts': 'a2', 'docs/releases.md': 'd2'}));
  const superseded = promoted(306, OLDER);
  superseded.jobs[1] = supersededJob();
  history(state, [superseded, promoted(305, PROMOTED)]);
  assert.deepEqual(await scope(state), {deploy: true, base: PROMOTED,
    reason: '1 file outside the documentation and the Dependabot settings changed since the last production deploy: "src/core/config/app.ts".'});
});

test('deploys a revert of a deploy that the site served and that then failed its checks, even though the tree is the last green one again', async () => {
  const state = fixture(edited({'docs/releases.md': 'd2'}));
  const broken = promoted(306, BROKEN);
  broken.jobs[1] = failedAfterServing();
  state.trees[BROKEN] = listing(edited({'src/core/config/app.ts': 'a2'}));
  history(state, [broken, promoted(305, PROMOTED)]);
  assert.deepEqual(await scope(state), {deploy: true, base: BROKEN,
    reason: '1 file outside the documentation and the Dependabot settings changed since the last production deploy: "src/core/config/app.ts".'});
  assert.ok(!paths(state).includes(filesOf(PROMOTED)));
});

test('does not deploy a failed deploy again for documentation, so an alias rollback stays in place until its revert merges', async () => {
  const state = fixture(edited({'src/core/config/app.ts': 'a2', 'docs/releases.md': 'd2'}));
  const broken = promoted(306, BROKEN);
  broken.jobs[1] = failedAfterServing();
  state.trees[BROKEN] = listing(edited({'src/core/config/app.ts': 'a2'}));
  history(state, [broken, promoted(305, PROMOTED)]);
  assert.deepEqual(await scope(state), {deploy: false, base: BROKEN, reason: 'Only documentation or the Dependabot settings changed since the last production deploy: 1 file.'});
});

test('keeps comparing with the same production deploy through a row of documentation merges', async () => {
  const state = fixture(edited({'docs/releases.md': 'd3', 'CLAUDE.md': 'c3'}));
  history(state, [withoutDeploy(308, OLDER), withoutDeploy(307, OLDER), withoutDeploy(306, OLDER), promoted(305, PROMOTED)]);
  assert.deepEqual(await scope(state), {deploy: false, base: PROMOTED, reason: 'Only documentation or the Dependabot settings changed since the last production deploy: 2 files.'});
  assert.deepEqual(paths(state).slice(0, 5), [RUNS, jobsOf(3080), jobsOf(3070), jobsOf(3060), jobsOf(3050)]);
});

test('deploys when no production deploy is found to compare with', async () => {
  const state = fixture(edited({'docs/releases.md': 'd2'}));
  history(state, []);
  assert.deepEqual(await scope(state), {deploy: true, reason: 'No earlier production deploy was found to compare with.'});
  assert.deepEqual(paths(state), [RUNS]);
  history(state, [withoutDeploy(306, OLDER), withoutDeploy(305, OLDER)]);
  assert.deepEqual(await scope(state), {deploy: true, reason: 'No earlier production deploy was found to compare with.'});
});

test('deploys when a commit has too many files to compare', async () => {
  for (const commit of [PROMOTED, HEAD]) {
    const state = fixture(edited({'docs/releases.md': 'd2'}));
    (state.trees[commit] as Listing).truncated = true;
    assert.deepEqual(await scope(state), {deploy: true, base: PROMOTED, reason: 'A commit has too many files to compare.'});
  }
});

for (const [label, mutate] of [
  ['the deploy runs cannot be listed', (state) => { state.runs = {}; }],
  ['a deploy run has no number', (state) => { state.runs = {workflow_runs: [{...promoted(305, PROMOTED).run, run_number: undefined}]}; }],
  ['a deploy run has no identifier', (state) => { state.runs = {workflow_runs: [{...promoted(305, PROMOTED).run, id: '3050'}]}; }],
  ['a deploy run cannot be inspected', (state) => { state.jobs = {3050: {}}; }],
  ['a deploy run has more jobs than one page holds', (state) => { state.jobs = {3050: {jobs: Array.from({length: 100}, () => deployJob('skipped', 'failure'))}}; }],
  ['the promoted commit is malformed', (state) => { history(state, [promoted(305, 'main')]); state.trees.main = listing(SHIPPED); }],
  ['the files of the deployed commit cannot be read', (state) => { state.trees[PROMOTED] = {truncated: false}; }],
  ['the files of the new commit cannot be read', (state) => { delete state.trees[HEAD]; }],
  ['a file list does not say whether it is complete', (state) => { state.trees[HEAD] = {tree: listing(SHIPPED).tree}; }],
  ['a file has no path', (state) => { state.trees[HEAD] = {truncated: false, tree: [{mode: '100644', type: 'blob', sha: 'x'}]}; }],
  ['a file has no content identifier', (state) => { state.trees[HEAD] = {truncated: false, tree: [{path: 'docs/a.md', mode: '100644', type: 'blob'}]}; }],
] satisfies [string, (state: State) => void][]) {
  test(`deploys, and never fails the step, when ${label}`, async () => {
    const state = fixture(edited({'docs/releases.md': 'd2'}));
    mutate(state);
    await assert.rejects(scope(state));
    const directory = await mkdtemp(join(tmpdir(), 'yify-deploy-scope-'));
    try {
      const output = join(directory, 'output');
      const result = await main({HEAD_SHA: HEAD, GITHUB_OUTPUT: output}, state.api);
      assert.equal(result.deploy, true);
      assert.match(result.reason, /^The change since the last production deploy could not be read: /);
      assert.equal(await readFile(output, 'utf8'), 'deploy=true\n');
    } finally {
      await rm(directory, {recursive: true, force: true});
    }
  });
}

test('deploys when the commit to deploy is not a full commit SHA, without asking GitHub', async () => {
  for (const head of [undefined, '', 'main', HEAD.slice(1), `${HEAD}0`, HEAD.toUpperCase()]) {
    const state = fixture();
    const result = await main({HEAD_SHA: head}, state.api);
    assert.deepEqual(result, {deploy: true, reason: 'The change since the last production deploy could not be read: The commit to deploy is invalid.'});
    assert.deepEqual(state.calls, []);
  }
});

test('deploys when no token is given', async () => {
  const result = await main({HEAD_SHA: HEAD});
  assert.deepEqual(result, {deploy: true, reason: 'The change since the last production deploy could not be read: GH_TOKEN is required.'});
});

test('writes the decision for the workflow, and a summary that names the commit it compared with', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'yify-deploy-scope-'));
  try {
    const output = join(directory, 'output');
    const summary = join(directory, 'summary');
    const skipped = await main({HEAD_SHA: HEAD, GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary}, fixture(edited({'docs/releases.md': 'd2'})).api);
    assert.equal(skipped.deploy, false);
    assert.equal(await readFile(output, 'utf8'), 'deploy=false\n');
    assert.equal(await readFile(summary, 'utf8'),
      `## No deploy\n\nOnly documentation or the Dependabot settings changed since the last production deploy: 1 file.\n\nCompared with \`${PROMOTED}\`, the commit that the last production deploy put on the site.\n`);
    const shipped = await main({HEAD_SHA: HEAD, GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary}, fixture(edited({'src/a\nb.ts': 'n1'})).api);
    assert.equal(shipped.deploy, true);
    assert.equal(await readFile(output, 'utf8'), 'deploy=false\ndeploy=true\n');
    const written = await readFile(summary, 'utf8');
    assert.ok(written.endsWith(
      `## Deploying\n\n1 file outside the documentation and the Dependabot settings changed since the last production deploy: "src/a\\nb.ts".\n\nCompared with \`${PROMOTED}\`, the commit that the last production deploy put on the site.\n`));
  } finally {
    await rm(directory, {recursive: true, force: true});
  }
});

test('run as a command it exits cleanly and says to deploy when it cannot ask GitHub', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'yify-deploy-scope-'));
  try {
    const output = join(directory, 'output');
    const summary = join(directory, 'summary');
    const env: NodeJS.ProcessEnv = {...process.env, HEAD_SHA: HEAD, GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary};
    delete env.GH_TOKEN;
    const run = spawnSync(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', join(CHECKOUT, 'scripts', 'deploy-scope.mts')], {encoding: 'utf8', env});
    assert.equal(run.status, 0, run.stderr);
    assert.deepEqual(JSON.parse(run.stdout), {deploy: true, reason: 'The change since the last production deploy could not be read: GH_TOKEN is required.'});
    assert.equal(await readFile(output, 'utf8'), 'deploy=true\n');
    assert.equal(await readFile(summary, 'utf8'), '## Deploying\n\nThe change since the last production deploy could not be read: GH_TOKEN is required.\n');
  } finally {
    await rm(directory, {recursive: true, force: true});
  }
});

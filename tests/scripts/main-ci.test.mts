import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {checkCurrentMain, githubApi, main, REPOSITORY, REQUIRED_CHECKS, verifyMainCI} from '../../scripts/main-ci.mts';
import type {GitHubApi, GitHubRequestInit} from '../../scripts/main-ci.mts';
import type {Environment} from '../setup/clockShift.mts';

const REPOSITORY_ID = 283553926;
const MAIN = 'a'.repeat(40);
const NEXT = 'b'.repeat(40);
const OTHER_JOBS = ['Native crash guards', 'Firestore rules'];

interface Repo {
  id?: number;
  full_name: string;
}

interface Run {
  id: number;
  workflow_id: number;
  path: string;
  run_attempt: number;
  event: string;
  head_branch: string;
  head_sha: string;
  repository: Repo;
  head_repository: Repo;
  status: string;
  conclusion: string | null;
}

interface Job {
  name: string;
  status?: string;
  conclusion?: string;
}

interface State {
  env: Environment;
  run: Run;
  latest: Run;
  workflow: {id: number; path: string};
  jobs: Job[];
  jobPages?: Job[][];
  branch: {ref: string; object: {type: string; sha: string}};
  calls: {method: string; path: string}[];
  beforeApi?: (method: string, path: string) => unknown;
  api?: GitHubApi;
}

type Mutation = [string, (state: State) => void];

function fixture(): State {
  const repo = {id: REPOSITORY_ID, full_name: REPOSITORY};
  const env = {GITHUB_REPOSITORY: REPOSITORY, GITHUB_REF: 'refs/heads/main', GITHUB_SHA: MAIN,
    GITHUB_EVENT_NAME: 'workflow_run', SOURCE_RUN_ID: '123', SOURCE_RUN_ATTEMPT: '2'};
  const run = {id: 123, workflow_id: 12, path: '.github/workflows/ci.yml', run_attempt: 2,
    event: 'push', head_branch: 'main', head_sha: MAIN, repository: {...repo}, head_repository: {...repo},
    status: 'completed', conclusion: 'success'};
  const state: State = {env, run, latest: structuredClone(run), workflow: {id: 12, path: '.github/workflows/ci.yml'},
    jobs: [...REQUIRED_CHECKS, ...OTHER_JOBS].map((name) => ({name, status: 'completed', conclusion: 'success'})),
    branch: {ref: 'refs/heads/main', object: {type: 'commit', sha: MAIN}}, calls: []};
  state.api = async (method, path) => {
    state.calls.push({method, path});
    if (state.beforeApi) await state.beforeApi(method, path);
    assert.equal(method, 'GET');
    if (path === `repos/${REPOSITORY}/git/ref/heads/main`) return structuredClone(state.branch);
    if (path === `repos/${REPOSITORY}/actions/runs/123`) return structuredClone(state.latest);
    if (path === `repos/${REPOSITORY}/actions/runs/123/attempts/2`) return structuredClone(state.run);
    if (path === `repos/${REPOSITORY}/actions/workflows/ci.yml`) return structuredClone(state.workflow);
    if (path.startsWith(`repos/${REPOSITORY}/actions/runs/123/attempts/2/jobs?`)) {
      const page = Number(new URL(`https://api.github.com/${path}`).searchParams.get('page'));
      return {jobs: structuredClone(state.jobPages ? state.jobPages[page - 1] || [] : state.jobs)};
    }
    throw new Error(`Unexpected API request: ${method} ${path}`);
  };
  return state;
}

test('the required checks are the two protected CI jobs and the locked EAS CLI job', () => {
  assert.deepEqual(REQUIRED_CHECKS, ['Typecheck and tests', 'Web exports render and isolate catalog data', 'Test locked EAS CLI']);
});

for (const event of ['push', 'workflow_dispatch']) {
  test(`accepts current main CI from ${event} with all required checks`, async () => {
    const state = fixture();
    state.latest.event = event;
    state.run.event = event;
    assert.deepEqual(await verifyMainCI(state), {ready: true, head: MAIN, repositoryId: REPOSITORY_ID, workflowId: 12});
    assert.ok(state.calls.every(({method}) => method === 'GET'));
  });
}

for (const [label, mutate] of [
  ['another repository', (s) => { s.env.GITHUB_REPOSITORY = 'other/yify'; }],
  ['untrusted checkout branch', (s) => { s.env.GITHUB_REF = 'refs/heads/redesign/v2'; }],
  ['invalid checkout SHA', (s) => { s.env.GITHUB_SHA = 'main'; }],
  ['manual caller', (s) => { s.env.GITHUB_EVENT_NAME = 'workflow_dispatch'; }],
  ['missing source attempt', (s) => { delete s.env.SOURCE_RUN_ATTEMPT; }],
  ['invalid source run', (s) => { s.env.SOURCE_RUN_ID = '123/../456'; }],
  ['mismatched run ID', (s) => { s.run.id = 124; }],
  ['newer latest attempt', (s) => { s.latest.run_attempt += 1; }],
  ['another source attempt', (s) => { s.run.run_attempt = 1; }],
  ['another workflow', (s) => { s.run.workflow_id += 1; }],
  ['invalid workflow ID', (s) => { s.workflow.id = 0; }],
  ['another workflow path', (s) => { s.workflow.path = '.github/workflows/other.yml'; }],
  ['another run path', (s) => { s.run.path = '.github/workflows/other.yml'; }],
  ['pull request masquerading as main', (s) => { s.run.event = 'pull_request'; }],
  ['inconsistent source events', (s) => { s.latest.event = 'workflow_dispatch'; }],
  ['another source branch', (s) => { s.run.head_branch = 'redesign/v2'; }],
  ['failed source', (s) => { s.run.conclusion = 'failure'; }],
  ['running latest attempt', (s) => { s.latest.status = 'in_progress'; }],
  ['fork source', (s) => { s.run.head_repository.full_name = 'other/yify'; }],
  ['different repository ID', (s) => { s.run.repository.id! += 1; }],
  ['missing repository ID', (s) => { delete s.run.repository.id; }],
  ['inconsistent run head', (s) => { s.latest.head_sha = NEXT; }],
  ['malformed run head', (s) => { s.run.head_sha = 'main'; }],
  ['failed required check', (s) => { s.jobs[1].conclusion = 'failure'; }],
  ['unfinished required check', (s) => { s.jobs[1].status = 'in_progress'; }],
  ['missing locked EAS CLI check', (s) => { s.jobs.splice(2, 1); }],
  ['skipped locked EAS CLI check', (s) => { s.jobs[2].conclusion = 'skipped'; }],
  ['duplicate required check', (s) => { s.jobs.push(s.jobs[1]); }],
  ['invalid current branch', (s) => { s.branch.ref = 'refs/heads/other'; }],
  ['non-commit branch object', (s) => { s.branch.object.type = 'tag'; }],
] satisfies Mutation[]) {
  test(`rejects ${label}`, async () => {
    const state = fixture();
    mutate(state);
    await assert.rejects(verifyMainCI(state));
  });
}

for (const [label, mutate] of [
  ['main advanced', (s) => { s.branch.object.sha = NEXT; }],
  ['event checkout advanced', (s) => { s.env.GITHUB_SHA = NEXT; }],
] satisfies Mutation[]) {
  test(`skips obsolete CI when ${label}`, async () => {
    const state = fixture();
    mutate(state);
    const result = await verifyMainCI(state);
    assert.equal(result.ready, false);
    assert.equal(result.head, MAIN);
    assert.match(result.reason!, /superseded/);
  });
}

test('stale CI still rejects an invalid source identity', async () => {
  const state = fixture();
  state.branch.object.sha = NEXT;
  state.run.head_repository.id! += 1;
  await assert.rejects(verifyMainCI(state));
});

test('checks every jobs page and rejects duplicate checks on later pages', async () => {
  const state = fixture();
  state.jobPages = [Array.from({length: 100}, (_, index) => ({name: `other-${index}`})), state.jobs];
  assert.equal((await verifyMainCI(state)).ready, true);
  state.jobPages[0][0] = state.jobs[0];
  await assert.rejects(verifyMainCI(state), /required check/);
});

test('bounds jobs pagination before accepting checks', async () => {
  const state = fixture();
  state.jobPages = Array.from({length: 20}, () => Array.from({length: 100}, () => ({name: 'other'})));
  await assert.rejects(verifyMainCI(state), /supported size/);
  assert.equal(state.calls.filter(({path}) => path.includes('/jobs?')).length, 20);
});

test('rejects a CI attempt rerun while its job evidence is being read', async () => {
  const state = fixture();
  state.beforeApi = (_method, path) => {
    if (path.includes('/jobs?')) state.latest.run_attempt += 1;
  };
  await assert.rejects(verifyMainCI(state), /latest successful CI attempt/);
});

test('production promotion requires main to remain on the exported SHA', async () => {
  const state = fixture();
  state.env.CHECK_CURRENT_MAIN = 'true';
  assert.deepEqual(await checkCurrentMain(state), {ready: true, head: MAIN});
  state.branch.object.sha = NEXT;
  await assert.rejects(checkCurrentMain(state), /refusing to publish/);
});

for (const [label, mutate] of [
  ['a rerun starts', (s) => {
    s.latest.run_attempt += 1;
    s.latest.status = 'in_progress';
    s.latest.conclusion = null;
  }],
  ['the source run fails', (s) => { s.latest.conclusion = 'failure'; }],
  ['a required check no longer succeeds', (s) => { s.jobs[0].conclusion = 'failure'; }],
] satisfies Mutation[]) {
  test(`queued automatic production rechecks CI before promotion when ${label}`, async () => {
    const state = fixture();
    state.env.CHECK_CURRENT_MAIN = 'true';
    assert.equal((await verifyMainCI(state)).ready, true);
    mutate(state);
    await assert.rejects(checkCurrentMain(state));
  });
}

test('manual production checks current main without requiring a CI source run', async () => {
  const state = fixture();
  state.env.CHECK_CURRENT_MAIN = 'true';
  state.env.GITHUB_EVENT_NAME = 'workflow_dispatch';
  delete state.env.SOURCE_RUN_ID;
  delete state.env.SOURCE_RUN_ATTEMPT;
  assert.deepEqual(await checkCurrentMain(state), {ready: true, head: MAIN});
  assert.deepEqual(state.calls.map(({path}) => path), [`repos/${REPOSITORY}/git/ref/heads/main`]);
});

test('production is refused from any branch other than main, before any API call', async () => {
  for (const ref of ['refs/heads/redesign/v2', 'refs/heads/v2/cut-prep', 'refs/tags/v2.0.0', 'refs/pull/1/merge']) {
    const state = fixture();
    state.env.CHECK_CURRENT_MAIN = 'true';
    state.env.GITHUB_EVENT_NAME = 'workflow_dispatch';
    state.env.GITHUB_REF = ref;
    await assert.rejects(checkCurrentMain(state), /trusted repository and main branch/);
    assert.equal(state.calls.length, 0);
  }
});

test('manual previews do not require the branch to be current main', async () => {
  const state = fixture();
  state.env.GITHUB_REF = 'refs/heads/redesign/v2';
  state.env.CHECK_CURRENT_MAIN = 'false';
  assert.deepEqual(await checkCurrentMain(state), {ready: true, head: MAIN});
  assert.equal(state.calls.length, 0);
});

test('preview CLI does not require API credentials', async () => {
  const state = fixture();
  state.env.CHECK_CURRENT_MAIN = 'false';
  state.env.GITHUB_REF = 'refs/heads/redesign/v2';
  assert.deepEqual(await main(state.env, 'current'), {ready: true, head: MAIN});
});

test('CLI refuses unknown commands, including the dropped dispatch mode', async () => {
  const state = fixture();
  for (const mode of ['dispatch', undefined, 'deploy']) {
    await assert.rejects(main(state.env, mode, state.api), /Unsupported main CI command/);
  }
  assert.equal(state.calls.length, 0);
});

test('CLI production check needs a token before it reads main', async () => {
  const state = fixture();
  state.env.CHECK_CURRENT_MAIN = 'true';
  await assert.rejects(main(state.env, 'current'), /GH_TOKEN is required/);
});

test('CLI emits verified outputs and a usable status summary', async (t) => {
  const state = fixture();
  const directory = await mkdtemp(join(tmpdir(), 'main-ci-test-'));
  t.after(() => rm(directory, {recursive: true, force: true}));
  state.env.GITHUB_OUTPUT = join(directory, 'output');
  state.env.GITHUB_STEP_SUMMARY = join(directory, 'summary');
  await main(state.env, 'validate', state.api);
  const output = await readFile(state.env.GITHUB_OUTPUT, 'utf8');
  assert.match(output, /ready=true\n/);
  assert.match(output, new RegExp(`head=${MAIN}\\n`));
  assert.match(await readFile(state.env.GITHUB_STEP_SUMMARY, 'utf8'), /Verified successful CI/);
});

test('the GitHub client sends the token and API version, and fails on an error status', async () => {
  const requests: {url: string; options: GitHubRequestInit}[] = [];
  const api = githubApi('fixture-token', async (url, options) => {
    requests.push({url, options});
    if (url.endsWith('/missing')) return {ok: false, status: 404};
    if (url.endsWith('/empty')) return {ok: true, status: 204, json() { assert.fail('HTTP 204 has no JSON body.'); }};
    return {ok: true, status: 200, json: async () => ({id: 1})};
  });
  assert.deepEqual(await api('GET', `repos/${REPOSITORY}/actions/workflows/ci.yml`), {id: 1});
  assert.equal(await api('GET', 'empty'), null);
  await assert.rejects(api('GET', 'missing'), /failed \(404\)/);
  assert.equal(requests[0].url, `https://api.github.com/repos/${REPOSITORY}/actions/workflows/ci.yml`);
  assert.equal(requests[0].options.headers.Authorization, 'Bearer fixture-token');
  assert.equal(requests[0].options.headers['X-GitHub-Api-Version'], '2022-11-28');
  assert.ok(requests[0].options.signal instanceof AbortSignal);
  assert.throws(() => githubApi(''), /GH_TOKEN is required/);
});

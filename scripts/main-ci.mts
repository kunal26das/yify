import {appendFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import type {Environment} from '../tests/setup/clockShift.mts';

export const REPOSITORY = 'kunal26das/yify';
export const REQUIRED_CHECKS = ['Typecheck and tests', 'Web exports render and isolate catalog data', 'Test locked EAS CLI'];
const SHA = /^[a-f0-9]{40}$/;
const INTEGER = /^[1-9][0-9]*$/;

export interface GitHubRequestInit {
  method: string;
  headers: Record<string, string>;
  signal: AbortSignal;
}

export type GitHubResponse = {ok: true; status: number; json(): Promise<unknown>} | {ok: false; status: number};

export type GitHubFetch = (url: string, init: GitHubRequestInit) => Promise<GitHubResponse>;

export type GitHubApi = (method: string, path: string) => Promise<unknown>;

export interface MainCIDeps {
  api?: GitHubApi;
  env: Environment;
}

export interface MainCIResult {
  ready: boolean;
  head: string;
  repositoryId?: number;
  workflowId?: number;
  reason?: string;
}

interface Repository {
  id: number;
  full_name: string;
}

interface WorkflowRun {
  id: number;
  run_attempt: number;
  workflow_id: number;
  path: string;
  event: string;
  head_branch: string;
  head_sha: string;
  status: string;
  conclusion: string | null;
  repository: Repository;
  head_repository: Repository;
}

interface Workflow {
  id: number;
  path: string;
}

interface Job {
  name: string;
  status: string;
  conclusion: string | null;
}

interface GitRef {
  ref: string;
  object: {type: string; sha: string};
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

export function githubApi(token: string | undefined, fetchImpl: GitHubFetch = fetch): GitHubApi {
  assert(token, 'GH_TOKEN is required.');
  return async (method, path) => {
    const response = await fetchImpl(`https://api.github.com/${path}`, {
      method,
      headers: {'Authorization': `Bearer ${token}`, 'Accept': 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28'},
      signal: AbortSignal.timeout(30_000),
    });
    assert(response.ok, `GitHub ${method} ${path} failed (${response.status}).`);
    if (response.status === 204) return null;
    return response.json();
  };
}

function trustedMain(env: Environment): void {
  assert(env.GITHUB_REPOSITORY === REPOSITORY && env.GITHUB_REF === 'refs/heads/main' && SHA.test(env.GITHUB_SHA || ''),
    'Main automation must run from the trusted repository and main branch.');
}

function mainCommit(main: GitRef): string {
  assert(main?.ref === 'refs/heads/main' && main.object?.type === 'commit' && SHA.test(main.object.sha || ''),
    'Unable to verify the current main branch.');
  return main.object.sha;
}

async function jobsForAttempt(api: GitHubApi, path: string): Promise<Job[]> {
  const jobs: Job[] = [];
  for (let page = 1; page <= 20; page += 1) {
    const response = await api('GET', `${path}?per_page=100&page=${page}`) as {jobs?: Job[]};
    assert(Array.isArray(response?.jobs), 'Unable to inspect main CI jobs.');
    jobs.push(...response.jobs);
    if (response.jobs.length < 100) return jobs;
  }
  throw new Error('Main CI job history exceeds the supported size.');
}

export async function verifyMainCI({api, env}: MainCIDeps): Promise<MainCIResult> {
  trustedMain(env);
  assert(env.GITHUB_EVENT_NAME === 'workflow_run' && INTEGER.test(env.SOURCE_RUN_ID || '') && INTEGER.test(env.SOURCE_RUN_ATTEMPT || ''),
    'An exact main CI run and attempt are required from workflow_run.');
  const root = `repos/${REPOSITORY}`;
  const [run, workflow, jobs] = await Promise.all([
    api!('GET', `${root}/actions/runs/${env.SOURCE_RUN_ID}/attempts/${env.SOURCE_RUN_ATTEMPT}`) as Promise<WorkflowRun>,
    api!('GET', `${root}/actions/workflows/ci.yml`) as Promise<Workflow>,
    jobsForAttempt(api!, `${root}/actions/runs/${env.SOURCE_RUN_ID}/attempts/${env.SOURCE_RUN_ATTEMPT}/jobs`),
  ]);
  const [latest, main] = await Promise.all([
    api!('GET', `${root}/actions/runs/${env.SOURCE_RUN_ID}`) as Promise<WorkflowRun>,
    api!('GET', `${root}/git/ref/heads/main`) as Promise<GitRef>,
  ]);
  const current = mainCommit(main);
  for (const candidate of [latest, run]) {
    assert(String(candidate?.id) === env.SOURCE_RUN_ID && String(candidate.run_attempt) === env.SOURCE_RUN_ATTEMPT
      && Number.isSafeInteger(workflow?.id) && workflow.id > 0 && candidate.workflow_id === workflow.id
      && workflow.path === '.github/workflows/ci.yml' && candidate.path === workflow.path
      && ['push', 'workflow_dispatch'].includes(candidate.event) && candidate.event === run.event
      && candidate.head_branch === 'main' && candidate.status === 'completed' && candidate.conclusion === 'success'
      && candidate.repository?.full_name === REPOSITORY && candidate.head_repository?.full_name === REPOSITORY
      && Number.isSafeInteger(candidate.repository?.id) && candidate.repository.id > 0
      && candidate.repository.id === run.repository?.id && candidate.head_repository?.id === candidate.repository.id
      && SHA.test(candidate.head_sha || '') && candidate.head_sha === run.head_sha,
    'Source run is not the latest successful CI attempt on the trusted main branch.');
  }
  for (const name of REQUIRED_CHECKS) {
    const matches = jobs.filter((job) => job.name === name);
    assert(matches.length === 1 && matches[0].status === 'completed' && matches[0].conclusion === 'success',
      `Main CI has not passed its required check: ${name}.`);
  }
  const result = {head: run.head_sha, repositoryId: run.repository.id, workflowId: workflow.id};
  if (current !== run.head_sha || env.GITHUB_SHA !== run.head_sha) {
    return {...result, ready: false, reason: 'The successful CI commit has been superseded on main.'};
  }
  return {...result, ready: true};
}

export async function checkCurrentMain({api, env}: MainCIDeps): Promise<MainCIResult> {
  assert(SHA.test(env.GITHUB_SHA || ''), 'The deployment commit is invalid.');
  if (env.CHECK_CURRENT_MAIN !== 'true') return {ready: true, head: env.GITHUB_SHA!};
  trustedMain(env);
  if (env.GITHUB_EVENT_NAME === 'workflow_run') {
    const result = await verifyMainCI({api, env});
    assert(result.ready, 'Main advanced before production deployment; refusing to publish the stale commit.');
    return {ready: true, head: result.head};
  }
  const current = mainCommit(await api!('GET', `repos/${REPOSITORY}/git/ref/heads/main`) as GitRef);
  assert(current === env.GITHUB_SHA, 'Main advanced before production deployment; refusing to publish the stale commit.');
  return {ready: true, head: current};
}

export async function main(env: Environment = process.env, mode: string = process.argv[2], api: GitHubApi | undefined = undefined): Promise<MainCIResult> {
  assert(['validate', 'current'].includes(mode), 'Unsupported main CI command.');
  const operation = mode === 'validate' ? verifyMainCI : checkCurrentMain;
  const connection = api || (mode === 'current' && env.CHECK_CURRENT_MAIN !== 'true' ? undefined : githubApi(env.GH_TOKEN));
  const result = await operation({env, api: connection});
  if (env.GITHUB_OUTPUT) {
    await appendFile(env.GITHUB_OUTPUT, Object.entries(result).map(([key, value]: [string, unknown]) => {
      assert(!/[\r\n]/.test(String(value)), 'Invalid multiline main CI output.');
      return `${key}=${value}\n`;
    }).join(''));
  }
  if (env.GITHUB_STEP_SUMMARY) {
    const status = result.reason || (mode === 'validate' ? 'Verified successful CI for the current main commit.' : 'Verified the deployment commit.');
    await appendFile(env.GITHUB_STEP_SUMMARY, `## Main CI ${mode}\n\n${status}\n\nCommit: \`${result.head}\`.\n`);
  }
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().then((result) => console.log(JSON.stringify(result))).catch((error: Error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

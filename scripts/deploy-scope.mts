import {appendFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {githubApi, REPOSITORY} from './main-ci.mts';
import type {Environment, GitHubApi} from './main-ci.mts';

export const DEPLOY_WORKFLOW = 'deploy-hosting.yml';
export const DEPLOY_JOB = 'Export, check and deploy';
export const PROMOTE_STEP = 'Deploy and promote to production';
export const SERVED_STEP = 'Wait for the site to serve the deployment, with no public source map';
export const NO_DEPLOY: readonly RegExp[] = [
  /^docs\//,
  /^openspec\//,
  /^[^/]+\.md$/,
  /^\.agents\//,
  /^\.claude\//,
  /^\.codex\//,
  /^\.github\/pull_request_template\.md$/,
  /^\.github\/dependabot\.yml$/,
];
const SHA = /^[a-f0-9]{40}$/;
const RUNS = 50;
const JOBS = 100;
const NAMED = 5;

export interface DeployScope {
  deploy: boolean;
  reason: string;
  base?: string;
}

export interface DeployScopeDeps {
  api: GitHubApi;
  env: Environment;
}

export type LastPromotion = {commit: string} | {unknown: string};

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

type Promotion = 'served' | 'none' | 'unclear';

interface Entry {
  path: string;
  mode: string;
  type: string;
  sha: string;
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

export function needsNoDeploy(path: string): boolean {
  return NO_DEPLOY.some((pattern) => pattern.test(path));
}

function promotionOf(job: Job): Promotion {
  const steps = job.steps;
  if (!Array.isArray(steps)) return 'unclear';
  if (steps.length === 0) return job.conclusion === 'skipped' ? 'none' : 'unclear';
  const conclusions = (name: string) => steps.filter((step) => step?.name === name).map((step) => step.conclusion).join();
  const promoted = conclusions(PROMOTE_STEP);
  if (promoted === 'skipped') return 'none';
  return promoted === 'success' && conclusions(SERVED_STEP) === 'success' ? 'served' : 'unclear';
}

export async function lastPromotion({api, env}: DeployScopeDeps): Promise<LastPromotion> {
  const root = `repos/${REPOSITORY}/actions`;
  const listed = await api('GET', `${root}/workflows/${DEPLOY_WORKFLOW}/runs?branch=main&per_page=${RUNS}`) as {workflow_runs?: Run[]};
  assert(Array.isArray(listed?.workflow_runs) && listed.workflow_runs.every((run) => Number.isSafeInteger(run?.id) && Number.isSafeInteger(run.run_number)),
    'Unable to list the deploy runs.');
  for (const run of [...listed.workflow_runs].sort((first, second) => second.run_number - first.run_number)) {
    if (String(run.id) === env.GITHUB_RUN_ID) continue;
    if (run.status !== 'completed') return {unknown: 'Another deploy run on main has not finished.'};
    const inspected = await api('GET', `${root}/runs/${run.id}/jobs?filter=all&per_page=${JOBS}`) as {jobs?: Job[]};
    assert(Array.isArray(inspected?.jobs) && inspected.jobs.length < JOBS, 'Unable to inspect a deploy run.');
    const promotions = inspected.jobs.filter((job) => job?.name === DEPLOY_JOB).map(promotionOf);
    if (promotions.includes('served')) {
      assert(SHA.test(run.head_sha || ''), 'Unable to read the commit of the last production deploy.');
      return {commit: run.head_sha};
    }
    if (promotions.length === 0 || promotions.includes('unclear')) return {unknown: `Deploy run ${run.run_number} does not show whether production serves its commit.`};
  }
  return {unknown: 'No earlier production deploy was found to compare with.'};
}

async function filesAt(api: GitHubApi, commit: string): Promise<Map<string, string> | null> {
  const listed = await api('GET', `repos/${REPOSITORY}/git/trees/${commit}?recursive=1`) as {tree?: Entry[]; truncated?: boolean};
  assert(Array.isArray(listed?.tree) && typeof listed.truncated === 'boolean', 'Unable to read the files of a commit.');
  if (listed.truncated) return null;
  const files = new Map<string, string>();
  for (const entry of listed.tree) {
    assert(typeof entry?.path === 'string' && entry.path !== '' && typeof entry.sha === 'string', 'Unable to read the files of a commit.');
    if (entry.type !== 'tree') files.set(entry.path, `${entry.mode} ${entry.type} ${entry.sha}`);
  }
  return files;
}

export function changedPaths(before: ReadonlyMap<string, string>, after: ReadonlyMap<string, string>): string[] {
  return [...new Set([...before.keys(), ...after.keys()])].filter((path) => before.get(path) !== after.get(path)).sort();
}

function files(count: number): string {
  return count === 1 ? '1 file' : `${count} files`;
}

export async function deployScope({api, env}: DeployScopeDeps): Promise<DeployScope> {
  const head = env.HEAD_SHA || '';
  assert(SHA.test(head), 'The commit to deploy is invalid.');
  const last = await lastPromotion({api, env});
  if ('unknown' in last) return {deploy: true, reason: last.unknown};
  const base = last.commit;
  const [before, after] = await Promise.all([filesAt(api, base), filesAt(api, head)]);
  if (!before || !after) return {deploy: true, base, reason: 'A commit has too many files to compare.'};
  const changed = changedPaths(before, after);
  const shipped = changed.filter((path) => !needsNoDeploy(path));
  if (shipped.length > 0) {
    const named = shipped.slice(0, NAMED).map((path) => JSON.stringify(path)).join(', ');
    return {deploy: true, base, reason: `${files(shipped.length)} outside the documentation and the Dependabot settings changed since the last production deploy: ${named}${shipped.length > NAMED ? ' and others' : ''}.`};
  }
  if (changed.length === 0) return {deploy: false, base, reason: 'Nothing changed since the last production deploy.'};
  return {deploy: false, base, reason: `Only documentation or the Dependabot settings changed since the last production deploy: ${files(changed.length)}.`};
}

export async function main(env: Environment = process.env, api: GitHubApi | undefined = undefined): Promise<DeployScope> {
  let result: DeployScope;
  try {
    result = await deployScope({env, api: api || githubApi(env.GH_TOKEN)});
  } catch (error) {
    result = {deploy: true, reason: `The change since the last production deploy could not be read: ${error instanceof Error ? error.message : String(error)}`};
  }
  if (env.GITHUB_OUTPUT) await appendFile(env.GITHUB_OUTPUT, `deploy=${result.deploy}\n`);
  if (env.GITHUB_STEP_SUMMARY) {
    const compared = result.base ? `\n\nCompared with \`${result.base}\`, the commit that the last production deploy put on the site.` : '';
    await appendFile(env.GITHUB_STEP_SUMMARY, `## ${result.deploy ? 'Deploying' : 'No deploy'}\n\n${result.reason}${compared}\n`);
  }
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().then((result) => console.log(JSON.stringify(result))).catch((error: Error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

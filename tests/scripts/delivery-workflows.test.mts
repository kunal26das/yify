import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';
import {DEPLOY_JOB, DEPLOY_WORKFLOW, PROMOTE_STEP, SERVED_STEP} from '../../scripts/deploy-scope.mts';

interface Job {
  id: string;
  name: string | undefined;
  text: string;
}

interface Step {
  name: string | null;
  condition: string | null;
  text: string;
}

interface YarnCall {
  cwd: string;
  name: string;
}

interface WorkflowYarnCall {
  from: string;
  directory: string;
  name: string;
}

type ScriptsIn = (directory: string) => Record<string, string> | null;

const ROOT = path.join(import.meta.dirname, '..', '..');
const WORKFLOWS = path.join(ROOT, '.github', 'workflows');
const read = (name: string) => readFileSync(path.join(WORKFLOWS, name), 'utf8');
const ci = read('ci.yml');
const deploy = read('deploy-hosting.yml');
const scripts: Record<string, string> = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).scripts;
const PROMOTE = "github.event_name == 'workflow_run' || inputs.production";
const EXPORT_SECRETS = [
  'EXPO_PUBLIC_FIREBASE_API_KEY', 'EXPO_PUBLIC_FIREBASE_PROJECT_ID', 'EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET',
  'EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID', 'EXPO_PUBLIC_FIREBASE_APP_ID', 'EXPO_PUBLIC_FIREBASE_MEASUREMENT_ID',
  'EXPO_PUBLIC_REVENUECAT_WEB_KEY',
];

function jobs(text: string): Job[] {
  const body = text.slice(text.indexOf('\njobs:\n') + 7);
  return body.split(/\n(?=  [\w-]+:\n)/).map((chunk) => ({
    id: chunk.match(/^  ([\w-]+):/)![1],
    name: chunk.match(/^    name: (.+)$/m)?.[1],
    text: chunk,
  }));
}

function steps(job: Job): Step[] {
  return job.text.split(/\n(?=      - )/).slice(1).map((chunk) => ({
    name: chunk.match(/^ {6}- name: (.+)$/m)?.[1] ?? chunk.match(/^ {8}name: (.+)$/m)?.[1] ?? null,
    condition: chunk.match(/^ {8}if: (.+)$/m)?.[1] ?? null,
    text: chunk,
  }));
}

function job(text: string, id: string): Job {
  const found = jobs(text).find((entry) => entry.id === id);
  assert.ok(found, `job ${id}`);
  return found;
}

function stepIndex(list: readonly Step[], pattern: RegExp): number {
  const index = list.findIndex((step) => pattern.test(step.text));
  assert.notEqual(index, -1, String(pattern));
  return index;
}

test('main carries exactly CI and the EAS Hosting deploy, and nothing deploys GitHub Pages', () => {
  assert.deepEqual(readdirSync(WORKFLOWS).sort(), ['ci.yml', 'deploy-hosting.yml']);
  for (const text of [ci, deploy]) {
    assert.doesNotMatch(text, /deploy-pages|upload-pages-artifact|configure-pages|github-pages|pages: write|id-token: write/);
    assert.doesNotMatch(text, /^\s*environment:/m);
    assert.doesNotMatch(text, /:\s*write\b/);
  }
});

test('every action is pinned to a full commit SHA, the same one wherever it is used, with no comments', () => {
  const pins = new Map<string, Set<string>>();
  for (const [file, text] of [['ci.yml', ci], ['deploy-hosting.yml', deploy]]) {
    assert.doesNotMatch(text, /(^|\s)#/m, `${file} carries a comment`);
    const uses = [...text.matchAll(/^\s*(?:- )?uses:\s*(\S+)\s*$/gm)].map((match) => match[1]);
    assert.ok(uses.length > 0, file);
    for (const reference of uses) {
      const match = reference.match(/^([\w.-]+\/[\w.-]+(?:\/[\w./-]+)?)@([0-9a-f]{40})$/);
      assert.ok(match, `${file}: ${reference} is not pinned to a 40-character commit SHA`);
      pins.set(match[1], new Set([...(pins.get(match[1]) ?? []), match[2]]));
    }
  }
  for (const [action, shas] of pins) assert.equal(shas.size, 1, `${action} uses ${[...shas].join(', ')}`);
});

test('CI keeps the protected job names and the jobs the deploy verifier requires', async () => {
  const {REQUIRED_CHECKS} = await import('../../scripts/main-ci.mts');
  const names = jobs(ci).map((entry) => entry.name);
  for (const name of ['Typecheck and tests', 'Web exports render and isolate catalog data', ...REQUIRED_CHECKS]) {
    assert.equal(names.filter((value) => value === name).length, 1, name);
  }
  assert.match(ci, /^name: CI$/m);
  assert.match(ci, /^on:\n {2}pull_request:\n {2}push:\n {4}branches: \[main\]\n {2}workflow_dispatch:\n/m);
  const eas = steps(job(ci, 'eas-cli'));
  assert.ok(eas.some((step) => /working-directory: tools\/eas-cli/.test(step.text) && /yarn install --frozen-lockfile/.test(step.text)));
  assert.ok(eas.some((step) => /working-directory: tools\/eas-cli/.test(step.text) && /run: yarn test$/m.test(step.text)));
  assert.ok(eas.some((step) => /bash scripts\/eas\.sh --version \| grep -F "eas-cli\//.test(step.text)));
  assert.equal(names.filter((value) => value === 'Validate OpenSpec').length, 1);
  const openspec = steps(job(ci, 'openspec'));
  assert.match(openspec[0].text, /uses: actions\/checkout@[0-9a-f]{40}\n {8}with:\n {10}fetch-depth: 0/);
  assert.equal(stepIndex(openspec, /^ {8}id: changes$/m), 1);
  assert.match(openspec[1].text, /\|\| ! git cat-file -e "\$BASE\^\{commit\}" 2>\/dev\/null; then\n {12}echo "run=true"/);
  assert.match(openspec[1].text, /elif git diff --quiet "\$BASE" HEAD -- openspec tools\/openspec \.agents\/skills \.github\/workflows\/ci\.yml; then\n {12}echo "run=false"/);
  assert.equal(openspec.length, 5);
  for (const step of openspec.slice(2)) assert.equal(step.condition, "steps.changes.outputs.run == 'true'", step.text);
  assert.ok(openspec.some((step) => /working-directory: tools\/openspec/.test(step.text) && /yarn install --frozen-lockfile/.test(step.text)));
  assert.ok(openspec.some((step) => /working-directory: tools\/openspec/.test(step.text) && /run: yarn test$/m.test(step.text) && /OPENSPEC_TELEMETRY: '0'/.test(step.text)));
});

test('production deploys only from main, after the exact successful push CI run, and rechecks main before promoting', () => {
  assert.match(deploy, /^on:\n {2}workflow_run:\n {4}workflows: \[CI\]\n {4}branches: \[main\]\n {4}types: \[completed\]\n {2}workflow_dispatch:\n/m);
  assert.doesNotMatch(deploy.slice(0, deploy.indexOf('\njobs:')), /^ {2}(push|pull_request|pull_request_target|schedule|repository_dispatch):/m);
  const verify = job(deploy, 'verify');
  for (const clause of [
    "github.repository == 'kunal26das/yify'",
    "github.event.workflow_run.conclusion == 'success'",
    `contains(fromJSON('["push","workflow_dispatch"]'), github.event.workflow_run.event)`,
    "github.event.workflow_run.head_branch == 'main'",
    'github.event.workflow_run.head_repository.full_name == github.repository',
  ]) {
    assert.ok(verify.text.includes(clause), clause);
  }
  const verifySteps = steps(verify);
  const validate = verifySteps[stepIndex(verifySteps, /node scripts\/main-ci\.mts validate/)];
  assert.equal(validate.condition, "github.event_name == 'workflow_run'");
  assert.match(validate.text, /SOURCE_RUN_ID: \$\{\{ github\.event\.workflow_run\.id \}\}/);
  assert.match(validate.text, /SOURCE_RUN_ATTEMPT: \$\{\{ github\.event\.workflow_run\.run_attempt \}\}/);
  const guard = verifySteps[stepIndex(verifySteps, /node scripts\/main-ci\.mts current/)];
  assert.equal(guard.condition, "github.event_name == 'workflow_dispatch' && inputs.production");
  assert.match(guard.text, /CHECK_CURRENT_MAIN: 'true'/);
  assert.match(verify.text, /ready: \$\{\{ github\.event_name == 'workflow_dispatch' \|\| steps\.ci\.outputs\.ready == 'true' \}\}/);

  const publish = job(deploy, 'deploy');
  assert.match(publish.text, /^ {4}needs: verify$/m);
  assert.match(publish.text, /^ {4}if: needs\.verify\.outputs\.ready == 'true' && needs\.verify\.outputs\.publish == 'true'$/m);
  assert.match(publish.text, /concurrency:\n {6}group: eas-hosting-publish\n {6}cancel-in-progress: false\n/);
  assert.ok(publish.text.includes(`PROMOTE: \${{ ${PROMOTE} }}`));
  assert.ok(publish.text.includes(`EXPORT_DIR: \${{ (${PROMOTE}) && 'dist' || 'dist-preview' }}`));
  assert.ok(publish.text.includes(`SITE: \${{ (${PROMOTE}) && 'https://yify.expo.app' || 'https://yify--v2.expo.app' }}`));
  const list = steps(publish);
  const recheck = list[stepIndex(list, /node scripts\/main-ci\.mts current/)];
  assert.match(recheck.text, /CHECK_CURRENT_MAIN: \$\{\{ env\.PROMOTE \}\}/);
  assert.equal(recheck.condition, null);
  const production = list.filter((step) => /eas\.sh deploy/.test(step.text) && /--prod\b/.test(step.text));
  assert.equal(production.length, 1);
  assert.equal(production[0].condition, "env.PROMOTE == 'true'");
  const preview = list.filter((step) => /eas\.sh deploy/.test(step.text) && /--alias v2\b/.test(step.text));
  assert.equal(preview.length, 1);
  assert.equal(preview[0].condition, "env.PROMOTE != 'true'");
  assert.doesNotMatch(preview[0].text, /--prod\b/);
  for (const step of list.filter((entry) => /eas\.sh deploy/.test(entry.text))) {
    assert.match(step.text, /--export-dir "\$EXPORT_DIR" --environment production --non-interactive --json/);
  }
  assert.ok(stepIndex(list, /node scripts\/main-ci\.mts current/) < Math.min(...[...production, ...preview].map((step) => list.indexOf(step))));
  for (const checkout of [...steps(verify), ...list].filter((step) => /uses: actions\/checkout@/.test(step.text))) {
    assert.match(checkout.text, /persist-credentials: false/);
  }
});

test('the deploy builds through the package scripts, uploads the client maps and ships no source map', () => {
  const list = steps(job(deploy, 'deploy'));
  assert.doesNotMatch(deploy, /expo export/);
  const order = [
    /run: yarn check:release$/m,
    /run: yarn export:web$/m,
    /run: yarn check:web$/m,
    /run: yarn export:web:preview$/m,
    /run: node scripts\/check-web-export\.mts dist-preview --preview-of dist$/m,
    /run: node scripts\/main-ci\.mts current$/m,
    /run: node scripts\/web-deploy\.mts upload-maps "\$EXPORT_DIR"$/m,
    /run: node scripts\/web-deploy\.mts strip-maps "\$EXPORT_DIR"$/m,
    /--prod > "\$RUNNER_TEMP\/deployment\.json"/,
    /--alias v2 > "\$RUNNER_TEMP\/deployment\.json"/,
    /run: node scripts\/web-deploy\.mts wait "\$RUNNER_TEMP\/deployment\.json" "\$SITE"$/m,
    /run: node scripts\/check-live-web\.mts --origin "\$SITE"/,
    /run: node scripts\/check-legacy-contract\.mts --origin "\$SITE"$/m,
  ].map((pattern) => stepIndex(list, pattern));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  for (const pattern of [/run: yarn export:web:preview$/m, /--preview-of dist$/m]) {
    assert.equal(list[stepIndex(list, pattern)].condition, "env.PROMOTE != 'true'");
  }
  const upload = list[stepIndex(list, /upload-maps/)];
  assert.match(upload.text, /SENTRY_URL: https:\/\/sentry\.io\//);
  const live = list[stepIndex(list, /check-live-web/)];
  assert.ok(live.text.includes("${{ env.PROMOTE != 'true' && '--preview' || '' }}"));
  const preview = scripts['deploy:web:preview'].match(/web-deploy\.mts strip-maps (\S+) && bash scripts\/eas\.sh deploy --export-dir (\S+) /);
  assert.ok(preview, 'deploy:web:preview removes the source maps right before it deploys');
  assert.equal(preview[1], preview[2]);
  assert.match(scripts['deploy:web:preview'], /--alias v2$/);
  assert.doesNotMatch(scripts['deploy:web:preview'], /--prod\b/);
});

test('a push to main deploys unless only documentation or the Dependabot settings changed since the last production deploy, and a step that cannot tell never blocks the deploy', () => {
  const verify = job(deploy, 'verify');
  const list = steps(verify);
  const scope = list[stepIndex(list, /node scripts\/deploy-scope\.mts/)];
  assert.equal(scope.name, 'Skip the deploy when only documentation or the Dependabot settings changed since the last production deploy');
  assert.equal(scope.condition, "github.event_name == 'workflow_run' && steps.ci.outputs.ready == 'true'");
  assert.match(scope.text, /^ {8}id: scope\n {8}if: .+\n {8}continue-on-error: true\n {8}timeout-minutes: 2\n {8}env:\n {10}GH_TOKEN: \$\{\{ secrets\.GITHUB_TOKEN \}\}\n {10}HEAD_SHA: \$\{\{ steps\.ci\.outputs\.head \}\}\n {8}run: node scripts\/deploy-scope\.mts$/m);
  assert.ok(stepIndex(list, /node scripts\/main-ci\.mts validate/) < list.indexOf(scope));
  assert.equal(deploy.match(/continue-on-error/g)?.length, 1);
  assert.equal(deploy.match(/deploy-scope/g)?.length, 1);
  assert.match(verify.text, /^ {6}publish: \$\{\{ steps\.scope\.outputs\.deploy != 'false' \}\}$/m);
  const publish = job(deploy, 'deploy');
  assert.equal(deploy.match(/needs\.verify\.outputs\.publish/g)?.length, 1);
  assert.equal(DEPLOY_WORKFLOW, 'deploy-hosting.yml');
  assert.equal(publish.name, DEPLOY_JOB);
  const published = steps(publish);
  const promote = published.filter((step) => step.name === PROMOTE_STEP);
  assert.equal(promote.length, 1);
  assert.match(promote[0].text, /eas\.sh deploy .*--prod\b/);
  assert.equal(published.filter((step) => /eas\.sh deploy .*--prod\b/.test(step.text)).length, 1);
  const served = published.filter((step) => step.name === SERVED_STEP);
  assert.equal(served.length, 1);
  assert.equal(served[0].condition, null);
  assert.match(served[0].text, /^ {8}id: served\n {8}run: node scripts\/web-deploy\.mts wait /m);
  assert.ok(published.indexOf(promote[0]) < published.indexOf(served[0]));
});

test('the live checks run once the site serves the deployment, and any failure they report fails the run, so cold-cache tolerance lives only in the scripts', () => {
  const list = steps(job(deploy, 'deploy'));
  assert.doesNotMatch(job(deploy, 'deploy').text, /continue-on-error/);
  assert.match(list[stepIndex(list, /run: node scripts\/web-deploy\.mts wait /)].text, /^ {8}id: served$/m);
  for (const [name, pattern] of [
    ['Live web checks', /run: node scripts\/check-live-web\.mts --origin "\$SITE"/],
    ['v1 catalog contract, private routes and preflights', /run: node scripts\/check-legacy-contract\.mts --origin "\$SITE"$/m],
  ] as const) {
    const step = list[stepIndex(list, pattern)];
    assert.equal(step.name, name);
    assert.equal(step.condition, "${{ !cancelled() && steps.served.outcome == 'success' }}");
  }
});

test('secrets reach only the steps that use them, and values that must stay unset are never passed', () => {
  for (const text of [ci, deploy]) {
    for (const name of ['EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN', 'EXPO_PUBLIC_REVENUECAT_WEB_SANDBOX_KEY', 'EXPO_PUBLIC_DIAGNOSTICS',
      'EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR_URL', 'YIFY_API_FIXTURES', 'YIFY_EXPORT_FIXTURES', 'DEPENDABOT_', 'MAIN_CI_DISPATCH_TOKEN']) {
      assert.ok(!text.includes(name), name);
    }
  }
  assert.doesNotMatch(ci, /secrets\./);
  const list = steps(job(deploy, 'deploy'));
  const using = (secret: string) => list.filter((step) => step.text.includes(`secrets.${secret} }}`));
  assert.deepEqual(using('EXPO_TOKEN').map((step) => step.name), ['Deploy and promote to production', 'Deploy to the preview alias']);
  assert.deepEqual(using('SENTRY_AUTH_TOKEN').map((step) => step.name), ['Upload client source maps to Sentry']);
  for (const secret of EXPORT_SECRETS) {
    assert.deepEqual(using(secret).map((step) => step.name), ['Export the production build', 'Export the noindex preview build'], secret);
  }
  const exported = [...deploy.matchAll(/secrets\.(EXPO_PUBLIC_\w+)/g)].map((match) => match[1]);
  assert.deepEqual([...new Set(exported)].sort(), [...EXPORT_SECRETS].sort());
  assert.match(deploy, /^permissions:\n {2}contents: read\n {2}actions: read\n\n/m);
  assert.match(ci, /^permissions:\n {2}contents: read\n\n/m);
});

const YARN_BUILTINS = new Set(['install']);

function stepValue(step: Step, key: string): string | null {
  const lines = step.text.split('\n');
  const pattern = new RegExp(`^(?: {6}- | {8})${key}: ?(.*)$`);
  const index = lines.findIndex((line) => pattern.test(line));
  if (index === -1) return null;
  const value = lines[index].match(pattern)![1];
  if (!/^[|>][-+]?$/.test(value)) return value;
  const body: string[] = [];
  for (const line of lines.slice(index + 1)) {
    if (line.trim() !== '' && !line.startsWith(' '.repeat(10))) break;
    body.push(line.slice(10));
  }
  return body.join('\n');
}

function yarnCalls(command: string): YarnCall[] {
  const calls: YarnCall[] = [];
  for (const segment of command.split(/&&|\|\||[;|\n]/)) {
    const words = segment.trim().split(/\s+/).filter(Boolean);
    while (/^[A-Za-z_]\w*=/.test(words[0] ?? '')) words.shift();
    if (words[0] !== 'yarn') continue;
    let cwd = '.';
    let rest = words.slice(1);
    while (rest[0]?.startsWith('-')) {
      if (rest[0] === '--cwd') {
        cwd = rest[1];
        rest = rest.slice(2);
      } else {
        if (rest[0].startsWith('--cwd=')) cwd = rest[0].slice(6);
        rest = rest.slice(1);
      }
    }
    if (rest[0] === 'run') rest = rest.slice(1);
    calls.push({cwd, name: rest[0] ?? 'install'});
  }
  return calls;
}

function workflowYarnCalls(files: readonly [string, string][]): WorkflowYarnCall[] {
  const calls: WorkflowYarnCall[] = [];
  for (const [file, text] of files) {
    for (const entry of jobs(text)) {
      const fallback = entry.text.match(/^ {4}defaults:\n {6}run:\n {8}working-directory: (.+)$/m)?.[1] ?? '.';
      for (const step of steps(entry)) {
        const run = stepValue(step, 'run');
        if (run === null) continue;
        const directory = stepValue(step, 'working-directory') ?? fallback;
        for (const call of yarnCalls(run)) {
          calls.push({from: `${file} ${entry.id} "${step.name ?? run}"`, directory: path.posix.join(directory, call.cwd), name: call.name});
        }
      }
    }
  }
  return calls;
}

function missingYarnScripts(calls: readonly WorkflowYarnCall[], scriptsIn: ScriptsIn): string[] {
  const missing: string[] = [];
  const seen = new Set<string>();
  const visit = ({from, directory, name}: WorkflowYarnCall) => {
    if (YARN_BUILTINS.has(name) || seen.has(`${directory} ${name}`)) return;
    seen.add(`${directory} ${name}`);
    const available = scriptsIn(directory);
    if (available === null || !Object.hasOwn(available, name)) {
      missing.push(`${from}: yarn ${name} has no script in ${path.posix.join(directory, 'package.json')}`);
      return;
    }
    for (const call of yarnCalls(available[name])) {
      visit({from: `${path.posix.join(directory, 'package.json')} script ${name}`, directory: path.posix.join(directory, call.cwd), name: call.name});
    }
  };
  calls.forEach(visit);
  return missing;
}

function packageScripts(directory: string): Record<string, string> | null {
  try {
    return JSON.parse(readFileSync(path.join(ROOT, directory, 'package.json'), 'utf8')).scripts ?? {};
  } catch {
    return null;
  }
}

test('every yarn script a workflow runs, and every yarn script those scripts run, exists in the package.json of the directory it runs in', () => {
  const files = readdirSync(WORKFLOWS).filter((name) => /\.ya?ml$/.test(name)).sort().map((name): [string, string] => [name, read(name)]);
  const calls = workflowYarnCalls(files);
  const named = calls.map((call) => `${call.directory} ${call.name}`);
  for (const expected of ['. check:pins', '. lint', '. test', '. check:expo', '. check:release', '. export:web', '. check:web', '. export:web:preview', 'tools/eas-cli install', 'tools/eas-cli test', 'tools/openspec install', 'tools/openspec test']) {
    assert.ok(named.includes(expected), `the workflows run yarn ${expected}`);
  }
  assert.ok(!named.some((call) => call.endsWith(' lock')), 'yarn.lock in a shell line is a path, not a yarn command');
  assert.deepEqual(missingYarnScripts(calls, packageScripts), []);

  const synthetic: [string, string][] = [['synthetic.yml', [
    'jobs:',
    '  web:',
    '    name: Web',
    '    steps:',
    '      - name: Root',
    '        run: |',
    '          CI=1 yarn export:web && yarn check:nothing',
    '      - name: Locked CLI',
    '        run: yarn run lint',
    '        working-directory: tools/eas-cli',
    '      - run: yarn --cwd tools/eas-cli test',
    '',
  ].join('\n')]];
  assert.deepEqual(missingYarnScripts(workflowYarnCalls(synthetic), packageScripts), [
    'synthetic.yml web "Root": yarn check:nothing has no script in package.json',
    'synthetic.yml web "Locked CLI": yarn lint has no script in tools/eas-cli/package.json',
  ]);
  const chained: Record<string, Record<string, string>> = {'.': {deploy: 'yarn build && yarn --cwd tools/eas-cli ship'}, 'tools/eas-cli': {}};
  assert.deepEqual(missingYarnScripts([{from: 'a step', directory: '.', name: 'deploy'}], (directory) => chained[directory] ?? null), [
    'package.json script deploy: yarn build has no script in package.json',
    'package.json script deploy: yarn ship has no script in tools/eas-cli/package.json',
  ]);
});

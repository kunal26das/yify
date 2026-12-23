const assert = require('node:assert/strict');
const {readdirSync, readFileSync} = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..', '..');
const WORKFLOWS = path.join(ROOT, '.github', 'workflows');
const read = (name) => readFileSync(path.join(WORKFLOWS, name), 'utf8');
const ci = read('ci.yml');
const deploy = read('deploy-hosting.yml');
const scripts = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).scripts;
const PROMOTE = "github.event_name == 'workflow_run' || inputs.production";
const EXPORT_SECRETS = [
  'EXPO_PUBLIC_FIREBASE_API_KEY', 'EXPO_PUBLIC_FIREBASE_PROJECT_ID', 'EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET',
  'EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID', 'EXPO_PUBLIC_FIREBASE_APP_ID', 'EXPO_PUBLIC_FIREBASE_MEASUREMENT_ID',
  'EXPO_PUBLIC_REVENUECAT_WEB_KEY',
];

function jobs(text) {
  const body = text.slice(text.indexOf('\njobs:\n') + 7);
  return body.split(/\n(?=  [\w-]+:\n)/).map((chunk) => ({
    id: chunk.match(/^  ([\w-]+):/)[1],
    name: chunk.match(/^    name: (.+)$/m)?.[1],
    text: chunk,
  }));
}

function steps(job) {
  return job.text.split(/\n(?=      - )/).slice(1).map((chunk) => ({
    name: chunk.match(/^ {6}- name: (.+)$/m)?.[1] ?? chunk.match(/^ {8}name: (.+)$/m)?.[1] ?? null,
    condition: chunk.match(/^ {8}if: (.+)$/m)?.[1] ?? null,
    text: chunk,
  }));
}

function job(text, id) {
  const found = jobs(text).find((entry) => entry.id === id);
  assert.ok(found, `job ${id}`);
  return found;
}

function stepIndex(list, pattern) {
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
  const pins = new Map();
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
  const {REQUIRED_CHECKS} = await import('../../scripts/main-ci.mjs');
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
  const validate = verifySteps[stepIndex(verifySteps, /node scripts\/main-ci\.mjs validate/)];
  assert.equal(validate.condition, "github.event_name == 'workflow_run'");
  assert.match(validate.text, /SOURCE_RUN_ID: \$\{\{ github\.event\.workflow_run\.id \}\}/);
  assert.match(validate.text, /SOURCE_RUN_ATTEMPT: \$\{\{ github\.event\.workflow_run\.run_attempt \}\}/);
  const guard = verifySteps[stepIndex(verifySteps, /node scripts\/main-ci\.mjs current/)];
  assert.equal(guard.condition, "github.event_name == 'workflow_dispatch' && inputs.production");
  assert.match(guard.text, /CHECK_CURRENT_MAIN: 'true'/);
  assert.match(verify.text, /ready: \$\{\{ github\.event_name == 'workflow_dispatch' \|\| steps\.ci\.outputs\.ready == 'true' \}\}/);

  const publish = job(deploy, 'deploy');
  assert.match(publish.text, /^ {4}needs: verify$/m);
  assert.match(publish.text, /^ {4}if: needs\.verify\.outputs\.ready == 'true'$/m);
  assert.match(publish.text, /concurrency:\n {6}group: eas-hosting-publish\n {6}cancel-in-progress: false\n/);
  assert.ok(publish.text.includes(`PROMOTE: \${{ ${PROMOTE} }}`));
  assert.ok(publish.text.includes(`EXPORT_DIR: \${{ (${PROMOTE}) && 'dist' || 'dist-preview' }}`));
  assert.ok(publish.text.includes(`SITE: \${{ (${PROMOTE}) && 'https://yify.expo.app' || 'https://yify--v2.expo.app' }}`));
  const list = steps(publish);
  const recheck = list[stepIndex(list, /node scripts\/main-ci\.mjs current/)];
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
  assert.ok(stepIndex(list, /node scripts\/main-ci\.mjs current/) < Math.min(...[...production, ...preview].map((step) => list.indexOf(step))));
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
    /run: node scripts\/check-web-export\.mjs dist-preview --preview-of dist$/m,
    /run: node scripts\/main-ci\.mjs current$/m,
    /run: node scripts\/web-deploy\.mjs upload-maps "\$EXPORT_DIR"$/m,
    /run: node scripts\/web-deploy\.mjs strip-maps "\$EXPORT_DIR"$/m,
    /--prod > "\$RUNNER_TEMP\/deployment\.json"/,
    /--alias v2 > "\$RUNNER_TEMP\/deployment\.json"/,
    /run: node scripts\/web-deploy\.mjs wait "\$RUNNER_TEMP\/deployment\.json" "\$SITE"$/m,
    /run: node scripts\/check-live-web\.mjs --origin "\$SITE"/,
    /run: node scripts\/check-legacy-contract\.mjs --origin "\$SITE"$/m,
  ].map((pattern) => stepIndex(list, pattern));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  for (const pattern of [/run: yarn export:web:preview$/m, /--preview-of dist$/m]) {
    assert.equal(list[stepIndex(list, pattern)].condition, "env.PROMOTE != 'true'");
  }
  const upload = list[stepIndex(list, /upload-maps/)];
  assert.match(upload.text, /SENTRY_URL: https:\/\/sentry\.io\//);
  const live = list[stepIndex(list, /check-live-web/)];
  assert.ok(live.text.includes("${{ env.PROMOTE != 'true' && '--preview' || '' }}"));
  const preview = scripts['deploy:web:preview'].match(/web-deploy\.mjs strip-maps (\S+) && bash scripts\/eas\.sh deploy --export-dir (\S+) /);
  assert.ok(preview, 'deploy:web:preview removes the source maps right before it deploys');
  assert.equal(preview[1], preview[2]);
  assert.match(scripts['deploy:web:preview'], /--alias v2$/);
  assert.doesNotMatch(scripts['deploy:web:preview'], /--prod\b/);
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
  const using = (secret) => list.filter((step) => step.text.includes(`secrets.${secret} }}`));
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

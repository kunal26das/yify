const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {test} = require('node:test');
const {loadTs} = require('../../../../tests/helpers/loadTs.cjs');

const ROOT = join(__dirname, '../../../..');

function load(check) {
  const defined = [];
  const reports = [];
  let runs = 0;
  const task = loadTs('src/features/alerts/platform/backgroundTask.ts', {
    'expo-task-manager': {defineTask: (name, executor) => defined.push([name, executor])},
    'expo-background-task': {BackgroundTaskResult: {Success: 1, Failed: 2}},
    '@/core/platform/telemetry/operations': {reportOperation: (...args) => reports.push(args)},
    '../runtime': {alertCoordinator: () => {
      runs += 1;
      return {check};
    }},
  });
  return {task, defined, reports, runs: () => runs};
}

test('loading the module defines the v1 task name, so the job v1 registered keeps running', () => {
  const {task, defined} = load(async () => 0);
  assert.deepEqual(defined.map(([name]) => name), ['yify-new-movies-check']);
  assert.equal(defined[0][1], task.runAlertsTask);
});

test('each run checks through the coordinator and reports success or failure to WorkManager', async () => {
  const ok = load(async () => 2);
  assert.equal(await ok.task.runAlertsTask(), 1);
  assert.equal(await ok.task.runAlertsTask(), 1);
  assert.equal(ok.runs(), 2);
  const error = new Error('offline scheduler');
  const failing = load(async () => {
    throw error;
  });
  assert.equal(await failing.task.runAlertsTask(), 2);
  assert.deepEqual(failing.reports, [['alerts.check', 'unknown', {error}]]);
});

test('the entry module defines the task during bundle evaluation, after Sentry and before the router', () => {
  const imports = [...readFileSync(join(ROOT, 'entry.ts'), 'utf8').matchAll(/^import '([^']+)';$/gm)].map((match) => match[1]);
  assert.deepEqual(imports, ['@expo/metro-runtime', './src/core/platform/telemetry/sentry', './src/features/alerts/platform/backgroundTask', 'expo-router/entry']);
});

test('the web twin defines nothing', async () => {
  const web = loadTs('src/features/alerts/platform/backgroundTask.web.ts');
  assert.equal(await web.runAlertsTask(), null);
});

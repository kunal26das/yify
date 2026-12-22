const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { load } = require('js-yaml');

const root = join(__dirname, '..');
const config = load(readFileSync(join(root, '.github/dependabot.yml'), 'utf8'));
const app = config.updates.find((entry) => entry['package-ecosystem'] === 'npm' && entry.directory === '/');
const easCli = config.updates.find((entry) => entry['package-ecosystem'] === 'npm' && entry.directory === '/tools/eas-cli');
const matches = (pattern, name) => new RegExp(`^${pattern.split('*').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`).test(name);

function groupFor(entry, name, update, kind = 'version-updates') {
  return Object.entries(entry.groups).find(([, group]) =>
    (group['applies-to'] ?? 'version-updates') === kind &&
    (!group['update-types'] || group['update-types'].includes(update)) &&
    group.patterns.some((pattern) => matches(pattern, name)) &&
    !(group['exclude-patterns'] ?? []).some((pattern) => matches(pattern, name)))?.[0];
}

test('Dependabot checks every installed workspace and Actions monthly without suppressing updates', () => {
  assert.deepEqual(config.updates.map((entry) => `${entry['package-ecosystem']}:${entry.directory}`).sort(),
    ['github-actions:/', 'npm:/', 'npm:/tools/eas-cli']);
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  assert.ok(pkg.workspaces.includes('crashreporting'));
  assert.ok(pkg.workspaces.includes('tooling'));
  assert.ok(!pkg.workspaces.some((workspace) => workspace.startsWith('tools')), 'EAS CLI keeps its own lockfile outside the workspaces');
  for (const entry of config.updates) {
    assert.equal(entry.schedule.interval, 'monthly');
    assert.equal(entry.schedule.timezone, 'Asia/Kolkata');
    assert.ok(entry['open-pull-requests-limit'] >= 10);
    assert.equal(entry.ignore, undefined);
    assert.equal(entry.allow, undefined);
    assert.equal(entry['target-branch'], undefined);
    assert.equal(entry['exclude-paths'], undefined);
    if (entry['package-ecosystem'] === 'npm') assert.equal(entry['versioning-strategy'], 'increase');
    assert.equal(entry.cooldown['default-days'], 3);
    for (const [name, group] of Object.entries(entry.groups)) {
      assert.equal(group['dependency-type'], undefined, `${name} must not filter by dependency type`);
    }
  }
});

test('group order and pattern specificity agree, so the first matching group is the one Dependabot picks', () => {
  for (const entry of config.updates) {
    const groups = Object.entries(entry.groups);
    const seen = new Map();
    groups.forEach(([name, group], index) => {
      const kind = group['applies-to'] ?? 'version-updates';
      const types = group['update-types'] ?? ['patch', 'minor', 'major'];
      for (const pattern of group.patterns.filter((item) => !item.includes('*'))) {
        const key = `${kind}:${pattern}`;
        assert.equal(seen.get(key), undefined, `${pattern} is listed in ${seen.get(key)} and ${name}`);
        seen.set(key, name);
        for (const [earlierName, earlier] of groups.slice(0, index)) {
          if ((earlier['applies-to'] ?? 'version-updates') !== kind) continue;
          const earlierTypes = earlier['update-types'] ?? ['patch', 'minor', 'major'];
          if (!types.some((type) => earlierTypes.includes(type))) continue;
          const shadowing = earlier.patterns.filter((item) => item.includes('*') && matches(item, pattern));
          assert.deepEqual(shadowing, [], `${pattern} in ${name} is shadowed by ${earlierName}`);
        }
      }
    });
  }
});

test('coupled dependencies stay together for patch, minor and major proposals', () => {
  const families = [
    ['expo', 'expo-router', 'expo-build-properties', '@expo/metro-runtime', 'eslint-config-expo', 'react-native', '@react-native/metro-config', '@react-native/js-polyfills'],
    ['react', 'react-dom', 'react-test-renderer', '@types/react'],
    ['@react-native-firebase/app', '@react-native-firebase/auth', '@react-native-firebase/crashlytics', 'firebase'],
    ['react-native-reanimated', 'react-native-worklets'],
  ];
  for (const names of families) {
    for (const level of ['patch', 'minor', 'major']) {
      const groups = names.map((name) => groupFor(app, name, level));
      assert.ok(groups[0], `${names[0]} ${level} needs a coordinated group`);
      assert.equal(new Set(groups).size, 1, `${names.join(', ')} must update together`);
      assert.notEqual(groups[0], 'everything-else');
    }
  }
  assert.notEqual(groupFor(app, 'expo-in-app-updates', 'major'), groupFor(app, 'expo', 'major'));
  assert.notEqual(groupFor(app, 'expo-device-corner-radius', 'major'), groupFor(app, 'expo', 'major'));
});

test('reviewed compatibility exceptions stay out of the catch-all group', () => {
  const policy = JSON.parse(readFileSync(join(root, 'scripts/expo-dependency-policy.json'), 'utf8'));
  assert.ok(Object.keys(policy.packages).length > 0);
  for (const name of Object.keys(policy.packages)) {
    for (const level of ['patch', 'minor']) {
      assert.notEqual(groupFor(app, name, level), 'everything-else', `${name} ${level}`);
    }
  }
  assert.equal(groupFor(app, 'jose', 'patch'), 'everything-else');
  assert.equal(groupFor(app, 'jose', 'minor'), 'everything-else');
  assert.equal(groupFor(app, 'jose', 'major'), undefined);
  assert.deepEqual(Object.keys(easCli.groups), ['eas-cli-updates', 'security-updates']);
  assert.equal(groupFor(easCli, 'eas-cli', 'patch'), 'eas-cli-updates');
  assert.equal(groupFor(easCli, 'eas-cli', 'minor'), 'eas-cli-updates');
  assert.equal(groupFor(easCli, 'eas-cli', 'major'), undefined);
});

test('every application dependency takes its intended group for every update level', () => {
  const intended = new Map([
    ['expo-sdk', ['@expo/log-box', '@expo/metro-runtime', '@expo/ui', '@expo/vector-icons', '@react-native/js-polyfills',
      '@react-native/metro-config', '@types/react', 'eslint-config-expo', 'expo', 'expo-background-task', 'expo-blur',
      'expo-build-properties', 'expo-constants', 'expo-dev-client', 'expo-font', 'expo-glass-effect', 'expo-haptics',
      'expo-image', 'expo-insights', 'expo-keep-awake', 'expo-linking', 'expo-localization', 'expo-location',
      'expo-navigation-bar', 'expo-network', 'expo-notifications', 'expo-router', 'expo-splash-screen', 'expo-sqlite',
      'expo-status-bar', 'expo-store-review', 'expo-symbols', 'expo-system-ui', 'expo-task-manager', 'expo-updates',
      'expo-web-browser', 'react', 'react-dom', 'react-native', 'react-native-gesture-handler', 'react-native-reanimated',
      'react-native-safe-area-context', 'react-native-screens', 'react-native-web', 'react-native-webview',
      'react-native-worklets', 'react-test-renderer']],
    ['firebase-native', ['@react-native-firebase/analytics', '@react-native-firebase/app', '@react-native-firebase/auth',
      '@react-native-firebase/crashlytics', '@react-native-firebase/remote-config', 'firebase']],
    ['native-sdks', ['@gorhom/bottom-sheet', '@react-native-google-signin/google-signin', '@revenuecat/purchases-js',
      '@sentry/react-native', 'expo-device-corner-radius', 'expo-in-app-updates', 'react-native-google-mobile-ads',
      'react-native-purchases', 'react-native-web-webview', 'react-native-youtube-iframe']],
    ['tooling', ['@babel/core', '@babel/plugin-transform-dynamic-import', '@babel/plugin-transform-modules-commonjs',
      '@babel/preset-react', '@babel/preset-typescript', '@eslint/compat', 'electron', 'electron-builder', 'eslint',
      'eslint-import-resolver-typescript', 'expo-doctor', 'typescript']],
    [undefined, ['@expo-google-fonts/hanken-grotesk', '@expo-google-fonts/lora', '@xmldom/xmldom', '@yify/crashreporting',
      'error-stack-parser', 'jose']],
  ]);
  const expected = new Map([...intended].flatMap(([group, names]) => names.map((name) => [name, group])));
  assert.equal(expected.size, [...intended.values()].flat().length, 'each dependency needs exactly one intended group');
  const manifests = ['package.json', 'crashreporting/package.json', 'tooling/package.json']
    .map((file) => JSON.parse(readFileSync(join(root, file), 'utf8')));
  const installed = [...new Set(manifests.flatMap((manifest) =>
    Object.entries({ ...manifest.dependencies, ...manifest.devDependencies, ...manifest.optionalDependencies })
      .filter(([, version]) => !version.startsWith('npm:'))
      .map(([name]) => name)))].sort();
  assert.deepEqual(installed, [...expected.keys()].sort());
  for (const name of installed) {
    assert.equal(groupFor(app, name, 'major'), expected.get(name), `${name} major`);
    for (const level of ['patch', 'minor']) {
      assert.equal(groupFor(app, name, level), expected.get(name) ?? 'everything-else', `${name} ${level}`);
    }
  }
});

test('security groups cover every ecosystem independently of normal update levels', () => {
  for (const entry of config.updates) {
    for (const level of ['patch', 'minor', 'major']) {
      assert.ok(groupFor(entry, 'future-dependency', level, 'security-updates'));
    }
  }
});

test('Hosting takes its EAS CLI from the Dependabot-managed EAS CLI lockfile', () => {
  const workflow = load(readFileSync(join(root, '.github/workflows/deploy-hosting.yml'), 'utf8'));
  const steps = workflow.jobs.deploy.steps;
  assert.ok(steps.some((step) => step['working-directory'] === 'tools/eas-cli' && /yarn install.*--frozen-lockfile/.test(step.run)));
  assert.ok(!steps.some((step) => /npm install.*eas-cli|npx .*eas-cli/.test(step.run ?? '')));
  assert.ok(steps.some((step) => /bash scripts\/eas\.sh deploy/.test(step.run ?? '')));
  assert.match(readFileSync(join(root, 'scripts/eas.sh'), 'utf8'), /^EAS_BIN="\$PROJECT_ROOT\/tools\/eas-cli\/node_modules\/\.bin\/eas"$/m);
});

test('root clean reinstall removes installed files from every app workspace before resolving', async t => {
  const {mkdir, mkdtemp, readFile, rm, writeFile} = require('node:fs/promises');
  const {tmpdir} = require('node:os');
  const {spawnSync} = require('node:child_process');
  const directory = await mkdtemp(join(tmpdir(), 'yify-dependency-cleanup-'));
  t.after(() => rm(directory, {recursive: true, force: true}));
  for (const name of ['node_modules', 'crashreporting/node_modules', 'tooling/node_modules', 'tools/eas-cli/node_modules', 'bin']) {
    await mkdir(join(directory, name), {recursive: true});
    await writeFile(join(directory, name, 'stale'), 'previous installation');
  }
  await writeFile(join(directory, 'yarn.lock'), 'original lockfile');
  await writeFile(join(directory, 'bin/node'), '#!/bin/sh\nexit 0\n', {mode: 0o755});
  await writeFile(join(directory, 'bin/yarn'), '#!/bin/sh\nset -eu\nfor file in node_modules crashreporting/node_modules tooling/node_modules yarn.lock; do test ! -e "$file"; done\nprintf fresh > yarn.lock\n', {mode: 0o755});
  const workflow = load(readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8'));
  const reinstall = Object.values(workflow.jobs).flatMap(job => job.steps ?? []).find(step => step.name === 'Reinstall dependencies from scratch');
  const result = spawnSync('/bin/bash', ['-e', '-c', reinstall.run], {
    cwd: directory,
    env: {...process.env, DEPENDENCY_SCOPE: 'root', RUNNER_TEMP: join(directory, 'runner'), PATH: `${join(directory, 'bin')}:/usr/bin:/bin`},
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(await readFile(join(directory, 'yarn.lock'), 'utf8'), 'fresh');
  assert.equal(await readFile(join(directory, 'runner/dependabot-clean-install/original-yarn.lock'), 'utf8'), 'original lockfile');
  assert.equal(await readFile(join(directory, 'tools/eas-cli/node_modules/stale'), 'utf8'), 'previous installation');
});

test('EAS CLI clean reinstall removes only its own installation before resolving', async t => {
  const {mkdir, mkdtemp, readFile, rm, writeFile} = require('node:fs/promises');
  const {tmpdir} = require('node:os');
  const {spawnSync} = require('node:child_process');
  const directory = await mkdtemp(join(tmpdir(), 'yify-eas-cli-cleanup-'));
  t.after(() => rm(directory, {recursive: true, force: true}));
  for (const name of ['node_modules', 'tools/eas-cli/node_modules', 'bin']) {
    await mkdir(join(directory, name), {recursive: true});
    await writeFile(join(directory, name, 'stale'), 'previous installation');
  }
  await writeFile(join(directory, 'yarn.lock'), 'root lockfile');
  await writeFile(join(directory, 'tools/eas-cli/yarn.lock'), 'original lockfile');
  await writeFile(join(directory, 'bin/node'), '#!/bin/sh\nexit 0\n', {mode: 0o755});
  await writeFile(join(directory, 'bin/yarn'), '#!/bin/sh\nset -eu\ntest "$1" = --cwd\ntest "$2" = tools/eas-cli\ntest "$3" = install\ncd "$2"\ntest ! -e node_modules\ntest ! -e yarn.lock\nprintf fresh > yarn.lock\n', {mode: 0o755});
  const workflow = load(readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8'));
  const reinstall = Object.values(workflow.jobs).flatMap(job => job.steps ?? []).find(step => step.name === 'Reinstall dependencies from scratch');
  const result = spawnSync('/bin/bash', ['-e', '-c', reinstall.run], {
    cwd: directory,
    env: {...process.env, DEPENDENCY_SCOPE: 'eas-cli', RUNNER_TEMP: join(directory, 'runner'), PATH: `${join(directory, 'bin')}:/usr/bin:/bin`},
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(await readFile(join(directory, 'tools/eas-cli/yarn.lock'), 'utf8'), 'fresh');
  assert.equal(await readFile(join(directory, 'runner/dependabot-clean-install/original-yarn.lock'), 'utf8'), 'original lockfile');
  assert.equal(await readFile(join(directory, 'yarn.lock'), 'utf8'), 'root lockfile');
  assert.equal(await readFile(join(directory, 'node_modules/stale'), 'utf8'), 'previous installation');
});

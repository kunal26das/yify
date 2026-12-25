import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach, describe, it} from 'node:test';
import {diagnose, doctorSettings, main} from '../../scripts/agents/doctor.mts';
import type {DoctorIo, Spawned} from '../../scripts/agents/doctor.mts';
import type {Fields} from '../../scripts/agents/settings.mts';

describe('the doctor', () => {
  const directories: string[] = [];

  const checkout = (files: Record<string, string> = {}): string => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'doctor-test-'));
    directories.push(dir);
    for (const [name, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, name)), {recursive: true});
      fs.writeFileSync(path.join(dir, name), text);
    }
    return dir;
  };

  const answers =
    (table: Record<string, Spawned>) =>
    (command: string, args: string[]): Spawned =>
      table[[command, ...args].join(' ')] ?? {status: 1};

  const report = (checks: Fields[], io: DoctorIo = {}, target = 'core', extra: Record<string, Fields[]> = {}) =>
    diagnose(doctorSettings({doctor: {targets: {core: checks, ...extra}}}), target, {root: checkout(), env: {}, platform: 'darwin', nodeVersion: '24.23.0', spawn: answers({}), ...io});

  afterEach(() => {
    for (const dir of directories.splice(0)) {
      fs.rmSync(dir, {recursive: true, force: true});
    }
  });

  it('passes a host that has what the profile asks for', () => {
    const root = checkout({
      'yarn.lock': '# yarn lockfile v1\n',
      '.env': 'A=1\n',
      'package.json': JSON.stringify({dependencies: {left: '1.2.3', aliased: 'npm:real@2.0.0', ranged: '^3.0.0'}, devDependencies: {tool: '4.5.6'}}),
      'node_modules/left/package.json': JSON.stringify({name: 'left', version: '1.2.3'}),
      'node_modules/aliased/package.json': JSON.stringify({name: 'real', version: '2.0.0'}),
      'node_modules/ranged/package.json': JSON.stringify({name: 'ranged', version: '3.4.0'}),
      'node_modules/tool/package.json': JSON.stringify({name: 'tool', version: '4.5.6'}),
      'tools/cli/package.json': JSON.stringify({devDependencies: {inner: '1.0.0', left: '1.2.3'}}),
      'tools/cli/node_modules/inner/package.json': JSON.stringify({name: 'inner', version: '1.0.0'}),
      'sdk/keep': '',
    });
    const result = report(
      [
        {id: 'host', kind: 'platform', allowed: ['darwin', 'linux']},
        {id: 'node', kind: 'node', min: '24.12.0'},
        {id: 'yarn', kind: 'command', command: 'yarn', args: ['--version'], equals: '1.22.22', name: 'Yarn Classic 1.22.22'},
        {id: 'git', kind: 'command', command: 'git', args: ['--version'], matches: '^git version \\d+\\.'},
        {id: 'lockfile', kind: 'file', path: 'yarn.lock', contains: '# yarn lockfile v1'},
        {id: 'modules', kind: 'directory', path: 'node_modules'},
        {id: 'environment', kind: 'anyFile', paths: ['.env.local', '.env']},
        {id: 'sdk', kind: 'env', names: ['ANDROID_HOME', 'ANDROID_SDK_ROOT'], directory: true},
        {id: 'dependencies', kind: 'installed', manifests: ['package.json', 'tools/cli/package.json']},
        {id: 'path', kind: 'pathExcludes', words: ['forbidden']},
      ],
      {root, env: {ANDROID_SDK_ROOT: path.join(root, 'sdk')}, spawn: answers({'yarn --version': {status: 0, stdout: '1.22.22\n'}, 'git --version': {status: 0, stdout: 'git version 2.50.1\n'}})},
    );
    assert.deepEqual(
      result.checks.filter((check) => check.status !== 'pass'),
      [],
    );
    assert.equal(result.ok, true);
    assert.equal(result.schemaVersion, 1);
    assert.equal(result.target, 'core');
    assert.equal(result.scope, 'Prerequisites only: no builds, tests, devices or runtime acceptance were verified.');
    assert.deepEqual(result.checks[1], {id: 'node', status: 'pass', message: 'Node 24.23.0 meets the >=24.12.0 requirement.'});
    assert.deepEqual(result.checks[7], {id: 'sdk', status: 'pass', message: 'ANDROID_SDK_ROOT is set.'});
  });

  it('says what is missing and how to put it right', () => {
    const root = checkout({
      'yarn.lock': 'something else\n',
      'package.json': JSON.stringify({dependencies: {left: '1.2.3', gone: '1.0.0', aliased: 'npm:real@2.0.0'}}),
      'node_modules/left/package.json': JSON.stringify({name: 'left', version: '1.2.4'}),
      'node_modules/aliased/package.json': JSON.stringify({name: 'other', version: '2.0.0'}),
    });
    const result = report(
      [
        {id: 'host', kind: 'platform', allowed: ['linux']},
        {id: 'node', kind: 'node', min: '24.24.0'},
        {id: 'yarn', kind: 'command', command: 'yarn', args: ['--version'], equals: '1.22.22', name: 'Yarn Classic 1.22.22'},
        {id: 'lockfile', kind: 'file', path: 'yarn.lock', contains: '# yarn lockfile v1', remediation: 'Restore yarn.lock from the same revision as package.json.'},
        {id: 'environment', kind: 'anyFile', paths: ['.env.local', '.env'], fail: 'No environment file.'},
        {id: 'sdk', kind: 'env', names: ['ANDROID_HOME'], directory: true},
        {id: 'dependencies', kind: 'installed', remediation: 'Run yarn install --frozen-lockfile.'},
        {id: 'path', kind: 'pathExcludes', words: ['DOCTOR-TEST'], remediation: 'Rename the worktree.'},
      ],
      {root, env: {ANDROID_HOME: path.join(root, 'nowhere')}, spawn: answers({'yarn --version': {status: 0, stdout: '4.1.0\n'}})},
    );
    assert.equal(result.ok, false);
    assert.deepEqual(result.checks, [
      {id: 'host', status: 'fail', message: 'This host (darwin) is not one of linux.'},
      {id: 'node', status: 'fail', message: 'Node 24.23.0 does not meet the >=24.24.0 requirement.', remediation: 'Use Node 24.24.0 or newer.'},
      {id: 'yarn', status: 'fail', message: 'Yarn Classic 1.22.22 answered 4.1.0, not 1.22.22.', remediation: 'Install Yarn Classic 1.22.22 and put it on PATH.'},
      {id: 'lockfile', status: 'fail', message: 'yarn.lock does not hold what its check expects.', remediation: 'Restore yarn.lock from the same revision as package.json.'},
      {id: 'environment', status: 'fail', message: 'No environment file.'},
      {id: 'sdk', status: 'fail', message: 'None of ANDROID_HOME is set to a folder that exists.'},
      {id: 'dependencies', status: 'fail', message: 'Missing or mismatched dependencies: package.json: left, package.json: gone, package.json: aliased.', remediation: 'Run yarn install --frozen-lockfile.'},
      {id: 'path', status: 'fail', message: 'The checkout path contains DOCTOR-TEST.', remediation: 'Rename the worktree.'},
    ]);
  });

  it('reports dependencies that were never installed and a manifest it cannot read', () => {
    assert.deepEqual(report([{id: 'dependencies', kind: 'installed'}], {root: checkout({'package.json': JSON.stringify({dependencies: {left: '1.2.3'}, devDependencies: {tool: '4.5.6'}})})}).checks, [
      {id: 'dependencies', status: 'fail', message: 'Dependencies are not installed.', remediation: "Run the repository's install command."},
    ]);
    assert.equal(report([{id: 'dependencies', kind: 'installed'}]).checks[0].message, 'Missing or mismatched dependencies: package.json: unreadable manifest.');
  });

  it('passes a repository that declares no dependency without asking for an install', () => {
    assert.deepEqual(report([{id: 'dependencies', kind: 'installed'}], {root: checkout({'package.json': '{}'})}).checks, [{id: 'dependencies', status: 'pass', message: 'No direct dependency is declared.'}]);
  });

  it('says why a command did not answer', () => {
    const check = (extra: Fields = {}): Fields[] => [{id: 'tool', kind: 'command', command: 'tool', args: ['--version'], ...extra}];
    const said = (result: Spawned, extra: Fields = {}) => report(check(extra), {spawn: () => result}).checks[0];
    assert.deepEqual(said({status: null, error: Object.assign(new Error('spawn tool ENOENT'), {code: 'ENOENT'})}), {
      id: 'tool',
      status: 'fail',
      message: 'tool was not found on PATH.',
      remediation: 'Install tool and put it on PATH.',
    });
    assert.deepEqual(said({status: null, signal: 'SIGKILL', error: Object.assign(new Error('spawnSync tool ETIMEDOUT'), {code: 'ETIMEDOUT'})}), {
      id: 'tool',
      status: 'fail',
      message: 'tool did not answer within 5 seconds.',
      remediation: 'Run `tool --version` yourself to see what it reports.',
    });
    assert.equal(said({status: 3, stderr: 'no licence\n'}).message, 'tool exited with status 3.');
    assert.equal(said({status: null, signal: 'SIGSEGV'}).message, 'tool could not be run.');
    assert.equal(said({status: 0, stdout: 'tool 2.1.0\n'}, {matches: '^tool 3\\.'}).message, 'tool answered 2.1.0, which is not what this check expects.');
    assert.equal(said({status: 0, stdout: 'a token 123456\n'}, {matches: '^tool 3\\.'}).message, 'tool did not answer what this check expects.');
    assert.equal(said({status: 0, stdout: 'ready\n'}, {equals: 'tool 3'}).message, 'tool answered something else, not tool 3.');
    assert.equal(
      report(check(), {
        spawn: () => {
          throw new Error('cannot start');
        },
      }).checks[0].message,
      'tool could not be run.',
    );
  });

  it('sets the version a command reports against a minimum of one to three numbers', () => {
    const python = (min: string, stdout: string, extra: Fields = {}) =>
      report([{id: 'python', kind: 'command', command: 'python3', args: ['--version'], name: 'Python', min, ...extra}], {spawn: () => ({status: 0, stdout})}).checks[0];
    assert.deepEqual(python('3.12', 'Python 3.12.4\n'), {id: 'python', status: 'pass', message: 'Python is available.'});
    assert.equal(python('3', 'Python 3.9.1\n').status, 'pass');
    assert.equal(python('3.12.5', 'Python 3.12.10\n').status, 'pass');
    assert.deepEqual(python('3.12', 'Python 3.9.18\n'), {id: 'python', status: 'fail', message: 'Python is 3.9.18, which is older than 3.12.', remediation: 'Use Python 3.12 or newer.'});
    assert.equal(python('17', 'tool 17\n').status, 'pass');
    assert.deepEqual(python('3.12', 'ready\n'), {id: 'python', status: 'fail', message: 'Python reported no version to set against 3.12.', remediation: 'Run `python3 --version` yourself to see what it reports.'});
    const bridge = 'Android Debug Bridge version 1.0.41\nVersion 35.0.2-12147458\n';
    assert.equal(python('35', bridge).status, 'fail');
    assert.equal(python('35', bridge, {matches: '^Version (?<version>\\S+)'}).status, 'pass');
    assert.equal(report([{id: 'node', kind: 'node', min: '24'}]).ok, true);
    assert.equal(report([{id: 'node', kind: 'node', min: '24.24'}]).ok, false);
  });

  it('ends a command that ignores the request to stop', () => {
    const started = Date.now();
    const stubborn = report([{id: 'stuck', kind: 'command', command: process.execPath, args: ['-e', "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000);"], name: 'The stuck tool'}], {spawn: undefined, timeoutMs: 400});
    assert.deepEqual(stubborn.checks, [
      {id: 'stuck', status: 'fail', message: 'The stuck tool did not answer within 0.4 seconds.', remediation: `Run \`${process.execPath} -e process.on('SIGTERM', () => {}); setInterval(() => {}, 1000);\` yourself to see what it reports.`},
    ]);
    assert.ok(Date.now() - started < 4000);
    assert.equal(report([{id: 'gone', kind: 'command', command: 'a-command-nobody-installed'}], {spawn: undefined}).checks[0].message, 'a-command-nobody-installed was not found on PATH.');
    assert.equal(report([{id: 'node', kind: 'command', command: process.execPath, args: ['--version'], min: '24'}], {spawn: undefined}).ok, true);
  });

  it('rejects a checkout path by word or by pattern', () => {
    const root = checkout({'package.json': '{}'});
    const named = path.basename(root);
    assert.equal(report([{id: 'path', kind: 'pathExcludes', words: ['absent'], patterns: ['\\babsent\\b']}], {root}).ok, true);
    assert.equal(report([{id: 'path', kind: 'pathExcludes', patterns: [`\\b${named.toUpperCase()}\\b`]}], {root}).checks[0].message, `The checkout path contains \\b${named.toUpperCase()}\\b.`);
    assert.equal(report([{id: 'path', kind: 'pathExcludes', patterns: [`\\b${named.slice(1)}\\b`]}], {root}).ok, true);
  });

  it('finds a JDK of the asked version through JAVA_HOME or the host', () => {
    const home = checkout({'bin/java': '', 'bin/javac': ''});
    const java = path.join(home, 'bin', 'java');
    const javac = path.join(home, 'bin', 'javac');
    const seventeen = {[`${java} -version`]: {status: 0, stderr: 'openjdk version "17.0.13" 2024-10-15\n'}, [`${javac} -version`]: {status: 0, stdout: 'javac 17.0.13\n'}};
    const check = [{id: 'java', kind: 'java', version: 17}];
    assert.equal(report(check, {env: {JAVA_HOME: home}, spawn: answers(seventeen)}).ok, true);
    assert.equal(report(check, {env: {}, spawn: answers({...seventeen, '/usr/libexec/java_home -v 17': {status: 0, stdout: `${home}\n`}})}).ok, true);
    assert.deepEqual(report(check, {env: {JAVA_HOME: home}, spawn: answers({...seventeen, [`${java} -version`]: {status: 0, stderr: 'openjdk version "25.0.1"\n'}})}).checks, [
      {id: 'java', status: 'fail', message: 'JDK 17 was not found.', remediation: 'Install JDK 17 and set JAVA_HOME, or use the standard host JDK location.'},
    ]);
    assert.equal(
      report(check, {
        env: {JAVA_HOME: home},
        spawn: () => {
          throw new Error('cannot start');
        },
      }).ok,
      false,
    );
  });

  it('adds the checks of a target to the core ones', () => {
    const extra = {android: [{id: 'android.java', kind: 'java', version: 17}]};
    const core = [{id: 'host', kind: 'platform', allowed: ['darwin']}];
    assert.deepEqual(
      report(core, {}, 'android', extra).checks.map((check) => [check.id, check.status]),
      [
        ['host', 'pass'],
        ['android.java', 'fail'],
      ],
    );
    assert.deepEqual(
      report(core, {}, 'core', extra).checks.map((check) => check.id),
      ['host'],
    );
  });

  it('refuses a check it does not know or cannot read, before any check runs', () => {
    const settings = (checks: Fields[], extra: Record<string, Fields[]> = {}) => doctorSettings({doctor: {targets: {core: checks, ...extra}}});
    assert.throws(() => settings([{id: 'odd', kind: 'weather'}]), /doctor check odd\.kind must be one of platform, node/);
    assert.throws(() => settings([{kind: 'node', min: '24.0.0'}]), /doctor\.targets\.core\[0\]\.id must be a non-empty string/);
    assert.throws(() => settings([{id: 'node', kind: 'node'}]), /doctor check node\.min must be a non-empty string/);
    assert.throws(() => settings([{id: 'node', kind: 'node', min: 'latest'}]), /doctor check node\.min must be a version of one to three numbers/);
    assert.throws(() => settings([{id: 'java', kind: 'java', version: '17'}]), /doctor check java\.version must be a whole number/);
    assert.throws(() => settings([{id: 'git', kind: 'command', command: 'git', match: '^git'}]), /doctor check git has no field named match\. Its fields are id, kind, pass, fail, remediation, command, args, name, equals, matches, min/);
    assert.throws(() => settings([{id: 'git', kind: 'command', command: 'git', matches: '(?<version>'}]), /doctor check git\.matches "\(\?<version>" is not a regular expression/);
    assert.throws(() => settings([{id: 'path', kind: 'pathExcludes', patterns: ['[']}]), /doctor check path\.patterns "\[" is not a regular expression/);
    assert.throws(() => settings([{id: 'path', kind: 'pathExcludes'}]), /doctor check path must list at least one word or pattern/);
    assert.throws(() => settings([{id: 'host', kind: 'platform'}]), /doctor check host\.allowed must list at least one platform/);
    assert.throws(() => settings([{id: 'sdk', kind: 'env', names: ['SDK'], directory: 'yes'}]), /doctor check sdk\.directory must be true or false/);
    assert.throws(() => settings([{id: 'lock', kind: 'file', path: 'yarn.lock', fail: ''}]), /doctor check lock\.fail must be a non-empty string/);
    assert.throws(() => settings([], {android: [{id: 'late', kind: 'weather'}]}), /doctor check late\.kind must be one of/);
    assert.throws(
      () =>
        settings([
          {id: 'twice', kind: 'node', min: '24.0.0'},
          {id: 'twice', kind: 'node', min: '24.0.0'},
        ]),
      /the doctor check twice appears twice$/,
    );
    assert.throws(() => settings([{id: 'node', kind: 'node', min: '24'}], {android: [{id: 'node', kind: 'node', min: '24'}]}), /the doctor check node appears twice in the target android/);
    assert.throws(() => doctorSettings({doctor: {targets: {core: 'node'}}}), /doctor\.targets\.core must be a list of checks/);
    assert.throws(() => doctorSettings({doctor: {target: {}}}), /doctor has no field named target\. Its fields are scope, targets/);
    assert.deepEqual([...doctorSettings({}).targets.keys()], ['core']);
    assert.throws(() => report([], {}, 'ios'), /There is no doctor target named ios\. The targets are core/);
  });

  it('prints a report a person can read, or one a script can', () => {
    const profile = {
      doctor: {
        scope: 'Prerequisites only.',
        targets: {
          core: [
            {id: 'node', kind: 'node', min: '24.12.0'},
            {id: 'lockfile', kind: 'file', path: 'yarn.lock', remediation: 'Restore yarn.lock.'},
          ],
          android: [],
        },
      },
    };
    const root = checkout({'.agents/kit.json': JSON.stringify(profile)});
    const printed: string[] = [];
    const io: DoctorIo = {root, nodeVersion: '24.23.0', platform: 'darwin', env: {}, spawn: answers({}), write: (line) => printed.push(line)};
    assert.equal(main([], io), 1);
    assert.deepEqual(printed.splice(0), ['PASS  node: Node 24.23.0 meets the >=24.12.0 requirement.\n', 'FAIL  lockfile: yarn.lock is missing.\n', '      Restore yarn.lock.\n', 'Prerequisites only.\n']);
    fs.writeFileSync(path.join(root, 'yarn.lock'), '');
    assert.equal(main(['--json', '--target', 'android'], io), 0);
    assert.deepEqual(JSON.parse(printed.splice(0).join('')), {
      schemaVersion: 1,
      target: 'android',
      ok: true,
      checks: [
        {id: 'node', status: 'pass', message: 'Node 24.23.0 meets the >=24.12.0 requirement.'},
        {id: 'lockfile', status: 'pass', message: 'yarn.lock is present.'},
      ],
      scope: 'Prerequisites only.',
    });
    for (const wrong of [['--target', 'ios'], ['--json', '--json'], ['--verbose'], ['--target']]) {
      assert.equal(main(wrong, io), 2);
    }
    assert.match(printed[0], /^Usage: node \S*doctor\.mts \[--target core\|android\] \[--json\]\n$/);
    assert.deepEqual(JSON.parse(printed[1]), {schemaVersion: 1, ok: false, error: printed[0].trim()});
  });
});

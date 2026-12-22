import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join, relative} from 'node:path';
import test from 'node:test';

const require = createRequire(import.meta.url);
const easRequire = createRequire(require.resolve('eas-cli/package.json'));
const committedEasJson = () => JSON.parse(readFileSync(new URL('../../eas.json', import.meta.url), 'utf8'));

test('committed EAS profiles validate, keep the Production update channel and carry no store submission route', () => {
    const {EasJsonSchema} = easRequire('@expo/eas-json/build/schema');
    const {resolveBuildProfile} = easRequire('@expo/eas-json/build/build/resolver');
    const config = committedEasJson();
    assert.equal(EasJsonSchema.validate(config, {allowUnknown: false, abortEarly: false}).error, undefined);
    const profile = resolveBuildProfile({easJson: config, platform: 'android', profileName: 'production'});
    assert.equal(profile.env.EXPO_UPDATE_CHANNEL, 'Production');
    assert.equal(profile.credentialsSource, 'remote');
    assert.equal(profile.buildType, 'app-bundle');
    assert.equal(profile.channel, undefined);
    assert.equal(config.submit, undefined);
    const invalid = structuredClone(config);
    invalid.build.production.channel = 'Production';
    const error = EasJsonSchema.validate(invalid, {allowUnknown: false, abortEarly: false}).error;
    assert.ok(error?.details.some((detail) => detail.path.join('.') === 'build.production.channel'));
});

test('EAS build profiles retain defaults, inheritance and invalid-value rejection', () => {
    const {EasJsonSchema} = easRequire('@expo/eas-json/build/schema');
    const {resolveBuildProfile} = easRequire('@expo/eas-json/build/build/resolver');
    const easJson = {
        build: {
            base: {environment: 'production', env: {SHARED: 'yes'}, android: {credentialsSource: 'local'}},
            production: {extends: 'base', env: {CHILD: 'yes'}, android: {buildType: 'app-bundle'}},
        },
    };
    assert.equal(EasJsonSchema.validate(easJson).error, undefined);
    const profile = resolveBuildProfile({easJson, platform: 'android', profileName: 'production'});
    assert.equal(profile.distribution, 'store');
    assert.equal(profile.credentialsSource, 'local');
    assert.equal(profile.buildType, 'app-bundle');
    assert.equal(profile.environment, 'production');
    assert.deepEqual(profile.env, {SHARED: 'yes', CHILD: 'yes'});
    assert.ok(EasJsonSchema.validate({build: {bad: {android: {buildType: 'invalid'}}}}).error);
    assert.ok(EasJsonSchema.validate({build: {bad: {cache: {paths: ['a'], customPaths: ['b']}}}}).error);
});

test('EAS build profiles check tool versions through the semver that @expo/eas-json loads', () => {
    const {EasJsonSchema} = easRequire('@expo/eas-json/build/schema');
    assert.equal(EasJsonSchema.validate({build: {production: {node: committedEasJson().build.production.node, ios: {cocoapods: '1.16.2'}}}}).error, undefined);
    for (const [profile, path] of [[{node: '24.x'}, 'build.production.node'], [{ios: {cocoapods: '1.16'}}, 'build.production.ios.cocoapods']]) {
        const error = EasJsonSchema.validate({build: {production: profile}}).error;
        assert.deepEqual(error?.details.map((detail) => detail.path.join('.')), [path]);
    }
});

test('EAS enforces the committed CLI version constraint through the semver it loads', async (t) => {
    const {findProjectDirAndVerifyProjectSetupAsync} = easRequire('eas-cli/build/commandUtils/context/contextUtils/findProjectDirAndVerifyProjectSetupAsync');
    const skip = process.env.EAS_SKIP_CLI_VERSION_CHECK;
    delete process.env.EAS_SKIP_CLI_VERSION_CHECK;
    t.after(() => {
        if (skip !== undefined) process.env.EAS_SKIP_CLI_VERSION_CHECK = skip;
    });
    const config = committedEasJson();
    const project = (version) => {
        const directory = mkdtempSync(join(tmpdir(), 'eas-cli-version-'));
        t.after(() => rmSync(directory, {recursive: true, force: true}));
        writeFileSync(join(directory, 'package.json'), JSON.stringify({name: 'fixture', version: '1.0.0'}));
        writeFileSync(join(directory, 'eas.json'), JSON.stringify({...config, cli: {...config.cli, version}}));
        return directory;
    };
    const accepted = project(config.cli.version);
    assert.equal(await findProjectDirAndVerifyProjectSetupAsync({cwd: accepted}), accepted);
    await assert.rejects(findProjectDirAndVerifyProjectSetupAsync({cwd: project('>= 99.0.0')}), /does not satisfy the CLI version constraint defined in eas\.json \(>= 99\.0\.0\)/);
});

test('EAS submission schemas enforce rollout conditions and Apple account identifiers', () => {
    const {AndroidSubmitProfileSchema, ResolvedIosSubmitProfileSchema} = easRequire('@expo/eas-json/build/submit/schema');
    const defaults = AndroidSubmitProfileSchema.validate({});
    assert.equal(defaults.error, undefined);
    assert.equal(defaults.value.track, 'internal');
    assert.equal(defaults.value.releaseStatus, 'completed');
    assert.equal(defaults.value.changesNotSentForReview, false);
    assert.equal(AndroidSubmitProfileSchema.validate({releaseStatus: 'inProgress', rollout: 0.25}).error, undefined);
    assert.ok(AndroidSubmitProfileSchema.validate({releaseStatus: 'inProgress'}).error);
    assert.ok(AndroidSubmitProfileSchema.validate({releaseStatus: 'completed', rollout: 0.25}).error);
    assert.equal(ResolvedIosSubmitProfileSchema.validate({
        ascApiKeyIssuerId: 'f841b08e-0831-4530-b834-6852b48b7fcb', appleId: 'developer@example.com',
    }).error, undefined);
    assert.ok(ResolvedIosSubmitProfileSchema.validate({ascApiKeyIssuerId: 'invalid'}).error);
    assert.ok(ResolvedIosSubmitProfileSchema.validate({appleId: 'invalid'}).error);
});

test('EAS credentials schemas permit empty passwords and reject incomplete credentials', () => {
    const {CredentialsJsonSchema} = easRequire('eas-cli/build/credentials/credentialsJson/types');
    assert.equal(CredentialsJsonSchema.validate({
        android: {keystore: {keystorePath: 'key.jks', keystorePassword: '', keyAlias: 'release', keyPassword: ''}},
        ios: {provisioningProfilePath: 'app.mobileprovision', distributionCertificate: {path: 'cert.p12', password: ''}},
    }).error, undefined);
    assert.ok(CredentialsJsonSchema.validate({android: {keystore: {keystorePath: 'key.jks'}}}).error);
});

test('EAS custom build steps preserve schema aliases, input types and environment coercion', () => {
    const {BuildConfigSchema} = easRequire('@expo/steps/dist/BuildConfig');
    const result = BuildConfigSchema.validate({
        functions: {hello: {command: 'echo hi', inputs: [{name: 'enabled', type: 'boolean', default_value: true}]}},
        build: {steps: [{hello: {}}, {run: {command: 'echo hi', env: {COUNT: 1}, working_directory: 'app'}}]},
    });
    assert.equal(result.error, undefined);
    assert.equal(result.value.functions.hello.inputs[0].allowedValueType, 'boolean');
    assert.equal(result.value.functions.hello.inputs[0].defaultValue, true);
    assert.equal(result.value.build.steps[1].run.env.COUNT, '1');
    assert.equal(result.value.build.steps[1].run.workingDirectory, 'app');
    assert.ok(BuildConfigSchema.validate({build: {steps: [null]}}).error);
});

test('EAS custom build steps name temporary scripts with uuid v4 through their installed uuid', async (t) => {
    const {saveScriptToTemporaryFileAsync} = easRequire('@expo/steps/dist/BuildTemporaryFiles');
    const directory = mkdtempSync(join(tmpdir(), 'eas-steps-'));
    t.after(() => rmSync(directory, {recursive: true, force: true}));
    const script = await saveScriptToTemporaryFileAsync({stepsInternalBuildDirectory: directory}, 'fixture', 'echo hi');
    assert.match(relative(directory, script), /^steps\/fixture\/scripts\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.sh$/);
    assert.equal(readFileSync(script, 'utf8'), 'echo hi');
});

test('EAS build jobs retain validation, defaults and unknown-field sanitization', () => {
    const {sanitizeBuildJob} = easRequire('@expo/eas-build-job/dist/job');
    const job = {
        platform: 'android', type: 'generic', projectArchive: {type: 'URL', url: 'https://example.com/build.tgz'},
        projectRootDirectory: '.', secrets: {}, initiatingUserId: 'fixture-user', appId: 'fixture-app', unexpected: true,
    };
    const sanitized = sanitizeBuildJob(job);
    assert.equal(sanitized.platform, 'android');
    assert.equal(sanitized.mode, 'build');
    assert.equal(sanitized.triggeredBy, 'EAS_CLI');
    assert.equal(sanitized.unexpected, undefined);
    assert.throws(() => sanitizeBuildJob({...job, platform: 'invalid'}));
    assert.throws(() => sanitizeBuildJob({...job, projectArchive: {type: 'URL', url: 'invalid'}}));
});

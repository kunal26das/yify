import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {dirname, join} from 'node:path';
import test from 'node:test';

const require = createRequire(import.meta.url);
const easRequire = createRequire(require.resolve('eas-cli/package.json'));
const easRoot = dirname(easRequire.resolve('eas-cli/package.json'));

test('both copies of @oclif/core under EAS load its core plugins through their overridden minimatch', async (t) => {
    const corePlugins = easRequire('eas-cli/package.json').oclif.plugins;
    assert.ok(corePlugins.length > 0);
    const copies = {
        'EAS CLI': easRequire.resolve('@oclif/core'),
        '@oclif/plugin-autocomplete': createRequire(easRequire.resolve('@oclif/plugin-autocomplete')).resolve('@oclif/core'),
    };
    for (const [consumer, entry] of Object.entries(copies)) {
        await t.test(consumer, async () => {
            const {Config} = require(entry);
            const config = await Config.load({root: easRoot, userPlugins: false, devPlugins: false});
            assert.deepEqual(corePlugins.filter((plugin) => !config.plugins.has(plugin)), []);
            assert.ok(config.findCommand('autocomplete'));
        });
    }
});

test('ts-node, under the help plugin\'s older @oclif/core, loads diff only in its REPL', () => {
    const helpCore = createRequire(easRequire.resolve('@expo/plugin-help')).resolve('@oclif/core');
    const tsNode = dirname(createRequire(helpCore).resolve('ts-node/package.json'));
    const diffImporters = readdirSync(tsNode, {recursive: true})
        .filter((file) => /\.[cm]?js$/.test(file) && !file.split('/').includes('node_modules'))
        .filter((file) => /require\(["']diff["']\)|from ["']diff["']/.test(readFileSync(join(tsNode, file), 'utf8')))
        .sort();
    assert.deepEqual(diffImporters, ['dist/repl.js']);
});

test('ts-deepmerge 8 has no default export, and EAS CLI imports it only for eas new, which this repository does not run', () => {
    const build = join(easRoot, 'build');
    const importers = (pattern) => readdirSync(build, {recursive: true})
        .filter((file) => file.endsWith('.js') && pattern.test(readFileSync(join(build, file), 'utf8')))
        .sort();
    assert.deepEqual(importers(/require\("ts-deepmerge"\)/), ['commandUtils/new/projectFiles.js']);
    assert.deepEqual(importers(/require\("(?:\.\.\/)+commandUtils\/new\/projectFiles"\)|require\("\.\/projectFiles"\)/), ['commands/project/new.js']);
    assert.deepEqual(easRequire(join(build, 'commands/project/new.js')).default.aliases, ['new']);
    assert.equal(easRequire('tslib').__importDefault(easRequire('ts-deepmerge')).default, undefined);
});

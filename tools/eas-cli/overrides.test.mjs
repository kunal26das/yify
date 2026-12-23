import assert from 'node:assert/strict';
import {existsSync, readdirSync, readFileSync, realpathSync} from 'node:fs';
import {createRequire} from 'node:module';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

const require = createRequire(import.meta.url);
const semver = require('semver');
const directory = dirname(fileURLToPath(import.meta.url));
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const record = readJson(join(directory, '../../scripts/security-overrides.json'));

function target(selector) {
    const parts = selector.split('/');
    const size = parts.length > 1 && parts[parts.length - 2].startsWith('@') ? 2 : 1;
    const parentParts = parts.slice(0, -size);
    const parentSize = parentParts.length > 1 && parentParts[parentParts.length - 2].startsWith('@') ? 2 : 1;
    const parent = parentParts.slice(-parentSize).join('/');
    return {name: parts.slice(-size).join('/'), parent: parent === '' || parent.includes('*') ? null : parent};
}

function installedPackages() {
    const seen = new Set();
    const packages = [];
    const visit = (folder) => {
        if (!existsSync(folder)) return;
        for (const entry of readdirSync(folder)) {
            if (entry.startsWith('.')) continue;
            const full = join(folder, entry);
            if (entry.startsWith('@')) {
                visit(full);
                continue;
            }
            const real = realpathSync(full);
            if (seen.has(real) || !existsSync(join(real, 'package.json'))) continue;
            seen.add(real);
            packages.push({folder: real, manifest: readJson(join(real, 'package.json'))});
            visit(join(real, 'node_modules'));
        }
    };
    visit(join(directory, 'node_modules'));
    return packages;
}

function installedVersion(folder, name) {
    for (let current = folder; ; current = dirname(current)) {
        const manifest = join(current, 'node_modules', name, 'package.json');
        if (existsSync(manifest)) return readJson(manifest).version;
        if (dirname(current) === current) return null;
    }
}

test('the installed tree forces exactly the consumers that the security record lists for each EAS CLI override', () => {
    const pkg = readJson(join(directory, 'package.json'));
    assert.deepEqual(Object.fromEntries(record.easCli.map(({selector, version}) => [selector, version])), pkg.resolutions);
    const overrides = record.easCli.map((override) => ({...override, ...target(override.selector)}));
    const discovered = new Set();
    for (const {folder, manifest} of installedPackages()) {
        for (const section of ['dependencies', 'optionalDependencies']) {
            for (const [name, range] of Object.entries(manifest[section] ?? {})) {
                const candidates = overrides.filter((override) => override.name === name);
                if (candidates.length === 0 || !semver.validRange(range)) continue;
                const version = installedVersion(folder, name);
                if (version === null || semver.satisfies(version, range)) continue;
                const matching = candidates.filter((override) => override.version === version);
                const override = matching.find((candidate) => candidate.parent === manifest.name) ?? matching.find((candidate) => candidate.parent === null);
                discovered.add(override ? `${override.selector} forces ${manifest.name}@${manifest.version} (${range})` : `unrecorded ${manifest.name}@${manifest.version} gets ${name}@${version} for ${range}`);
            }
        }
    }
    const recorded = record.easCli.flatMap((override) => override.forces.map((force) => `${override.selector} forces ${force.consumer}@${force.version} (${force.range})`));
    assert.deepEqual([...discovered].sort(), [...new Set(recorded)].sort());
});

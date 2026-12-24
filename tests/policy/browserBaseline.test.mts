import assert from 'node:assert/strict';
import path from 'node:path';
import {test} from 'node:test';
import {ESLint} from 'eslint';

const eslint = new ESLint({cwd: path.resolve(import.meta.dirname, '../..')});

const FLAGGED: [string, RegExp][] = [
    ["export const own = Object.hasOwn({d: 1}, 'd');\n", /YIFY-3C/],
    ["export const own = Object['hasOwn']({d: 1}, 'd');\n", /YIFY-3C/],
    ["const {hasOwn} = Object;\nexport const own = hasOwn({d: 1}, 'd');\n", /YIFY-3C/],
    ['export const first = [1].at(0);\n', /Index the array instead/],
    ["export const last = 'ab'.at(-1);\n", /Index the array instead/],
    ['export const maybe = ([1] as number[] | undefined)?.at(0);\n', /Index the array instead/],
    ["export const last = [1]['at'](-1);\n", /Index the array instead/],
    ['export const last = [1].findLast(Boolean);\n', /Loop from the end instead/],
    ['export const index = [1].findLastIndex(Boolean);\n', /Loop from the end instead/],
    ['export const sorted = [2, 1].toSorted();\n', /Change a copy instead/],
    ['export const reversed = [1, 2].toReversed();\n', /Change a copy instead/],
    ['export const spliced = [1, 2].toSpliced(0, 1);\n', /Change a copy instead/],
    ['export const copy = structuredClone({d: 1});\n', /Copy the value explicitly instead/],
    ['export const groups = Object.groupBy([1], String);\n', /Group in a loop instead/],
    ['export const groups = Map.groupBy([1], String);\n', /Group in a loop instead/],
];

async function baseline(code: string, filePath: string): Promise<string> {
    const [result] = await eslint.lintText(code, {filePath});
    assert.equal(result.fatalErrorCount, 0, filePath);
    return result.messages.filter(message => message.ruleId === 'yify/browser-baseline').map(message => message.message).join('\n');
}

test('browser code cannot use built-ins that older browsers lack (YIFY-3C)', async () => {
    const files = [
        'src/core/ui/theme/probe.ts',
        'src/core/domain/probe.ts',
        'src/core/platform/probe.web.ts',
        'src/features/title/screens/Probe.tsx',
        'src/features/alerts/platform/probe.web.ts',
        'app/probe.tsx',
    ];
    for (const filePath of files) {
        for (const [code, message] of FLAGGED) assert.match(await baseline(code, filePath), message, `${filePath}: ${code}`);
    }
});

test('hasOwn(), indexing and fields that share a built-in name pass', async () => {
    const code = [
        "import {hasOwn} from '@/core/domain/objects';",
        "export const own = hasOwn({d: 1}, 'd');",
        'export const first = [1][0];',
        'export const stamp = ({at: 1}).at;',
        'export const later = (entry: {at: number}) => entry.at + 1;',
        'export const sorted = [2, 1].slice().sort();',
        'export const finder = {findLast: 1}.findLast;',
        'export const grouped = {groupBy: 1}.groupBy;',
        '',
    ].join('\n');
    for (const filePath of ['src/core/ui/theme/probe.ts', 'src/features/title/screens/Probe.tsx']) {
        assert.equal(await baseline(code, filePath), '', filePath);
    }
});

test('server code and tests run outside browsers and are not checked', async () => {
    const code = FLAGGED.map(([source]) => source).join('');
    for (const filePath of ['src/server/http/probe.ts', 'src/core/domain/probe.test.ts', 'src/features/title/probe.test.tsx']) {
        assert.equal(await baseline(code, filePath), '', filePath);
    }
});

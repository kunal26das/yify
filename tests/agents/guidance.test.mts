import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach, describe, it} from 'node:test';
import {agentProblems, anchors, citationProblems, code, frontmatter, guidanceProblems, guidanceSettings, main, permissionProblems, prose, repositoryProblems, scriptProblems, tools} from '../../scripts/agents/guidance.mts';
import {LOCK, hash, sectionEnd} from '../../scripts/agents/rendered.mts';
import type {Fields} from '../../scripts/agents/settings.mts';

describe('the guidance check', () => {
  const directories: string[] = [];
  const profile: Fields = {project: {slug: 'acme'}, guidance: {scripts: 'yarn'}};
  const settings = guidanceSettings(profile);

  const agent = (name: string, model = 'sonnet', effort = 'low', toolList = 'tools: Read, Grep'): string =>
    ['---', `name: ${name}`, 'description: Does one thing.', `model: ${model}`, `effort: ${effort}`, 'maxTurns: 30', toolList, '---', '', 'You do one thing.', ''].join('\n');

  const skill = (name: string): string => ['---', `name: ${name}`, 'description: Use it for one thing.', '---', '', '# A skill', '', 'Read [the rules](../../../AGENTS.md#development-loop).', ''].join('\n');

  const host = "interface:\n  display_name: 'Acme'\n  short_description: 'One thing'\n  default_prompt: 'Use $acme-development.'\n";

  const handoff = '# Handoff\n\nSee [the guide](../agent-workflows.md).\n';
  const table = ['| Task | Agent type | Model, effort |', '| --- | --- | --- |', '| Product code | `engineer` | Opus, high |', '| A second opinion | `reviewer` | Fable, low |', '| A hard root cause | `reviewer` | Fable, low |'].join('\n');
  const again = 'It is rendered from .agents/kit.json: make the change in the profile, then apply the kit with --force, which writes it again.';

  const files = (): Record<string, string> => ({
    '.agents/kit.json': JSON.stringify(profile),
    [LOCK]: JSON.stringify({kit: 1, files: {'docs/templates/agent-handoff.md': hash(handoff), 'CLAUDE.md#Delegating to subagents': hash(table)}, seeds: {'docs/agent-workflows.md': hash('seeded once')}}),
    'package.json': JSON.stringify({scripts: {test: 'node --test', verify: 'node check.js', 'check:pins': 'node pins.js'}}),
    'AGENTS.md': ['# Guidance', '', '## Development loop', '', 'Read [the entry point](CLAUDE.md) and [the guide](docs/agent-workflows.md#using-the-workflows). Run `yarn verify`.', ''].join('\n'),
    'CLAUDE.md': [
      '# Entry point',
      '',
      '## Delegating to subagents',
      '',
      table,
      '',
      sectionEnd('Delegating to subagents'),
      '',
      '## Commands',
      '',
      'Install with `yarn install --frozen-lockfile`, then `yarn -s check:pins` and `yarn --cwd tools/cli test`.',
      '',
    ].join('\n'),
    '.claude/agents/engineer.md': agent('engineer', 'opus', 'high', 'tools:\n  - Read\n  - Edit'),
    '.claude/agents/reviewer.md': agent('reviewer', 'fable', 'low'),
    '.agents/skills/acme-development/SKILL.md': skill('acme-development'),
    '.agents/skills/acme-development/agents/openai.yaml': host,
    '.agents/skills/openspec/SKILL.md': 'Generated, with [a link](nowhere.md) nobody here owns.\n',
    '.agents/skills/acme-development-workspace/notes.md': '[scratch](gone.md)\n',
    'docs/agent-workflows.md': ['# Workflows', '', '## Using the workflows', '', '```sh', 'yarn test', '```', '', 'See [the loop](../AGENTS.md#development-loop) and [the site](https://example.com/x).', ''].join('\n'),
    'docs/templates/agent-handoff.md': handoff,
  });

  const repository = (changes: Record<string, string | null> = {}): string => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'guidance-test-'));
    directories.push(dir);
    for (const [name, text] of Object.entries({...files(), ...changes})) {
      if (text !== null) {
        fs.mkdirSync(path.dirname(path.join(dir, name)), {recursive: true});
        fs.writeFileSync(path.join(dir, name), text);
      }
    }
    return dir;
  };

  const problems = (changes: Record<string, string | null> = {}): string[] => guidanceProblems(repository(changes), settings);

  const whole = (changes: Record<string, string | null> = {}): string[] => repositoryProblems(repository(changes));

  afterEach(() => {
    for (const dir of directories.splice(0)) {
      fs.rmSync(dir, {recursive: true, force: true});
    }
  });

  it('passes guidance whose links, table, agent types, skills and commands agree', () => {
    assert.deepEqual(problems(), []);
    const printed: string[] = [];
    assert.equal(main({root: repository(), print: (line) => printed.push(line)}), 0);
    assert.deepEqual(printed, ['The agent guidance is consistent.']);
  });

  it('reads the frontmatter of an agent type', () => {
    const block = frontmatter(agent('engineer', 'opus', 'high', 'tools:\n  - Read\n  - mcp__x__*'));
    assert.ok(block);
    assert.equal(block.values.get('model'), 'opus');
    assert.deepEqual(tools(block), ['Read', 'mcp__x__*']);
    assert.equal(block.body, '\nYou do one thing.\n');
    const inline = frontmatter(agent('reviewer'));
    assert.ok(inline);
    assert.deepEqual(tools(inline), ['Read', 'Grep']);
    assert.equal(frontmatter('# No frontmatter\n'), null);
    assert.equal(frontmatter("---\nname: 'quoted'\n---\n")?.values.get('name'), 'quoted');
  });

  it('reads headings the way a link names them', () => {
    assert.deepEqual([...anchors('# One two\n\n## `yarn verify` & more!\n\n## One two\n\n```\n## Not a heading\n```\n\n### [Linked](x.md) title\n')], [
      'one-two',
      'yarn-verify--more',
      'one-two-1',
      'linked-title',
    ]);
    assert.equal(prose('A `[code](x)` span.\n```\n[fenced](y)\n```\nAfter.'), 'A  span.\n\n\n\nAfter.');
    assert.deepEqual(code('Run `yarn verify` then `node a.mts`.\n```sh\nyarn test\n```\nyarn lint'), ['yarn verify', 'node a.mts', 'yarn test']);
  });

  it('reads a heading that is underlined or emphasised', () => {
    assert.deepEqual([...anchors('Setext title\n============\n\nSecond *one* here\n---\n\n- a list item\n---\n\nA rule follows a blank line.\n\n---\n\n## The **bold** `code` _part_\n\n## The my_var_name and __init__ files\n')], [
      'setext-title',
      'second-one-here',
      'the-bold-code-part',
      'the-my_var_name-and-init-files',
    ]);
  });

  it('finds a link that leads nowhere', () => {
    assert.deepEqual(problems({'AGENTS.md': '# Guidance\n\n## Development loop\n\nRead [the map](docs/map.md) and [the guide](docs/agent-workflows.md#no-such-part).\n'}), [
      'AGENTS.md links to docs/map.md, which does not exist',
      'AGENTS.md links to docs/agent-workflows.md#no-such-part, which has no such heading',
    ]);
    assert.deepEqual(problems({'docs/templates/agent-handoff.md': '# Handoff\n\n`[not a link](gone.md)` and [itself](#handoff) and [gone](#nothing).\n'}), [
      path.join('docs', 'templates', 'agent-handoff.md') + ' links to #nothing, which has no such heading',
    ]);
  });

  it('reads a link with a title, in angle brackets, around an image and by reference', () => {
    const page = (body: string): Record<string, string> => ({'AGENTS.md': `# Guidance\n\n## Development loop\n\n${body}\n`});
    assert.deepEqual(problems(page('[a](docs/map.md "The map"), [b](<docs/my map.md>), [c](docs/c.md \'C\'), [d](docs/d.md (D)) and [e][ref].\n\n[ref]: docs/ref.md "The reference"')), [
      'AGENTS.md links to docs/map.md, which does not exist',
      'AGENTS.md links to docs/my map.md, which does not exist',
      'AGENTS.md links to docs/c.md, which does not exist',
      'AGENTS.md links to docs/d.md, which does not exist',
      'AGENTS.md links to docs/ref.md, which does not exist',
    ]);
    assert.deepEqual(problems(page('[![the badge](docs/badge.svg)](docs/badge.md) and [the `code` guide](docs/agent-workflows.md "Guide").')), [
      'AGENTS.md links to docs/badge.md, which does not exist',
      'AGENTS.md links to docs/badge.svg, which does not exist',
    ]);
    assert.deepEqual(problems(page('[guide](docs/agent-workflows.md "Guide"), [a%zz](docs/agent-workflows.md#using-the-workflows) and a note.[^1]\n\n[^1]: Remember\n[later]: Remember to call.\n[site]: https://example.com/x')), []);
  });

  it('finds a citation of a line the file does not have', () => {
    const root = repository({'src/short.ts': 'one\ntwo\n'});
    assert.deepEqual(citationProblems(root, 'See `src/short.ts:2`, `src/short.ts:40`, `src/gone.ts:3`, `gone.ts:3`, `localhost:8080`, `example.com:443`, `src/short.ts:1-2` and `src/short.ts:2-9`.\n```\nsrc/short.ts:99\n```\n'), [
      'cites `src/short.ts:40`, and the file has 2 lines',
      'cites `src/gone.ts:3`, and there is no such file',
      'cites `src/short.ts:2-9`, and the file has 2 lines',
      'cites `src/short.ts:99`, and the file has 2 lines',
    ]);
    assert.deepEqual(problems({'src/short.ts': 'one\n', 'AGENTS.md': '# Guidance\n\n## Development loop\n\nThe loop starts at `src/short.ts:7`.\n'}), ['AGENTS.md cites `src/short.ts:7`, and the file has 1 lines']);
  });

  it('finds a rendered file or section that somebody changed by hand', () => {
    assert.deepEqual(whole(), []);
    assert.deepEqual(whole({'docs/templates/agent-handoff.md': handoff.replace(/\n/g, '\r\n')}), []);
    assert.deepEqual(whole({'CLAUDE.md': files()['CLAUDE.md'].replace('## Commands', 'A note the owner added.\n\n## Commands')}), []);
    assert.deepEqual(whole({'docs/agent-workflows.md': `${files()['docs/agent-workflows.md']}\nA seed is the repository's to edit.\n`}), []);
    assert.deepEqual(whole({'docs/templates/agent-handoff.md': handoff.replace('See', 'Read')}), [`${path.join('docs', 'templates', 'agent-handoff.md')} is not what the kit wrote. ${again}`]);
    assert.deepEqual(whole({'CLAUDE.md': files()['CLAUDE.md'].replace('| A second opinion | `reviewer` | Fable, low |\n', '')}), [`"Delegating to subagents" in CLAUDE.md is not what the kit wrote. ${again}`]);
    assert.deepEqual(whole({'docs/templates/agent-handoff.md': null}), [
      `${path.join('docs', 'templates', 'agent-handoff.md')} is missing, and the kit's lock lists it. Apply the kit again, with --prune if the profile no longer asks for it.`,
    ]);
    assert.deepEqual(whole({[LOCK]: null}), ['.agents/kit.lock.json is missing, so nothing shows which files the kit wrote. Apply the kit again.']);
    assert.throws(() => whole({[LOCK]: 'not json'}), /\.agents\/kit\.lock\.json is not JSON/);
  });

  it('finds a call that the settings of Claude Code do not ask about', () => {
    const rules = ['Bash(gh pr merge *)', 'mcp__*__merge_pull_request'];
    const file = path.join('.claude', 'settings.json');
    const asking = JSON.stringify({...profile, permissions: {ask: rules}});
    const found = (content: string | null, wanted: readonly string[] = rules): string[] => permissionProblems(repository({[file]: content}), wanted);
    const missing = (rule: string): string => `${file} does not list \`${rule}\` under permissions.ask, and .agents/kit.json does. Apply the kit again, or take the rule out of the profile.`;
    assert.deepEqual(found(JSON.stringify({permissions: {ask: ['Bash(rm *)', ...rules]}})), []);
    assert.deepEqual(found(null, []), []);
    assert.deepEqual(found('not json', []), []);
    assert.deepEqual(found(JSON.stringify({permissions: {ask: ['Bash(gh pr merge *)']}})), [missing('mcp__*__merge_pull_request')]);
    assert.deepEqual(found(JSON.stringify({permissions: {allow: rules, deny: rules}})), rules.map(missing));
    assert.deepEqual(found('{}'), rules.map(missing));
    assert.deepEqual(found(JSON.stringify({permissions: {ask: 'Bash(gh pr merge *)'}})), rules.map(missing));
    assert.deepEqual(found(null), [`${file} is missing, and .agents/kit.json lists 2 calls that Claude Code must ask about. Apply the kit again.`]);
    assert.deepEqual(found(null, rules.slice(0, 1)), [`${file} is missing, and .agents/kit.json lists a call that Claude Code must ask about. Apply the kit again.`]);
    assert.deepEqual(found('{"permissions": '), [`${file} is not JSON, so Claude Code reads none of it and asks about nothing that .agents/kit.json lists.`]);
    assert.deepEqual(whole({'.agents/kit.json': asking, [file]: JSON.stringify({permissions: {ask: rules}})}), []);
    assert.deepEqual(whole({'.agents/kit.json': asking, [file]: JSON.stringify({permissions: {ask: rules.slice(1)}})}), [missing('Bash(gh pr merge *)')]);
    assert.throws(() => whole({'.agents/kit.json': JSON.stringify({...profile, permissions: {ask: ['gh pr merge']}})}), /permissions\.ask\[0\] must be a Claude Code permission rule on one line/);
    assert.throws(() => whole({'.agents/kit.json': JSON.stringify({...profile, permissions: {deny: rules}})}), /permissions has no field named deny/);
  });

  it('finds a table that disagrees with the agent files', () => {
    const table = (rows: string[]) => ['# Entry point', '', '## Delegating to subagents', '', '| Task | Agent type | Model, effort |', '| --- | --- | --- |', ...rows, ''].join('\n');
    assert.deepEqual(problems({'CLAUDE.md': table(['| Product code | `engineer` | Sonnet, high |', '| Chores | `runner` | Haiku, low |'])}), [
      'CLAUDE.md says engineer runs on Sonnet, high, and its file says opus, high',
      'CLAUDE.md delegates to runner, which has no file',
      'CLAUDE.md has no row for reviewer',
    ]);
    assert.deepEqual(problems({'CLAUDE.md': '# Entry point\n'}), ['CLAUDE.md has no "Delegating to subagents" section']);
    const alone = {'CLAUDE.md': null, 'AGENTS.md': '# Guidance\n\n## Development loop\n\nRun `yarn verify`.\n'};
    assert.deepEqual(problems(alone), ['CLAUDE.md is missing']);
    assert.deepEqual(problems({'CLAUDE.md': null}), ['AGENTS.md links to CLAUDE.md, which does not exist', 'CLAUDE.md is missing']);
    assert.deepEqual(guidanceProblems(repository(alone), guidanceSettings({...profile, guidance: {table: null}})), []);
  });

  it('finds an agent type it cannot run', () => {
    assert.deepEqual(agentProblems('engineer', agent('builder', 'gpt', 'max', 'tools:'), settings), [
      'is named builder in its frontmatter',
      'runs on the model "gpt", which is not one of opus, sonnet, haiku, fable',
      'runs at the effort "max", which is not one of low, medium, high',
      'lists no tools',
    ]);
    assert.deepEqual(agentProblems('engineer', 'You do one thing.\n', settings), ['has no frontmatter']);
    assert.deepEqual(agentProblems('engineer', agent('engineer').replace('maxTurns: 30', 'maxTurns: many').replace('description: Does one thing.', 'description:').replace('You do one thing.\n', ''), settings), [
      'has no description',
      'has no maxTurns',
      'has no instructions',
    ]);
    assert.deepEqual(problems({'.claude/agents/engineer.md': null, '.claude/agents/reviewer.md': null}).slice(0, 1), [`${path.join('.claude', 'agents')} holds no agent type`]);
  });

  it('finds a project skill a host cannot load', () => {
    const folder = path.join('.agents', 'skills', 'acme-development');
    assert.deepEqual(problems({'.agents/skills/acme-development/SKILL.md': skill('acme-qa').replace('description: Use it for one thing.', `description: ${'x'.repeat(1025)}`), '.agents/skills/acme-development/agents/openai.yaml': null}), [
      `${folder} is named acme-qa in its frontmatter`,
      `${folder} has a description longer than 1024 characters`,
      `${folder} has no agents/openai.yaml`,
    ]);
    assert.deepEqual(problems({'.agents/skills/acme-development/agents/openai.yaml': "interface:\n  display_name: 'Acme'\n"}), [
      `${folder} has no short_description in agents/openai.yaml`,
      `${folder} has no default_prompt in agents/openai.yaml`,
    ]);
    assert.deepEqual(problems({'.agents/skills/acme-qa/notes.md': 'No skill here.\n'}), [`${path.join('.agents', 'skills', 'acme-qa')} has no SKILL.md`]);
  });

  it('finds a command the manifest does not have', () => {
    const scripts = new Set(['test', 'verify']);
    assert.deepEqual(scriptProblems('Run `yarn verify`, `yarn -s lint` and `yarn doctor --json`, then yarn test.', 'yarn', scripts), [
      'names `yarn lint`, which is not a script',
      'names `yarn doctor`, which is not a script',
    ]);
    assert.deepEqual(scriptProblems('`yarn install`, `yarn --cwd tools/x build`, `yarn add left@1.0.0`, yarn.lock and my-yarn cache', 'yarn', scripts), []);
    assert.deepEqual(scriptProblems('`npm run build` and `npm ci` and `npm test`', 'npm', scripts), ['names `npm run build`, which is not a script']);
    assert.deepEqual(scriptProblems('`npm start`, `npm run-script deploy`, `npm run -s verify` and `npm testing`', 'npm', scripts), ['names `npm start`, which is not a script', 'names `npm run-script deploy`, which is not a script']);
    assert.deepEqual(scriptProblems('`yarn run lint`, `yarn run -s verify` and `yarn run test`', 'yarn', scripts), ['names `yarn run lint`, which is not a script']);
    assert.deepEqual(scriptProblems('The yarn cache, a yarn install and yarn lint in a sentence are prose.\n\n    yarn lint\n', 'yarn', scripts), []);
    assert.deepEqual(problems({'docs/agent-workflows.md': '# Workflows\n\n## Using the workflows\n\n```sh\nyarn check:docs\n```\n'}), [
      `${path.join('docs', 'agent-workflows.md')} names \`yarn check:docs\`, which is not a script`,
    ]);
    assert.deepEqual(problems({'package.json': 'not json'}), ['package.json cannot be read for its scripts']);
    assert.throws(() => guidanceSettings({guidance: {scripts: 'pnpm'}}), /guidance\.scripts must be "yarn" or "npm"/);
  });

  it('prints what it found', () => {
    const printed: string[] = [];
    assert.equal(main({root: repository({'CLAUDE.md': '# Entry point\n'}), print: (line) => printed.push(line)}), 1);
    assert.deepEqual(printed, [
      'CLAUDE.md has no "Delegating to subagents" section',
      'CLAUDE.md has no "Delegating to subagents" section, and the kit\'s lock lists it. Apply the kit again, with --prune if the profile no longer asks for it.',
    ]);
  });
});

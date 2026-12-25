import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach, describe, it} from 'node:test';
import type {Fields} from '../../scripts/agents/settings.mts';
import {main} from '../../scripts/agents/sprint.mts';
import type {SprintIo} from '../../scripts/agents/sprint.mts';
import {Backlog} from '../../scripts/agents/sprint/backlog.mts';
import {DailyScrum} from '../../scripts/agents/sprint/daily-scrum.mts';
import {MarkdownRecord} from '../../scripts/agents/sprint/markdown-record.mts';
import {Planning} from '../../scripts/agents/sprint/planning.mts';
import {RecordCheck} from '../../scripts/agents/sprint/record-check.mts';
import {Retrospective} from '../../scripts/agents/sprint/retrospective.mts';
import {SprintClock} from '../../scripts/agents/sprint/sprint-clock.mts';
import type {SprintWindow} from '../../scripts/agents/sprint/sprint-clock.mts';
import {SprintEvidence} from '../../scripts/agents/sprint/sprint-evidence.mts';
import {SprintRecord} from '../../scripts/agents/sprint/sprint-record.mts';
import type {BudgetLine, PlanItem, RunSize, SprintDraft} from '../../scripts/agents/sprint/sprint-record.mts';
import {SprintReview} from '../../scripts/agents/sprint/sprint-review.mts';
import {checkouts, inProject, mainCheckout, projectFolder, sprintSettings} from '../../scripts/agents/sprint/sprint-settings.mts';
import type {SprintSettings} from '../../scripts/agents/sprint/sprint-settings.mts';
import {SprintUsage} from '../../scripts/agents/sprint/sprint-usage.mts';
import {TokenCount} from '../../scripts/agents/sprint/token-count.mts';
import {Transcripts} from '../../scripts/agents/sprint/transcripts.mts';
import type {Run} from '../../scripts/agents/sprint/transcripts.mts';

const RELEASES = '^\\| \\[(?<version>\\d+\\.\\d+\\.\\d+)\\]\\([^)]*\\)\\s*\\| (?<build>\\d+)\\s*\\| (?<day>\\d{4}-\\d{2}-\\d{2})\\s*\\|';
const PLAYER: Fields = {
  sprint: {
    week: {projects: 'all'},
    evidence: {
      external: {prefix: 'backend-', note: 'the backend acts'},
      releases: {file: 'CHANGELOG.md', pattern: RELEASES},
      runRecords: 'docs/testing/runs',
    },
  },
};

function configured(profile: Fields = PLAYER, git?: (args: string[]) => string): SprintSettings {
  return sprintSettings(profile, {root: '/nowhere', git});
}

function sharing(share: number, projects: unknown = ['project'], tables = 'aligned'): Fields {
  return {sprint: {week: {share, projects}, tables}};
}

function includesAll(actual: readonly string[], expected: readonly string[]): void {
  for (const line of expected) {
    assert.ok(actual.includes(line), `missing: ${line}\nin:\n${actual.join('\n')}`);
  }
}

function tablesAligned(text: string): boolean {
  const blocks: string[][] = [];
  let block: string[] = [];
  for (const line of [...text.split('\n'), '']) {
    if (line.startsWith('|')) {
      block.push(line);
    } else if (block.length > 0) {
      blocks.push(block);
      block = [];
    }
  }
  return blocks.every((lines) => lines.every((line) => line.length === lines[0].length));
}

describe('sprint scripts', () => {
  const settings = configured();
  const clock = settings.clock;
  const directories: string[] = [];
  const week = clock.window('2026-12-24 11:30 IST to 2026-12-31 11:30 IST') as SprintWindow;
  const noon = new Date('2026-12-25T12:00:00.000Z');

  const scratch = (): string => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sprint-test-'));
    directories.push(dir);
    return dir;
  };

  const budget = (onePercent: number, share = 100): Map<string, BudgetLine> =>
    new Map(
      (
        [
          ['Plan', 40],
          ['Reserve', 25],
          ['Main session', 20],
          ['Untouched', 15],
        ] as const
      ).map(([line, part]) => [line, {share: part, tokens: (part * share * onePercent) / 100}]),
    );

  const sizes = (): Map<string, RunSize> =>
    new Map([
      ['engineer', {standard: 15e6, cap: 30e6, basis: 'seed'}],
      ['device-tester', {standard: 2e6, cap: 12e6, basis: 'seed'}],
      ['reviewer', {standard: 0.5e6, cap: 2e6, basis: 'seed'}],
    ]);

  const item = (id: string, text: string, runs: string, state = 'todo', evidence = ''): PlanItem => ({id, item: text, runs: SprintRecord.runs(runs), state, evidence});

  const draft = (overrides: Partial<SprintDraft> = {}, using: SprintSettings = settings): string =>
    SprintRecord.draft(
      {
        number: 1,
        goal: 'Screens keep playing through a restart',
        window: week,
        share: using.share,
        onePercent: 10e6,
        budget: budget(overrides.onePercent ?? 10e6, using.share),
        runSizes: sizes(),
        items: [item('PB001', 'First item', 'engineer 1, device-tester 1', 'doing'), item('PB002', 'Second item', 'engineer 1'), item('PB003', 'Third item', 'device-tester 1', 'done', 'abc1234')],
        ...overrides,
      },
      using,
    );

  const closed = (text: string = draft()): string =>
    text.replace('State: planned', 'State: closed').replace('not read yet', '10%').replace('## Review\n', '## Review\n\n- PB003 finished.\n').replace('## Retro\n', '## Retro\n\n- Keep runs short.\n');

  const sprint = (text: string = draft(), using: SprintSettings = settings): SprintRecord => new SprintRecord('/records/2026-12-24-sprint-01.md', text, using);

  const backlogText = [
    '# Product backlog',
    '',
    '## Ready',
    '',
    ...MarkdownRecord.tableLines(Backlog.READY, [
      ['PB004', 'Fourth item', '`pace-the-schedule-watch`', 'engineer 1'],
      ['PB005', 'Fifth item', 'ACME-27', 'engineer 50'],
      ['PB006', 'Sixth item', 'A commit', 'device-tester 1'],
    ]),
    '',
    '## Not ready',
    '',
    ...MarkdownRecord.tableLines(Backlog.NOT_READY, [['PB010', 'Tenth item', 'A report', 'Its acceptance']]),
    '',
  ].join('\n');

  const backlogOf = (text: string = backlogText, using: SprintSettings = settings): Backlog => new Backlog('/records/backlog.md', text, using);

  const call = (id: string, time: string, read: number, extra: {model?: string; row?: Fields} = {}): string =>
    JSON.stringify({
      type: 'assistant',
      timestamp: time,
      ...(extra.row ?? {}),
      message: {
        id,
        model: extra.model ?? 'claude-opus-5-5',
        usage: {input_tokens: 10, cache_creation_input_tokens: 0, cache_read_input_tokens: read - 10, output_tokens: 100},
      },
    });

  const brief = (text: string): string => JSON.stringify({type: 'user', message: {role: 'user', content: text}});

  const transcripts = (): string => {
    const dir = scratch();
    const session = path.join(dir, 'project', 'session');
    const agents = path.join(session, 'subagents');
    const resumed = path.join(dir, 'project', 'resumed', 'subagents');
    const elsewhere = path.join(dir, 'other', 'session');
    const touched = new Date('2026-12-26T00:00:00.000Z');
    const stale = new Date('2026-12-01T00:00:00.000Z');
    const save = (file: string, rows: readonly string[], changed: Date = touched): void => {
      fs.writeFileSync(file, rows.join('\n'));
      fs.utimesSync(file, changed, changed);
    };
    const agent = (name: string, meta: Fields | null, rows: readonly string[]): void => {
      save(path.join(agents, `agent-${name}.jsonl`), rows);
      if (meta) {
        save(path.join(agents, `agent-${name}.meta.json`), [JSON.stringify(meta)]);
      }
    };
    fs.mkdirSync(agents, {recursive: true});
    fs.mkdirSync(resumed, {recursive: true});
    fs.mkdirSync(path.join(elsewhere, 'subagents'), {recursive: true});
    save(`${session}.jsonl`, [
      brief('Run the week'),
      call('m0', '2026-12-20T09:00:00.000Z', 70e6),
      call('m1', '2026-12-25T09:00:00.000Z', 50e6, {row: {cwd: '/work/project'}}),
      'not json',
      call('m2', '2026-12-25T09:30:00.000Z', 50e6),
      call('m3', '2026-12-31T06:00:00.000Z', 40e6),
      call('m4', '2027-01-02T09:00:00.000Z', 40e6),
    ]);
    save(path.join(dir, 'project', 'old.jsonl'), [call('m9', '2026-12-25T09:00:00.000Z', 90e6)], stale);
    agent('a1', {agentType: 'engineer', description: 'PB001 Fix the restart'}, [
      brief('Fix it'),
      call('a1-1', '2026-12-25T10:00:00.000Z', 20e6),
      call('a1-1', '2026-12-25T10:00:00.000Z', 20e6),
      call('a1-2', '2026-12-25T10:30:00.000Z', 20e6),
    ]);
    agent('a2', {agentType: 'device-tester', description: 'Check the fix'}, [
      brief('Item: PB001\nCheck the restart on the emulator'),
      call('a2-1', '2026-12-25T10:05:00.000Z', 1.5e6, {model: 'claude-sonnet-5-5'}),
      call('a2-2', '2026-12-25T10:25:00.000Z', 1.5e6, {model: 'claude-sonnet-5-5'}),
    ]);
    agent('a3', null, [
      brief('Urgent defect on a screen\nIt shows a black frame.'),
      call('a3-1', '2026-12-25T10:06:00.000Z', 2.5e6, {row: {attributionAgent: 'engineer'}}),
      call('a3-2', '2026-12-25T10:26:00.000Z', 2.5e6, {row: {attributionAgent: 'engineer'}}),
    ]);
    agent('a4', {agentType: 'reviewer', description: 'Review PB999'}, [
      brief('Review the diff'),
      call('a4-1', '2026-12-25T10:07:00.000Z', 0.5e6, {model: 'claude-fable-5-2'}),
      call('a4-2', '2026-12-25T10:27:00.000Z', 0.5e6, {model: 'claude-fable-5-2'}),
    ]);
    for (const name of ['agent-a1.jsonl', 'agent-a1.meta.json']) {
      fs.symlinkSync(path.join(agents, name), path.join(resumed, name));
    }
    return dir;
  };

  const elsewhere = (dir: string): string => {
    const session = path.join(dir, 'other', 'session');
    const touched = new Date('2026-12-26T00:00:00.000Z');
    const save = (file: string, rows: readonly string[]): void => {
      fs.writeFileSync(file, rows.join('\n'));
      fs.utimesSync(file, touched, touched);
    };
    save(`${session}.jsonl`, [brief('Work on another repository'), call('o1', '2026-12-25T11:00:00.000Z', 200e6)]);
    save(path.join(session, 'subagents', 'agent-b1.jsonl'), [brief('Item: PB001\nA run that names an item of somebody else'), call('b1-1', '2026-12-25T11:05:00.000Z', 51e6)]);
    save(path.join(session, 'subagents', 'agent-b1.meta.json'), [JSON.stringify({agentType: 'engineer', description: 'Another repository'})]);
    return dir;
  };

  const used = (text: string = draft(), using: SprintSettings = settings): SprintUsage => new SprintUsage(Transcripts.runs(transcripts(), week, clock), sprint(text, using));

  const run = (overrides: Partial<Run> = {}): Run => ({
    kind: 'agent',
    type: 'engineer',
    project: 'project',
    cwd: '',
    description: '',
    prompt: '',
    models: new Set(['claude-opus-5-5']),
    calls: 1,
    read: 1e6,
    output: 100,
    peak: 1e5,
    first: new Date('2026-12-25T10:00:00.000Z'),
    last: new Date('2026-12-25T10:10:00.000Z'),
    days: new Map([['2026-12-25', overrides.read ?? 1e6]]),
    ...overrides,
  });

  const root = (files: Record<string, string> = {}, profile: Fields = PLAYER): string => {
    const dir = scratch();
    const all: Record<string, string> = {
      '.agents/kit.json': JSON.stringify(profile),
      '.claude/agents/engineer.md': 'engineer',
      '.claude/agents/device-tester.md': 'device-tester',
      '.claude/agents/reviewer.md': 'reviewer',
      'docs/sprints/backlog.md': backlogText,
      'docs/sprints/_template.md': draft({number: 0, goal: 'the goal'}),
      ...files,
    };
    for (const [name, text] of Object.entries(all)) {
      fs.mkdirSync(path.dirname(path.join(dir, name)), {recursive: true});
      fs.writeFileSync(path.join(dir, name), text);
    }
    return dir;
  };

  const problems = (dir: string): string[] => RecordCheck.problems(dir, settings);

  const record = 'docs/sprints/2026-12-24-sprint-01.md';

  afterEach(() => {
    for (const dir of directories.splice(0)) {
      fs.rmSync(dir, {recursive: true, force: true});
    }
  });

  describe('the settings', () => {
    it('keep the measured defaults when the profile says nothing', () => {
      const plain = configured({});
      assert.equal(plain.records, path.join('docs', 'sprints'));
      assert.equal(plain.agents, path.join('.claude', 'agents'));
      assert.equal(plain.prefix, 'PB');
      assert.equal(plain.share, 100);
      assert.deepEqual(plain.projects, {roots: ['/nowhere'], folders: []});
      assert.equal(configured({sprint: {week: {projects: 'all'}}}).projects, null);
      assert.equal(plain.tables, 'aligned');
      assert.equal(plain.changes, path.join('openspec', 'changes'));
      assert.equal(plain.releases, null);
      assert.equal(plain.runRecords, null);
      assert.equal(plain.external, null);
      assert.deepEqual(plain.limits, {bytes: 12000, ready: 15, notReady: 25, items: 10, doing: 3, needs: 6, daily: 24, review: 20, retro: 12, goal: 160, days: 14});
      assert.deepEqual(plain.pace, {ahead: 0.15, reserveLow: 0.75, dayShare: 15, agents: 3, wide: 200000, brief: 5, measured: 3});
      assert.equal(plain.paysFor.Untouched, 'Nothing: the week ends with it');
    });

    it('read what a profile sets', () => {
      const set = configured({
        paths: {sprints: 'records/sprints', agents: 'team/agents'},
        sprint: {
          prefix: 'YB',
          zone: {label: 'UTC', offsetMinutes: 0},
          reset: '2026-12-14 09:00 UTC',
          week: {share: 30, projects: ['-work-app']},
          tables: 'compact',
          paysFor: {'Main session': 'Main sessions only'},
          evidence: {changes: null},
          limits: {items: 6},
          pace: {agents: 2},
        },
      });
      assert.equal(set.records, 'records/sprints');
      assert.equal(set.agents, 'team/agents');
      assert.ok(set.id.test('YB012'));
      assert.ok(!set.id.test('PB012'));
      assert.deepEqual('YB001 then YB002'.match(set.mention), ['YB001', 'YB002']);
      assert.equal(set.clock.resetDay(), 'Monday');
      assert.equal(set.clock.resetTime(), '09:00 UTC');
      assert.equal(set.share, 30);
      assert.deepEqual(set.projects, {roots: [], folders: ['-work-app']});
      assert.equal(set.tables, 'compact');
      assert.equal(set.paysFor['Main session'], 'Main sessions only');
      assert.equal(set.paysFor.Plan, 'Agent runs that name an item of the plan');
      assert.equal(set.changes, null);
      assert.equal(set.limits.items, 6);
      assert.equal(set.limits.doing, 3);
      assert.equal(set.pace.agents, 2);
    });

    it('name this repository by its checkouts, and a session by where it started', () => {
      assert.equal(projectFolder('/Users/someone/GitHub/my.app'), '-Users-someone-GitHub-my-app');
      const asked: string[][] = [];
      const git = (args: string[]): string => {
        asked.push(args);
        return args[0] === 'worktree'
          ? 'worktree /Users/someone/GitHub/app\nHEAD 1f\nbranch refs/heads/main\n\nworktree /Users/someone/GitHub/wt-fix\nHEAD 2e\nbranch refs/heads/fix\n'
          : '/Users/someone/GitHub/app/.git\n';
      };
      const scoped = configured({sprint: {week: {projects: 'repo'}}}, git);
      assert.deepEqual(scoped.projects, {roots: ['/Users/someone/GitHub/app', '/nowhere', '/Users/someone/GitHub/wt-fix'], folders: []});
      assert.deepEqual(asked, [
        ['worktree', 'list', '--porcelain'],
        ['rev-parse', '--path-format=absolute', '--git-common-dir'],
      ]);
      assert.equal(
        mainCheckout('/somewhere/else', () => {
          throw new Error('not a repository');
        }),
        '/somewhere/else',
      );
      assert.equal(
        mainCheckout('/somewhere/else', () => '/bare/repository.git\n'),
        '/somewhere/else',
      );
      assert.deepEqual(
        checkouts('/somewhere/else', () => {
          throw new Error('not a repository');
        }),
        ['/somewhere/else'],
      );
      const at = (cwd: string, project = 'a-folder') => ({cwd, project});
      assert.ok(inProject(at('/Users/someone/GitHub/app'), scoped.projects));
      assert.ok(inProject(at('/Users/someone/GitHub/app/.claude/worktrees/login'), scoped.projects));
      assert.ok(inProject(at('/Users/someone/GitHub/wt-fix/src'), scoped.projects));
      assert.ok(!inProject(at('/Users/someone/GitHub/app-site'), scoped.projects));
      assert.ok(!inProject(at('/Users/someone/GitHub/application'), scoped.projects));
      assert.ok(inProject(at('', '-Users-someone-GitHub-app'), scoped.projects));
      assert.ok(!inProject(at('', '-Users-someone-GitHub-app-site'), scoped.projects));
      const named = configured({sprint: {week: {projects: ['repo', '-work-other', '-work-team-*']}}}, git).projects;
      assert.ok(inProject(at('/Users/someone/GitHub/app'), named));
      assert.ok(inProject(at('/elsewhere', '-work-other'), named));
      assert.ok(!inProject(at('/elsewhere', '-work-other-2'), named));
      assert.ok(inProject(at('/elsewhere', '-work-team-api'), named));
      assert.ok(inProject(at('/anywhere'), null));
    });

    for (const [name, profile, message] of [
      ['a prefix that is not capitals', {sprint: {prefix: 'pb'}}, /sprint\.prefix must be one to four capital letters/],
      ['a share above the whole week', {sprint: {week: {share: 120}}}, /at most 100/],
      ['a share of nothing', {sprint: {week: {share: 0}}}, /sprint\.week\.share must be a number above zero/],
      ['a table style it does not know', {sprint: {tables: 'wide'}}, /"aligned" or "compact"/],
      ['a limit it does not have', {sprint: {limits: {sprints: 2}}}, /sprint\.limits has no setting named sprints/],
      ['a budget line it does not have', {sprint: {paysFor: {Spare: 'x'}}}, /Spare, which is not a budget line/],
      ['a reset it cannot read', {sprint: {reset: 'Thursday'}}, /The weekly reset "Thursday" is not a time/],
      ['a zone label that is not capitals', {sprint: {zone: {label: 'ist', offsetMinutes: 330}}}, /not two to five capital letters/],
      ['a zone label without its offset', {sprint: {zone: {label: 'UTC'}}}, /sprint\.zone needs both "label" and "offsetMinutes"/],
      ['a setting it does not have', {sprint: {week: {project: 'repo'}}}, /sprint\.week has no field named project/],
      ['a folder outside the repository', {sprint: {evidence: {runRecords: '../runs'}}}, /sprint\.evidence\.runRecords must be a path inside the repository/],
      ['an empty list of projects', {sprint: {week: {projects: []}}}, /"all", "repo" or a list/],
      ['a release pattern without its groups', {sprint: {evidence: {releases: {pattern: '(\\d+)'}}}}, /named groups "version" and "day"/],
      ['a release pattern that is not one', {sprint: {evidence: {releases: {pattern: '(?<version>'}}}}, /is not a regular expression/],
      ['a section that is not an object', {sprint: []}, /sprint must be an object/],
    ] as const) {
      it(`refuse ${name}`, () => {
        assert.throws(() => configured(profile), message);
      });
    }
  });

  describe('the sprint clock', () => {
    it('starts each week at the Thursday 11:30 IST reset', () => {
      assert.equal(new Date(clock.reset).getUTCDay(), 4);
      assert.equal(clock.resetDay(), 'Thursday');
      assert.equal(clock.resetTime(), '11:30 IST');
      assert.equal(clock.weekOf(new Date('2026-12-24T05:59:59.000Z')).start.toISOString(), '2026-12-17T06:00:00.000Z');
      assert.deepEqual(clock.weekOf(new Date('2026-12-24T06:00:00.000Z')), {start: new Date('2026-12-24T06:00:00.000Z'), end: new Date('2026-12-31T06:00:00.000Z')});
    });

    it('reads and writes IST', () => {
      const start = clock.parse('2026-12-24 11:30 IST');
      assert.ok(start);
      assert.equal(start.toISOString(), '2026-12-24T06:00:00.000Z');
      assert.equal(clock.stamp(start), '2026-12-24 11:30 IST');
      assert.equal(clock.day(new Date('2026-12-24T19:00:00.000Z')), '2026-12-25');
      assert.equal(week.end.toISOString(), '2026-12-31T06:00:00.000Z');
    });

    it('refuses a window it cannot read or one that ends before it starts', () => {
      assert.equal(clock.parse('24 December'), null);
      assert.equal(clock.parse('2026-12-24 11:30 UTC'), null);
      assert.equal(clock.window('2026-12-24 11:30 IST'), null);
      assert.equal(clock.window('2026-12-31 11:30 IST to 2026-12-24 11:30 IST'), null);
    });

    it('keeps another zone on its own side of midnight', () => {
      const pacific = new SprintClock('PST', -480, '2026-12-14 09:00 PST');
      assert.equal(new Date(pacific.reset).toISOString(), '2026-12-14T17:00:00.000Z');
      assert.equal(pacific.resetDay(), 'Monday');
      assert.equal(pacific.day(new Date('2026-12-15T03:00:00.000Z')), '2026-12-14');
      assert.equal(pacific.stamp(new Date('2026-12-15T03:00:00.000Z')), '2026-12-14 19:00 PST');
      assert.deepEqual(pacific.weekOf(new Date('2026-12-20T00:00:00.000Z')), {start: new Date('2026-12-14T17:00:00.000Z'), end: new Date('2026-12-21T17:00:00.000Z')});
      assert.deepEqual(pacific.weekOf(new Date('2026-12-01T00:00:00.000Z')).start, new Date('2026-11-30T17:00:00.000Z'));
    });
  });

  describe('token counts', () => {
    it('reads the units a record uses', () => {
      assert.equal(TokenCount.parse('2400M'), 2.4e9);
      assert.equal(TokenCount.parse('1.5B'), 1.5e9);
      assert.equal(TokenCount.parse('600k'), 6e5);
      assert.ok(Number.isNaN(TokenCount.parse('12')));
      assert.ok(Number.isNaN(TokenCount.parse('')));
    });

    it('writes a count the way it reads it back', () => {
      assert.equal(TokenCount.format(2.4e9), '2400M');
      assert.equal(TokenCount.format(1.5e6), '1.5M');
      assert.equal(TokenCount.format(3e5), '300k');
      assert.equal(TokenCount.format(8e4), '80k');
      assert.equal(TokenCount.format(1.4e5), '140k');
      assert.equal(TokenCount.format(999600), '1.0M');
      assert.equal(TokenCount.format(4e4), '40k');
      assert.equal(TokenCount.format(0), '0M');
      assert.equal(TokenCount.rounded(14.7e6), 15e6);
      for (const text of ['2400M', '15M', '1.5M', '500k', '80k']) {
        assert.equal(TokenCount.format(TokenCount.parse(text)), text);
      }
    });
  });

  describe('a Markdown record', () => {
    const text = ['# Title here', '', '- State: active', '', '## First', '', '| A | B |', '| --- | --- |', '| one \\| two | three |', '', '## Last', '', '- kept', ''].join('\n');

    it('reads its title, fields, tables and bullets', () => {
      const parsed = new MarkdownRecord(text);
      assert.equal(parsed.title, 'Title here');
      assert.equal(parsed.field('State'), 'active');
      assert.equal(parsed.field('Window'), '');
      assert.deepEqual(parsed.table('First'), [{A: 'one \\| two', B: 'three'}]);
      assert.deepEqual(parsed.table('Last'), []);
      assert.deepEqual(parsed.bullets('Last'), ['kept']);
      assert.deepEqual(parsed.lines('Missing'), []);
    });

    it('rewrites one section and leaves the rest alone', () => {
      const parsed = new MarkdownRecord(text);
      assert.equal(parsed.withSection('First', ['- new']), text.replace(/\| A[\s\S]*three \|/, '- new'));
      assert.equal(parsed.withSection('Last', ['- a', '- b']), text.replace('- kept', '- a\n- b'));
      assert.equal(parsed.withSection('Last', []), text.replace('\n- kept\n', ''));
      assert.throws(() => parsed.withSection('Missing', []), /no "Missing" section/);
    });

    it('lays a table out in aligned columns, or compactly when asked', () => {
      const rows = [
        ['PB001', 'A long item'],
        ['PB002', ''],
      ];
      const lines = MarkdownRecord.tableLines(['ID', 'Item'], rows);
      assert.deepEqual(lines, ['| ID    | Item        |', '| ----- | ----------- |', '| PB001 | A long item |', '| PB002 |             |']);
      assert.ok(tablesAligned(`${lines.join('\n')}\n`));
      assert.deepEqual(MarkdownRecord.tableLines(['ID', 'Item'], []), ['| ID  | Item |', '| --- | ---- |']);
      assert.deepEqual(MarkdownRecord.tableLines(['ID', 'Item'], rows, 'compact'), ['| ID | Item |', '| --- | --- |', '| PB001 | A long item |', '| PB002 |  |']);
      assert.deepEqual(new MarkdownRecord(['## T', '', ...MarkdownRecord.tableLines(['ID', 'Item'], rows, 'compact'), ''].join('\n')).table('T'), [
        {ID: 'PB001', Item: 'A long item'},
        {ID: 'PB002', Item: ''},
      ]);
    });
  });

  describe('a sprint record', () => {
    it('reads what a draft wrote', () => {
      const read = sprint();
      assert.equal(read.number, 1);
      assert.equal(read.goal, 'Screens keep playing through a restart');
      assert.equal(read.state, 'planned');
      assert.deepEqual(read.window, week);
      assert.equal(read.share, 100);
      assert.equal(read.onePercent, 10e6);
      assert.equal(read.limitAtClose, null);
      assert.deepEqual(read.budget, budget(10e6));
      assert.deepEqual(read.runSizes, sizes());
      assert.deepEqual(
        read.items.map((entry) => [entry.id, entry.state]),
        [
          ['PB001', 'doing'],
          ['PB002', 'todo'],
          ['PB003', 'done'],
        ],
      );
      assert.deepEqual(read.items[0].runs, [
        {type: 'engineer', count: 1},
        {type: 'device-tester', count: 1},
      ]);
      assert.equal(read.planned(read.items[0]), 17e6);
      assert.deepEqual(read.needs, []);
      assert.equal(sprint(closed()).limitAtClose, 10);
      assert.ok(tablesAligned(draft()));
      assert.ok(!draft().includes('Share of the week'));
    });

    it('says which share of the week it plans with when that is not all of it', () => {
      const partial = configured(sharing(30));
      const text = draft({}, partial);
      const read = sprint(text, partial);
      assert.ok(text.includes('- Window: 2026-12-24 11:30 IST to 2026-12-31 11:30 IST\n- Share of the week: 30%\n- One percent of the week: 10M read tokens\n'));
      assert.equal(read.share, 30);
      assert.deepEqual(read.budget, budget(10e6, 30));
      assert.equal(read.budget.get('Plan')?.tokens, 120e6);
      assert.equal(read.lineTokens(40), 120e6);
      assert.deepEqual(RecordCheck.sprint(read, []), []);
      assert.deepEqual(RecordCheck.sprint(sprint(text.replace('Share of the week: 30%', 'Share of the week: 60%'), partial), []), ['has a budget line that is not its share of the week']);
      assert.deepEqual(RecordCheck.sprint(sprint(text.replace('Share of the week: 30%', 'Share of the week: some'), partial), []), [
        'does not say which share of the week it plans with',
        'has a budget line that is not its share of the week',
      ]);
    });

    it('writes compact tables that read back the same', () => {
      const compact = configured(sharing(100, 'all', 'compact'));
      const text = draft({}, compact);
      const read = sprint(text, compact);
      assert.ok(text.includes('| Line | Share | Read tokens | Pays for |\n| --- | --- | --- | --- |\n| Plan | 40% | 400M | Agent runs that name an item of the plan |\n'));
      assert.ok(text.includes('| PB002 | Second item | engineer 1 | todo |  |\n'));
      assert.deepEqual(read.budget, budget(10e6));
      assert.deepEqual(read.items[2], item('PB003', 'Third item', 'device-tester 1', 'done', 'abc1234'));
      assert.equal(
        SprintRecord.draft({number: read.number, goal: read.goal, window: week, share: read.share, onePercent: read.onePercent, budget: read.budget, runSizes: read.runSizes, items: read.items}, compact),
        text,
      );
    });

    it('marks a run it cannot read instead of dropping it', () => {
      assert.deepEqual(SprintRecord.runs('engineer 2, some agents'), [
        {type: 'engineer', count: 2},
        {type: 'some agents', count: NaN},
      ]);
      assert.deepEqual(SprintRecord.runs(''), []);
      assert.equal(SprintRecord.sized(SprintRecord.runs('engineer 2, reviewer 1')), 'engineer 2, reviewer 1');
    });

    it('writes one daily line a day and keeps its note', () => {
      const first = sprint().withDaily('12-25', 'day 2/7; first.');
      const noted = first.replace('first.', 'first. Note: the VPN was down.');
      const second = sprint(noted).withDaily('12-25', 'day 2/7; second.');
      const third = sprint(second).withDaily('12-26', 'day 3/7; third.');
      assert.deepEqual(sprint(first).record.lines('Daily scrum'), ['- 12-25: day 2/7; first.']);
      assert.deepEqual(sprint(third).record.lines('Daily scrum'), ['- 12-25: day 2/7; second. Note: the VPN was down.', '- 12-26: day 3/7; third.']);
      assert.ok(tablesAligned(third));
    });

    it('lists the records of a folder in order', () => {
      const dir = root({'docs/sprints/2026-12-31-sprint-02.md': 'b', [record]: 'a', 'docs/sprints/notes.md': 'c'});
      assert.deepEqual(
        SprintRecord.files(path.join(dir, 'docs', 'sprints')).map((file) => path.basename(file)),
        ['2026-12-24-sprint-01.md', '2026-12-31-sprint-02.md'],
      );
      assert.deepEqual(SprintRecord.files(path.join(dir, 'nowhere')), []);
    });
  });

  describe('the backlog', () => {
    it('reads ready rows with their runs and the others with what they miss', () => {
      const backlog = backlogOf();
      assert.deepEqual(backlog.ids, ['PB004', 'PB005', 'PB006', 'PB010']);
      assert.deepEqual(backlog.ready[1].runs, [{type: 'engineer', count: 50}]);
      assert.deepEqual(backlog.notReady, [{id: 'PB010', item: 'Tenth item', source: 'A report', missing: 'Its acceptance'}]);
    });

    it('drops the rows a sprint took and stays formatted', () => {
      const backlog = backlogOf();
      const left = backlogOf(backlog.without(['PB004', 'PB006']));
      assert.deepEqual(left.ids, ['PB005', 'PB010']);
      assert.ok(tablesAligned(left.record.text));
      assert.equal(backlog.without([]), backlogText);
    });

    it('keeps the notes and the columns it does not read', () => {
      const noted = [
        '# Product backlog',
        '',
        '## Ready',
        '',
        'Ordered by the Product Owner on Monday.',
        '',
        ...MarkdownRecord.tableLines(
          [...Backlog.READY, 'Owner'],
          [
            ['PB004', 'Fourth item', 'A commit', 'engineer 1', 'Sam'],
            ['PB005', 'Fifth item', 'ACME-27', 'engineer 2 or 3', 'Kim'],
          ],
        ),
        '',
        'Anything below PB005 waits for the audit.',
        '',
        '## Not ready',
        '',
        ...MarkdownRecord.tableLines(Backlog.NOT_READY, [['PB010', 'Tenth item', 'A report', 'Its acceptance']]),
        '',
      ].join('\n');
      const backlog = backlogOf(noted);
      assert.equal(backlog.without([]), noted);
      const taken = backlog.without(['PB004'], [{id: 'PB001', item: 'First item', source: 'Sprint 01, not finished', runs: SprintRecord.runs('engineer 1')}]);
      assert.match(taken, /\nOrdered by the Product Owner on Monday\.\n/);
      assert.match(taken, /\nAnything below PB005 waits for the audit\.\n/);
      assert.match(taken, /^\| PB001 \| First item +\| Sprint 01, not finished \| engineer 1 +\| +\|$/m);
      assert.match(taken, /^\| PB005 \| Fifth item +\| ACME-27 +\| engineer 2 or 3 \| Kim +\|$/m);
      assert.doesNotMatch(taken, /PB004/);
    });
  });

  describe('the transcripts', () => {
    it('counts every model call of the window once', () => {
      const runs = Transcripts.runs(transcripts(), week, clock);
      assert.deepEqual(
        runs.map((entry) => [entry.kind, entry.type, entry.project, entry.calls, entry.read]),
        [
          ['agent', 'engineer', 'project', 2, 40e6],
          ['agent', 'device-tester', 'project', 2, 3e6],
          ['agent', 'engineer', 'project', 2, 5e6],
          ['agent', 'reviewer', 'project', 2, 1e6],
          ['main', 'main', 'project', 2, 100e6],
        ],
      );
      assert.equal(runs[0].description, 'PB001 Fix the restart');
      assert.equal(runs[1].prompt, 'Item: PB001\nCheck the restart on the emulator');
      assert.equal(runs[0].peak, 20e6);
      assert.equal(runs[0].output, 200);
      assert.deepEqual(runs[0].first, new Date('2026-12-25T10:00:00.000Z'));
      assert.deepEqual(runs[0].last, new Date('2026-12-25T10:30:00.000Z'));
      assert.deepEqual([...runs[3].models], ['claude-fable-5-2']);
      assert.deepEqual([...runs[4].days], [['2026-12-25', 100e6]]);
      assert.equal(runs[4].cwd, '/work/project');
      assert.equal(runs[0].cwd, '');
      assert.deepEqual(runs[4].last, new Date('2026-12-25T09:30:00.000Z'));
    });

    it('names the project folder each run came from', () => {
      const runs = Transcripts.runs(elsewhere(transcripts()), week, clock);
      assert.deepEqual(
        runs.filter((entry) => entry.project === 'other').map((entry) => [entry.kind, entry.type, entry.read]),
        [
          ['agent', 'engineer', 51e6],
          ['main', 'main', 200e6],
        ],
      );
      assert.equal(runs.length, 7);
    });

    it('reads nothing where there are no transcripts', () => {
      const dir = scratch();
      assert.deepEqual(Transcripts.runs(path.join(dir, 'nowhere'), week, clock), []);
      assert.equal(Transcripts.directory('/home/someone'), path.join('/home/someone', '.claude', 'projects'));
    });

    it('passes over a folder it may not read', () => {
      const dir = transcripts();
      const locked = path.join(dir, 'project', 'locked');
      fs.mkdirSync(locked);
      fs.chmodSync(locked, 0);
      try {
        assert.equal(Transcripts.runs(dir, week, clock).length, 5);
      } finally {
        fs.chmodSync(locked, 0o700);
      }
    });

    it('reads lines longer than one buffer', () => {
      const file = path.join(scratch(), 'long.jsonl');
      const long = 'x'.repeat(3 * 1024 * 1024);
      const seen: number[] = [];
      fs.writeFileSync(file, `first\n${long}\nlast`);
      Transcripts.eachLine(file, (line) => seen.push(line.length));
      assert.deepEqual(seen, [5, long.length, 4]);
    });
  });

  describe('the usage of a sprint', () => {
    it('pays each run from its budget line', () => {
      const usage = used();
      assert.deepEqual(
        [...usage.lanes],
        [
          ['Plan', 43e6],
          ['Reserve', 6e6],
          ['Main session', 100e6],
        ],
      );
      assert.equal(usage.total, 149e6);
      assert.equal(usage.everything, 149e6);
      assert.equal(usage.scoped, false);
      assert.equal(usage.calls, 10);
      assert.ok(Math.abs(usage.percent(usage.total) - 14.9) < 0.005);
      assert.deepEqual(usage.untagged.map(SprintUsage.label), ['engineer "Urgent defect on a screen"', 'reviewer "Review PB999"']);
      assert.deepEqual(usage.ofItem('PB001'), {read: 43e6, runs: 'engineer 1, device-tester 1'});
      assert.deepEqual(usage.ofItem('PB002'), {read: 0, runs: ''});
      assert.equal(SprintUsage.item(run({prompt: `${'A line.\n'.repeat(5)}See PB002 for the rest.`}), new Set(['PB002']), settings), '');
      assert.equal(SprintUsage.item(run({description: 'PB009 then PB002'}), new Set(['PB002']), settings), 'PB002');
    });

    it('finds the runs that broke a rule', () => {
      const usage = used();
      assert.deepEqual(usage.overCap.map(SprintUsage.label), ['engineer PB001']);
      assert.equal(usage.wide.length, 4);
      assert.equal(usage.wide[0].peak, 20e6);
      assert.equal(usage.peakAgents, 4);
      assert.deepEqual(usage.fable, {runs: 1, read: 1e6});
      assert.deepEqual([...usage.days], [['2026-12-25', 149e6]]);
      assert.deepEqual(
        [...usage.byType()],
        [
          ['engineer', {runs: 2, read: 45e6, median: 22.5e6, largest: 40e6}],
          ['device-tester', {runs: 1, read: 3e6, median: 3e6, largest: 3e6}],
          ['reviewer', {runs: 1, read: 1e6, median: 1e6, largest: 1e6}],
        ],
      );
    });

    it('counts agents that follow each other as one at a time', () => {
      const usage = new SprintUsage([run(), run({first: new Date('2026-12-25T10:11:00.000Z'), last: new Date('2026-12-25T10:20:00.000Z')})], sprint());
      assert.equal(usage.peakAgents, 1);
      assert.equal(SprintUsage.median([]), 0);
      assert.equal(SprintUsage.median([3, 1, 2]), 2);
    });

    it('counts only this repository when the profile names its folders, and keeps the total of every project', () => {
      const scoped = configured(sharing(30));
      const text = draft({}, scoped);
      const usage = new SprintUsage(Transcripts.runs(elsewhere(transcripts()), week, clock), sprint(text, scoped));
      assert.equal(usage.scoped, true);
      assert.deepEqual(
        [...usage.lanes],
        [
          ['Plan', 43e6],
          ['Reserve', 6e6],
          ['Main session', 100e6],
        ],
      );
      assert.equal(usage.total, 149e6);
      assert.equal(usage.everything, 400e6);
      assert.equal(usage.calls, 10);
      assert.deepEqual([...usage.days], [['2026-12-25', 149e6]]);
      assert.equal(usage.peakAgents, 4);
      assert.deepEqual(usage.ofItem('PB001'), {read: 43e6, runs: 'engineer 1, device-tester 1'});
    });
  });

  describe('the daily scrum', () => {
    it('prints the states, each budget line and what to do', () => {
      const daily = DailyScrum.report({sprint: sprint(), usage: used(), now: noon});
      assert.deepEqual(daily.lines, [
        'Sprint 01 on 2026-12-25: day 2 of 7, 18% of the window gone, state planned.',
        'Items: 1 todo, 1 doing, 1 done.',
        'Plan: 43M of 400M (11%).',
        'Reserve: 6.0M of 250M (2%).',
        'Main session: 100M of 200M (50%).',
        'Week: about 14.9% used, 149M read tokens at 10M for 1%; today 149M.',
        'Runs without an item: 2; largest: engineer "Urgent defect on a screen" 5.0M.',
        'Fable runs: 1, 1.0M.',
        'Act: Main session is ahead of the window: take fewer, larger turns and leave chores to scripts.',
        'Act: Over its cap: engineer PB001 read 40M against 30M: split what is left of it.',
        'Act: 4 agents ran at once in the last day: the limit is 3.',
      ]);
      assert.equal(daily.entry, 'day 2/7; 1 todo, 1 doing, 1 done; plan 43M/400M, reserve 6.0M/250M, main 100M/200M; week about 15%.');
      assert.equal(daily.day, '12-25');
    });

    it('says when the plan, the reserve, the day or the week ran ahead', () => {
      const text = draft().replace('- Nothing.', '- Which brands get the fix?').replace('| todo ', '| blocked ');
      const daily = DailyScrum.report({
        sprint: sprint(text),
        usage: new SprintUsage([run({description: 'PB001 Fix the restart', read: 300e6}), run({description: 'A defect', read: 600e6})], sprint(text)),
        now: noon,
      });
      includesAll(daily.lines, [
        'Items: 1 doing, 1 blocked, 1 done.',
        'Act: Plan is ahead of the window: move the last todo item back to the backlog.',
        'Act: Reserve is nearly spent: pause todo items so defects keep their budget, and tell the Product Owner.',
        'Act: Today used 90.0% of the week: start no planned run before tomorrow.',
        'Act: The untouched share is in use: stop planned runs and ask the Product Owner.',
        'Act: Unblock PB002.',
        'Act: The Product Owner owes 1: Which brands get the fix?',
      ]);
    });

    it('leaves a breach of an earlier day to the retro', () => {
      const daily = DailyScrum.report({sprint: sprint(), usage: used(), now: new Date('2026-12-27T12:00:00.000Z')});
      assert.deepEqual(
        daily.lines.filter((line) => line.startsWith('Act:')),
        ['Act: nothing.'],
      );
    });

    it('asks for nothing on a quiet day', () => {
      const daily = DailyScrum.report({sprint: sprint(), usage: new SprintUsage([], sprint()), now: new Date('2027-01-05T00:00:00.000Z')});
      assert.deepEqual(daily.lines, [
        'Sprint 01 on 2027-01-05: day 7 of 7, 100% of the window gone, state planned.',
        'Items: 1 todo, 1 doing, 1 done.',
        'Plan: 0M of 400M (0%).',
        'Reserve: 0M of 250M (0%).',
        'Main session: 0M of 200M (0%).',
        'Week: about 0.0% used, 0M read tokens at 10M for 1%; today 0M.',
        'Runs without an item: 0.',
        'Fable runs: 0, 0M.',
        'Act: nothing.',
      ]);
    });

    it('measures a repository that plans with a share of the week against that share', () => {
      const scoped = configured(sharing(30));
      const text = draft({}, scoped);
      const daily = DailyScrum.report({sprint: sprint(text, scoped), usage: new SprintUsage(Transcripts.runs(elsewhere(transcripts()), week, clock), sprint(text, scoped)), now: noon});
      assert.deepEqual(daily.lines, [
        'Sprint 01 on 2026-12-25: day 2 of 7, 18% of the window gone, state planned.',
        'Items: 1 todo, 1 doing, 1 done.',
        'Plan: 43M of 120M (36%).',
        'Reserve: 6.0M of 75M (8%).',
        'Main session: 100M of 60M (167%).',
        "Week: about 14.9% used of this repository's 30%, 149M read tokens at 10M for 1%; today 149M.",
        'Every project on this machine: about 40.0% of the week, 400M read tokens. This line is printed and never written to the record.',
        'Runs without an item: 2; largest: engineer "Urgent defect on a screen" 5.0M.',
        'Fable runs: 1, 1.0M.',
        'Act: Plan is ahead of the window: move the last todo item back to the backlog.',
        'Act: Main session is ahead of the window: take fewer, larger turns and leave chores to scripts.',
        'Act: Today used 14.9% of the week: start no planned run before tomorrow.',
        'Act: Over its cap: engineer PB001 read 40M against 30M: split what is left of it.',
        'Act: 4 agents ran at once in the last day: the limit is 3.',
      ]);
      assert.equal(daily.entry, 'day 2/7; 1 todo, 1 doing, 1 done; plan 43M/120M, reserve 6.0M/75M, main 100M/60M; week about 15% of 30%.');
    });

    it('stops planned runs when the repository or every project together reaches the untouched share', () => {
      const scoped = configured(sharing(30));
      const text = draft({}, scoped);
      const own = DailyScrum.report({
        sprint: sprint(text, scoped),
        usage: new SprintUsage([run({read: 260e6, days: new Map([['2026-12-24', 260e6]])})], sprint(text, scoped)),
        now: noon,
      });
      includesAll(own.lines, ['Act: The untouched share is in use: stop planned runs and ask the Product Owner.']);
      assert.ok(!own.lines.some((line) => line.startsWith('Act: Every project together')));
      const others = DailyScrum.report({
        sprint: sprint(text, scoped),
        usage: new SprintUsage([run({read: 10e6}), run({project: 'other', kind: 'main', type: 'main', read: 850e6})], sprint(text, scoped)),
        now: noon,
      });
      includesAll(others.lines, ['Every project on this machine: about 86.0% of the week, 860M read tokens. This line is printed and never written to the record.', 'Act: Every project together has used 86.0% of the week: stop planned runs and ask the Product Owner.']);
      assert.ok(!others.lines.includes('Act: The untouched share is in use: stop planned runs and ask the Product Owner.'));
    });
  });

  describe('the review', () => {
    it('lists what finished, what shipped and what nobody planned', () => {
      const lines = SprintReview.report({
        sprint: sprint(),
        usage: used(),
        commits: Array.from({length: 14}, (_, index) => `abc12${index} fix`),
        released: [{version: '5.3.2', build: '96', day: '2026-12-25'}],
        runRecords: ['2026-12-25-browser-5.3.2-smoke.md'],
      });
      assert.deepEqual(lines, [
        'Sprint 01 review, 2026-12-24 11:30 IST to 2026-12-31 11:30 IST.',
        'Goal: Screens keep playing through a restart',
        'Finished: 1 of 3 items.',
        '  PB003 done: Third item (abc1234)',
        'Not finished, so first in the next plan:',
        '  PB001 doing: First item',
        '  PB002 todo: Second item',
        'Released in the window: 5.3.2 (build 96, 2026-12-25).',
        'Commits in the window: 14.',
        ...Array.from({length: 12}, (_, index) => `  abc12${index} fix`),
        '  and 2 more',
        'Run records dated in the window: 1.',
        '  2026-12-25-browser-5.3.2-smoke.md',
        'Runs without an item: 2, 6.0M.',
        '  engineer "Urgent defect on a screen" 5.0M',
        '  reviewer "Review PB999" 1.0M',
      ]);
    });

    it('names a finished item that shows no evidence, and a dropped one', () => {
      const text = draft({items: [item('PB001', 'First item', 'engineer 1', 'shipped'), item('PB002', 'Second item', 'engineer 1', 'dropped')]});
      const lines = SprintReview.report({sprint: sprint(text), usage: new SprintUsage([], sprint(text)), commits: [], released: [], runRecords: []});
      includesAll(lines, ['Finished: 1 of 2 items.', 'Dropped:', '  PB002 dropped: Second item', 'Finished without evidence: PB001.', 'Released in the window: nothing.']);
    });

    it('leaves out the releases and the run records of a repository that keeps neither', () => {
      const lines = SprintReview.report({sprint: sprint(), usage: new SprintUsage([], sprint()), commits: ['abc1234 Fix the header (#12)'], released: null, runRecords: null});
      assert.deepEqual(lines.slice(7), ['Commits in the window: 1.', '  abc1234 Fix the header (#12)', 'Runs without an item: 0, 0M.']);
      assert.deepEqual(
        SprintReview.report({sprint: sprint(), usage: new SprintUsage([], sprint()), commits: [], released: [{version: '2.0.2', build: '', day: '2026-12-25'}], runRecords: null}).slice(7, 8),
        ['Released in the window: 2.0.2 (2026-12-25).'],
      );
    });
  });

  describe('the retro', () => {
    it('sets what was planned against what was used', () => {
      assert.deepEqual(Retrospective.report({sprint: sprint(), usage: used()}), [
        'Sprint 01 retro numbers.',
        'Budget: Plan 43M of 400M; Reserve 6.0M of 250M; Main session 100M of 200M; in all 149M in 10 calls, about 14.9% of the week.',
        'Calibration: read the weekly limit off the usage page into "Limit used at close" before the reset.',
        'Per item, planned against used:',
        '  PB001 doing: planned 17M, used 43M (engineer 1, device-tester 1)',
        '  PB002 todo: planned 15M, used 0M',
        '  PB003 done: planned 2.0M, used 0M',
        'By type, against the run sizes:',
        '  engineer: runs 2, median 23M, largest 40M; standard 15M, cap 30M',
        '  device-tester: runs 1, median 3.0M, largest 3.0M; standard 2.0M, cap 12M',
        '  reviewer: runs 1, median 1.0M, largest 1.0M; standard 500k, cap 2.0M',
        'Over their cap: engineer PB001 40M.',
        'Runs with a context past 200k: 4; widest engineer PB001 at 20M.',
        'Most agents at once: 4.',
        'Busiest day: 2026-12-25 with 149M, 14.9% of the week.',
        'Fable runs: 1, 1.0M.',
      ]);
    });

    it('measures one percent of the week from the limit read at close', () => {
      const lines = Retrospective.report({sprint: sprint(closed()), usage: used(closed())});
      assert.equal(lines[2], 'Calibration: the usage page read 10% at close, so 1% was 15M read tokens; the plan assumed 10M.');
    });

    it('measures one percent from every project, because the usage page counts them all', () => {
      const scoped = configured(sharing(30));
      const text = closed(draft({}, scoped)).replace('close: 10%', 'close: 50%');
      const lines = Retrospective.report({sprint: sprint(text, scoped), usage: new SprintUsage(Transcripts.runs(elsewhere(transcripts()), week, clock), sprint(text, scoped))});
      assert.deepEqual(lines.slice(1, 4), [
        "Budget: Plan 43M of 120M; Reserve 6.0M of 75M; Main session 100M of 60M; in all 149M in 10 calls, about 14.9% of the week, from this repository's 30%.",
        'Every project on this machine: 400M read tokens, about 40.0% of the week.',
        'Calibration: the usage page read 50% at close, so 1% was 8.0M read tokens; the plan assumed 10M.',
      ]);
    });
  });

  describe('planning', () => {
    it('takes unfinished items first, then ready rows down to the cut line', () => {
      const previous = sprint(closed());
      assert.ok(previous.window);
      const plan = Planning.report({
        now: new Date('2026-12-31T07:00:00.000Z'),
        start: null,
        backlog: backlogOf(),
        sprints: [previous],
        template: sprint(draft({number: 0})),
        runs: Transcripts.runs(transcripts(), previous.window, clock),
        types: ['engineer', 'device-tester', 'reviewer', 'maintainer'],
        settings,
      });
      const next = new SprintRecord(plan.name, plan.record, settings);
      assert.deepEqual(plan.lines, [
        'Sprint 02 would run 2026-12-31 11:30 IST to 2027-01-07 11:30 IST.',
        'One percent of the week: 15M read tokens, measured over sprint 01: 149M at 10%.',
        'Budget: Plan 600M, Reserve 375M, Main session 300M, Untouched 225M.',
        'Run sizes measured again: none; the rest carried.',
        "Plan, in the Product Owner's order:",
        '  PB001 carried: First item = 17M, running total 17M',
        '  PB002 carried: Second item = 15M, running total 32M',
        '  PB004 backlog: Fourth item = 15M, running total 47M',
        'Cut line: PB005 needs 750M and 47M of 600M is planned; items: 3.',
        'Items not ready: 1.',
        'Next free ID: PB011.',
      ]);
      assert.equal(plan.name, '2026-12-31-sprint-02.md');
      assert.equal(next.number, 2);
      assert.equal(next.state, 'planned');
      assert.equal(next.onePercent, 15e6);
      assert.deepEqual(
        next.items.map((entry) => [entry.id, entry.state]),
        [
          ['PB001', 'todo'],
          ['PB002', 'todo'],
          ['PB004', 'todo'],
        ],
      );
      assert.deepEqual(next.runSizes.get('maintainer'), Planning.UNSIZED);
      assert.ok(tablesAligned(plan.record));
      assert.deepEqual(RecordCheck.sprint(next, ['engineer', 'device-tester', 'reviewer']), ['still needs its goal', 'sizes maintainer, which is not an agent type']);
      assert.deepEqual(backlogOf(plan.backlog).ids, ['PB005', 'PB006', 'PB010']);
    });

    it('returns an unfinished item that no longer fits to the backlog', () => {
      const previous = sprint(closed(draft({onePercent: 0.5e6})));
      const plan = Planning.report({now: new Date('2026-12-31T07:00:00.000Z'), start: null, backlog: backlogOf(), sprints: [previous], template: sprint(draft({number: 0})), runs: [], types: [], settings});
      const left = backlogOf(plan.backlog);
      includesAll(plan.lines, [
        'One percent of the week: 500k read tokens, carried: no reading of the limit at the last close.',
        'Cut line: PB002 needs 15M and 17M of 20M is planned; items: 1.',
        'Back to the top of the backlog: PB002.',
      ]);
      assert.equal(plan.items, 1);
      assert.deepEqual(
        new SprintRecord('', plan.record, settings).items.map((entry) => entry.id),
        ['PB001'],
      );
      assert.deepEqual(left.ids, ['PB002', 'PB004', 'PB005', 'PB006', 'PB010']);
      assert.deepEqual(left.ready[0], {id: 'PB002', item: 'Second item', source: 'Sprint 01, not finished', runs: [{type: 'engineer', count: 1}]});
      assert.ok(tablesAligned(plan.backlog));
    });

    it('measures a run size again once three runs of a type exist', () => {
      const plan = Planning.report({
        now: new Date('2026-12-24T07:00:00.000Z'),
        start: clock.parse('2026-12-26 09:00 IST'),
        backlog: backlogOf(),
        sprints: [],
        template: sprint(draft({number: 0, onePercent: 60e6})),
        runs: [10e6, 20e6, 60e6].map((read) => run({read})),
        types: ['engineer', 'device-tester', 'reviewer'],
        settings,
      });
      const next = new SprintRecord(plan.name, plan.record, settings);
      assert.equal(plan.name, '2026-12-26-sprint-01.md');
      assert.deepEqual(plan.lines.slice(0, 4), [
        'Sprint 01 would run 2026-12-26 09:00 IST to 2027-01-02 09:00 IST.',
        'One percent of the week: 60M read tokens, carried: no reading of the limit at the last close.',
        'Budget: Plan 2400M, Reserve 1500M, Main session 1200M, Untouched 900M.',
        'Run sizes measured again: engineer 20M; the rest carried.',
      ]);
      assert.deepEqual(next.runSizes.get('engineer'), {standard: 20e6, cap: 40e6, basis: 'median of 3 runs to 2026-12-24'});
      assert.ok(plan.lines.includes('Everything ready fits: 1022M of 2400M planned; items: 3.'));
    });

    it('carries no run size of an agent type the repository no longer has', () => {
      const plan = Planning.report({
        now: new Date('2026-12-24T07:00:00.000Z'),
        start: clock.parse('2026-12-26 09:00 IST'),
        backlog: backlogOf(),
        sprints: [],
        template: sprint(draft({number: 0, onePercent: 60e6})),
        runs: [],
        types: ['device-tester', 'engineer'],
        settings,
      });
      const next = new SprintRecord(plan.name, plan.record, settings);
      assert.deepEqual([...next.runSizes.keys()], ['engineer', 'device-tester']);
      assert.doesNotMatch(plan.record, /reviewer/);
      const gone = Planning.report({
        now: new Date('2026-12-24T07:00:00.000Z'),
        start: clock.parse('2026-12-26 09:00 IST'),
        backlog: backlogOf(),
        sprints: [],
        template: sprint(draft({number: 0, onePercent: 60e6})),
        runs: [],
        types: ['engineer'],
        settings,
      });
      assert.ok(gone.lines.some((line) => line.startsWith('Cut line: PB006 is sized "device-tester 1", which is not runs of agent types with a run size, such as "engineer 1"')), gone.lines.join('\n'));
      assert.deepEqual(
        new SprintRecord(gone.name, gone.record, settings).items.map((entry) => entry.id),
        ['PB004', 'PB005'],
      );
    });

    it('stops at ten items', () => {
      const rows = Array.from({length: 12}, (_, index) => [`PB1${String(index).padStart(2, '0')}`, 'An item', 'A commit', 'reviewer 1']);
      const backlog = backlogOf(backlogOf().record.withSection('Ready', MarkdownRecord.tableLines(Backlog.READY, rows)));
      const plan = Planning.report({now: new Date('2026-12-24T07:00:00.000Z'), start: null, backlog, sprints: [], template: sprint(draft({number: 0})), runs: [], types: [], settings});
      assert.equal(new SprintRecord('', plan.record, settings).items.length, 10);
      assert.ok(plan.lines.includes('Cut line: PB110 needs 500k and 5.0M of 400M is planned; items: 10.'));
      assert.ok(plan.lines.includes('Next free ID: PB112.'));
    });

    it('plans a share of the week, sizes runs from this repository and measures one percent from every project', () => {
      const scoped = configured(sharing(30));
      const previous = sprint(closed(draft({}, scoped)).replace('close: 10%', 'close: 50%'), scoped);
      assert.ok(previous.window);
      const plan = Planning.report({
        now: new Date('2026-12-31T07:00:00.000Z'),
        start: null,
        backlog: backlogOf(backlogText, scoped),
        sprints: [previous],
        template: sprint(draft({number: 0}, scoped), scoped),
        runs: [
          ...Transcripts.runs(elsewhere(transcripts()), previous.window, clock),
          run({project: 'other', type: 'reviewer', read: 9e6}),
          run({project: 'other', type: 'reviewer', read: 9e6}),
          run({type: 'reviewer', read: 2e6}),
          run({type: 'reviewer', read: 3e6}),
        ],
        types: ['engineer', 'device-tester', 'reviewer'],
        settings: scoped,
      });
      const next = new SprintRecord(plan.name, plan.record, scoped);
      assert.deepEqual(plan.lines.slice(1, 4), [
        'One percent of the week: 8.5M read tokens, measured over sprint 01: 423M at 50%.',
        'Budget: Plan 102M, Reserve 64M, Main session 51M, Untouched 38M, from 30% of the week.',
        'Run sizes measured again: reviewer 2.0M; the rest carried.',
      ]);
      assert.equal(next.share, 30);
      assert.deepEqual(next.runSizes.get('reviewer'), {standard: 2e6, cap: 4e6, basis: 'median of 3 runs to 2026-12-31'});
      assert.deepEqual(RecordCheck.sprint(next, ['engineer', 'device-tester', 'reviewer']), ['still needs its goal']);
    });

    it('lists the OpenSpec changes by their open tasks', () => {
      const dir = root({
        'openspec/changes/add-one/tasks.md': '- [ ] 1.1 A\n- [x] 1.2 B\n',
        'openspec/changes/backend-fix-two/tasks.md': '- [ ] 1.1 A\n  - [ ] 1.2 B\n- [X] 1.3 C\n',
        'openspec/changes/done-three/tasks.md': '- [x] 1.1 A\n',
        'openspec/changes/archive/old/tasks.md': '- [ ] 1.1 A\n',
      });
      assert.deepEqual(Planning.candidates(dir, 1, settings), [
        'OpenSpec changes with open tasks: 2; with none: 1.',
        '    2 open,   1 done  backend-fix-two  (the backend acts)',
        '  and 1 more: add --all',
        'No open task: done-three.',
      ]);
      assert.ok(Planning.candidates(dir, Infinity, settings).includes('    1 open,   1 done  add-one'));
      assert.ok(Planning.candidates(dir, Infinity, configured({})).includes('    2 open,   1 done  backend-fix-two'));
    });

    it('lists nothing where there are no changes', () => {
      assert.deepEqual(Planning.candidates(root(), 20, settings), ['OpenSpec changes with open tasks: 0; with none: 0.', 'No open task: none.']);
      assert.deepEqual(Planning.candidates(root(), 20, configured({sprint: {evidence: {changes: null}}})), ['This repository keeps no OpenSpec changes.']);
    });
  });

  describe('the evidence of a window', () => {
    it('finds the releases published in it', () => {
      const changelog = [
        '| Version | Build | Published | Highlights |',
        '| --- | --- | --- | --- |',
        '| [5.3.2](docs/release-notes/v5.3.2.md)     | 96    | 2026-12-25 | One |',
        '| [5.3.1](docs/release-notes/v5.3.1.md) | 91 | 2026-12-19 | Two |',
        '| [3.1.5](docs/release-notes/v3.1.5.md) | 59 | — | Three |',
      ].join('\n');
      assert.ok(settings.releases);
      assert.deepEqual(SprintEvidence.released(changelog, week, clock, settings.releases), [{version: '5.3.2', build: '96', day: '2026-12-25'}]);
      assert.deepEqual(SprintEvidence.released(changelog, week, clock, settings.releases), [{version: '5.3.2', build: '96', day: '2026-12-25'}]);
    });

    it('finds the run records dated in it', () => {
      const dir = scratch();
      for (const name of ['2026-12-31-firetv-p0.md', '2026-12-24-browser-smoke.md', '2026-12-23-browser-smoke.md', 'README.md']) {
        fs.writeFileSync(path.join(dir, name), '');
      }
      assert.deepEqual(SprintEvidence.runRecords(dir, week, clock), ['2026-12-24-browser-smoke.md', '2026-12-31-firetv-p0.md']);
      assert.deepEqual(SprintEvidence.runRecords(path.join(dir, 'nowhere'), week, clock), []);
    });

    it('asks git for the commits of it', () => {
      const asked: string[][] = [];
      const commits = SprintEvidence.commits(week, (args) => {
        asked.push(args);
        return 'abc1234 fix(player): keep the loop\ndef5678 docs: say so\n';
      });
      assert.deepEqual(commits, ['abc1234 fix(player): keep the loop', 'def5678 docs: say so']);
      assert.deepEqual(asked, [['log', '--first-parent', '--since=2026-12-24T06:00:00.000Z', '--until=2026-12-31T06:00:00.000Z', '--format=%h %s']]);
    });
  });

  describe('the record check', () => {
    it('passes a planned sprint beside its backlog', () => {
      assert.deepEqual(problems(root({[record]: draft()})), []);
      assert.deepEqual(problems(root({[record]: closed()})), []);
      assert.deepEqual(RecordCheck.types(root(), settings).sort(), ['device-tester', 'engineer', 'reviewer']);
      assert.deepEqual(RecordCheck.types(scratch(), settings), []);
    });

    for (const [name, change, problem] of [
      ['a state it does not know', (text: string) => text.replace('State: planned', 'State: paused'), 'has the state "paused"'],
      ['budget shares that miss 100%', (text: string) => text.replace('40%', '45%'), 'has budget shares that do not add up to 100%'],
      ['a budget line that is not its share', (text: string) => text.replace('400M', '900M'), 'has a budget line that is not its share of the week'],
      ['an ID used twice', (text: string) => text.replace('PB002', 'PB001'), 'PB001 appears twice'],
      ['a finished item without evidence', (text: string) => text.replace('| todo ', '| done '), 'PB002 is done without evidence'],
      ['an item state it does not know', (text: string) => text.replace('| todo ', '| soon '), 'PB002 has the state "soon"'],
      ['a run of a type without a size', (text: string) => text.replace('| engineer 1 ', '| wizard 1 '), 'PB002 names wizard, which has no row under Run sizes'],
      ['a run without a count', (text: string) => text.replace('| engineer 1 ', '| engineer '), 'PB002 sizes "engineer" without a count of runs'],
      ['a size for something that is not an agent type', (text: string) => text.replace('| reviewer ', '| wizard '), 'sizes wizard, which is not an agent type'],
      ['a cap under its standard run', (text: string) => text.replace('| 30M ', '| 3.0M '), 'sizes engineer without a standard run under its cap'],
      ['the goal nobody set', (text: string) => text.replace('Screens keep playing through a restart', SprintRecord.GOAL), 'still needs its goal'],
      ['a goal that runs on', (text: string) => text.replace('Screens keep playing through a restart', 'x'.repeat(161)), 'has a goal longer than 160 characters'],
      ['a plan above its line', (text: string) => text.replace(/(Third item\s*\| )device-tester 1/, '$1engineer 100'), 'plans more than its Plan line'],
      ['a record above its size', (text: string) => text.replace('## Review\n', `## Review\n\n- ${'x'.repeat(12000)}\n`), 'is larger than 12000 bytes'],
      ['a daily line without its day', (text: string) => text.replace('## Daily scrum\n', '## Daily scrum\n\n- All fine.\n'), 'has a daily scrum line that does not start with its day'],
      ['a review that runs on', (text: string) => text.replace('## Review\n', `## Review\n\n${'- A line.\n'.repeat(21)}`), 'has more than 20 lines under "Review"'],
      ['a closed sprint without its review', (text: string) => text.replace('State: planned', 'State: closed'), 'is closed without its "Review"'],
      ['a missing section', (text: string) => text.replace('## Retro\n', ''), 'has no "Retro" section'],
      ['a window it cannot read', (text: string) => text.replace('11:30 IST to', '11:30 to'), 'needs a window such as "2026-12-24 11:30 IST to …"'],
      ['a window longer than two weeks', (text: string) => text.replace('to 2026-12-31', 'to 2027-01-31'), 'runs longer than 14 days'],
      ['one percent of the week left out', (text: string) => text.replace('10M read tokens', 'unknown'), 'does not say what one percent of the week is'],
      ['too many questions for the Product Owner', (text: string) => text.replace('- Nothing.', '- Why?\n'.repeat(7).trim()), 'asks the Product Owner more than 6'],
      ['an item that is still in the backlog', (text: string) => text.replace('PB002', 'PB004'), 'plans PB004, which is still in the backlog'],
      ['a title it cannot read', (text: string) => text.replace('# Sprint 01:', '# Week 1:'), 'needs the title "Sprint NN: goal"'],
      ['budget lines under other names', (text: string) => text.replace('| Reserve ', '| Spare   '), 'needs the budget lines Plan, Reserve, Main session, Untouched'],
    ] as const) {
      it(`finds ${name}`, () => {
        assert.ok(problems(root({[record]: change(draft())})).includes(`${record} ${problem}`));
      });
    }

    it('finds four items in doing and an eleventh item', () => {
      const many = (states: readonly string[]) => draft({items: states.map((state, index) => item(`PB02${index}`.slice(0, 5), 'An item', 'reviewer 1', state))});
      assert.deepEqual(problems(root({[record]: many(['doing', 'doing', 'doing', 'doing'])})), [`${record} has more than 3 items in doing`]);
      assert.deepEqual(RecordCheck.sprint(sprint(draft({items: Array.from({length: 11}, (_, index) => item(`PB1${String(index).padStart(2, '0')}`, 'An item', 'reviewer 1'))})), []), [
        'plans more than 10 items',
      ]);
    });

    it('applies the limits and the ID prefix a profile sets', () => {
      const tight = configured({sprint: {prefix: 'YB', limits: {items: 2, doing: 1, bytes: 600}}});
      const text = draft({items: [item('YB001', 'First item', 'reviewer 1', 'doing'), item('YB002', 'Second item', 'reviewer 1', 'doing'), item('PB003', 'Third item', 'reviewer 1')]}, tight);
      assert.deepEqual(RecordCheck.sprint(sprint(text, tight), []), ['"PB003" is not an ID such as YB001', 'plans more than 2 items', 'has more than 1 items in doing', 'is larger than 600 bytes']);
    });

    it('finds a record that is not named for its start day and number', () => {
      assert.deepEqual(problems(root({'docs/sprints/2026-12-25-sprint-01.md': draft()})), ['docs/sprints/2026-12-25-sprint-01.md is not named for its start day and number']);
    });

    it('allows one open sprint, numbered after the one before', () => {
      const later = draft({number: 2, window: clock.window('2026-12-31 11:30 IST to 2027-01-07 11:30 IST') as SprintWindow, items: [item('PB007', 'Seventh item', 'reviewer 1')]});
      const name = 'docs/sprints/2026-12-31-sprint-02.md';
      assert.deepEqual(problems(root({[record]: draft(), [name]: later})), [`${record} is not closed, and a later sprint exists`]);
      assert.deepEqual(problems(root({[record]: draft(), [name]: closed(later)})), [`${record} is not closed, and a later sprint exists`]);
      assert.deepEqual(problems(root({[record]: closed(), [name]: later.replace('# Sprint 02', '# Sprint 01')})), [
        `${name} is not named for its start day and number`,
        `${name} does not number itself after the sprint before`,
      ]);
    });

    for (const [name, change, problem] of [
      ['a run of something that is not an agent type', (text: string) => text.replace('engineer 50', 'wizard 50'), 'PB005 names wizard, which is not an agent type'],
      ['a ready item without runs', (text: string) => text.replace('device-tester 1', ''), 'PB006 has no runs'],
      ['an item that does not say what it is missing', (text: string) => text.replace('Its acceptance', ''), 'PB010 does not say what it is missing'],
      ['an item without a source', (text: string) => text.replace('A report', ''), 'PB010 needs an item and a source'],
      ['an ID it cannot read', (text: string) => text.replace('PB010', 'B10'), '"B10" is not an ID such as PB001'],
      ['a missing table', (text: string) => text.replace('## Not ready', '## Later'), 'has no "Not ready" section'],
      ['a backlog above its size', (text: string) => text.replace('Tenth item', 'x'.repeat(12000)), 'is larger than 12000 bytes'],
    ] as const) {
      it(`finds ${name} in the backlog`, () => {
        assert.ok(problems(root({'docs/sprints/backlog.md': change(backlogText)})).includes(`docs/sprints/backlog.md ${problem}`));
      });
    }

    it('finds a backlog that grew past its limits', () => {
      const rows = (count: number, last: string) => Array.from({length: count}, (_, index) => [`PB${String(100 + index)}`, 'An item', 'A commit', last]);
      const grown = backlogOf().record.withSection('Ready', MarkdownRecord.tableLines(Backlog.READY, rows(16, 'reviewer 1'))).replace('PB010', 'PB999');
      const full = backlogOf(grown).record.withSection(
        'Not ready',
        MarkdownRecord.tableLines(
          Backlog.NOT_READY,
          rows(26, 'Its size').map(([id, ...rest]) => [id.replace('PB1', 'PB2'), ...rest]),
        ),
      );
      assert.deepEqual(problems(root({'docs/sprints/backlog.md': full})), ['docs/sprints/backlog.md has more than 15 ready items', 'docs/sprints/backlog.md has more than 25 items that are not ready']);
    });

    it('says which file is missing', () => {
      const dir = root();
      fs.rmSync(path.join(dir, 'docs', 'sprints', 'backlog.md'));
      assert.deepEqual(problems(dir), ['docs/sprints/backlog.md is missing']);
    });
  });

  describe('the command', () => {
    interface Session extends Required<SprintIo> {
      printed: string[];
      asked: string[][];
    }

    const io = (dir: string, now: Date = noon): Session => {
      const printed: string[] = [];
      const asked: string[][] = [];
      return {
        printed,
        asked,
        root: dir,
        now,
        home: dir,
        print: (line) => printed.push(line),
        git: (args) => {
          asked.push(args);
          return args[0] === 'rev-parse' ? `${path.join(dir, '.git')}\n` : 'abc1234 fix(player): keep the loop\n';
        },
      };
    };

    it('runs the daily scrum, the review and the retro of the open sprint', () => {
      const dir = root({
        [record]: draft(),
        'CHANGELOG.md': '| [5.3.2](docs/release-notes/v5.3.2.md) | 96 | 2026-12-25 | One |\n',
        'docs/testing/runs/2026-12-25-browser-smoke.md': '',
      });
      const file = path.join(dir, record);
      const from = ['--transcripts', transcripts()];
      const session = io(dir);
      assert.equal(main(['check'], session), 0);
      assert.equal(main(['daily', '--write', ...from], session), 0);
      assert.equal(main(['daily', '--write', ...from], session), 0);
      assert.deepEqual(SprintRecord.read(file, settings).record.lines('Daily scrum'), [
        '- 12-25: day 2/7; 1 todo, 1 doing, 1 done; plan 43M/400M, reserve 6.0M/250M, main 100M/200M; week about 15%.',
      ]);
      assert.equal(main(['check'], session), 0);
      assert.equal(main(['review', ...from], session), 0);
      assert.equal(main(['retro', ...from], session), 0);
      assert.equal(main(['retro', '--sprint', file], session), 0);
      includesAll(session.printed, [
        'The backlog and the sprint records keep their format.',
        'Plan: 43M of 400M (11%).',
        'Wrote the 12-25 line to 2026-12-24-sprint-01.md.',
        'Released in the window: 5.3.2 (build 96, 2026-12-25).',
        'Run records dated in the window: 1.',
        '  abc1234 fix(player): keep the loop',
        'Most agents at once: 4.',
        'Most agents at once: 0.',
      ]);
      assert.ok(session.asked[0].includes('--since=2026-12-24T06:00:00.000Z'));
    });

    it('writes the next sprint and takes its items out of the backlog', () => {
      const dir = root({[record]: closed()});
      const session = io(dir, new Date('2026-12-31T07:00:00.000Z'));
      const next = path.join(dir, 'docs', 'sprints', '2026-12-31-sprint-02.md');
      assert.equal(main(['plan'], session), 0);
      assert.equal(fs.existsSync(next), false);
      assert.equal(main(['plan', '--write', '--transcripts', transcripts()], session), 0);
      assert.deepEqual(
        SprintRecord.read(next, settings).items.map((entry) => entry.id),
        ['PB001', 'PB002', 'PB004'],
      );
      assert.deepEqual(Backlog.read(path.join(dir, 'docs', 'sprints', 'backlog.md'), settings).ids, ['PB005', 'PB006', 'PB010']);
      assert.deepEqual(problems(dir), ['docs/sprints/2026-12-31-sprint-02.md still needs its goal']);
      assert.ok(session.printed.includes(`Wrote ${path.join('docs', 'sprints', '2026-12-31-sprint-02.md')} and took its items out of the backlog. Set its goal next.`));
      assert.equal(main(['plan', '--write'], session), 1);
      assert.ok(session.printed.includes('Sprint 02 is planned: close it before the next one is written.'));
      assert.equal(main(['daily'], io(dir)), 0);
    });

    it('never writes over a record that is already there', () => {
      const earlier = closed(draft({number: 2, items: [item('PB021', 'An older item', 'engineer 1', 'done', 'abc1234')]}));
      const dir = root({[record]: closed(), 'docs/sprints/2026-12-17-sprint-02.md': earlier});
      const session = io(dir, new Date('2026-12-31T07:00:00.000Z'));
      assert.equal(main(['plan', '--write', '--start', '2026-12-17 11:30 IST'], session), 1);
      assert.deepEqual(session.printed, [
        `${path.join('docs', 'sprints', '2026-12-17-sprint-02.md')} is not named for its start day and number`,
        `${path.join('docs', 'sprints', '2026-12-24-sprint-01.md')} does not number itself after the sprint before`,
        'Nothing was written: the records have to keep their format first.',
      ]);
      assert.equal(fs.readFileSync(path.join(dir, 'docs', 'sprints', '2026-12-17-sprint-02.md'), 'utf8'), earlier);
      assert.deepEqual(SprintRecord.files(path.join(dir, 'docs', 'sprints')).map((file) => path.basename(file)), ['2026-12-17-sprint-02.md', '2026-12-24-sprint-01.md']);
      assert.deepEqual(Backlog.read(path.join(dir, 'docs', 'sprints', 'backlog.md'), settings).ids, ['PB004', 'PB005', 'PB006', 'PB010']);
    });

    it('starts a first sprint on the day it is told', () => {
      const dir = root();
      const session = io(dir, new Date('2026-12-21T07:00:00.000Z'));
      assert.equal(main(['plan', '--write', '--start', '2026-12-24 11:30 IST'], session), 0);
      assert.equal(session.printed[0], 'Sprint 01 would run 2026-12-24 11:30 IST to 2026-12-31 11:30 IST.');
      assert.equal(fs.existsSync(path.join(dir, record)), true);
    });

    it('writes no sprint that plans nothing', () => {
      const dir = root({'docs/sprints/backlog.md': backlogText.replace(/\| PB00[456] .*\n/g, '')});
      const session = io(dir, new Date('2026-12-24T07:00:00.000Z'));
      assert.equal(main(['plan', '--write'], session), 1);
      assert.deepEqual(session.printed.slice(-4), ['Plan: no row is ready, so refine the backlog first.', 'Items not ready: 1.', 'Next free ID: PB011.', 'Nothing is planned, so no record was written.']);
      assert.deepEqual(SprintRecord.files(path.join(dir, 'docs', 'sprints')), []);
    });

    it('says what is wrong instead of guessing', () => {
      const session = io(root());
      assert.equal(main(['daily'], session), 1);
      assert.equal(main(['sprint'], session), 2);
      assert.equal(main([], session), 2);
      assert.equal(session.printed[0], 'There is no sprint record to read yet: start with plan.');
      assert.match(session.printed[1], /^Usage: node \S*sprint\.mts <plan\|daily\|review\|retro\|candidates\|check> \[--write\] \[--all\] \[--start "YYYY-MM-DD HH:MM IST"\]/);
      const shut = io(root({[record]: closed()}));
      assert.equal(main(['daily'], shut), 1);
      assert.deepEqual(shut.printed, ['Sprint 01 is closed: plan the next one.']);
      const broken = io(root({[record]: draft().replace('State: planned', 'State: paused')}));
      assert.equal(main(['check'], broken), 1);
      assert.deepEqual(broken.printed, [`${record} has the state "paused"`]);
      assert.throws(() => main(['check'], io(root({}, {sprint: {prefix: 'pb'}}))), /sprint\.prefix/);
    });

    it('lists the candidates of a repository', () => {
      const session = io(root({'openspec/changes/add-one/tasks.md': '- [ ] 1.1 A\n'}));
      assert.equal(main(['candidates'], session), 0);
      assert.deepEqual(session.printed, ['OpenSpec changes with open tasks: 1; with none: 0.', '    1 open,   0 done  add-one', 'No open task: none.']);
    });

    it('counts the sessions started in this repository when the profile scopes the meter to it', () => {
      const scoped = configured(sharing(30, 'repo'), () => '/work/app/.git\n');
      const dir = root({[record]: draft({}, scoped), 'docs/sprints/_template.md': draft({number: 0, goal: 'the goal'}, scoped)}, sharing(30, 'repo'));
      const logs = scratch();
      const touched = new Date('2026-12-26T00:00:00.000Z');
      const save = (folder: string, name: string, rows: readonly string[]): void => {
        fs.mkdirSync(path.join(logs, folder), {recursive: true});
        fs.writeFileSync(path.join(logs, folder, name), rows.join('\n'));
        fs.utimesSync(path.join(logs, folder, name), touched, touched);
      };
      const from = (cwd: string) => ({row: {cwd}});
      save('one', 'one.jsonl', [brief('Main checkout'), call('h1', '2026-12-25T09:00:00.000Z', 20e6, from(dir))]);
      save('two', 'two.jsonl', [brief('A worktree'), call('h2', '2026-12-25T09:10:00.000Z', 10e6, from(path.join(dir, '.claude', 'worktrees', 'fix-login')))]);
      save('three', 'three.jsonl', [brief('Another repository'), call('h3', '2026-12-25T09:20:00.000Z', 70e6, from(`${dir}-site`))]);
      const session = io(dir);
      assert.equal(main(['check'], session), 0);
      assert.equal(main(['daily', '--write', '--transcripts', logs], session), 0);
      includesAll(session.printed, [
        'Main session: 30M of 60M (50%).',
        "Week: about 3.0% used of this repository's 30%, 30M read tokens at 10M for 1%; today 30M.",
        'Every project on this machine: about 10.0% of the week, 100M read tokens. This line is printed and never written to the record.',
      ]);
      assert.deepEqual(SprintRecord.read(path.join(dir, record), scoped).record.lines('Daily scrum'), ['- 12-25: day 2/7; 1 todo, 1 doing, 1 done; plan 0M/120M, reserve 0M/75M, main 30M/60M; week about 3% of 30%.']);
      assert.deepEqual(session.asked.slice(0, 2), [
        ['worktree', 'list', '--porcelain'],
        ['rev-parse', '--path-format=absolute', '--git-common-dir'],
      ]);
      const quiet = io(dir);
      const far = scratch();
      fs.mkdirSync(path.join(far, 'three'), {recursive: true});
      fs.copyFileSync(path.join(logs, 'three', 'three.jsonl'), path.join(far, 'three', 'three.jsonl'));
      assert.equal(main(['daily', '--transcripts', far], quiet), 0);
      assert.ok(quiet.printed.includes('No session in the window was started in this repository: check sprint.week.projects if that is wrong.'));
    });

    it('refuses an option it does not know, and a start it cannot read', () => {
      const dir = root();
      const session = io(dir, new Date('2026-12-21T07:00:00.000Z'));
      assert.equal(main(['plan', '--wirte'], session), 2);
      assert.equal(session.printed[0], 'There is no option "--wirte".');
      assert.equal(main(['plan', '--start'], session), 2);
      assert.ok(session.printed.includes('--start needs a value.'));
      assert.equal(main(['plan', '--write', '--start', '2026-12-24 11:30'], session), 2);
      assert.ok(session.printed.includes('--start "2026-12-24 11:30" is not a time such as "2026-12-17 11:30 IST".'));
      assert.deepEqual(SprintRecord.files(path.join(dir, 'docs', 'sprints')), []);
    });

    it('writes no sprint while the records break their format', () => {
      const unsized = backlogText.replace('| engineer 1 ', '| engineer 60 device-tester 1 ').replace(/\| -+ \| -+ \| -+ \| -+ \|/, (rule) => rule);
      const dir = root({'docs/sprints/backlog.md': unsized});
      const session = io(dir, new Date('2026-12-24T07:00:00.000Z'));
      assert.equal(main(['plan', '--write'], session), 1);
      assert.ok(session.printed.some((line) => line.endsWith('PB004 sizes "engineer 60 device-tester 1" without a count of runs')));
      assert.equal(session.printed.at(-1), 'Nothing was written: the records have to keep their format first.');
      assert.deepEqual(SprintRecord.files(path.join(dir, 'docs', 'sprints')), []);
      assert.equal(fs.readFileSync(path.join(dir, 'docs', 'sprints', 'backlog.md'), 'utf8'), unsized);
      const shown = io(dir, new Date('2026-12-24T07:00:00.000Z'));
      assert.equal(main(['plan'], shown), 0);
      assert.ok(shown.printed.some((line) => line.startsWith('Cut line: PB004 is sized "engineer 60 device-tester 1 NaN", which is not runs of agent types with a run size')));
    });
  });
});

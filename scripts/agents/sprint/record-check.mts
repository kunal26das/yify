import {existsSync, readdirSync} from 'node:fs';
import path from 'node:path';
import {LINES} from './sprint-settings.mts';
import type {SprintSettings} from './sprint-settings.mts';
import {Backlog} from './backlog.mts';
import {SprintClock} from './sprint-clock.mts';
import {SprintRecord} from './sprint-record.mts';
import type {RunCount} from './sprint-record.mts';

export class RecordCheck {
  static types(root: string, settings: SprintSettings): string[] {
    const dir = path.join(root, settings.agents);
    if (!existsSync(dir)) {
      return [];
    }
    return readdirSync(dir)
      .filter((name) => name.endsWith('.md'))
      .map((name) => name.slice(0, -'.md'.length));
  }

  static runs(runs: readonly RunCount[], known: readonly string[], unknown: string): string[] {
    const problems: string[] = [];
    if (runs.length === 0) {
      problems.push('has no runs');
    }
    for (const run of runs) {
      if (!Number.isInteger(run.count) || run.count < 1) {
        problems.push(`sizes "${run.type}" without a count of runs`);
      } else if (known.length > 0 && !known.includes(run.type)) {
        problems.push(`names ${run.type}, which ${unknown}`);
      }
    }
    return problems;
  }

  static ids(ids: readonly string[], settings: SprintSettings): string[] {
    return [
      ...ids.filter((id) => !settings.id.test(id)).map((id) => `"${id}" is not an ID such as ${settings.prefix}001`),
      ...[...new Set(ids.filter((id, index) => ids.indexOf(id) !== index))].map((id) => `${id} appears twice`),
    ];
  }

  static backlog(backlog: Backlog, types: readonly string[]): string[] {
    const limits = backlog.settings.limits;
    const problems = RecordCheck.ids(backlog.ids, backlog.settings);
    for (const section of ['Ready', 'Not ready']) {
      if (!backlog.record.sections.has(section)) {
        problems.push(`has no "${section}" section`);
      }
    }
    if (backlog.ready.length > limits.ready) {
      problems.push(`has more than ${limits.ready} ready items`);
    }
    if (backlog.notReady.length > limits.notReady) {
      problems.push(`has more than ${limits.notReady} items that are not ready`);
    }
    for (const entry of backlog.ready) {
      problems.push(...RecordCheck.runs(entry.runs, types, 'is not an agent type').map((problem) => `${entry.id} ${problem}`));
    }
    for (const entry of [...backlog.ready, ...backlog.notReady]) {
      if (entry.item === '' || entry.source === '') {
        problems.push(`${entry.id} needs an item and a source`);
      }
    }
    for (const entry of backlog.notReady) {
      if (entry.missing === '') {
        problems.push(`${entry.id} does not say what it is missing`);
      }
    }
    if (Buffer.byteLength(backlog.record.text) > limits.bytes) {
      problems.push(`is larger than ${limits.bytes} bytes`);
    }
    return problems;
  }

  static sprint(sprint: SprintRecord, types: readonly string[], template = false): string[] {
    const settings = sprint.settings;
    const limits = settings.limits;
    const clock = settings.clock;
    const problems: string[] = [];
    const name = SprintRecord.NAME.exec(path.basename(sprint.file));
    const closed = sprint.state === 'closed';
    const known = closed ? [] : types;
    const sized = [...sprint.runSizes.keys()];
    if (Number.isNaN(sprint.number) || sprint.goal === '') {
      problems.push('needs the title "Sprint NN: goal"');
    }
    if (sprint.goal.length > limits.goal) {
      problems.push(`has a goal longer than ${limits.goal} characters`);
    }
    if (!template && sprint.goal === SprintRecord.GOAL) {
      problems.push('still needs its goal');
    }
    if (!['planned', 'active', 'closed'].includes(sprint.state)) {
      problems.push(`has the state "${sprint.state}"`);
    }
    if (!sprint.window) {
      problems.push(`needs a window such as "2026-12-24 11:30 ${clock.label} to …"`);
    } else {
      const days = (sprint.window.end.getTime() - sprint.window.start.getTime()) / SprintClock.DAY;
      if (days > limits.days) {
        problems.push(`runs longer than ${limits.days} days`);
      }
      if (!template && name && (name[1] !== clock.day(sprint.window.start) || Number(name[2]) !== sprint.number)) {
        problems.push('is not named for its start day and number');
      }
    }
    if (!(sprint.share > 0) || sprint.share > 100) {
      problems.push('does not say which share of the week it plans with');
    }
    if (!Number.isFinite(sprint.onePercent) || sprint.onePercent <= 0) {
      problems.push('does not say what one percent of the week is');
    }
    if ([...sprint.budget.keys()].join() !== LINES.join()) {
      problems.push(`needs the budget lines ${LINES.join(', ')}`);
    }
    const shares = [...sprint.budget.values()];
    if (Math.abs(shares.reduce((total, line) => total + line.share, 0) - 100) > 0.5) {
      problems.push('has budget shares that do not add up to 100%');
    }
    if (shares.some((line) => !(Math.abs(line.tokens - sprint.lineTokens(line.share)) <= 0.02 * sprint.lineTokens(line.share)))) {
      problems.push('has a budget line that is not its share of the week');
    }
    for (const [type, size] of sprint.runSizes) {
      if (!(size.standard > 0) || !(size.cap >= size.standard)) {
        problems.push(`sizes ${type} without a standard run under its cap`);
      }
      if (known.length > 0 && !known.includes(type)) {
        problems.push(`sizes ${type}, which is not an agent type`);
      }
    }
    problems.push(
      ...RecordCheck.ids(
        sprint.items.map((item) => item.id),
        settings,
      ),
    );
    if (sprint.items.length > limits.items) {
      problems.push(`plans more than ${limits.items} items`);
    }
    for (const item of sprint.items) {
      if (!SprintRecord.STATES.includes(item.state)) {
        problems.push(`${item.id} has the state "${item.state}"`);
      }
      if (SprintRecord.FINISHED.includes(item.state) && item.evidence === '') {
        problems.push(`${item.id} is ${item.state} without evidence`);
      }
      problems.push(...RecordCheck.runs(item.runs, sized, 'has no row under Run sizes').map((problem) => `${item.id} ${problem}`));
    }
    if (sprint.items.filter((item) => item.state === 'doing').length > limits.doing) {
      problems.push(`has more than ${limits.doing} items in doing`);
    }
    const line = sprint.budget.get('Plan');
    if (!closed && line && sprint.items.reduce((total, item) => total + sprint.planned(item), 0) > line.tokens) {
      problems.push('plans more than its Plan line');
    }
    if (sprint.needs.length > limits.needs) {
      problems.push(`asks the Product Owner more than ${limits.needs}`);
    }
    for (const [section, limit] of [
      ['Daily scrum', limits.daily],
      ['Review', limits.review],
      ['Retro', limits.retro],
    ] as const) {
      if (!sprint.record.sections.has(section)) {
        problems.push(`has no "${section}" section`);
      } else if (sprint.record.lines(section).length > limit) {
        problems.push(`has more than ${limit} lines under "${section}"`);
      } else if (closed && section !== 'Daily scrum' && sprint.record.lines(section).length === 0) {
        problems.push(`is closed without its "${section}"`);
      }
    }
    if (sprint.record.lines('Daily scrum').some((entry) => !/^- \d{2}-\d{2}: /.test(entry))) {
      problems.push('has a daily scrum line that does not start with its day');
    }
    if (Buffer.byteLength(sprint.record.text) > limits.bytes) {
      problems.push(`is larger than ${limits.bytes} bytes`);
    }
    return problems;
  }

  static problems(root: string, settings: SprintSettings): string[] {
    const dir = path.join(root, settings.records);
    const at = (file: string, problems: readonly string[]) => problems.map((problem) => `${path.relative(root, file)} ${problem}`);
    const types = RecordCheck.types(root, settings);
    const backlogFile = path.join(dir, 'backlog.md');
    const templateFile = path.join(dir, '_template.md');
    const missing = [backlogFile, templateFile].filter((file) => !existsSync(file));
    if (missing.length > 0) {
      return missing.flatMap((file) => at(file, ['is missing']));
    }
    const backlog = Backlog.read(backlogFile, settings);
    const template = SprintRecord.read(templateFile, settings);
    const sprints = SprintRecord.files(dir).map((file) => SprintRecord.read(file, settings));
    const open = sprints.filter((sprint) => sprint.state !== 'closed');
    const numbers = sprints.map((sprint) => sprint.number);
    return [
      ...at(backlogFile, RecordCheck.backlog(backlog, types)),
      ...at(templateFile, RecordCheck.sprint(template, types, true)),
      ...sprints.flatMap((sprint) => at(sprint.file, RecordCheck.sprint(sprint, types))),
      ...open.flatMap((sprint) =>
        at(
          sprint.file,
          sprint.items.filter((item) => backlog.ids.includes(item.id)).map((item) => `plans ${item.id}, which is still in the backlog`),
        ),
      ),
      ...sprints
        .slice(0, -1)
        .filter((sprint) => sprint.state !== 'closed')
        .flatMap((sprint) => at(sprint.file, ['is not closed, and a later sprint exists'])),
      ...sprints.filter((sprint, index) => index > 0 && numbers[index - 1] >= sprint.number).flatMap((sprint) => at(sprint.file, ['does not number itself after the sprint before'])),
    ];
  }
}

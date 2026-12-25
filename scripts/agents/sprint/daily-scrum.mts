import {SprintClock} from './sprint-clock.mts';
import {SprintRecord} from './sprint-record.mts';
import {SprintUsage} from './sprint-usage.mts';
import {TokenCount} from './token-count.mts';

export interface DailyInput {
  sprint: SprintRecord;
  usage: SprintUsage;
  now: Date;
}

export interface DailyReport {
  lines: string[];
  entry: string;
  day: string;
}

export class DailyScrum {
  static report({sprint, usage, now}: DailyInput): DailyReport {
    if (!sprint.window) {
      throw new Error('The sprint has no window to measure a day against');
    }
    const format = TokenCount.format;
    const pace = sprint.settings.pace;
    const clock = sprint.settings.clock;
    const percent = (part: number) => `${Math.round(part * 100)}%`;
    const start = sprint.window.start.getTime();
    const span = sprint.window.end.getTime() - start;
    const elapsed = now.getTime() - start;
    const days = Math.round(span / SprintClock.DAY);
    const gone = Math.min(1, Math.max(0, elapsed / span));
    const day = Math.min(days, Math.max(1, Math.floor(elapsed / SprintClock.DAY) + 1));
    const today = clock.day(now);
    const states =
      SprintRecord.STATES.map((state): [string, number] => [state, sprint.items.filter((item) => item.state === state).length])
        .filter(([, count]) => count > 0)
        .map(([state, count]) => `${count} ${state}`)
        .join(', ') || 'no items';
    const [plan, reserve, main] = ['Plan', 'Reserve', 'Main session'].map((line) => {
      const used = usage.lanes.get(line) ?? 0;
      const share = sprint.budget.get(line);
      const budget = share ? share.tokens : 0;
      return {line, used, budget, part: budget > 0 ? used / budget : 0};
    });
    const untouched = sprint.budget.get('Untouched');
    const allowance = sprint.share;
    const week = usage.percent(usage.total);
    const account = usage.percent(usage.everything);
    const todayRead = usage.days.get(today) ?? 0;
    const blocked = sprint.items.filter((item) => item.state === 'blocked');
    const recent = usage.agents.filter((run) => run.last.getTime() >= now.getTime() - SprintClock.DAY);
    const crowd = SprintUsage.overlap(recent);
    const act: string[] = [];
    if (plan.part > gone + pace.ahead) {
      act.push('Plan is ahead of the window: move the last todo item back to the backlog.');
    }
    if (main.part > gone + pace.ahead) {
      act.push('Main session is ahead of the window: take fewer, larger turns and leave chores to scripts.');
    }
    if (reserve.part >= pace.reserveLow) {
      act.push('Reserve is nearly spent: pause todo items so defects keep their budget, and tell the Product Owner.');
    }
    if (usage.percent(todayRead) >= (pace.dayShare * allowance) / 100) {
      act.push(`Today used ${usage.percent(todayRead).toFixed(1)}% of the week: start no planned run before tomorrow.`);
    }
    if (untouched && week >= ((100 - untouched.share) * allowance) / 100) {
      act.push('The untouched share is in use: stop planned runs and ask the Product Owner.');
    }
    if (usage.scoped && untouched && account >= 100 - untouched.share) {
      act.push(`Every project together has used ${account.toFixed(1)}% of the week: stop planned runs and ask the Product Owner.`);
    }
    for (const run of usage.overCap.filter((candidate) => recent.includes(candidate)).slice(0, 3)) {
      const size = sprint.runSizes.get(run.type);
      act.push(`Over its cap: ${SprintUsage.label(run)} read ${format(run.read)} against ${format(size ? size.cap : 0)}: split what is left of it.`);
    }
    if (crowd > pace.agents) {
      act.push(`${crowd} agents ran at once in the last day: the limit is ${pace.agents}.`);
    }
    if (blocked.length > 0) {
      act.push(`Unblock ${blocked.map((item) => item.id).join(', ')}.`);
    }
    if (sprint.needs.length > 0) {
      act.push(`The Product Owner owes ${sprint.needs.length}: ${sprint.needs[0]}`);
    }
    const largest = usage.untagged.length > 0 ? usage.untagged[0] : null;
    const lines = [
      `Sprint ${SprintRecord.label(sprint.number)} on ${today}: day ${day} of ${days}, ${percent(gone)} of the window gone, state ${sprint.state}.`,
      `Items: ${states}.`,
      ...[plan, reserve, main].map((lane) => `${lane.line}: ${format(lane.used)} of ${format(lane.budget)} (${percent(lane.part)}).`),
      `Week: about ${week.toFixed(1)}% used${allowance === 100 ? '' : ` of this repository's ${allowance}%`}, ${format(usage.total)} read tokens at ${format(sprint.onePercent)} for 1%; today ${format(todayRead)}.`,
      ...(usage.scoped ? [`Every project on this machine: about ${account.toFixed(1)}% of the week, ${format(usage.everything)} read tokens. This line is printed and never written to the record.`] : []),
      ...(usage.scoped && usage.total === 0 && usage.everything > 0 ? ['No session in the window was started in this repository: check sprint.week.projects if that is wrong.'] : []),
      `Runs without an item: ${usage.untagged.length}${largest ? `; largest: ${SprintUsage.label(largest)} ${format(largest.read)}` : ''}.`,
      `Fable runs: ${usage.fable.runs}, ${format(usage.fable.read)}.`,
      ...(act.length > 0 ? act.map((step) => `Act: ${step}`) : ['Act: nothing.']),
    ];
    const entry = `day ${day}/${days}; ${states}; plan ${format(plan.used)}/${format(plan.budget)}, reserve ${format(reserve.used)}/${format(reserve.budget)}, main ${format(main.used)}/${format(main.budget)}; week about ${Math.round(week)}%${allowance === 100 ? '' : ` of ${allowance}%`}.`;
    return {lines, entry, day: today.slice(5)};
  }
}

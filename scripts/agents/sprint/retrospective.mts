import {SprintRecord} from './sprint-record.mts';
import {SprintUsage} from './sprint-usage.mts';
import {TokenCount} from './token-count.mts';

export interface RetroInput {
  sprint: SprintRecord;
  usage: SprintUsage;
}

export class Retrospective {
  static readonly LISTED = 5;

  static report({sprint, usage}: RetroInput): string[] {
    const format = TokenCount.format;
    const wide = sprint.settings.pace.wide;
    const lanes = ['Plan', 'Reserve', 'Main session'].map((line) => {
      const budget = sprint.budget.get(line);
      return `${line} ${format(usage.lanes.get(line) ?? 0)} of ${format(budget ? budget.tokens : 0)}`;
    });
    const busiest = [...usage.days].sort((a, b) => b[1] - a[1]).find(() => true);
    const widest = usage.wide.find(() => true);
    const calibration =
      sprint.limitAtClose === null
        ? 'Calibration: read the weekly limit off the usage page into "Limit used at close" before the reset.'
        : `Calibration: the usage page read ${sprint.limitAtClose}% at close, so 1% was ${format(Math.round(usage.everything / sprint.limitAtClose))} read tokens; the plan assumed ${format(sprint.onePercent)}.`;
    return [
      `Sprint ${SprintRecord.label(sprint.number)} retro numbers.`,
      `Budget: ${lanes.join('; ')}; in all ${format(usage.total)} in ${usage.calls} calls, about ${usage.percent(usage.total).toFixed(1)}% of the week${sprint.share === 100 ? '' : `, from this repository's ${sprint.share}%`}.`,
      ...(usage.scoped ? [`Every project on this machine: ${format(usage.everything)} read tokens, about ${usage.percent(usage.everything).toFixed(1)}% of the week.`] : []),
      calibration,
      'Per item, planned against used:',
      ...sprint.items.map((item) => {
        const used = usage.ofItem(item.id);
        return `  ${item.id} ${item.state}: planned ${format(sprint.planned(item))}, used ${format(used.read)}${used.runs ? ` (${used.runs})` : ''}`;
      }),
      'By type, against the run sizes:',
      ...[...usage.byType()].map(([type, measured]) => {
        const size = sprint.runSizes.get(type);
        return `  ${type}: runs ${measured.runs}, median ${format(measured.median)}, largest ${format(measured.largest)}${size ? `; standard ${format(size.standard)}, cap ${format(size.cap)}` : '; no run size'}`;
      }),
      `Over their cap: ${
        usage.overCap
          .slice(0, Retrospective.LISTED)
          .map((run) => `${SprintUsage.label(run)} ${format(run.read)}`)
          .join('; ') || 'none'
      }.`,
      `Runs with a context past ${wide / 1000}k: ${usage.wide.length}${widest ? `; widest ${SprintUsage.label(widest)} at ${format(widest.peak)}` : ''}.`,
      `Most agents at once: ${usage.peakAgents}.`,
      `Busiest day: ${busiest ? `${busiest[0]} with ${format(busiest[1])}, ${usage.percent(busiest[1]).toFixed(1)}% of the week` : 'none'}.`,
      `Fable runs: ${usage.fable.runs}, ${format(usage.fable.read)}.`,
    ];
  }
}

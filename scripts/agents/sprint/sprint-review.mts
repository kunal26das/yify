import type {Release} from './sprint-evidence.mts';
import {SprintRecord} from './sprint-record.mts';
import type {PlanItem} from './sprint-record.mts';
import {SprintUsage} from './sprint-usage.mts';
import {TokenCount} from './token-count.mts';

export interface ReviewInput {
  sprint: SprintRecord;
  usage: SprintUsage;
  commits: readonly string[];
  released: readonly Release[] | null;
  runRecords: readonly string[] | null;
}

export class SprintReview {
  static readonly LISTED = 12;

  static report({sprint, usage, commits, released, runRecords}: ReviewInput): string[] {
    if (!sprint.window) {
      throw new Error('The sprint has no window to review');
    }
    const format = TokenCount.format;
    const clock = sprint.settings.clock;
    const some = <Entry,>(list: readonly Entry[], show: (entry: Entry) => string): string[] => {
      const rest = list.length - SprintReview.LISTED;
      return [...list.slice(0, SprintReview.LISTED).map(show), ...(rest > 0 ? [`  and ${rest} more`] : [])];
    };
    const row = (item: PlanItem) => `  ${item.id} ${item.state}: ${item.item}${item.evidence ? ` (${item.evidence})` : ''}`;
    const finished = sprint.items.filter((item) => SprintRecord.FINISHED.includes(item.state));
    const open = sprint.items.filter((item) => SprintRecord.OPEN.includes(item.state));
    const dropped = sprint.items.filter((item) => item.state === 'dropped');
    const bare = finished.filter((item) => item.evidence === '');
    return [
      `Sprint ${SprintRecord.label(sprint.number)} review, ${clock.stamp(sprint.window.start)} to ${clock.stamp(sprint.window.end)}.`,
      `Goal: ${sprint.goal}`,
      `Finished: ${finished.length} of ${sprint.items.length} items.`,
      ...finished.map(row),
      ...(open.length > 0 ? ['Not finished, so first in the next plan:', ...open.map(row)] : []),
      ...(dropped.length > 0 ? ['Dropped:', ...dropped.map(row)] : []),
      ...(bare.length > 0 ? [`Finished without evidence: ${bare.map((item) => item.id).join(', ')}.`] : []),
      ...(released
        ? [`Released in the window: ${released.map((release) => `${release.version} (${release.build ? `build ${release.build}, ` : ''}${release.day})`).join(', ') || 'nothing'}.`]
        : []),
      `Commits in the window: ${commits.length}.`,
      ...some(commits, (commit) => `  ${commit}`),
      ...(runRecords ? [`Run records dated in the window: ${runRecords.length}.`, ...some(runRecords, (name) => `  ${name}`)] : []),
      `Runs without an item: ${usage.untagged.length}, ${format(usage.lanes.get('Reserve') ?? 0)}.`,
      ...some(usage.untagged, (run) => `  ${SprintUsage.label(run)} ${format(run.read)}`),
    ];
  }
}

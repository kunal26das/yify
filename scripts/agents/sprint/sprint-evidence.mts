import {existsSync, readdirSync} from 'node:fs';
import type {Git, ReleaseSource} from './sprint-settings.mts';
import type {SprintClock, SprintWindow} from './sprint-clock.mts';

export interface Release {
  version: string;
  build: string;
  day: string;
}

export class SprintEvidence {
  static commits(window: SprintWindow, git: Git): string[] {
    return git(['log', '--first-parent', `--since=${window.start.toISOString()}`, `--until=${window.end.toISOString()}`, '--format=%h %s'])
      .split('\n')
      .filter(Boolean);
  }

  static within(day: string, window: SprintWindow, clock: SprintClock): boolean {
    return day >= clock.day(window.start) && day <= clock.day(window.end);
  }

  static released(changelog: string, window: SprintWindow, clock: SprintClock, source: ReleaseSource): Release[] {
    return [...changelog.matchAll(source.pattern)]
      .map((match) => ({version: match.groups?.version ?? '', build: match.groups?.build ?? '', day: match.groups?.day ?? ''}))
      .filter((release) => release.version !== '' && SprintEvidence.within(release.day, window, clock));
  }

  static runRecords(dir: string, window: SprintWindow, clock: SprintClock): string[] {
    if (!existsSync(dir)) {
      return [];
    }
    return readdirSync(dir)
      .filter((name) => /^\d{4}-\d{2}-\d{2}-.+\.md$/.test(name))
      .filter((name) => SprintEvidence.within(name.slice(0, 10), window, clock))
      .sort();
  }
}

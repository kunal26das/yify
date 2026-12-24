import type {EpisodeRelease} from '@/core/domain/catalog';
import {episodeCode} from '../titleModel';

export const NEW_RELEASES = 'New releases';

export function latestEpisodeLabel(show: {latestEpisode: Pick<EpisodeRelease, 'season' | 'episode'>}): string {
  const {season, episode} = show.latestEpisode;
  if (season === 0 && episode === 0) return NEW_RELEASES;
  return `Latest ${episodeCode(show.latestEpisode)}`;
}

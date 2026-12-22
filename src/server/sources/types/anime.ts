export type AnimeCategory = 'all' | 'english' | 'non-english' | 'raw' | 'music-video';

export interface AnimeRelease {
  id: `nyaa:${number}`;
  title: string;
  category: Exclude<AnimeCategory, 'all'>;
  uploadedAt: Date;
  size: string;
  seeds: number;
  peers: number;
  downloadCount: number;
}

export interface ListAnimeParams {
  query?: string;
  category?: AnimeCategory;
}

export interface ListAnimeResult {
  releases: AnimeRelease[];
  limit: number;
}

export interface AnimeRepository {
  listAnime(params: ListAnimeParams, signal?: AbortSignal): Promise<ListAnimeResult>;
}

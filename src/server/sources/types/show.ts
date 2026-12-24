export interface ShowEpisode {
  id: number;
  title: string;
  season: number;
  episode: number;
  seeds: number;
  peers: number;
  sizeBytes: number;
  magnetUrl: string;
  releasedAt: Date;
  thumbnailUrl?: string;
}

export interface Show {
  imdbId: string;
  imdbCode: string;
  title: string;
  episodeCount: number;
  latestEpisode: ShowEpisode;
  thumbnailUrl?: string;
  updatedAt: Date;
}

export interface ListShowsParams {
  page: number;
  limit?: number;
  imdbId?: string;
}

export interface ListShowsResult {
  shows: Show[];
  pageNumber: number;
  hasMore: boolean;
}

export interface ShowRepository {
  listShows(params: ListShowsParams): Promise<ListShowsResult>;
  listEpisodes(imdbId: string): Promise<ShowEpisode[]>;
}

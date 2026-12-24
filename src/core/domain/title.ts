import type {MovieGenre} from './catalog';
import type {MediaType, TitleKey} from './keys';

export interface TitleSummary {
  key: TitleKey;
  type: MediaType;
  id: number;
  slug: string;
  title: string;
  originalTitle: string;
  year: number | null;
  releaseDate: string | null;
  overview: string;
  posterPath: string | null;
  backdropPath: string | null;
  rating: number | null;
  voteCount: number | null;
  genres: MovieGenre[];
  originalLanguage: string;
}

export type VideoType = 'Trailer' | 'Teaser' | 'Clip' | 'Featurette' | 'Behind the Scenes' | 'Bloopers' | 'Opening Credits';

export interface Video {
  key: string;
  type: VideoType;
  name: string;
  official: boolean;
  language: string | null;
  publishedAt: string | null;
}

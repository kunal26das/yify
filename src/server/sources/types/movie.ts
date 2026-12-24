export type Quality = '' | '480p' | '720p' | '1080p' | '1080p.x265' | '2160p' | '3D';

export type SortBy = 'date_added' | 'title' | 'year' | 'rating' | 'download_count' | 'like_count' | 'seeds' | 'peers';

export type OrderBy = 'desc' | 'asc';

export type Genre = '' | 'action' | 'adventure' | 'animation' | 'comedy' | 'crime' | 'documentary' | 'drama' | 'fantasy'
  | 'horror' | 'mystery' | 'romance' | 'sci-fi' | 'thriller' | 'war' | 'western';

export interface Movie {
  id: number;
  imdbCode: string;
  title: string;
  titleLong: string;
  year: number;
  rating: number;
  runtimeMinutes: number;
  genres: string[];
  summary: string;
  language: string;
  mpaRating: string;
  posterUrls: string[];
  backgroundImageUrl?: string;
  ytTrailerCode?: string;
  thumbnailUrls?: string[];
}

export interface CastMember {
  name: string;
  character: string;
  imdbCode?: string;
  imageUrl?: string;
}

export interface Torrent {
  url: string;
  hash: string;
  quality: string;
  type: string;
  videoCodec: string;
  bitDepth: string;
  audioChannels: string;
  seeds: number;
  peers: number;
  size: string;
  sizeBytes: number;
  uploadedAt: Date;
}

export interface MovieDetails extends Movie {
  descriptionIntro?: string;
  descriptionFull: string;
  synopsis: string;
  ytTrailerCode: string;
  likeCount?: number;
  downloadCount?: number;
  screenshotUrls: string[];
  screenshotThumbUrls: string[];
  cast: CastMember[];
  torrents: Torrent[];
}

export interface ParentalGuide {
  type: string;
  text: string;
}

export interface ListMoviesParams {
  page: number;
  limit?: number;
  query?: string;
  quality?: Quality;
  minimum_rating?: number;
  genre?: Genre;
  sort_by?: SortBy;
  order_by?: OrderBy;
}

export interface ListMoviesResult {
  movies: Movie[];
  pageNumber: number;
  movieCount: number;
  hasMore: boolean;
}

export interface MovieRepository {
  listMovies(params: ListMoviesParams): Promise<ListMoviesResult>;
  getMovieDetails(movieId: number): Promise<MovieDetails>;
  getMovieSuggestions(movieId: number): Promise<Movie[]>;
  getMovieParentalGuides(movieId: number): Promise<ParentalGuide[]>;
}

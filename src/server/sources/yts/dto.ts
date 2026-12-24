export interface YtsMetaDto {
  server_time?: number;
  server_timezone?: string;
  api_version: number;
  execution_time: string;
}

export interface YtsApiResponse<TData> {
  status: 'ok' | 'error';
  status_message: string;
  data: TData;
  '@meta'?: YtsMetaDto;
}

export interface YtsTorrentDto {
  url: string;
  hash: string;
  quality: string;
  type: string;
  is_repack: string;
  video_codec: string;
  bit_depth: string;
  audio_channels: string;
  seeds: number;
  peers: number;
  size: string;
  size_bytes: number;
  date_uploaded: string;
  date_uploaded_unix: number;
}

export interface YtsCastMemberDto {
  name: string;
  character_name: string;
  url_small_image?: string;
  imdb_code?: string;
}

export interface YtsMovieDto {
  id: number;
  url: string;
  imdb_code: string;
  title: string;
  title_english: string;
  title_long: string;
  slug: string;
  year: number;
  rating: number;
  runtime: number;
  genres: string[];
  summary: string;
  description_full: string;
  synopsis: string;
  yt_trailer_code: string;
  language: string;
  mpa_rating: string;
  background_image: string;
  background_image_original: string;
  small_cover_image: string;
  medium_cover_image: string;
  large_cover_image: string;
  torrents: YtsTorrentDto[];
  date_uploaded: string;
  date_uploaded_unix: number;
  state?: string;
  like_count?: number;
  download_count?: number;
  description_intro?: string;
  medium_screenshot_image1?: string;
  medium_screenshot_image2?: string;
  medium_screenshot_image3?: string;
  large_screenshot_image1?: string;
  large_screenshot_image2?: string;
  large_screenshot_image3?: string;
  cast?: YtsCastMemberDto[];
}

export interface YtsParentalGuideDto {
  type: string;
  parental_guide_text: string;
}

export interface YtsListMoviesData {
  movie_count: number;
  limit: number;
  page_number: number;
  movies: YtsMovieDto[];
}

export interface YtsMovieDetailsData {
  movie: YtsMovieDto;
}

export interface YtsMovieSuggestionsData {
  movie_count: number;
  movies: YtsMovieDto[];
}

export interface YtsMovieParentalGuidesData {
  parental_guide_count: number;
  parental_guides: YtsParentalGuideDto[];
}

export type YtsListMoviesResponse = YtsApiResponse<YtsListMoviesData>;

export type YtsMovieDetailsResponse = YtsApiResponse<YtsMovieDetailsData>;

export type YtsMovieSuggestionsResponse = YtsApiResponse<YtsMovieSuggestionsData>;

export type YtsMovieParentalGuidesResponse = YtsApiResponse<YtsMovieParentalGuidesData>;

export const YtsEndpoint = {
  ListMovies: 'list_movies.json',
  MovieDetails: 'movie_details.json',
  MovieSuggestions: 'movie_suggestions.json',
  MovieParentalGuides: 'movie_parental_guides.json',
} as const;

export type YtsEndpointFile = typeof YtsEndpoint[keyof typeof YtsEndpoint];

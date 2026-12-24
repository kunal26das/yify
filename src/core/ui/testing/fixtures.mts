import type {EntryKey, MediaType} from '@/core/domain/keys';
import type {Provider} from '@/core/domain/providers';
import type {TitleSummary} from '@/core/domain/title';
import type {MediaCardItem} from '@/core/navigation/hrefs';

export type TitleFixtureFields = Omit<TitleSummary, 'genres'> & {genreIds: number[]};

export interface TitleFixture {
  kind: 'title';
  title: TitleFixtureFields;
}

export type EntryFixture = Extract<MediaCardItem, {kind: 'entry'}>;

export function title(id: number, name: string, year: number | null, overrides: Partial<TitleFixtureFields> = {}): TitleFixture {
  const type: MediaType = overrides.type ?? 'movie';
  return {
    kind: 'title',
    title: {
      key: `${type}:${id}`,
      type,
      id,
      slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
      title: name,
      originalTitle: name,
      year,
      releaseDate: null,
      overview: '',
      posterPath: '/abcdefghijk.jpg',
      backdropPath: null,
      rating: 7.84,
      voteCount: 1200,
      genreIds: [],
      originalLanguage: 'en',
      ...overrides,
    },
  };
}

export function entry(key: EntryKey, name: string, year: number | null = null, posterPath: string | null = null): EntryFixture {
  return {kind: 'entry', key, snapshot: {title: name, year, posterPath, slug: ''}};
}

export const PROVIDER: Provider = {id: 8, name: 'Netflix', logoPath: '/netflixlogo.jpg', priority: 1};

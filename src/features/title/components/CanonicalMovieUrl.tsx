import {useFocusEffect, useLocalSearchParams, useNavigation} from 'expo-router';
import {useCallback} from 'react';
import type {TitleKey} from '@/core/domain/keys';
import {titleHref} from '@/core/navigation/hrefs';

const MOVIE_PREFIX = '/title/movie/';

export function canonicalMovieSegment(titleKey: TitleKey, slug: string, raw: string | string[] | undefined): string | null {
  const canonical = titleHref(titleKey, slug).slice(MOVIE_PREFIX.length);
  const current = Array.isArray(raw) ? raw[0] : raw;
  return current === canonical ? null : canonical;
}

export function CanonicalMovieUrl({titleKey, slug}: {titleKey: TitleKey; slug: string}): null {
  const params = useLocalSearchParams<{id?: string | string[]}>();
  const navigation = useNavigation<{setParams(params: {id: string}): void}>();
  const segment = canonicalMovieSegment(titleKey, slug, params.id);
  useFocusEffect(useCallback(() => {
    if (segment !== null) navigation.setParams({id: segment});
  }, [navigation, segment]));
  return null;
}

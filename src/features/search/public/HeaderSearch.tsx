import {useGlobalSearchParams, usePathname, useRouter} from 'expo-router';
import type {JSX} from 'react';
import {useEffect, useRef} from 'react';
import type {TextInputInstance} from 'react-native';
import {StyleSheet, View} from 'react-native';
import {normalizeSearchQuery} from '@/core/api/endpoints';
import {searchHref} from '@/core/navigation/hrefs';
import {searchUrlCodec} from '@/core/navigation/searchUrl';
import {SearchField} from '@/core/ui/components/SearchField';
import {useHydrated, useWindowClass} from '@/core/ui/layout/useWindowClass';
import {commitHeaderQuery, requestSearchFocus, useRegisteredQuery} from '../headerQuery';
import {useLiveQuery} from '../hooks/useLiveQuery';
import {rememberSearch} from '../hooks/useRecentSearches';
import {focusSearchInput, resultKeyHandlers, useSlashShortcut} from '../platform/keyboard';

const SEARCH_PATH = searchHref({});

export function HeaderSearch(): JSX.Element {
  const router = useRouter();
  const windowClass = useWindowClass();
  const registered = useRegisteredQuery();
  const pathname = usePathname();
  const params = useGlobalSearchParams();
  const hydrated = useHydrated();
  const routeQuery = hydrated && pathname === SEARCH_PATH ? searchUrlCodec.parse(params).q : null;
  const inputRef = useRef<TextInputInstance>(null);
  const restoreFocus = useRef(false);

  const send = (q: string) => {
    if (commitHeaderQuery(q)) return;
    if (normalizeSearchQuery(q).length === 0) return;
    restoreFocus.current = inputRef.current?.isFocused() ?? false;
    router.navigate(searchHref({q}));
  };
  const live = useLiveQuery(registered ?? routeQuery, send);

  useEffect(() => {
    if (registered === null || !restoreFocus.current) return;
    restoreFocus.current = false;
    focusSearchInput(inputRef.current, false);
  }, [registered]);

  useSlashShortcut(() => {
    if (windowClass === 'expanded') {
      focusSearchInput(inputRef.current, true);
      return;
    }
    if (requestSearchFocus()) return;
    router.navigate(searchHref({}));
  });

  const submit = (text: string) => {
    live.submit(text);
    rememberSearch(text);
  };

  return (
    <View {...resultKeyHandlers()} style={styles.field}>
      <SearchField variant="header" value={live.text} onChangeText={live.onChangeText} onSubmit={submit} inputRef={inputRef}/>
    </View>
  );
}

const styles = StyleSheet.create({
  field: {flexDirection: 'row', flexGrow: 1, flexShrink: 1, minWidth: 0},
});

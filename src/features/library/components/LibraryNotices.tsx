import {StyleSheet, View} from 'react-native';
import type {LibraryUiState} from '@/core/storage/keys';
import {useStore} from '@/core/store/createStore';
import {IconButton} from '@/core/ui/components/IconButton';
import {ListItem} from '@/core/ui/components/ListItem';
import {useTheme} from '@/core/ui/theme/useTheme';
import {useSession} from '@/features/account/public/session';
import {hideSignInRow, libraryUiStore} from '../stores/uiStore';

export const SIGN_IN_ROW = 'Sign in to sync your library across devices';
export const HIDE_SIGN_IN_ROW = 'Hide sign-in suggestion';

function selectHidden(state: LibraryUiState): boolean {
  return state.signInRowHidden;
}

export function LibraryNotices() {
  const theme = useTheme();
  const session = useSession();
  const signInHidden = useStore(libraryUiStore, selectHidden);
  const showSignIn = session.ready && session.available && session.account === null && !signInHidden;
  if (!showSignIn) return null;
  return (
    <View style={[styles.column, {paddingBottom: theme.space.xs}]}>
      <View style={[styles.row, {marginHorizontal: -theme.space.lg}]}>
        <View style={styles.grow}>
          <ListItem headline={SIGN_IN_ROW} trailing={{kind: 'chevron'}} href="/you"/>
        </View>
        <IconButton icon="close" label={HIDE_SIGN_IN_ROW} onPress={hideSignInRow}/>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  column: {alignSelf: 'stretch'},
  row: {flexDirection: 'row', alignItems: 'center'},
  grow: {flex: 1, minWidth: 0},
});

import {StyleSheet, View} from 'react-native';
import type {LibraryUiState} from '@/core/storage/keys';
import {useStore} from '@/core/store/createStore';
import {IconButton} from '@/core/ui/components/IconButton';
import {ListItem} from '@/core/ui/components/ListItem';
import {useTheme} from '@/core/ui/theme/useTheme';
import {useSession} from '@/features/account/public/session';
import {retryLegacyResolution, useLegacyMigrationStatus} from '../public/migration';
import {hideSignInRow, libraryUiStore} from '../stores/uiStore';
import {LibraryBanner} from './LibraryBanner';

export const SIGN_IN_ROW = 'Sign in to sync your library across devices';
export const HIDE_SIGN_IN_ROW = 'Hide sign-in suggestion';
export const TRY_AGAIN = 'Try again';

export function migrationMessage(unresolved: number): string {
  const matched = unresolved === 1
    ? "1 title couldn't be matched; it's kept under its old name."
    : `${unresolved.toLocaleString('en-US')} titles couldn't be matched; they're kept under their old names.`;
  return `Your library moved to the new catalog. ${matched}`;
}

function selectHidden(state: LibraryUiState): boolean {
  return state.signInRowHidden;
}

export function LibraryNotices() {
  const theme = useTheme();
  const session = useSession();
  const signInHidden = useStore(libraryUiStore, selectHidden);
  const migration = useLegacyMigrationStatus();
  const showSignIn = session.ready && session.available && session.account === null && !signInHidden;
  if (!showSignIn && !migration.noticeVisible) return null;
  return (
    <View style={[styles.column, {gap: theme.space.sm, paddingBottom: theme.space.xs}]}>
      {migration.noticeVisible ? (
        <LibraryBanner
          icon="info"
          message={migrationMessage(migration.unresolved)}
          action={{label: TRY_AGAIN, onPress: retryLegacyResolution}}
          onDismiss={migration.dismissNotice}
        />
      ) : null}
      {showSignIn ? (
        <View style={[styles.row, {marginHorizontal: -theme.space.lg}]}>
          <View style={styles.grow}>
            <ListItem headline={SIGN_IN_ROW} trailing={{kind: 'chevron'}} href="/you"/>
          </View>
          <IconButton icon="close" label={HIDE_SIGN_IN_ROW} onPress={hideSignInRow}/>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  column: {alignSelf: 'stretch'},
  row: {flexDirection: 'row', alignItems: 'center'},
  grow: {flex: 1, minWidth: 0},
});

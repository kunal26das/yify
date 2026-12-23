import {Redirect} from 'expo-router';
import {useState} from 'react';
import {ScrollView, StyleSheet, View} from 'react-native';
import {APP_NAME} from '@/core/config/app';
import {STATIC_PAGE_NAMES, staticPageTitle} from '@/core/config/seo';
import {Avatar} from '@/core/ui/components/Avatar';
import {Button} from '@/core/ui/components/Button';
import {useConfirm} from '@/core/ui/components/ConfirmDialog';
import {ListItem} from '@/core/ui/components/ListItem';
import {ScreenScaffold} from '@/core/ui/components/ScreenScaffold';
import {Sheet} from '@/core/ui/components/Sheet';
import {Skeleton} from '@/core/ui/components/Skeleton';
import {showSnackbar} from '@/core/ui/components/SnackbarHost';
import {Text} from '@/core/ui/components/Text';
import {TopAppBar} from '@/core/ui/components/TopAppBar';
import {useTheme} from '@/core/ui/theme/useTheme';
import {importV1Again, useSyncStatus, useV1ImportStatus} from '@/features/sync/public/sync';
import {SyncStatusLine} from '../components/SyncStatusLine';
import {accountDisplayName} from '../public/AccountCard';
import type {DeleteAccountResult} from '../public/deletion';
import {cancelBrowserConfirmation, deleteAccount, finishAccountDeletion, useConfirmingInBrowser, useDeletionIncomplete} from '../public/deletion';
import {useSession} from '../public/session';
import {signOut} from '../public/signOut';

export const ACCOUNT_COPY = {
  importTitle: `Import data from ${APP_NAME} 1.x`,
  importBody: `Copies your watchlist, lists, diary and history from the older ${APP_NAME} app on this account. Items already here are kept.`,
  importing: 'Importing…',
  imported: `Imported your data from ${APP_NAME} 1.x.`,
  importFailed: "Couldn't import your data. Try again.",
  signOut: 'Sign out',
  signOutTitle: 'Sign out?',
  signOutMessage: `Your watchlist, diary, lists and settings stay saved to your ${APP_NAME} account and come back when you sign in again. They will be removed from this device.`,
  signedOut: 'Signed out',
  signOutFailed: "Couldn't sign out. Try again.",
  cancel: 'Cancel',
  deleteAccount: 'Delete account',
  deleteTitle: 'Delete your account?',
  deleteBody: `This permanently deletes your ${APP_NAME} account and the watchlist, diary, lists, history and settings saved to it, on our servers and on this device.`,
  deletePlus: `If you have ${APP_NAME} Plus, deleting your account does not cancel it. Cancel your subscription first.`,
  deleting: 'Deleting…',
  confirmingInBrowser: 'Continue in your browser…',
  deleted: 'Your account was deleted.',
  deleteFailed: "Couldn't delete your account. Try again.",
  finishDeleting: 'Finish deleting account',
} as const;

function deleteLabel(deleting: boolean, confirmingInBrowser: boolean): string {
  if (confirmingInBrowser) return ACCOUNT_COPY.confirmingInBrowser;
  return deleting ? ACCOUNT_COPY.deleting : ACCOUNT_COPY.deleteAccount;
}

function reportDeletion(result: DeleteAccountResult): void {
  if (result === 'deleted') showSnackbar({message: ACCOUNT_COPY.deleted});
  else if (result !== 'cancelled') showSnackbar({message: ACCOUNT_COPY.deleteFailed, tone: 'error'});
}

function AccountBody({account}: {account: {name: string | null; email: string | null; photoUrl: string | null}}) {
  const theme = useTheme();
  const confirm = useConfirm();
  const status = useSyncStatus();
  const v1Import = useV1ImportStatus();
  const incomplete = useDeletionIncomplete();
  const confirmingInBrowser = useConfirmingInBrowser();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const name = accountDisplayName(account);
  const showFinish = incomplete || status.state === 'deleted';

  const runImport = async () => {
    const result = await importV1Again();
    showSnackbar(result === 'ok' ? {message: ACCOUNT_COPY.imported} : {message: ACCOUNT_COPY.importFailed, tone: 'error'});
  };

  const askSignOut = () => confirm({
    title: ACCOUNT_COPY.signOutTitle,
    message: ACCOUNT_COPY.signOutMessage,
    confirmLabel: ACCOUNT_COPY.signOut,
    cancelLabel: ACCOUNT_COPY.cancel,
    onConfirm: () => {
      signOut().then(
        () => showSnackbar({message: ACCOUNT_COPY.signedOut}),
        () => showSnackbar({message: ACCOUNT_COPY.signOutFailed, tone: 'error'}),
      );
    },
  });

  const runDelete = async () => {
    setDeleting(true);
    const result = await deleteAccount();
    setDeleting(false);
    if (result === 'cancelled') return;
    setDialogOpen(false);
    reportDeletion(result);
  };

  const runFinish = async () => {
    setFinishing(true);
    const result = await finishAccountDeletion();
    setFinishing(false);
    reportDeletion(result);
  };

  return (
    <ScrollView contentContainerStyle={{paddingVertical: theme.space.lg, gap: theme.space.sm}}>
      <View style={[styles.header, {gap: theme.space.lg, paddingHorizontal: theme.space.lg}]}>
        <Avatar name={name} photoUrl={account.photoUrl} size={56} decorative/>
        <View style={styles.texts}>
          <Text variant="titleMedium" numberOfLines={1}>{name}</Text>
          {account.email ? <Text variant="bodyMedium" color="onSurfaceVariant" numberOfLines={1}>{account.email}</Text> : null}
        </View>
      </View>
      <View style={{paddingHorizontal: theme.space.lg}}>
        <SyncStatusLine status={status} manual/>
      </View>
      <View style={{paddingTop: theme.space.sm}}>
        <ListItem
          headline={ACCOUNT_COPY.importTitle}
          supporting={ACCOUNT_COPY.importBody}
          leading={{kind: 'icon', icon: 'history'}}
          trailing={v1Import.running ? {kind: 'text', text: ACCOUNT_COPY.importing} : {kind: 'none'}}
          disabled={v1Import.running}
          onPress={() => void runImport()}
        />
        <ListItem headline={ACCOUNT_COPY.signOut} leading={{kind: 'icon', icon: 'logout'}} onPress={askSignOut}/>
        {showFinish ? (
          <ListItem
            headline={finishing ? ACCOUNT_COPY.deleting : ACCOUNT_COPY.finishDeleting}
            leading={{kind: 'icon', icon: 'delete'}}
            destructive
            disabled={finishing}
            onPress={() => void runFinish()}
          />
        ) : (
          <ListItem headline={ACCOUNT_COPY.deleteAccount} leading={{kind: 'icon', icon: 'delete'}} destructive onPress={() => setDialogOpen(true)}/>
        )}
      </View>
      <Sheet
        open={dialogOpen}
        onClose={() => {
          if (!deleting) setDialogOpen(false);
        }}
        dismissible={!deleting}
        title={ACCOUNT_COPY.deleteTitle}
        presentation="dialog"
        footer={(
          <>
            <Button
              variant="text"
              label={ACCOUNT_COPY.cancel}
              disabled={deleting && !confirmingInBrowser}
              onPress={() => (confirmingInBrowser ? cancelBrowserConfirmation() : setDialogOpen(false))}
            />
            <Button
              variant="destructive"
              label={deleteLabel(deleting, confirmingInBrowser)}
              loading={deleting}
              onPress={() => void runDelete()}
            />
          </>
        )}
      >
        <View style={{gap: theme.space.md}}>
          <Text variant="bodyMedium">{ACCOUNT_COPY.deleteBody}</Text>
          <Text variant="bodyMedium">{ACCOUNT_COPY.deletePlus}</Text>
        </View>
      </Sheet>
    </ScrollView>
  );
}

export function AccountSettingsScreen() {
  const theme = useTheme();
  const session = useSession();
  const title = STATIC_PAGE_NAMES.account;
  if (session.ready && session.account === null) return <Redirect href="/you"/>;
  return (
    <ScreenScaffold title={title} documentTitle={staticPageTitle('account')} width="reading" topBar={<TopAppBar variant="small" title={title} back/>}>
      {session.account === null ? (
        <View style={[styles.header, {gap: theme.space.lg, padding: theme.space.lg}]} aria-busy>
          <Skeleton shape="circle" width={56}/>
          <View style={styles.texts}>
            <Skeleton shape="text" width="60%" lines={2}/>
          </View>
        </View>
      ) : (
        <AccountBody account={session.account}/>
      )}
    </ScreenScaffold>
  );
}

const styles = StyleSheet.create({
  header: {flexDirection: 'row', alignItems: 'center'},
  texts: {flex: 1, minWidth: 0},
});

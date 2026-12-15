import {ScrollView} from 'react-native';
import {STATIC_PAGE_NAMES, staticPageTitle} from '@/core/config/seo';
import {ScreenScaffold} from '@/core/ui/components/ScreenScaffold';
import {TopAppBar} from '@/core/ui/components/TopAppBar';
import {useTheme} from '@/core/ui/theme/useTheme';
import {SettingsList} from '../public/SettingsList';

export function SettingsScreen() {
  const theme = useTheme();
  const title = STATIC_PAGE_NAMES.settings;
  return (
    <ScreenScaffold title={title} documentTitle={staticPageTitle('settings')} width="reading" topBar={<TopAppBar variant="small" title={title} back/>}>
      <ScrollView contentContainerStyle={{paddingBottom: theme.space.xl}}>
        <SettingsList/>
      </ScrollView>
    </ScreenScaffold>
  );
}

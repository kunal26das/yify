import {ScrollView, View} from 'react-native';
import {STATIC_PAGE_NAMES, staticPageTitle} from '@/core/config/seo';
import {ScreenScaffold} from '@/core/ui/components/ScreenScaffold';
import {TopAppBar} from '@/core/ui/components/TopAppBar';
import {useTheme} from '@/core/ui/theme/useTheme';
import {AccountCard} from '@/features/account/public/AccountCard';
import {AnimeEntry} from '@/features/anime/public/AnimeEntry';
import {SettingsList} from '@/features/settings/public/SettingsList';
import {PlusCard} from '../components/PlusCard';

export function YouScreen() {
  const theme = useTheme();
  const title = STATIC_PAGE_NAMES.you;
  return (
    <ScreenScaffold title={title} documentTitle={staticPageTitle('you')} width="reading" topBar={<TopAppBar variant="small" title={title}/>}>
      <ScrollView contentContainerStyle={{paddingTop: theme.space.lg, paddingBottom: theme.space.xl}}>
        <View style={{paddingHorizontal: theme.space.lg, gap: theme.space.lg}}>
          <AccountCard/>
          <PlusCard/>
        </View>
        <AnimeEntry/>
        <SettingsList/>
      </ScrollView>
    </ScreenScaffold>
  );
}

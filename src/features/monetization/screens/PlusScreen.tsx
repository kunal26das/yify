import {useLocalSearchParams} from 'expo-router';
import {ScrollView} from 'react-native';
import {PLUS_NAME} from '@/core/config/app';
import {staticPageTitle} from '@/core/config/seo';
import {ScreenScaffold} from '@/core/ui/components/ScreenScaffold';
import {TopAppBar} from '@/core/ui/components/TopAppBar';
import {useHydrated} from '@/core/ui/layout/useWindowClass';
import {PlusOffer} from '../components/PlusOffer';
import {placementFromSource} from '../plus/placement';

export function PlusScreen() {
  const {source} = useLocalSearchParams<{source?: string | string[]}>();
  const placement = placementFromSource(useHydrated() ? source : undefined);
  return (
    <ScreenScaffold
      title={PLUS_NAME}
      documentTitle={staticPageTitle('plus')}
      width="reading"
      heading="screen"
      topBar={<TopAppBar variant="small" title={PLUS_NAME} back/>}
    >
      <ScrollView>
        <PlusOffer placement={placement} container="page"/>
      </ScrollView>
    </ScreenScaffold>
  );
}

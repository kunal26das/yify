import {usePathname, useSegments} from 'expo-router';
import type {BottomTabBarProps} from 'expo-router/js-tabs';
import type {JSX} from 'react';
import {useEffect} from 'react';
import {trackScreen} from '@/core/platform/telemetry/events';
import {AdaptiveNavigation} from '@/core/ui/navigation/AdaptiveNavigation';
import {useSession} from '@/features/account/public/session';
import {usePlus} from '@/features/monetization/public/plus';
import {HeaderSearch} from '@/features/search/public/HeaderSearch';
import {headerAccount} from '../headerAccount';
import {useHeaderLinks} from '../headerLinks';
import {screenNameForSegments, screenViewPath} from '../screenNames';

export function AppTabBar(props: BottomTabBarProps): JSX.Element {
  const session = useSession();
  const {entitlement} = usePlus();
  const screen = screenNameForSegments(useSegments());
  const pathname = usePathname();
  const extraLinks = useHeaderLinks(pathname);
  const viewPath = screenViewPath(pathname);
  useEffect(() => {
    if (screen !== null) trackScreen(screen);
  }, [screen, viewPath]);
  return (
    <AdaptiveNavigation
      {...props}
      headerSearch={<HeaderSearch/>}
      account={headerAccount(session)}
      youBadge={entitlement.billingIssue ? 'billing' : 'none'}
      extraLinks={extraLinks}
    />
  );
}

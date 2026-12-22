import type {JSX} from 'react';
import {StyleSheet, View} from 'react-native';
import {Badge} from '@/core/ui/components/Badge';
import {Button} from '@/core/ui/components/Button';
import {Icon} from '@/core/ui/components/Icon';
import {ListItem} from '@/core/ui/components/ListItem';
import {Skeleton} from '@/core/ui/components/Skeleton';
import {Heading, Text} from '@/core/ui/components/Text';
import {Touchable} from '@/core/ui/components/Touchable';
import type {IconName} from '@/core/ui/icons/glyphs';
import {useWindowClass} from '@/core/ui/layout/useWindowClass';
import {useTheme} from '@/core/ui/theme/useTheme';
import {HERO_IS_PAGE_HEADING_WHEN_EXPANDED} from '../platform/heroHeading';
import {linkProps} from '../platform/links';
import type {PlusFeature} from '../plus/benefits';
import {orderedFeatures} from '../plus/benefits';
import {offerLabel, PLUS_COPY, subscribeLabel} from '../plus/copy';
import {perMonthLabel} from '../plus/offers';
import type {PlusOffer as Offer} from '../plus/plusMachine';
import type {Paywall} from '../plus/usePaywall';
import {usePaywall} from '../plus/usePaywall';
import type {PaywallPlacement} from '../public/types';

export type PlusOfferContainer = 'page' | 'sheet';

export interface PlusOfferProps {
  placement: PaywallPlacement;
  container: PlusOfferContainer;
}

interface SectionProps {
  paywall: Paywall;
}

const FEATURE_ICONS: Readonly<Record<PlusFeature, IconName>> = {
  no_ads: 'workspace_premium',
  unlimited_lists: 'playlist_add_check',
  insights: 'trending_up',
  accent_themes: 'palette',
};

export function PlusOffer({placement, container}: PlusOfferProps) {
  const paywall = usePaywall(placement);
  return <PlusOfferView paywall={paywall} container={container}/>;
}

export function PlusOfferView({paywall, container}: {paywall: Paywall; container: PlusOfferContainer}) {
  const theme = useTheme();
  const member = paywall.status === 'plus';
  return (
    <View style={[styles.root, {gap: theme.space.xl, paddingVertical: theme.space.lg}]}>
      <Hero paywall={paywall} container={container}/>
      <Benefits paywall={paywall}/>
      {member ? <MemberPlan paywall={paywall}/> : <Purchase paywall={paywall}/>}
      <Secondary paywall={paywall}/>
    </View>
  );
}

function Hero({paywall, container}: SectionProps & {container: PlusOfferContainer}) {
  const theme = useTheme();
  const expanded = useWindowClass() === 'expanded';
  const subtitle = paywall.status === 'plus' && paywall.statusLine !== null ? paywall.statusLine : PLUS_COPY.subtitle;
  const variant = expanded ? 'displaySmall' : 'headlineSmall';
  let title: JSX.Element | null = null;
  if (container === 'page') {
    title = expanded && HERO_IS_PAGE_HEADING_WHEN_EXPANDED
      ? <Heading level={1} variant={variant} align="center">{PLUS_COPY.title}</Heading>
      : <Text variant={variant} align="center">{PLUS_COPY.title}</Text>;
  }
  return (
    <View style={[styles.hero, {gap: theme.space.sm, paddingHorizontal: theme.space.lg}]}>
      <Icon name="workspace_premium" size={48} color="primary"/>
      {title}
      <Text variant="bodyLarge" color="onSurfaceVariant" align="center">{subtitle}</Text>
    </View>
  );
}

function Benefits({paywall}: SectionProps) {
  const member = paywall.status === 'plus';
  return (
    <View role="list">
      {orderedFeatures(paywall.mode, paywall.placement).map((feature) => (
        <View key={feature} role="listitem">
          <ListItem
            headline={PLUS_COPY.benefits[feature].headline}
            supporting={PLUS_COPY.benefits[feature].supporting}
            leading={{kind: 'icon', icon: member ? 'check_circle' : FEATURE_ICONS[feature]}}
          />
        </View>
      ))}
    </View>
  );
}

function Message({paywall}: SectionProps) {
  const theme = useTheme();
  if (paywall.message === null) return null;
  const alert = paywall.messageIsAlert;
  return (
    <View
      role={alert ? 'alert' : undefined}
      style={{padding: theme.space.md, borderRadius: theme.shape.medium, backgroundColor: theme.colors[alert ? 'errorContainer' : 'surfaceContainerHigh']}}
    >
      <Text variant="bodyMedium" color={alert ? 'onErrorContainer' : 'onSurface'}>{paywall.message}</Text>
    </View>
  );
}

function Purchase({paywall}: SectionProps) {
  if (paywall.mode === 'play_link') return <PlayLink paywall={paywall}/>;
  if (paywall.mode === 'web_checkout' && !paywall.signedIn) return <WebSignIn paywall={paywall}/>;
  return <StorePlans paywall={paywall}/>;
}

function PlayLink({paywall}: SectionProps) {
  const theme = useTheme();
  return (
    <View style={{gap: theme.space.md, paddingHorizontal: theme.space.lg}}>
      <Message paywall={paywall}/>
      <Button variant="filled" size="large" fullWidth label={PLUS_COPY.webCtaPlay} href={paywall.links.playListing} onPress={paywall.openPlay}/>
      {paywall.signedIn ? (
        <>
          <Text variant="bodySmall" color="onSurfaceVariant">{PLUS_COPY.webRefreshHint}</Text>
          <Button variant="text" label={PLUS_COPY.refresh} onPress={paywall.refresh}/>
        </>
      ) : (
        <Button variant="text" label={PLUS_COPY.webSignIn} onPress={paywall.signIn}/>
      )}
    </View>
  );
}

function WebSignIn({paywall}: SectionProps) {
  const theme = useTheme();
  return (
    <View style={{gap: theme.space.md, paddingHorizontal: theme.space.lg}}>
      <Message paywall={paywall}/>
      <Button variant="filled" size="large" fullWidth label={PLUS_COPY.webSignIn} onPress={paywall.signIn}/>
    </View>
  );
}

function StorePlans({paywall}: SectionProps) {
  const theme = useTheme();
  const selected = paywall.offers.find((offer) => offer.id === paywall.selectedOfferId) ?? null;
  const offered = selected !== null && paywall.offersStatus === 'ready' && paywall.billingAvailable;
  return (
    <View style={{gap: theme.space.lg, paddingHorizontal: theme.space.lg}}>
      <Plans paywall={paywall}/>
      <Message paywall={paywall}/>
      {offered ? (
        <>
          <Button
            variant="filled"
            size="large"
            fullWidth
            label={subscribeLabel(selected)}
            loading={paywall.busy === 'purchasing'}
            disabled={!paywall.canPurchase}
            onPress={paywall.purchase}
          />
          {paywall.disclosure !== null ? <Text variant="bodySmall" color="onSurfaceVariant">{paywall.disclosure}</Text> : null}
          {paywall.mode === 'store' && !paywall.signedIn ? (
            <Text variant="bodySmall" color="onSurfaceVariant">{PLUS_COPY.androidSignedOutNote}</Text>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

function Plans({paywall}: SectionProps) {
  const theme = useTheme();
  if (!paywall.billingAvailable) {
    return paywall.message === null ? <Text variant="bodyMedium" color="onSurfaceVariant">{PLUS_COPY.plansUnavailable}</Text> : null;
  }
  if (paywall.offersStatus === 'empty') {
    return <Text variant="bodyMedium" color="onSurfaceVariant">{PLUS_COPY.plansUnavailable}</Text>;
  }
  if (paywall.offersStatus === 'error') {
    return (
      <View style={[styles.start, {gap: theme.space.sm}]}>
        <Text variant="bodyMedium" color="onSurfaceVariant">{PLUS_COPY.plansUnavailable}</Text>
        <Button variant="tonal" label={PLUS_COPY.tryAgain} onPress={paywall.retryOffers}/>
      </View>
    );
  }
  if (paywall.offersStatus !== 'ready') {
    return (
      <View style={{gap: theme.space.md}}>
        <Skeleton shape="rect" width="100%" height={72} radius="medium"/>
        <Skeleton shape="rect" width="100%" height={72} radius="medium"/>
      </View>
    );
  }
  const locked = paywall.busy !== null || paywall.pending;
  return (
    <View role="radiogroup" aria-label={PLUS_COPY.plansLabel} style={{gap: theme.space.md}}>
      {paywall.offers.map((offer) => (
        <PlanCard
          key={offer.id}
          offer={offer}
          selected={offer.id === paywall.selectedOfferId}
          savings={offer.packageType === 'annual' ? paywall.savingsLabel : null}
          disabled={locked}
          onSelect={() => paywall.select(offer.id)}
        />
      ))}
    </View>
  );
}

function PlanCard({offer, selected, savings, disabled, onSelect}: {offer: Offer; selected: boolean; savings: string | null; disabled: boolean; onSelect: () => void}) {
  const theme = useTheme();
  const label = offerLabel(offer, perMonthLabel(offer));
  return (
    <Touchable
      role="radio"
      aria-checked={selected}
      aria-label={savings === null ? label : `${label}, ${savings}`}
      onPress={onSelect}
      disabled={disabled}
      shape="medium"
      style={[
        styles.plan,
        {
          minHeight: theme.layout.minTouchTarget + theme.space.lg,
          gap: theme.space.md,
          paddingHorizontal: theme.space.lg,
          paddingVertical: theme.space.md,
          borderRadius: theme.shape.medium,
          borderWidth: selected ? 2 : 1,
          borderColor: theme.colors[selected ? 'primary' : 'outline'],
          backgroundColor: theme.colors.surfaceContainerLow,
        },
      ]}
    >
      <View style={[styles.planText, {gap: theme.space.xs}]}>
        <Text variant="titleMedium">{label}</Text>
        {savings === null ? null : <View style={styles.start}><Badge size="large" tone="primary" label={savings}/></View>}
      </View>
      {selected ? <Icon name="check_circle" size={24} filled color="primary"/> : null}
    </Touchable>
  );
}

function MemberPlan({paywall}: SectionProps) {
  const theme = useTheme();
  return (
    <View style={{gap: theme.space.sm}}>
      <ListItem headline={PLUS_COPY.yourPlan} supporting={paywall.statusLine ?? undefined} leading={{kind: 'icon', icon: 'workspace_premium'}}/>
      <View style={[styles.start, {gap: theme.space.sm, paddingHorizontal: theme.space.lg}]}>
        <Message paywall={paywall}/>
        {paywall.links.manage === null ? null : <Button variant="text" label={PLUS_COPY.manage} onPress={paywall.openManage}/>}
        {paywall.mode === 'play_link' ? <Button variant="text" label={PLUS_COPY.refresh} onPress={paywall.refresh}/> : null}
      </View>
    </View>
  );
}

function Secondary({paywall}: SectionProps) {
  const theme = useTheme();
  const restorable = paywall.mode === 'store' || (paywall.mode === 'web_checkout' && paywall.signedIn);
  return (
    <View style={[styles.start, {gap: theme.space.sm, paddingHorizontal: theme.space.lg}]}>
      {restorable ? (
        <View style={[styles.start, {gap: theme.space.xxs}]}>
          <Button
            variant="text"
            label={PLUS_COPY.restore}
            loading={paywall.busy === 'restoring'}
            disabled={!paywall.canRestore}
            onPress={paywall.restore}
          />
          {paywall.mode === 'store' ? (
            <Text variant="bodySmall" color="onSurfaceVariant">{paywall.signedIn ? PLUS_COPY.restoreSignedIn : PLUS_COPY.restoreSignedOut}</Text>
          ) : null}
        </View>
      ) : null}
      <View style={[styles.links, {gap: theme.space.sm}]}>
        <SmallLink label={PLUS_COPY.terms} url={paywall.links.terms}/>
        <SmallLink label={PLUS_COPY.privacy} url={paywall.links.privacy}/>
      </View>
    </View>
  );
}

function SmallLink({label, url}: {label: string; url: string}) {
  const theme = useTheme();
  return (
    <Touchable
      role="link"
      {...linkProps(url)}
      shape="small"
      style={[styles.link, {minHeight: theme.layout.minTouchTarget, paddingHorizontal: theme.space.sm}]}
    >
      <Text variant="bodySmall" color="primary">{label}</Text>
    </Touchable>
  );
}

const styles = StyleSheet.create({
  root: {width: '100%'},
  hero: {alignItems: 'center'},
  start: {alignItems: 'flex-start'},
  plan: {flexDirection: 'row', alignItems: 'center'},
  planText: {flex: 1, minWidth: 0},
  links: {flexDirection: 'row', flexWrap: 'wrap'},
  link: {justifyContent: 'center'},
});

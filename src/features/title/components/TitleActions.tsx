import type {JSX} from 'react';
import type {AccessibilityActionEvent} from 'react-native';
import {StyleSheet, View} from 'react-native';
import {toggleProps} from '@/core/ui/a11y';
import {Button} from '@/core/ui/components/Button';
import {Icon} from '@/core/ui/components/Icon';
import {IconButton} from '@/core/ui/components/IconButton';
import {railGutter} from '@/core/ui/components/Rail';
import {Skeleton} from '@/core/ui/components/Skeleton';
import {Text} from '@/core/ui/components/Text';
import {Touchable} from '@/core/ui/components/Touchable';
import type {IconName} from '@/core/ui/icons/glyphs';
import type {WindowClass} from '@/core/ui/layout/windowClass';
import {useTheme} from '@/core/ui/theme/useTheme';
import {TITLE_COPY} from '../titleModel';

export interface TitleActionsProps {
  windowClass: WindowClass;
  loading: boolean;
  hasTrailer: boolean;
  inWatchlist: boolean;
  watched: boolean;
  showMore: boolean;
  onPlay: () => void;
  onToggleWatchlist: () => void;
  onWatched: () => void;
  onWatchedDetails: () => void;
  onAddToList: () => void;
  onShare: () => void;
  onDownload: (() => void) | null;
  onMore: () => void;
}

export const ACTION_HEIGHT = 64;
export const PLAY_HEIGHT = 48;
export const LOG_WITH_DETAILS_ACTION = 'logWithDetails';

interface LabelledActionProps {
  icon: IconName;
  label: string;
  onPress: () => void;
  pressed?: boolean;
  filled?: boolean;
  onLongPress?: () => void;
  extraAction?: {name: string; label: string; run: () => void};
}

function LabelledAction({icon, label, onPress, pressed, filled = false, onLongPress, extraAction}: LabelledActionProps) {
  const theme = useTheme();
  const toggle = pressed === undefined ? {} : toggleProps(pressed);
  const onAccessibilityAction = (event: AccessibilityActionEvent) => {
    if (extraAction !== undefined && event.nativeEvent.actionName === extraAction.name) extraAction.run();
  };
  return (
    <Touchable
      {...toggle}
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityActions={extraAction === undefined ? undefined : [{name: extraAction.name, label: extraAction.label}]}
      onAccessibilityAction={extraAction === undefined ? undefined : onAccessibilityAction}
      aria-label={label}
      shape="medium"
      contentColor="onSurface"
      style={[styles.labelled, {minHeight: ACTION_HEIGHT, gap: theme.space.xs, paddingVertical: theme.space.xs}]}
    >
      <Icon name={icon} size={24} filled={filled} color={filled ? 'primary' : 'onSurfaceVariant'}/>
      <Text variant="labelMedium" align="center" numberOfLines={2}>{label}</Text>
    </Touchable>
  );
}

function ActionsSkeleton({windowClass, hasTrailer}: {windowClass: WindowClass; hasTrailer: boolean}) {
  const theme = useTheme();
  return (
    <View aria-hidden style={[{gap: theme.space.sm}, railGutter(theme.layout.gutter[windowClass])]}>
      {hasTrailer ? <Skeleton shape="rect" width="100%" height={PLAY_HEIGHT} radius="full"/> : null}
      <Skeleton shape="rect" width="100%" height={ACTION_HEIGHT} radius="medium"/>
    </View>
  );
}

export function TitleActions(props: TitleActionsProps): JSX.Element {
  const theme = useTheme();
  const {windowClass, loading, hasTrailer, inWatchlist, watched, showMore} = props;
  if (loading) return <ActionsSkeleton windowClass={windowClass} hasTrailer={windowClass === 'compact'}/>;
  const gutter = railGutter(theme.layout.gutter[windowClass]);
  const watchlistLabel = inWatchlist ? TITLE_COPY.watchlistOn : TITLE_COPY.watchlistOff;
  const watchedLabel = watched ? TITLE_COPY.watchedOn : TITLE_COPY.watchedOff;
  const details = {name: LOG_WITH_DETAILS_ACTION, label: TITLE_COPY.logWithDetails, run: props.onWatchedDetails};

  if (windowClass === 'compact') {
    return (
      <View style={[{gap: theme.space.sm}, gutter]}>
        {hasTrailer ? <Button label={TITLE_COPY.play} icon="play_arrow" size="large" fullWidth onPress={props.onPlay}/> : null}
        <View style={styles.row}>
          <LabelledAction icon={inWatchlist ? 'bookmark' : 'bookmark_add'} label={watchlistLabel} pressed={inWatchlist} filled={inWatchlist} onPress={props.onToggleWatchlist}/>
          <LabelledAction icon="check_circle" label={watchedLabel} pressed={watched} filled={watched} onPress={props.onWatched} onLongPress={props.onWatchedDetails} extraAction={details}/>
          <LabelledAction icon="playlist_add" label={TITLE_COPY.list} onPress={props.onAddToList}/>
          <LabelledAction icon="share" label={TITLE_COPY.share} onPress={props.onShare}/>
          {props.onDownload === null ? null : <LabelledAction icon="info" label={TITLE_COPY.download} onPress={props.onDownload}/>}
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.wrap, {gap: theme.space.sm}, gutter]}>
      {hasTrailer ? <Button label={TITLE_COPY.play} icon="play_arrow" size="large" onPress={props.onPlay}/> : null}
      <Button label={watchlistLabel} icon={inWatchlist ? 'bookmark' : 'bookmark_add'} variant="tonal" size="large" pressed={inWatchlist} onPress={props.onToggleWatchlist}/>
      <Button label={watchedLabel} icon="check_circle" variant="tonal" size="large" pressed={watched} onPress={props.onWatched}/>
      <Button label={TITLE_COPY.list} icon="playlist_add" variant="outlined" size="large" onPress={props.onAddToList}/>
      {props.onDownload === null ? null : (
        <Button label={TITLE_COPY.download} accessibilityLabel={TITLE_COPY.download} icon="info" variant="outlined" size="large" onPress={props.onDownload}/>
      )}
      <IconButton icon="share" label={TITLE_COPY.share} variant="outlined" onPress={props.onShare}/>
      {showMore ? <IconButton icon="more_vert" label={TITLE_COPY.moreOptions} variant="outlined" onPress={props.onMore}/> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {flexDirection: 'row'},
  labelled: {flex: 1, alignItems: 'center', justifyContent: 'center'},
  wrap: {flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center'},
});

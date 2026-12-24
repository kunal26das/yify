import {StyleSheet, View} from 'react-native';
import {Skeleton} from '@/core/ui/components/Skeleton';
import {VisuallyHidden} from '@/core/ui/components/VisuallyHidden';
import {useTheme} from '@/core/ui/theme/useTheme';
import {LEGACY_COPY} from '../legacyCopy';

const POSTER_WIDTH = 120;
const POSTER_RATIO = 2 / 3;
const BACKDROP_RATIO = 16 / 9;

export function ResolvingTitle() {
  const theme = useTheme();
  return (
    <View aria-busy style={{gap: theme.space.lg, paddingHorizontal: theme.layout.gutter.compact, paddingVertical: theme.space.lg}}>
      <VisuallyHidden live="polite">{LEGACY_COPY.resolvingLabel}</VisuallyHidden>
      <Skeleton shape="rect" width="100%" aspectRatio={BACKDROP_RATIO} radius="large"/>
      <View style={[styles.row, {gap: theme.space.lg}]}>
        <Skeleton shape="rect" width={POSTER_WIDTH} aspectRatio={POSTER_RATIO}/>
        <View style={[styles.lines, {gap: theme.space.md}]}>
          <Skeleton shape="text" width="80%" height={28}/>
          <Skeleton shape="text" width="50%"/>
          <Skeleton shape="text" width="100%" lines={3}/>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {flexDirection: 'row', alignItems: 'flex-start'},
  lines: {flex: 1, minWidth: 0},
});

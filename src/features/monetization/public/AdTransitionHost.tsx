import type {JSX} from 'react';
import {useEffect} from 'react';
import {AccessibilityInfo, Modal, StyleSheet, View} from 'react-native';
import {useReducedMotion} from 'react-native-reanimated';
import {useStore} from '@/core/store/createStore';
import {Artwork} from '@/core/ui/components/Artwork';
import {Text} from '@/core/ui/components/Text';
import {useTheme} from '@/core/ui/theme/useTheme';
import type {TransitionSurfaceState} from '../ads/transitionSurface';
import {transitionLabel, transitionSurface} from '../ads/transitionSurface';

const POSTER_WIDTH = 120;

function selectSurface(state: TransitionSurfaceState): TransitionSurfaceState {
  return state;
}

function ignoreBack(): void {
  return;
}

export function AdTransitionHost(): JSX.Element | null {
  const surface = useStore(transitionSurface, selectSurface);
  const theme = useTheme();
  const reduceMotion = useReducedMotion();
  const label = transitionLabel(surface.title);

  useEffect(() => {
    if (surface.visible) AccessibilityInfo.announceForAccessibility(label);
  }, [surface.visible, label]);

  return (
    <Modal
      visible={surface.visible}
      transparent={false}
      animationType={reduceMotion ? 'none' : 'fade'}
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={ignoreBack}
    >
      <View role="status" aria-label={label} style={[styles.root, {backgroundColor: theme.colors.surface, gap: theme.space.lg, padding: theme.space.xl}]}>
        <Artwork kind="poster" path={surface.posterPath} size="w342" width={POSTER_WIDTH} alt="" decorative/>
        <Text variant="titleMedium" align="center" numberOfLines={3}>{`${label}…`}</Text>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1, alignItems: 'center', justifyContent: 'center'},
});

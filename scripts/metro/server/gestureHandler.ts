import {createElement} from 'react';
import type {ReactElement} from 'react';
import {StyleSheet, View} from 'react-native';
import type {ViewProps} from 'react-native';

StyleSheet.create({underlay: {position: 'absolute', left: 0, right: 0, bottom: 0, top: 0}});
const styles = StyleSheet.create({container: {flex: 1}});
StyleSheet.create({detector: {display: 'contents'}});

export function GestureHandlerRootView({style, ...rest}: ViewProps): ReactElement {
  return createElement(View, {style: style ?? styles.container, ...rest});
}

export function GestureDetector(): never {
  throw new Error('GestureDetector has no server stand-in in scripts/metro/server/gestureHandler.ts; it renders only inside client-side modals.');
}

export function usePanGesture<Config>(config: Config): {config: Config} {
  return {config};
}

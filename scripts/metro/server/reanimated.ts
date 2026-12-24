import {createElement, forwardRef, Fragment, useState} from 'react';
import type {ComponentType, ForwardedRef} from 'react';
import {ScrollView, StyleSheet, View} from 'react-native';
import {ReduceMotion} from 'react-native-reanimated/lib/module/commonTypes.js';
import {flattenArray} from 'react-native-reanimated/lib/module/createAnimatedComponent/utils.js';
import {interpolate} from 'react-native-reanimated/lib/module/interpolation.js';
import type {NestedArray} from 'react-native-reanimated/lib/typescript/createAnimatedComponent/commonTypes';

export {interpolate, ReduceMotion};

type Style = Record<string, unknown>;

type Props = Record<string, unknown>;

type EasingFunction = (t: number) => number;

interface StyleEntry {
  viewDescriptors?: object;
  initial?: {value: Style; updater: () => Style};
  [key: string]: unknown;
}

type NestedStyle = Style | null | undefined | NestedStyle[];

interface ServerProps {
  style?: NestedStyle;
  [key: string]: unknown;
}

interface Mutable<Value> {
  _isReanimatedSharedValue: true;
  value: Value;
  get: () => Value;
  set: (next: Value | ((current: Value) => Value)) => void;
}

interface AnimatedStyle {
  viewDescriptors: object;
  initial: {value: Style; updater: () => Style};
}

StyleSheet.create({
  monitor: {flexDirection: 'row', position: 'absolute', backgroundColor: '#0006', zIndex: 1000},
  header: {fontSize: 14, color: '#ffff', paddingHorizontal: 5},
  text: {fontSize: 13, fontVariant: ['tabular-nums'], color: '#ffff', fontFamily: 'monospace', paddingHorizontal: 3},
  container: {alignItems: 'center', justifyContent: 'center', flexDirection: 'row', flexWrap: 'wrap'},
});
StyleSheet.create({contents: {overflow: 'visible', display: 'contents'}});

const UNSUPPORTED_PROPS = new Set([
  'entering', 'exiting', 'layout', 'animatedProps', 'sharedTransitionTag', 'sharedTransitionStyle',
  'onCSSAnimationStart', 'onCSSAnimationEnd', 'onCSSAnimationIteration', 'onCSSAnimationCancel',
  'onCSSTransitionRun', 'onCSSTransitionStart', 'onCSSTransitionEnd', 'onCSSTransitionCancel',
]);
const CSS_CONFIG_PROPS = new Set([
  'animationName', 'animationDuration', 'animationTimingFunction', 'animationDelay', 'animationIterationCount',
  'animationDirection', 'animationFillMode', 'animationPlayState',
  'transitionProperty', 'transitionDuration', 'transitionTimingFunction', 'transitionDelay', 'transitionBehavior', 'transition',
]);

function unsupported(feature: string): never {
  throw new Error(`${feature} has no server stand-in in scripts/metro/server/reanimated.ts. Extend it and compare the server HTML with a build that renders Reanimated itself.`);
}

function isSharedValue(value: unknown): value is Mutable<unknown> {
  return (value as {_isReanimatedSharedValue?: unknown} | null | undefined)?._isReanimatedSharedValue === true;
}

function holdsSharedValue(value: unknown): boolean {
  if (isSharedValue(value)) return true;
  if (Array.isArray(value)) return value.some(holdsSharedValue);
  return value !== null && typeof value === 'object' && Object.values(value).some(holdsSharedValue);
}

function isPseudoSelectorValue(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const keys = Object.keys(value);
  return keys.length > 0 && keys.every((key) => key === 'default' || key.startsWith(':'));
}

function makeMutable<Value>(initial: Value): Mutable<Value> {
  let current = initial;
  return {
    _isReanimatedSharedValue: true,
    get value() {
      return current;
    },
    set value(next) {
      current = next;
    },
    get: () => current,
    set: (next) => {
      current = typeof next === 'function' ? (next as (current: Value) => Value)(current) : next;
    },
  };
}

function initialStyle(style: StyleEntry | null | undefined): Style | null | undefined {
  if (style?.viewDescriptors) return {...style.initial!.value, ...style.initial!.updater()};
  if (style !== null && typeof style === 'object' && Object.keys(style).some((key) => holdsSharedValue(style[key]))) unsupported('A shared value inside a style');
  return style;
}

function copyStyle(style: NestedStyle): NestedStyle {
  if (Array.isArray(style)) return style.map(copyStyle);
  if (!style || typeof style !== 'object') return style;
  const result: Style = {};
  for (const key in style) {
    if (CSS_CONFIG_PROPS.has(key)) unsupported(`The CSS property ${key}`);
    if (isPseudoSelectorValue(style[key])) unsupported(`The pseudo-selector value of ${key}`);
    result[key] = style[key];
  }
  return result;
}

function serverProps(props: Props): ServerProps {
  const result: ServerProps = {};
  for (const key in props) {
    if (UNSUPPORTED_PROPS.has(key)) unsupported(`The ${key} prop`);
    const value = props[key];
    if (key === 'style') result.style = flattenArray((value ?? []) as NestedArray<StyleEntry | null | undefined>).map(initialStyle);
    else if (isSharedValue(value)) result[key] = value.value;
    else result[key] = value;
  }
  if ('style' in result) result.style = copyStyle(result.style);
  return result;
}

export function createAnimatedComponent(Component: ComponentType<ServerProps>) {
  return forwardRef<unknown, Props>(function AnimatedComponent(props, ref) {
    return createElement(Component, {...serverProps(props), ref});
  });
}

const AnimatedView = createAnimatedComponent(View);
const AnimatedScrollViewComponent = createAnimatedComponent(ScrollView);

const AnimatedScrollView = forwardRef(function AnimatedScrollView({scrollViewOffset, ...rest}: Props, ref: ForwardedRef<unknown>) {
  if (scrollViewOffset) unsupported('The scrollViewOffset prop');
  if (!('scrollEventThrottle' in rest)) rest.scrollEventThrottle = 1;
  return createElement(Fragment, null, createElement(AnimatedScrollViewComponent, {ref, ...rest}), null);
});

const Animated = {View: AnimatedView, ScrollView: AnimatedScrollView, createAnimatedComponent};

export default Animated;

export function useSharedValue<Value>(initial: Value): Mutable<Value> {
  return useState(() => makeMutable(initial))[0];
}

export function useAnimatedStyle(updater: () => Style): AnimatedStyle {
  return useState(() => ({viewDescriptors: {}, initial: {value: updater(), updater}}))[0];
}

export function useAnimatedReaction(): void {}

export function useAnimatedScrollHandler(): () => undefined {
  return () => undefined;
}

export function useReducedMotion(): boolean {
  return false;
}

export function ReducedMotionConfig(): null {
  return null;
}

export function withTiming<Value>(toValue: Value): Value {
  return toValue;
}

export function withRepeat<Animation>(animation: Animation): Animation {
  return animation;
}

export function cancelAnimation(): void {}

function linear(t: number): number {
  return t;
}

export const Easing = {
  ease: linear,
  bezier: () => ({factory: () => linear}),
  inOut: (easing: EasingFunction) => easing,
};

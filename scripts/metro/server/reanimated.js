import {createElement, forwardRef, Fragment, useState} from 'react';
import {ScrollView, StyleSheet, View} from 'react-native';
import {ReduceMotion} from 'react-native-reanimated/lib/module/commonTypes.js';
import {flattenArray} from 'react-native-reanimated/lib/module/createAnimatedComponent/utils.js';
import {interpolate} from 'react-native-reanimated/lib/module/interpolation.js';

export {interpolate, ReduceMotion};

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

function unsupported(feature) {
  throw new Error(`${feature} has no server stand-in in scripts/metro/server/reanimated.js. Extend it and compare the server HTML with a build that renders Reanimated itself.`);
}

function isSharedValue(value) {
  return value?._isReanimatedSharedValue === true;
}

function holdsSharedValue(value) {
  if (isSharedValue(value)) return true;
  if (Array.isArray(value)) return value.some(holdsSharedValue);
  return value !== null && typeof value === 'object' && Object.values(value).some(holdsSharedValue);
}

function isPseudoSelectorValue(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const keys = Object.keys(value);
  return keys.length > 0 && keys.every((key) => key === 'default' || key.startsWith(':'));
}

function makeMutable(initial) {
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
      current = typeof next === 'function' ? next(current) : next;
    },
  };
}

function initialStyle(style) {
  if (style?.viewDescriptors) return {...style.initial.value, ...style.initial.updater()};
  if (style !== null && typeof style === 'object' && Object.keys(style).some((key) => holdsSharedValue(style[key]))) unsupported('A shared value inside a style');
  return style;
}

function copyStyle(style) {
  if (Array.isArray(style)) return style.map(copyStyle);
  if (!style || typeof style !== 'object') return style;
  const result = {};
  for (const key in style) {
    if (CSS_CONFIG_PROPS.has(key)) unsupported(`The CSS property ${key}`);
    if (isPseudoSelectorValue(style[key])) unsupported(`The pseudo-selector value of ${key}`);
    result[key] = style[key];
  }
  return result;
}

function serverProps(props) {
  const result = {};
  for (const key in props) {
    if (UNSUPPORTED_PROPS.has(key)) unsupported(`The ${key} prop`);
    const value = props[key];
    if (key === 'style') result.style = flattenArray(value ?? []).map(initialStyle);
    else if (isSharedValue(value)) result[key] = value.value;
    else result[key] = value;
  }
  if ('style' in result) result.style = copyStyle(result.style);
  return result;
}

export function createAnimatedComponent(Component) {
  return forwardRef(function AnimatedComponent(props, ref) {
    return createElement(Component, {...serverProps(props), ref});
  });
}

const AnimatedView = createAnimatedComponent(View);
const AnimatedScrollViewComponent = createAnimatedComponent(ScrollView);

const AnimatedScrollView = forwardRef(function AnimatedScrollView({scrollViewOffset, ...rest}, ref) {
  if (scrollViewOffset) unsupported('The scrollViewOffset prop');
  if (!('scrollEventThrottle' in rest)) rest.scrollEventThrottle = 1;
  return createElement(Fragment, null, createElement(AnimatedScrollViewComponent, {ref, ...rest}), null);
});

const Animated = {View: AnimatedView, ScrollView: AnimatedScrollView, createAnimatedComponent};

export default Animated;

export function useSharedValue(initial) {
  return useState(() => makeMutable(initial))[0];
}

export function useAnimatedStyle(updater) {
  return useState(() => ({viewDescriptors: {}, initial: {value: updater(), updater}}))[0];
}

export function useAnimatedReaction() {}

export function useAnimatedScrollHandler() {
  return () => undefined;
}

export function useReducedMotion() {
  return false;
}

export function ReducedMotionConfig() {
  return null;
}

export function withTiming(toValue) {
  return toValue;
}

export function withRepeat(animation) {
  return animation;
}

export function cancelAnimation() {}

function linear(t) {
  return t;
}

export const Easing = {
  ease: linear,
  bezier: () => ({factory: () => linear}),
  inOut: (easing) => easing,
};

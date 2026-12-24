import assert from 'node:assert/strict';
import {test} from 'node:test';
import {React, createKit, hosts, press, render, spy} from '../testing/kit.mts';

test('scrims are flat, hidden from assistive technology and optionally dismiss on tap', () => {
  const kit = createKit();
  const {Scrim} = kit.load<typeof import('@/core/ui/components/Scrim')>('src/core/ui/components/Scrim.tsx');
  const passive = render(React.createElement(Scrim, {}));
  const [view] = hosts(passive.root, 'View');
  assert.equal(view.props['aria-hidden'], true);
  assert.equal(Object.assign({}, ...[view.props.style].flat(Infinity).filter(Boolean)).backgroundColor, 'rgba(0, 0, 0, 0.6)');
  const onPress = spy();
  const tappable = render(React.createElement(Scrim, {tone: 'mediaScrim', onPress}));
  const [pressable] = hosts(tappable.root, 'Pressable');
  assert.equal(pressable.props['aria-hidden'], true);
  assert.equal(pressable.props.focusable, false);
  press(pressable);
  assert.equal(onPress.calls.length, 1);
});

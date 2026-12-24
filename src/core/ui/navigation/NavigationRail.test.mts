import assert from 'node:assert/strict';
import {test} from 'node:test';
import {React, createKit, findByProp, hosts, press, render} from '../testing/kit.mts';
import {tabProps} from '../testing/tabs.mts';

test('the rail is 80 dp wide with the same tabs and events as the bar', () => {
  const kit = createKit();
  const {NavigationRail} = kit.load<typeof import('@/core/ui/navigation/NavigationRail')>('src/core/ui/navigation/NavigationRail.tsx');
  const {props, emitted} = tabProps(3);
  const view = render(React.createElement(NavigationRail, props));
  const [rail] = findByProp(view.root, 'role', 'tablist');
  assert.deepEqual(rail.props.dataSet, {nav: 'rail'});
  const style = Object.assign({}, ...[rail.props.style].flat(Infinity).filter(Boolean));
  assert.equal(style.width, 80);
  assert.equal(style.paddingTop, 48);
  const tabs = hosts(view.root, 'Pressable');
  assert.deepEqual(tabs.map((node) => node.props['aria-selected']), [false, false, false, true]);
  press(tabs[1]);
  assert.equal(emitted[0].target, '(search)-key');
  assert.deepEqual(props.navigateToTab.calls, [['(search)-key']]);
});

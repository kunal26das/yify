import assert from 'node:assert/strict';
import {test} from 'node:test';
import {React, act, createKit, render} from '../testing/kit.mts';

test('useWindowClass follows the window width', () => {
  const kit = createKit();
  const {useWindowClass} = kit.load<typeof import('@/core/ui/layout/useWindowClass')>('src/core/ui/layout/useWindowClass.ts');
  const seen: ReturnType<typeof useWindowClass>[] = [];
  function Probe() {
    seen.push(useWindowClass());
    return null;
  }
  render(React.createElement(Probe));
  act(() => kit.rn.setWindowDimensions({width: 700}));
  act(() => kit.rn.setWindowDimensions({width: 1280}));
  assert.deepEqual(seen, ['compact', 'medium', 'expanded']);
});

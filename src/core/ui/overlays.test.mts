import assert from 'node:assert/strict';
import {test} from 'node:test';
import {React, act, createKit, render} from './testing/kit.mts';

test('the player-open flag is shared and observable', () => {
  const kit = createKit();
  const overlays = kit.load<typeof import('@/core/ui/overlays')>('src/core/ui/overlays.ts');
  const seen: boolean[] = [];
  function Probe() {
    seen.push(overlays.usePlayerOpen());
    return null;
  }
  render(React.createElement(Probe));
  act(() => overlays.setPlayerOpen(true));
  act(() => overlays.setPlayerOpen(true));
  act(() => overlays.setPlayerOpen(false));
  assert.deepEqual(seen, [false, true, false]);
  assert.equal(overlays.isPlayerOpen(), false);
});

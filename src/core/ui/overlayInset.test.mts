import assert from 'node:assert/strict';
import {test} from 'node:test';
import {loadTs} from '../../../tests/helpers/loadTs.mts';

interface FakeDocument {
  documentElement: {style: {setProperty: (name: string, value: string) => void; removeProperty: (name: string) => void}};
}

const scope = globalThis as {document?: FakeDocument};

test('the overlay inset is the tallest visible overlay and clears when none is left', () => {
  const properties = new Map<string, string>();
  const previous = scope.document;
  scope.document = {documentElement: {style: {setProperty: (name, value) => properties.set(name, value), removeProperty: (name) => properties.delete(name)}}};
  try {
    const {setOverlayHeight} = loadTs<typeof import('@/core/ui/overlayInset.web')>('src/core/ui/overlayInset.web.ts');
    setOverlayHeight('snackbar', 119.2);
    assert.equal(properties.get('--overlay-height'), '120px');
    setOverlayHeight('consent', 240);
    assert.equal(properties.get('--overlay-height'), '240px');
    setOverlayHeight('consent', null);
    assert.equal(properties.get('--overlay-height'), '120px');
    setOverlayHeight('snackbar', 0);
    assert.equal(properties.has('--overlay-height'), false);
    assert.equal(loadTs<typeof import('@/core/ui/overlayInset')>('src/core/ui/overlayInset.ts').setOverlayHeight('snackbar', 10), undefined);
  } finally {
    scope.document = previous;
  }
});

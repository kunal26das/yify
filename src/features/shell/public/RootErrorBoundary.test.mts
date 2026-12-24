import assert from 'node:assert/strict';
import {test} from 'node:test';
import {React, act, createKit, findByProp, press, render, spy, texts} from '../../../core/ui/testing/kit.mts';

test('RootErrorBoundary reports the error once and offers Try again', async () => {
  const kit = createKit();
  const reportError = spy();
  const {RootErrorBoundary, ROOT_ERROR_COPY} = kit.load<typeof import('@/features/shell/public/RootErrorBoundary')>('src/features/shell/public/RootErrorBoundary.tsx', {
    '@/core/platform/telemetry/sentry': {reportError},
  });
  const error = new Error('boom');
  const retry = spy(() => Promise.resolve());
  const view = render(React.createElement(RootErrorBoundary, {error, retry}));
  assert.deepEqual(reportError.calls, [[error, {boundary: 'root'}]]);
  assert.equal(ROOT_ERROR_COPY.title, 'Something went wrong');
  assert.match(ROOT_ERROR_COPY.body, /^\S+ hit an unexpected problem\.$/);
  const shown = texts(view.root);
  assert.ok(shown.includes(ROOT_ERROR_COPY.title));
  assert.ok(shown.includes(ROOT_ERROR_COPY.body));
  const headings = view.root.findAll((node) => node.type === 'Text' && node.props.role === 'heading');
  assert.deepEqual(headings.map((node) => node.props.children), [ROOT_ERROR_COPY.title]);
  assert.equal(findByProp(view.root, 'role', 'alert')[0].findAll((node) => node.type === 'Text')[0], headings[0]);
  const [button] = findByProp(view.root, 'role', 'button');
  press(button);
  await act(async () => undefined);
  assert.equal(retry.calls.length, 1);
  view.update(React.createElement(RootErrorBoundary, {error, retry}));
  assert.equal(reportError.calls.length, 1);
});

test('on web the root error title is the level-1 heading of the page', () => {
  const kit = createKit({web: true});
  const {RootErrorBoundary, ROOT_ERROR_COPY} = kit.load<typeof import('@/features/shell/public/RootErrorBoundary')>('src/features/shell/public/RootErrorBoundary.tsx', {
    '@/core/platform/telemetry/sentry': {reportError: spy()},
  });
  const view = render(React.createElement(RootErrorBoundary, {error: new Error('boom'), retry: spy(() => Promise.resolve())}));
  const levelOne = view.root.findAll((node) => node.type === 'Text' && node.props.role === 'heading' && node.props['aria-level'] === 1);
  assert.deepEqual(levelOne.map((node) => node.props.children), [ROOT_ERROR_COPY.title]);
});

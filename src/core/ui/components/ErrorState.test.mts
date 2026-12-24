import assert from 'node:assert/strict';
import {test} from 'node:test';
import {React, createKit, findByProp, hosts, press, render, spy, texts} from '../testing/kit.mts';
import type {TestInstance} from '../../../../tests/helpers/render.mts';

test('the default error state alerts, explains and offers Try again', () => {
  const kit = createKit();
  const {ErrorState, ERROR_COPY} = kit.load<typeof import('@/core/ui/components/ErrorState')>('src/core/ui/components/ErrorState.tsx');
  const onRetry = spy();
  const view = render(React.createElement(ErrorState, {onRetry}));
  const [alert] = findByProp(view.root, 'role', 'alert');
  assert.deepEqual(texts(alert), [ERROR_COPY.title]);
  assert.deepEqual(texts(view.root), ["Couldn't load this", 'Check your connection and try again.', 'Try again']);
  press(hosts(view.root, 'Pressable')[0]);
  assert.equal(onRetry.calls.length, 1);
});

test('the inline error is one line of text with a text button', () => {
  const kit = createKit();
  const {ErrorState} = kit.load<typeof import('@/core/ui/components/ErrorState')>('src/core/ui/components/ErrorState.tsx');
  const view = render(React.createElement(ErrorState, {size: 'inline', title: "Couldn't load more titles.", onRetry: spy()}));
  assert.deepEqual(texts(view.root), ["Couldn't load more titles.", 'Try again']);
  assert.equal(findByProp(view.root, 'role', 'alert').length, 1);
});

test('on Android the error title is announced once, and on web the alert role announces it instead', () => {
  const kit = createKit();
  const {ErrorState} = kit.load<typeof import('@/core/ui/components/ErrorState')>('src/core/ui/components/ErrorState.tsx');
  const view = render(React.createElement(ErrorState, {size: 'section', title: "Couldn't load Trending", onRetry: spy()}));
  view.update(React.createElement(ErrorState, {size: 'section', title: "Couldn't load Trending", onRetry: spy()}));
  assert.deepEqual(kit.rn.AccessibilityInfo.announceForAccessibility.calls, [["Couldn't load Trending"]]);
  const web = createKit({web: true});
  const {ErrorState: WebErrorState} = web.load<typeof import('@/core/ui/components/ErrorState')>('src/core/ui/components/ErrorState.tsx');
  const page = render(React.createElement(WebErrorState, {onRetry: spy()}));
  assert.equal(findByProp(page.root, 'role', 'alert').length, 1);
  assert.equal(web.rn.AccessibilityInfo.announceForAccessibility.calls.length, 0);
});

test('a page error can carry its title as a heading inside the alert, and stays plain text otherwise', () => {
  const web = createKit({web: true});
  const {ErrorState} = web.load<typeof import('@/core/ui/components/ErrorState')>('src/core/ui/components/ErrorState.tsx');
  const headings = (root: TestInstance) => hosts(root, 'Text').filter((node) => node.props.role === 'heading').map((node) => [node.props['aria-level'], texts(node).join('')]);
  const titled = render(React.createElement(ErrorState, {size: 'page', title: "Couldn't load this title", headingLevel: 1, onRetry: spy()}));
  const [alert] = findByProp(titled.root, 'role', 'alert');
  assert.deepEqual(headings(alert), [[1, "Couldn't load this title"]]);
  assert.equal(texts(titled.root).filter((text) => text === "Couldn't load this title").length, 1);
  const plain = render(React.createElement(ErrorState, {size: 'page', title: "Couldn't load this title", onRetry: spy()}));
  assert.deepEqual(headings(plain.root), []);
  const section = render(React.createElement(ErrorState, {size: 'section', title: "Couldn't load Trending", headingLevel: 2, onRetry: spy()}));
  assert.deepEqual(headings(section.root), [[2, "Couldn't load Trending"]]);
});

test('a page error can offer a second way out next to Try again, and give Try again a fuller accessible name', () => {
  const kit = createKit({web: true});
  const {ErrorState} = kit.load<typeof import('@/core/ui/components/ErrorState')>('src/core/ui/components/ErrorState.tsx');
  const onRetry = spy();
  const view = render(React.createElement(ErrorState, {
    title: 'Series information couldn\u2019t load', headingLevel: 1, onRetry, retryLabel: 'Retry series information', secondary: {label: 'Browse shows', href: '/shows'},
  }));
  assert.deepEqual(texts(view.root).slice(-2), ['Try again', 'Browse shows']);
  const [retry] = findByProp(view.root, 'aria-label', 'Retry series information');
  press(retry);
  assert.equal(onRetry.calls.length, 1);
  press(hosts(view.root, 'Pressable').find((node) => texts(node).includes('Browse shows'))!);
  assert.deepEqual(kit.router.push.calls, [['/shows']]);
  const plain = render(React.createElement(ErrorState, {onRetry: spy()}));
  assert.equal(hosts(plain.root, 'Pressable').length, 1);
  assert.equal(findByProp(plain.root, 'aria-label', 'Retry series information').length, 0);
});

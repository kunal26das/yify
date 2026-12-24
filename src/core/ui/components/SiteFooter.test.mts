import assert from 'node:assert/strict';
import {test} from 'node:test';
import {React, createKit, findByProp, hosts, press, render, texts} from '../testing/kit.mts';

function flat(style: unknown): Record<string, unknown> {
  return Object.assign({}, ...[style].flat(Infinity).filter(Boolean));
}

test('the web footer is the contentinfo landmark with focusable 40 px legal links and attribution', () => {
  const kit = createKit({web: true});
  const {SiteFooter, FOOTER_ATTRIBUTION} = kit.load<typeof import('@/core/ui/components/SiteFooter.web')>('src/core/ui/components/SiteFooter.web.tsx');
  const {APP_NAME} = kit.load<typeof import('@/core/config/app')>('src/core/config/app.ts');
  const view = render(React.createElement(SiteFooter));
  assert.equal(findByProp(view.root, 'role', 'contentinfo').length, 1);
  const links = hosts(view.root, 'Pressable');
  assert.deepEqual(links.map((node) => texts(node).join('')), ['About', `How ${APP_NAME} works`, 'Privacy', 'Terms']);
  assert.deepEqual(links.map((node) => node.props.href), ['/settings/about', 'https://yify.expo.app/guide.html', 'https://yify.expo.app/privacy.html', 'https://yify.expo.app/terms.html']);
  for (const link of links) {
    assert.equal(link.props.role, 'link');
    assert.equal(link.props.dataSet.focusable, '');
    assert.ok((flat(link.props.style).minHeight as number) >= 40);
    assert.ok((flat(link.props.style).minWidth as number) >= 40);
    assert.equal(flat(hosts(link, 'Text')[0].props.style).textDecorationLine, 'underline');
  }
  assert.equal(links[0].props.hrefAttrs, undefined);
  assert.equal(links[1].props.hrefAttrs.target, '_blank');
  assert.equal(links[2].props.hrefAttrs.target, '_blank');
  assert.equal(links[3].props.hrefAttrs.rel, 'noopener noreferrer');
  const preventDefault = () => undefined;
  press(links[0], {button: 0, preventDefault});
  assert.deepEqual(kit.router.push.calls, [['/settings/about']]);
  press(links[1], {button: 0, preventDefault});
  press(links[3], {button: 0, preventDefault});
  assert.deepEqual(kit.router.push.calls, [['/settings/about']]);
  assert.ok(texts(view.root).includes(FOOTER_ATTRIBUTION));
  assert.ok(FOOTER_ATTRIBUTION.endsWith(`${APP_NAME} does not host video.`));
  const native = createKit();
  const {SiteFooter: NativeFooter} = native.load<typeof import('@/core/ui/components/SiteFooter')>('src/core/ui/components/SiteFooter.tsx');
  assert.equal(render(React.createElement(NativeFooter)).root.children.length, 0);
});

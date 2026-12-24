const assert = require('node:assert/strict');
const {test} = require('node:test');
const {React, createKit, hosts, render} = require('../testing/kit.cjs');

function scoped(kit, scheme, accent) {
  const themeModule = kit.load('src/core/ui/theme/useTheme.ts');
  const {MediaScope} = kit.load('src/core/ui/theme/MediaScope.tsx', {'./useTheme': themeModule});
  const {ThemeContext, createTheme, useTheme} = themeModule;
  const seen = {};
  function Probe({name}) {
    seen[name] = useTheme();
    return null;
  }
  const view = render(React.createElement(
    ThemeContext.Provider,
    {value: createTheme(scheme, accent)},
    React.createElement(Probe, {name: 'outside'}),
    React.createElement(MediaScope, {dataSet: {sheetHeader: 'fullscreen'}, style: {flexDirection: 'row'}}, React.createElement(Probe, {name: 'inside'})),
  ));
  const scope = hosts(view.root, 'View').find((node) => node.props.dataSet?.mediaScope !== undefined);
  return {seen, scope};
}

test('on Android a media scope gives its subtree the dark roles of the current accent, light theme or not', () => {
  const {seen, scope} = scoped(createKit(), 'light', 'accent2');
  assert.equal(seen.outside.scheme, 'light');
  assert.equal(seen.outside.colors.focusRing, '#0F131A');
  assert.equal(seen.inside.scheme, 'dark');
  assert.equal(seen.inside.accent, 'accent2');
  assert.equal(seen.inside.colors.focusRing, '#EEF1F6');
  assert.equal(seen.inside.colors.primary, '#E29AFF');
  assert.equal(seen.inside.colors.surfaceContainerLowest, '#07080C');
  assert.equal(seen.inside.type, seen.outside.type);
  assert.deepEqual(scope.props.dataSet, {sheetHeader: 'fullscreen', mediaScope: ''});
  assert.deepEqual(scope.props.style, {flexDirection: 'row'});
});

test('on the web a media scope marks its subtree, so the stylesheet re-points the colour variables there', () => {
  const {seen, scope} = scoped(createKit({web: true}), 'light', 'default');
  assert.equal(seen.inside.scheme, 'dark');
  assert.equal(seen.inside.colors.focusRing, 'var(--c-focusRing)');
  assert.equal(seen.outside.colors.focusRing, 'var(--c-focusRing)');
  assert.deepEqual(scope.props.dataSet, {sheetHeader: 'fullscreen', mediaScope: ''});
});

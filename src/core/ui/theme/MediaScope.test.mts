import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {AccentName, ColorScheme} from '@/core/ui/theme/tokens';
import type {Theme} from '@/core/ui/theme/useTheme';
import {React, createKit, hosts, render} from '../testing/kit.mts';
import type {Kit} from '../testing/kit.mts';

type ChildrenAsArgument<Module, Name extends keyof Module> = Omit<Module, Name> & {[Key in Name]: Module[Key] extends (props: infer Props) => infer Rendered ? (props: Omit<Props, 'children'>) => Rendered : never};

function scoped(kit: Kit, scheme: ColorScheme, accent: AccentName) {
  const themeModule = kit.load<typeof import('@/core/ui/theme/useTheme')>('src/core/ui/theme/useTheme.ts');
  const {MediaScope} = kit.load<ChildrenAsArgument<typeof import('@/core/ui/theme/MediaScope'), 'MediaScope'>>('src/core/ui/theme/MediaScope.tsx', {'./useTheme': themeModule});
  const {ThemeContext, createTheme, useTheme} = themeModule;
  const seen: Record<string, Theme> = {};
  function Probe({name}: {name: string}) {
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
  assert.deepEqual(scope!.props.dataSet, {sheetHeader: 'fullscreen', mediaScope: ''});
  assert.deepEqual(scope!.props.style, {flexDirection: 'row'});
});

test('on the web a media scope marks its subtree, so the stylesheet re-points the colour variables there', () => {
  const {seen, scope} = scoped(createKit({web: true}), 'light', 'default');
  assert.equal(seen.inside.scheme, 'dark');
  assert.equal(seen.inside.colors.focusRing, 'var(--c-focusRing)');
  assert.equal(seen.outside.colors.focusRing, 'var(--c-focusRing)');
  assert.deepEqual(scope!.props.dataSet, {sheetHeader: 'fullscreen', mediaScope: ''});
});

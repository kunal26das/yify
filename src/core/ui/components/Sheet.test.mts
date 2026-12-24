import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {ReactNode} from 'react';
import type {SheetPresentation, SheetProps} from '@/core/ui/components/Sheet';
import {React, act, createKit, hosts, press, render, spy, texts, touchableStyle} from '../testing/kit.mts';
import type {Kit} from '../testing/kit.mts';
import {createReanimatedWebMock} from '../testing/reanimatedWeb.mts';
import {assertHydrates} from '../../../../tests/helpers/hydration.mts';
import type {RenderResult} from '../../../../tests/helpers/render.mts';

type ChildrenAsArgument<Module, Name extends keyof Module> = Omit<Module, Name> & {[Key in Name]: Module[Key] extends (props: infer Props) => infer Rendered ? (props: Omit<Props, 'children'>) => Rendered : never};

type SheetModule = ChildrenAsArgument<typeof import('@/core/ui/components/Sheet'), 'Sheet'>;

type SheetOptions = Partial<Omit<SheetProps, 'children'>> & Pick<SheetProps, 'open'>;

const loaded = new WeakMap<Kit, SheetModule['Sheet']>();

function sheet(kit: Kit, props: SheetOptions) {
  if (!loaded.has(kit)) loaded.set(kit, kit.load<SheetModule>('src/core/ui/components/Sheet.tsx').Sheet);
  const Sheet = loaded.get(kit)!;
  return React.createElement(Sheet, {title: 'Add to list', onClose: spy(), ...props}, React.createElement('Text', null, 'Body'));
}

test('an open sheet is a visible modal whose title is a heading and whose Close button closes it', () => {
  const kit = createKit();
  const onClose = spy();
  const view = render(sheet(kit, {open: true, onClose}));
  const [modal] = hosts(view.root, 'Modal');
  assert.equal(modal.props.visible, true);
  assert.equal(modal.props.transparent, true);
  assert.equal(modal.props.animationType, 'none');
  assert.equal(modal.props.statusBarTranslucent, true);
  assert.equal(modal.props.navigationBarTranslucent, true);
  const heading = hosts(view.root, 'Text').find((node) => node.props.role === 'heading');
  assert.equal(heading!.props.children, 'Add to list');
  const close = hosts(view.root, 'Pressable').find((node) => node.props['aria-label'] === 'Close');
  press(close!);
  act(() => modal.props.onRequestClose());
  assert.equal(onClose.calls.length, 2);
  assert.ok(texts(view.root).includes('Body'));
});

test('a non-dismissible sheet has no Close button and ignores back', () => {
  const kit = createKit();
  const onClose = spy();
  const view = render(sheet(kit, {open: true, onClose, dismissible: false}));
  assert.equal(hosts(view.root, 'Pressable').some((node) => node.props['aria-label'] === 'Close'), false);
  act(() => hosts(view.root, 'Modal')[0].props.onRequestClose());
  assert.equal(onClose.calls.length, 0);
});

test('a sheet can give back its own meaning, which replaces closing', () => {
  const kit = createKit();
  const onClose = spy();
  const onBack = spy();
  const locked = render(sheet(kit, {open: true, onClose, dismissible: false, onBack}));
  act(() => hosts(locked.root, 'Modal')[0].props.onRequestClose());
  assert.equal(onBack.calls.length, 1);
  assert.equal(onClose.calls.length, 0);
  const open = render(sheet(kit, {open: true, onClose, onBack}));
  act(() => hosts(open.root, 'Modal')[0].props.onRequestClose());
  assert.equal(onBack.calls.length, 2);
  assert.equal(onClose.calls.length, 0);
});

test('the header names its presentation, so desktop rules can clear the window controls in fullscreen only', () => {
  const kit = createKit({web: true});
  kit.rn.setWindowDimensions({width: 1280, height: 800});
  const headerOf = (view: RenderResult) => hosts(view.root, 'View').find((node) => node.props.dataSet?.sheetHeader !== undefined)!;
  const fullscreen = headerOf(render(sheet(kit, {open: true, presentation: 'fullscreen'})));
  assert.deepEqual(fullscreen.props.dataSet, {sheetHeader: 'fullscreen', mediaScope: ''});
  assert.ok(hosts(fullscreen, 'Pressable').some((node) => node.props['aria-label'] === 'Close'));
  assert.deepEqual(headerOf(render(sheet(kit, {open: true}))).props.dataSet, {sheetHeader: 'dialog'});
  kit.rn.setWindowDimensions({width: 390, height: 844});
  assert.deepEqual(headerOf(render(sheet(kit, {open: true}))).props.dataSet, {sheetHeader: 'sheet'});
});

test('in the light theme a fullscreen sheet keeps a light focus ring on its black header, and other sheets keep the theme ring', () => {
  const kit = createKit();
  const themeModule = kit.load<typeof import('@/core/ui/theme/useTheme')>('src/core/ui/theme/useTheme.ts');
  const {Sheet} = kit.load<SheetModule>('src/core/ui/components/Sheet.tsx', {'../theme/useTheme': themeModule, './useTheme': themeModule});
  const {ThemeContext, createTheme} = themeModule;
  const ringOf = (presentation: SheetPresentation) => {
    const view = render(React.createElement(
      ThemeContext.Provider,
      {value: createTheme('light', 'accent1')},
      React.createElement(Sheet, {open: true, onClose: spy(), title: '1 of 3', presentation}, React.createElement('Text', null, 'Body')),
    ));
    const close = () => hosts(view.root, 'Pressable').find((node) => node.props['aria-label'] === 'Close')!;
    act(() => close().props.onFocus({}));
    return touchableStyle(close()).outlineColor;
  };
  assert.equal(ringOf('fullscreen'), '#EEF1F6');
  assert.equal(ringOf('dialog'), '#0F131A');
  assert.equal(ringOf('sheet'), '#0F131A');
});

test('on web the modal is labelled by the title', () => {
  const kit = createKit({web: true});
  const view = render(sheet(kit, {open: true, presentation: 'dialog'}));
  const [modal] = hosts(view.root, 'Modal');
  const heading = hosts(view.root, 'Text').find((node) => node.props.role === 'heading');
  assert.equal(modal.props['aria-labelledby'], heading!.props.nativeID);
  assert.equal(heading!.props['aria-level'], 2);
});

test('closing keeps the modal mounted for the exit motion, then hides it', (t) => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const kit = createKit();
  const view = render(sheet(kit, {open: true}));
  view.update(sheet(kit, {open: false}));
  assert.equal(hosts(view.root, 'Modal')[0].props.visible, true);
  act(() => t.mock.timers.tick(200));
  assert.equal(hosts(view.root, 'Modal')[0].props.visible, false);
});

test('auto presentation is a bottom sheet on compact and a dialog otherwise, and drags dismiss past a quarter', () => {
  const kit = createKit();
  const {resolvePresentation, shouldDismissDrag} = kit.load<SheetModule>('src/core/ui/components/Sheet.tsx');
  assert.equal(resolvePresentation('auto', 'compact'), 'sheet');
  assert.equal(resolvePresentation('auto', null), 'sheet');
  assert.equal(resolvePresentation('auto', 'medium'), 'dialog');
  assert.equal(resolvePresentation('auto', 'expanded'), 'dialog');
  assert.equal(resolvePresentation('fullscreen', 'compact'), 'fullscreen');
  assert.equal(shouldDismissDrag(101, 0, 400), true);
  assert.equal(shouldDismissDrag(99, 0, 400), false);
  assert.equal(shouldDismissDrag(10, 801, 400), true);
  const compact = render(sheet(kit, {open: true}));
  assert.equal(hosts(compact.root, 'View').some((node) => node.props['aria-hidden'] === true && Array.isArray(node.props.style) && node.props.style.some((style) => style && style.height === 48)), true);
  kit.rn.setWindowDimensions({width: 1280, height: 800});
  const wide = render(sheet(kit, {open: true}));
  const panel = hosts(wide.root, 'Animated.View').find((node) => [node.props.style].flat(Infinity).some((style) => style && style.width === 560));
  assert.ok(panel);
});

function closedModal(type: string) {
  return function Modal({visible, children}: {visible?: boolean; children?: ReactNode}) {
    return visible ? React.createElement(type, null, children) : null;
  };
}

function domHost(tag: string) {
  return function DomHost({testID, children}: {testID?: string; children?: ReactNode}) {
    return React.createElement(tag, testID ? {'data-testid': testID} : null, children);
  };
}

function domMocks(kit: Kit) {
  const div = domHost('div');
  return {
    'react-native': {...kit.rn, View: div, Text: domHost('span'), Pressable: div, ScrollView: div, KeyboardAvoidingView: div, Modal: closedModal('div')},
    'react-native-gesture-handler': {...kit.mocks['react-native-gesture-handler'], GestureHandlerRootView: div},
    '@expo/vector-icons/createIconSet': {__esModule: true, default: () => domHost('i')},
  };
}

function countrySheet(Sheet: SheetModule['Sheet'], open: boolean, onClose: () => void, body = 'Text') {
  return React.createElement(Sheet, {open, onClose, title: 'Country', testID: 'country-sheet'}, React.createElement(body, null, 'India'));
}

test('a sheet first rendered as a dialog stays opaque when it opens as a bottom sheet after the window narrows', () => {
  const reanimated = createReanimatedWebMock();
  const kit = createKit({web: true, mocks: {'react-native-reanimated': reanimated.module}});
  kit.rn.setWindowDimensions({width: 1280, height: 900});
  const {Sheet} = kit.load<SheetModule>('src/core/ui/components/Sheet.tsx', {'react-native': {...kit.rn, Modal: closedModal('Modal')}});
  const view = render(countrySheet(Sheet, false, spy()));
  act(() => kit.rn.setWindowDimensions({width: 390, height: 844}));
  view.update(countrySheet(Sheet, true, spy()));
  const panel = reanimated.view('country-sheet')!;
  assert.equal(panel.rendered.opacity, 0);
  assert.equal(panel.rendered.width, '100%');
  assert.equal(panel.effective().opacity, 1);
  assert.deepEqual(panel.effective().transform, [{translateY: 0}]);
  view.unmount();
});

test('an auto sheet mounted closed during hydration on a wide window opens in place as a dialog', async () => {
  const reanimated = createReanimatedWebMock({dom: true});
  const kit = createKit({web: true, mocks: {'react-native-reanimated': reanimated.module}});
  kit.rn.setWindowDimensions({width: 1280, height: 900});
  const page: {open: (() => void) | null} = {open: null};
  const view = await assertHydrates({
    render: () => {
      const {Sheet} = kit.load<SheetModule>('src/core/ui/components/Sheet.tsx', domMocks(kit));
      function StreamingPage() {
        const [open, setOpen] = React.useState(false);
        page.open = () => setOpen(true);
        return React.createElement('main', null, React.createElement('h1', null, 'Streaming'), countrySheet(Sheet, open, () => setOpen(false), 'p'));
      }
      return React.createElement(StreamingPage);
    },
  });
  try {
    assert.equal(view.html(), '<main><h1>Streaming</h1></main>');
    await view.act(() => page.open!());
    const panel = reanimated.view('country-sheet')!;
    assert.equal(panel.rendered.width, 560);
    assert.deepEqual(panel.rendered.transform, [{translateY: 900}]);
    assert.deepEqual(panel.effective().transform, [{translateY: 0}]);
    assert.equal(panel.effective().opacity, 1);
    assert.match(view.html(), /<div data-testid="country-sheet">.*<p>India<\/p>.*<\/div>/);
    assert.deepEqual(view.warnings, []);
  } finally {
    view.unmount();
  }
});

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import type {TestContext} from 'node:test';
import React from 'react';
import type {TitleKey} from '@/core/domain/keys';
import brand from '../../config/brand.json' with {type: 'json'};
import {loadTs, transpileTs} from './loadTs.mts';
import {createRnMock, spy} from './rnMock.mts';
import {act, render} from './render.mts';
import type {RenderResult} from './render.mts';

interface Item {
    id: string;
}

function writeModule(t: TestContext, name: string, source: string): string {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'yify-harness-'));
    t.after(() => fs.rmSync(directory, {recursive: true, force: true}));
    const file = path.join(directory, name);
    fs.writeFileSync(file, source);
    return file;
}

test('loadTs resolves @/ imports, JSON imports and mocks from a TSX module', (t) => {
    const file = writeModule(t, 'Probe.tsx', `
        import {View, Text, useWindowDimensions} from 'react-native';
        import {slugify} from '@/core/domain/slug';
        import {brand} from '@/core/config/brand';
        import type {TitleKey} from '@/core/domain/keys';
        export const KEY: TitleKey = 'movie:603';
        export function Probe({title}: {title: string}) {
            const {width} = useWindowDimensions();
            return (
                <View role="button" aria-label={brand.appName}>
                    <Text>{slugify(title)}</Text>
                    <Text>{width}</Text>
                </View>
            );
        }
    `);
    const rn = createRnMock();
    const {Probe, KEY} = loadTs<{Probe: (props: {title: string}) => React.ReactElement; KEY: TitleKey}>(file, {'react-native': rn});
    assert.equal(KEY, 'movie:603');
    const view = render(React.createElement(Probe, {title: 'The Matrix'}));
    const [button] = view.byRole('button');
    assert.equal(button.type, 'View');
    assert.equal(view.byLabel(brand.appName)[0], button);
    const texts = () => view.root.findAll((node) => node.type === 'Text').map((node) => node.props.children);
    assert.deepEqual(texts(), ['the-matrix', 390]);
    act(() => rn.setWindowDimensions({width: 1280}));
    assert.deepEqual(texts(), ['the-matrix', 1280]);
    view.update(React.createElement(Probe, {title: 'Fast & Furious'}));
    assert.deepEqual(texts(), ['fast-and-furious', 1280]);
    view.unmount();
});

test('the react-native mock keeps props on host components and records spy calls', () => {
    const rn = createRnMock();
    const items: Item[] = [{id: 'a'}, {id: 'b'}];
    const view = render(React.createElement(rn.FlatList, {
        data: items, keyExtractor: (item: Item) => item.id, accessibilityLabel: 'Results',
        renderItem: ({item}: {item: Item}) => React.createElement(rn.Text, {role: 'listitem'}, item.id),
    }));
    assert.equal(view.byLabel('Results')[0].props.data, items);
    assert.deepEqual(view.byRole('listitem').map((node) => node.props.children), ['a', 'b']);
    rn.Linking.openURL('https://example.test');
    assert.deepEqual(rn.Linking.openURL.calls, [['https://example.test']]);
    assert.equal(rn.Platform.OS, 'android');
    assert.equal(rn.Platform.select({android: 'a', default: 'd'}), 'a');
    assert.deepEqual(rn.StyleSheet.flatten([{a: 1}, [{b: 2}], null]), {a: 1, b: 2});
    const listener = spy();
    const subscription = rn.AppState.addEventListener('change', listener);
    rn.setAppState('background');
    subscription.remove();
    rn.setAppState('active');
    assert.deepEqual(listener.calls, [['background']]);
    assert.equal(rn.AppState.currentState, 'active');
});

test('the FlatList mock renders its header, its empty state when there is no data, and its footer', () => {
    const rn = createRnMock();
    const Header = () => React.createElement(rn.Text, null, 'Header');
    const list = (data: Item[]) => React.createElement(rn.FlatList, {
        data,
        keyExtractor: (item: Item) => item.id,
        renderItem: ({item}: {item: Item}) => React.createElement(rn.Text, null, item.id),
        ListHeaderComponent: Header,
        ListEmptyComponent: React.createElement(rn.Text, null, 'Empty'),
        ListFooterComponent: React.createElement(rn.Text, null, 'Footer'),
    });
    const textsOf = (view: RenderResult) => view.root.findAll((node) => node.type === 'Text').map((node) => node.props.children);
    assert.deepEqual(textsOf(render(list([{id: 'a'}, {id: 'b'}]))), ['Header', 'a', 'b', 'Footer']);
    assert.deepEqual(textsOf(render(list([]))), ['Header', 'Empty', 'Footer']);
});

test('transpileTs keeps type-only imports out of the CommonJS output', () => {
    const code = transpileTs("import type {A} from './a';\nimport b from './b';\nexport const value: A = b;\n", 'probe.ts');
    assert.match(code, /require\("\.\/b"\)/);
    assert.doesNotMatch(code, /require\("\.\/a"\)/);
});

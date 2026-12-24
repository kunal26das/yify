import assert from 'node:assert/strict';
import {test} from 'node:test';
import React from 'react';
import {assertHydrates, renderHydration} from './hydration.mts';

const h = React.createElement;

function subscribe() {
    return () => undefined;
}

function useClientValue<Value>(read: () => Value, server: Value): Value {
    return React.useSyncExternalStore(subscribe, read, () => server);
}

function storedLabel() {
    return typeof window === 'undefined' ? null : window.localStorage.getItem('label');
}

test('a tree that keeps client-only state out of the hydration render hydrates and then shows the client value', async (t) => {
    function Label() {
        const label = useClientValue(() => storedLabel() ?? 'none', 'none');
        return h('p', {id: 'label'}, `label ${label}`);
    }
    const view = await assertHydrates({
        storage: {label: 'stored'},
        render: () => h('main', null, h(React.Suspense, {fallback: h('p', null, 'loading')}, h(Label))),
    });
    t.after(() => view.unmount());
    assert.equal(view.serverHtml, '<main><!--$--><p id="label">label none</p><!--/$--></main>');
    assert.equal(view.html(), '<main><!--$--><p id="label">label stored</p><!--/$--></main>');
    assert.equal(typeof window, 'object');
    view.unmount();
    assert.equal(typeof window, 'undefined');
});

test('a tree that reads storage while rendering differs from the server and React reports the recovery', async () => {
    function Label() {
        const [label] = React.useState(() => storedLabel() ?? 'none');
        return h('p', null, `label ${label}`);
    }
    const options = {storage: {label: 'stored'}, render: () => h('main', null, h(Label))};
    const view = await renderHydration(options);
    try {
        assert.equal(view.serverHtml, '<main><p>label none</p></main>');
        assert.equal(view.hydrationHtml, '<main><p>label stored</p></main>');
        assert.equal(view.errors.length, 1);
        assert.match(view.errors[0], /Hydration failed because the server rendered text didn't match the client/);
    } finally {
        view.unmount();
    }
    await assert.rejects(assertHydrates(options), /The client hydration render must equal the server render/);
    assert.equal(typeof window, 'undefined');
});

test('an attribute that differs only on the client fails even though React keeps the server attribute', async () => {
    function Badge() {
        const [tone] = React.useState(() => storedLabel() ?? 'plain');
        return h('span', {'data-tone': tone}, 'badge');
    }
    const view = await renderHydration({storage: {label: 'loud'}, render: () => h(Badge)});
    try {
        assert.deepEqual(view.errors, []);
        assert.equal(view.warnings.length, 1);
        assert.match(view.warnings[0], /didn't match the client properties/);
        assert.equal(view.html(), '<span data-tone="plain">badge</span>');
    } finally {
        view.unmount();
    }
});

test('document attribute writes are recorded with their element, and the document starts from the given state', async (t) => {
    function Stamp({value}: {value: string}) {
        React.useEffect(() => {
            document.documentElement.dataset.stamp = value;
            document.querySelector('meta[name="theme-color"]')!.setAttribute('content', value);
        }, [value]);
        return h('p', null, value);
    }
    const view = await assertHydrates({
        htmlAttributes: {'data-theme': 'light'},
        head: '<meta name="theme-color" content="#000000"/>',
        render: () => h(Stamp, {value: 'red'}),
    });
    t.after(() => view.unmount());
    assert.deepEqual(view.mutations(view.document.documentElement), [{element: 'html', name: 'data-stamp', value: 'red'}]);
    assert.deepEqual(view.mutations().map((entry) => entry.element), ['html', 'meta']);
    assert.equal(view.document.documentElement.dataset.theme, 'light');
    assert.equal(view.document.querySelector('meta[name="theme-color"]')!.getAttribute('content'), 'red');
});

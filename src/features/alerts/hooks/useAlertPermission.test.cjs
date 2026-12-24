const assert = require('node:assert/strict');
const {test} = require('node:test');
const {React, act, createKit, render} = require('../../../core/ui/testing/kit.cjs');

function fixture({status = 'denied'} = {}) {
  const kit = createKit();
  const foreground = new Set();
  const state = {status, requests: 0, registrations: 0, requestError: null, registerError: null, requestWait: null};
  const switchModule = kit.load('src/features/alerts/stores/alertSwitch.ts');
  const {useAlertPermission} = kit.load('src/features/alerts/hooks/useAlertPermission.ts', {
    '../stores/alertSwitch': switchModule,
    '@/core/platform/appState': {subscribeForeground: (listener) => {
      foreground.add(listener);
      return () => foreground.delete(listener);
    }},
    '../platform/notifications': {
      alertPermissionStatus: async () => state.status,
      requestAlertPermission: async () => {
        state.requests += 1;
        if (state.requestError !== null) throw state.requestError;
        if (state.requestWait !== null) await state.requestWait;
        state.status = 'granted';
        return true;
      },
    },
    '../runtime': {registerAlerts: async () => {
      state.registrations += 1;
      if (state.registerError !== null) throw state.registerError;
    }},
  });
  const {alertSwitch} = switchModule;
  let current = null;
  function Probe() {
    current = useAlertPermission();
    return React.createElement('View');
  }
  return {kit, state, foreground, alertSwitch, Probe, current: () => current};
}

async function mount(f) {
  const view = render(React.createElement(f.Probe));
  await act(async () => undefined);
  return view;
}

test('the permission is read on mount and on return to the app, never prompting', async () => {
  const f = fixture();
  const view = await mount(f);
  assert.equal(f.current().status, 'denied');
  assert.equal(f.state.requests, 0);
  f.state.status = 'granted';
  await act(async () => {
    for (const listener of f.foreground) listener(true);
  });
  assert.equal(f.current().status, 'granted');
  assert.equal(f.state.requests, 0);
  view.unmount();
  assert.equal(f.foreground.size, 0);
});

test('only turning alerts on asks for permission, and a grant registers the alerts', async () => {
  const f = fixture({status: 'undetermined'});
  await mount(f);
  await act(async () => f.current().toggle(false));
  assert.equal(f.state.requests, 0);
  assert.equal(f.alertSwitch.get(), false);
  assert.equal(JSON.parse(f.kit.kv.data.get('v2.alerts')).d.enabled, false);
  await act(async () => f.current().toggle(true));
  assert.equal(f.state.requests, 1);
  assert.equal(f.state.registrations, 1);
  assert.equal(f.current().status, 'granted');
  assert.equal(f.alertSwitch.get(), true);
});

test('permission and registration failures are contained and can be retried', async () => {
  const f = fixture({status: 'undetermined'});
  await mount(f);
  f.state.requestError = new Error('prompt unavailable');
  await act(async () => f.current().toggle(true));
  assert.equal(f.state.registrations, 0);
  assert.equal(f.current().error, 'Could not enable alerts. Please try again.');
  f.state.requestError = null;
  f.state.registerError = new Error('scheduler unavailable');
  await act(async () => f.current().toggle(true));
  assert.equal(f.current().status, 'granted');
  assert.equal(f.current().error, 'Could not enable alerts. Please try again.');
  f.state.registerError = null;
  await act(async () => f.current().toggle(true));
  assert.equal(f.current().error, null);
});

test('turning alerts off while the prompt is open does not register them', async () => {
  const f = fixture({status: 'undetermined'});
  await mount(f);
  let grant = () => undefined;
  f.state.requestWait = new Promise((resolve) => {
    grant = resolve;
  });
  await act(async () => {
    const enabling = f.current().toggle(true);
    await f.current().toggle(false);
    grant();
    await enabling;
  });
  assert.equal(f.alertSwitch.get(), false);
  assert.equal(f.state.registrations, 0);
});

test('a permission read during the prompt does not skip the registration', async () => {
  const f = fixture({status: 'undetermined'});
  await mount(f);
  let grant = () => undefined;
  f.state.requestWait = new Promise((resolve) => {
    grant = resolve;
  });
  await act(async () => {
    const enabling = f.current().toggle(true);
    f.state.status = 'granted';
    for (const listener of f.foreground) listener(true);
    grant();
    await enabling;
  });
  assert.equal(f.current().status, 'granted');
  assert.equal(f.state.registrations, 1);
});

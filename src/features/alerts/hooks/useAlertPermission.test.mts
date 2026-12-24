import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {AlertPermissionState} from '@/features/alerts/hooks/useAlertPermission';
import type {AlertPermission} from '@/features/alerts/platform/notifications';
import {React, act, createKit, render} from '../../../core/ui/testing/kit.mts';

interface PermissionState {
  status: AlertPermission;
  requests: number;
  registrations: number;
  requestError: Error | null;
  registerError: Error | null;
  requestWait: Promise<void> | null;
}

type ForegroundListener = (foreground: boolean) => void;

function fixture({status = 'denied'}: {status?: AlertPermission} = {}) {
  const kit = createKit();
  const foreground = new Set<ForegroundListener>();
  const state: PermissionState = {status, requests: 0, registrations: 0, requestError: null, registerError: null, requestWait: null};
  const switchModule = kit.load<typeof import('@/features/alerts/stores/alertSwitch')>('src/features/alerts/stores/alertSwitch.ts');
  const {useAlertPermission} = kit.load<typeof import('@/features/alerts/hooks/useAlertPermission')>('src/features/alerts/hooks/useAlertPermission.ts', {
    '../stores/alertSwitch': switchModule,
    '@/core/platform/appState': {subscribeForeground: (listener: ForegroundListener) => {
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
  let current: AlertPermissionState | null = null;
  function Probe() {
    current = useAlertPermission();
    return React.createElement('View');
  }
  return {kit, state, foreground, alertSwitch, Probe, current: () => current};
}

async function mount(f: ReturnType<typeof fixture>) {
  const view = render(React.createElement(f.Probe));
  await act(async () => undefined);
  return view;
}

test('the permission is read on mount and on return to the app, never prompting', async () => {
  const f = fixture();
  const view = await mount(f);
  assert.equal(f.current()!.status, 'denied');
  assert.equal(f.state.requests, 0);
  f.state.status = 'granted';
  await act(async () => {
    for (const listener of f.foreground) listener(true);
  });
  assert.equal(f.current()!.status, 'granted');
  assert.equal(f.state.requests, 0);
  view.unmount();
  assert.equal(f.foreground.size, 0);
});

test('only turning alerts on asks for permission, and a grant registers the alerts', async () => {
  const f = fixture({status: 'undetermined'});
  await mount(f);
  await act(async () => f.current()!.toggle(false));
  assert.equal(f.state.requests, 0);
  assert.equal(f.alertSwitch.get(), false);
  assert.equal(JSON.parse(f.kit.kv.data.get('v2.alerts')!).d.enabled, false);
  await act(async () => f.current()!.toggle(true));
  assert.equal(f.state.requests, 1);
  assert.equal(f.state.registrations, 1);
  assert.equal(f.current()!.status, 'granted');
  assert.equal(f.alertSwitch.get(), true);
});

test('permission and registration failures are contained and can be retried', async () => {
  const f = fixture({status: 'undetermined'});
  await mount(f);
  f.state.requestError = new Error('prompt unavailable');
  await act(async () => f.current()!.toggle(true));
  assert.equal(f.state.registrations, 0);
  assert.equal(f.current()!.error, 'Could not enable alerts. Please try again.');
  f.state.requestError = null;
  f.state.registerError = new Error('scheduler unavailable');
  await act(async () => f.current()!.toggle(true));
  assert.equal(f.current()!.status, 'granted');
  assert.equal(f.current()!.error, 'Could not enable alerts. Please try again.');
  f.state.registerError = null;
  await act(async () => f.current()!.toggle(true));
  assert.equal(f.current()!.error, null);
});

test('turning alerts off while the prompt is open does not register them', async () => {
  const f = fixture({status: 'undetermined'});
  await mount(f);
  let grant: () => void = () => undefined;
  f.state.requestWait = new Promise((resolve) => {
    grant = resolve;
  });
  await act(async () => {
    const enabling = f.current()!.toggle(true);
    await f.current()!.toggle(false);
    grant();
    await enabling;
  });
  assert.equal(f.alertSwitch.get(), false);
  assert.equal(f.state.registrations, 0);
});

test('a permission read during the prompt does not skip the registration', async () => {
  const f = fixture({status: 'undetermined'});
  await mount(f);
  let grant: () => void = () => undefined;
  f.state.requestWait = new Promise((resolve) => {
    grant = resolve;
  });
  await act(async () => {
    const enabling = f.current()!.toggle(true);
    f.state.status = 'granted';
    for (const listener of f.foreground) listener(true);
    grant();
    await enabling;
  });
  assert.equal(f.current()!.status, 'granted');
  assert.equal(f.state.registrations, 1);
});

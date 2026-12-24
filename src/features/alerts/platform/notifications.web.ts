import {KEYS} from '@/core/storage/keys';
import {kv} from '@/core/storage/kv';
import {ALERT_KEY_PREFIXES} from '@/core/storage/legacyV1';
import type {AlertDelivery, ScheduledAlert} from '../coordinator';
import {localNotificationDateKey} from '../dailyPicks';
import {isWithinQuietHours} from '../newMovies';
import type {AlertSettings} from '../settings';
import {readAlertSettings} from '../settings';
import {prefixedStore} from '../store';

export type AlertPermission = 'granted' | 'undetermined' | 'denied' | 'unavailable';

export interface AlertLifecycle {
  refresh(active: boolean): void;
  invalidate(): void;
  sync(): void;
}

export type AlertTapListener = (data: unknown) => void;

interface DesktopBridge {
  setNotificationSettings(value: string): void;
}

export const LAST_DAILY_KEY = 'last-daily-date';
export const LAST_ARRIVAL_KEY = 'last-arrival-id';
const HOURLY_MS = 60 * 60 * 1000;
const WATCHED_KEYS: ReadonlySet<string> = new Set([KEYS.prefs, KEYS.alerts, KEYS.watchlist, KEYS.diary]);
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const tapListeners = new Set<AlertTapListener>();
const deliveryStore = prefixedStore(kv, ALERT_KEY_PREFIXES.delivery);
let bound = false;
let rendererDailyDelivery = false;

function hasNotificationApi(): boolean {
  return typeof window !== 'undefined' && typeof Notification !== 'undefined';
}

function desktopBridge(): DesktopBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge: unknown = Reflect.get(window, 'yifyDesktop');
  if (typeof bridge !== 'object' || bridge === null) return null;
  const send: unknown = Reflect.get(bridge, 'setNotificationSettings');
  return typeof send === 'function' ? {setNotificationSettings: (value) => Reflect.apply(send, bridge, [value])} : null;
}

export async function alertPermissionStatus(): Promise<AlertPermission> {
  if (!hasNotificationApi()) return 'unavailable';
  return Notification.permission === 'default' ? 'undetermined' : Notification.permission;
}

export async function hasAlertPermission(): Promise<boolean> {
  return (await alertPermissionStatus()) === 'granted';
}

export async function requestAlertPermission(): Promise<boolean> {
  if (!hasNotificationApi()) return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  try {
    return (await Notification.requestPermission()) === 'granted';
  } catch {
    return false;
  }
}

function isDaily(item: ScheduledAlert): boolean {
  return 'kind' in item.content.data && item.content.data.kind === 'daily-pick';
}

function deliver(item: ScheduledAlert): void {
  if (!hasNotificationApi() || Notification.permission !== 'granted') return;
  const daily = isDaily(item);
  if (desktopBridge() !== null && (!daily || !rendererDailyDelivery)) return;
  const {enabled, preferences} = readAlertSettings(kv);
  const now = new Date();
  if (!enabled || (daily && (!preferences.dailyPicks || document.visibilityState === 'visible'))) return;
  if (preferences.quietHours && isWithinQuietHours(now, preferences.quietStartHour, preferences.quietEndHour)) return;
  if (item.date !== null && localNotificationDateKey(item.date) !== localNotificationDateKey(now)) return;
  const key = daily ? LAST_DAILY_KEY : LAST_ARRIVAL_KEY;
  const value = daily ? localNotificationDateKey(now) : item.identifier;
  if (deliveryStore.getString(key) === value) return;
  const notification = new Notification(item.content.title, {body: item.content.body, tag: item.identifier, silent: true});
  deliveryStore.set(key, value);
  notification.onclick = () => {
    window.focus();
    for (const listener of [...tapListeners]) listener(item.content.data);
    notification.close();
  };
}

function cancelTimer(identifier: string): void {
  const timer = timers.get(identifier);
  if (timer !== undefined) clearTimeout(timer);
  timers.delete(identifier);
}

export const alertDelivery: AlertDelivery = {
  hasPermission: hasAlertPermission,
  async pending() {
    return [...timers.keys()];
  },
  async cancel(identifier) {
    cancelTimer(identifier);
  },
  async schedule(item) {
    cancelTimer(item.identifier);
    if (item.date === null) {
      deliver(item);
      return;
    }
    timers.set(item.identifier, setTimeout(() => {
      timers.delete(item.identifier);
      deliver(item);
    }, Math.max(0, item.date.getTime() - Date.now())));
  },
};

export function bindAlertLifecycle(lifecycle: AlertLifecycle): boolean | null {
  if (typeof document === 'undefined' || typeof window === 'undefined') return null;
  if (!bound) {
    bound = true;
    const activate = () => {
      if (document.visibilityState === 'visible') lifecycle.refresh(true);
    };
    document.addEventListener('visibilitychange', activate);
    window.addEventListener('focus', activate);
    window.addEventListener('storage', (event) => {
      if (event.key === null || WATCHED_KEYS.has(event.key)) lifecycle.invalidate();
    });
    setInterval(() => lifecycle.refresh(document.visibilityState === 'visible'), HOURLY_MS);
  }
  return document.visibilityState === 'visible';
}

export function desktopPayload(settings: AlertSettings, rendererDelivery: boolean): Record<string, string | number | boolean> {
  const {preferences} = settings;
  return {
    enabled: settings.enabled,
    dailyPicks: preferences.dailyPicks,
    dailyHour: preferences.dailyHour,
    quality: preferences.quality ?? '',
    minimumRating: preferences.minimumRating,
    genre: preferences.genre ?? '',
    quietHours: preferences.quietHours,
    quietStartHour: preferences.quietStartHour,
    quietEndHour: preferences.quietEndHour,
    perTitle: preferences.perTitle,
    rendererDailyDelivery: rendererDelivery,
  };
}

export function sendAlertSettings(settings: AlertSettings): boolean {
  if (typeof window === 'undefined') return false;
  const bridge = desktopBridge();
  if (bridge !== null) {
    rendererDailyDelivery = hasNotificationApi() && Notification.permission === 'granted';
    bridge.setNotificationSettings(JSON.stringify(desktopPayload(settings, rendererDailyDelivery)));
  }
  return true;
}

export function syncAlertRegistration(): Promise<void> {
  return Promise.resolve();
}

export function subscribeAlertTaps(listener: AlertTapListener): () => void {
  tapListeners.add(listener);
  return () => {
    tapListeners.delete(listener);
  };
}

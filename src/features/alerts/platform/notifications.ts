import * as BackgroundTask from 'expo-background-task';
import * as Notifications from 'expo-notifications';
import {AndroidImportance, IosAuthorizationStatus} from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import {Platform} from 'react-native';
import {isForeground, subscribeForeground} from '@/core/platform/appState';
import {kv} from '@/core/storage/kv';
import type {AlertDelivery, ScheduledAlert} from '../coordinator';
import {isWithinQuietHours} from '../newMovies';
import type {AlertSettings} from '../settings';
import {readAlertSettings} from '../settings';
import {ALERTS_CHANNEL, ALERTS_CHANNEL_NAME, ALERTS_TASK, ALERTS_TASK_INTERVAL_MINUTES} from '../task';

export type AlertPermission = 'granted' | 'undetermined' | 'denied' | 'unavailable';

export interface AlertLifecycle {
  refresh(active: boolean): void;
  invalidate(): void;
  sync(): void;
}

export type AlertTapListener = (data: unknown) => void;

const OWNED_IDENTIFIER = /^yify-(daily-pick|new-movies):/;
const BATCH_TITLE = /^\d+ new movies$/;
const SINGLE_TITLE = 'New movie added';
const handledTaps = new Set<string>();
let bound = false;
let registration: Promise<void> = Promise.resolve();

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

async function ensureChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(ALERTS_CHANNEL, {
    name: ALERTS_CHANNEL_NAME,
    importance: AndroidImportance.DEFAULT,
    sound: null,
    enableVibrate: false,
  });
}

export async function alertPermissionStatus(): Promise<AlertPermission> {
  const permissions = await Notifications.getPermissionsAsync();
  const ios = permissions.ios?.status;
  if (permissions.granted || permissions.status === Notifications.PermissionStatus.GRANTED
    || ios === IosAuthorizationStatus.PROVISIONAL || ios === IosAuthorizationStatus.EPHEMERAL) return 'granted';
  return permissions.status === Notifications.PermissionStatus.DENIED ? 'denied' : 'undetermined';
}

export async function hasAlertPermission(): Promise<boolean> {
  return (await alertPermissionStatus()) === 'granted';
}

export async function requestAlertPermission(): Promise<boolean> {
  await ensureChannel();
  if (await hasAlertPermission()) return true;
  const permissions = await Notifications.getPermissionsAsync();
  if (!permissions.canAskAgain) return false;
  await Notifications.requestPermissionsAsync({ios: {allowAlert: true, allowBadge: false, allowSound: false}});
  return hasAlertPermission();
}

function owned(request: Notifications.NotificationRequest): boolean {
  if (OWNED_IDENTIFIER.test(request.identifier)) return true;
  const title = request.content.title ?? '';
  const data = record(request.content.data);
  return (title === SINGLE_TITLE || BATCH_TITLE.test(title)) && (typeof data?.movieId === 'number' || typeof data?.count === 'number');
}

function trigger(item: ScheduledAlert): Notifications.NotificationTriggerInput {
  if (item.date === null) return {channelId: ALERTS_CHANNEL};
  return {type: Notifications.SchedulableTriggerInputTypes.DATE, date: item.date, channelId: ALERTS_CHANNEL};
}

export const alertDelivery: AlertDelivery = {
  hasPermission: hasAlertPermission,
  async pending() {
    return (await Notifications.getAllScheduledNotificationsAsync()).filter(owned).map((request) => request.identifier);
  },
  cancel(identifier) {
    return Notifications.cancelScheduledNotificationAsync(identifier);
  },
  async schedule(item) {
    await ensureChannel();
    await Notifications.scheduleNotificationAsync({
      identifier: item.identifier,
      content: {...item.content, sound: false},
      trigger: trigger(item),
    });
  },
};

export function alertPresentation(data: unknown, now: Date = new Date()): Notifications.NotificationBehavior {
  const {enabled, preferences} = readAlertSettings(kv);
  const daily = record(data)?.kind === 'daily-pick';
  const quiet = preferences.quietHours && isWithinQuietHours(now, preferences.quietStartHour, preferences.quietEndHour);
  const show = enabled && !(daily && isForeground()) && !quiet;
  return {shouldShowBanner: show, shouldShowList: show, shouldPlaySound: false, shouldSetBadge: false};
}

export function bindAlertLifecycle(lifecycle: AlertLifecycle): boolean | null {
  if (!bound) {
    bound = true;
    Notifications.setNotificationHandler({handleNotification: async (notification) => alertPresentation(notification.request.content.data)});
    subscribeForeground((active) => {
      if (!active) return;
      lifecycle.refresh(true);
      lifecycle.sync();
    });
  }
  return isForeground();
}

export function sendAlertSettings(settings: AlertSettings): boolean {
  return true;
}

export function syncAlertRegistration(): Promise<void> {
  const next = registration.catch(() => undefined).then(async () => {
    const wanted = readAlertSettings(kv).enabled && await hasAlertPermission();
    const registered = await TaskManager.isTaskRegisteredAsync(ALERTS_TASK);
    if (!wanted) {
      if (registered) await BackgroundTask.unregisterTaskAsync(ALERTS_TASK);
      return;
    }
    if (await BackgroundTask.getStatusAsync() === BackgroundTask.BackgroundTaskStatus.Restricted) return;
    if (!registered) await BackgroundTask.registerTaskAsync(ALERTS_TASK, {minimumInterval: ALERTS_TASK_INTERVAL_MINUTES});
  });
  registration = next;
  return next;
}

export function subscribeAlertTaps(listener: AlertTapListener): () => void {
  let active = true;
  const deliver = (response: Notifications.NotificationResponse | null): void => {
    if (!active || response === null) return;
    const {notification} = response;
    const key = `${notification.request.identifier}:${notification.date}`;
    if (handledTaps.has(key)) return;
    handledTaps.add(key);
    Notifications.clearLastNotificationResponse();
    listener(notification.request.content.data);
  };
  const subscription = Notifications.addNotificationResponseReceivedListener(deliver);
  queueMicrotask(() => deliver(Notifications.getLastNotificationResponse()));
  return () => {
    active = false;
    subscription.remove();
  };
}

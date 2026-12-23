import {APP_NAME} from '@/core/config/app';

export interface AlertPlatformCopy {
  masterNote: string | null;
  unavailable: string;
  blocked: string;
}

export const ALERT_PLATFORM_COPY: AlertPlatformCopy = {
  masterNote: null,
  unavailable: 'Notifications are unavailable on this device.',
  blocked: `Allow notifications for ${APP_NAME} in your device settings.`,
};

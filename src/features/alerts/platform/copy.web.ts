import {APP_NAME} from '@/core/config/app';

export interface AlertPlatformCopy {
  masterNote: string | null;
  unavailable: string;
  blocked: string;
}

export const ALERT_PLATFORM_COPY: AlertPlatformCopy = {
  masterNote: `Daily picks need an open ${APP_NAME} tab.`,
  unavailable: 'Notifications are unavailable in this browser.',
  blocked: 'Allow notifications in your browser’s site settings.',
};

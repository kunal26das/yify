import {APP_VERSION} from '@/core/config/app';
import {desktopApiOrigin} from '@/core/platform/desktop';

export const API_ORIGIN: string = desktopApiOrigin();
export const CLIENT_HEADER = `web/${APP_VERSION}`;

export function apiUrl(path: string): string {
  return `${API_ORIGIN}/api/v2${path}`;
}

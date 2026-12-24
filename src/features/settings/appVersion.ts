import Constants from 'expo-constants';
import {APP_VERSION} from '@/core/config/app';

export function appBuild(config: {android?: {versionCode?: number}} | null | undefined = Constants.expoConfig): string | null {
  const code = config?.android?.versionCode;
  return typeof code === 'number' && Number.isSafeInteger(code) && code > 0 ? String(code) : null;
}

export function versionLine(build: string | null = appBuild()): string {
  return build === null ? `Version ${APP_VERSION}` : `Version ${APP_VERSION} (${build})`;
}

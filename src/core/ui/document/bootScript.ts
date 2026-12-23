import {KEYS} from '@/core/storage/keys';
import type {ThemePreference} from '../theme/tokens';
import {tokens} from '../theme/tokens';

export interface BootConfig {
  prefsKey: string;
  entitlementKey: string;
  themes: readonly ThemePreference[];
  accents: readonly string[];
  light: string;
  dark: string;
}

export const THEME_PREFERENCES: readonly ThemePreference[] = ['system', 'light', 'dark'];

export function bootConfig(): BootConfig {
  return {
    prefsKey: KEYS.prefs,
    entitlementKey: KEYS.plusEntitlement,
    themes: THEME_PREFERENCES,
    accents: tokens.plusAccents,
    light: tokens.colors.light.surface,
    dark: tokens.colors.dark.surface,
  };
}

const BOOT_BODY = [
  'var d=document.documentElement;',
  'var w=window.yifyDesktop;',
  'if(w&&w.isDesktop===true&&typeof w.platform==="string")d.setAttribute("data-desktop",w.platform);',
  'function read(k){try{var v=JSON.parse(localStorage.getItem(k)||"null");',
  'return v&&typeof v==="object"&&typeof v.v==="number"&&"d" in v?v.d:v}catch(e){return null}}',
  'var p=read(c.prefsKey),s=p&&typeof p==="object"?p.values:null;',
  'if(s&&c.themes.indexOf(s.theme)>=0)d.setAttribute("data-theme",s.theme);',
  'var e=read(c.entitlementKey);',
  'if(s&&e&&e.active===true&&(e.expiresAt==null||Date.parse(e.expiresAt)>Date.now())&&c.accents.indexOf(s.accent)>=0)',
  'd.setAttribute("data-accent",s.accent);',
  'var t=d.getAttribute("data-theme");',
  'var l=t==="light"||(t==="system"&&!!window.matchMedia&&window.matchMedia("(prefers-color-scheme: light)").matches);',
  'var m=document.querySelector(\'meta[name="theme-color"]\');',
  'if(m)m.setAttribute("content",l?c.light:c.dark);',
].join('');

export function themeBootScript(config: BootConfig = bootConfig()): string {
  return `(function(c){try{${BOOT_BODY}}catch(e){}})(${JSON.stringify(config).replace(/</g, '\\u003c')});`;
}

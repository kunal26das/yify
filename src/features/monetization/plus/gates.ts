import type {PlusStatus} from '../public/types';
import {FREE_CUSTOM_LIST_LIMIT} from '../public/types';

export function canCreateCustomList(input: {customListCount: number; status: PlusStatus}): {allowed: true} | {allowed: false; reason: 'limit'} {
  if (input.status === 'plus' || input.customListCount < FREE_CUSTOM_LIST_LIMIT) return {allowed: true};
  return {allowed: false, reason: 'limit'};
}

export function effectiveAccent<T extends string>(input: {stored: T; status: PlusStatus; fallback: T}): T {
  return input.status === 'plus' ? input.stored : input.fallback;
}

export function insightsAccess(status: PlusStatus): 'full' | 'teaser' {
  return status === 'plus' ? 'full' : 'teaser';
}

import {readValue, writeValue} from '@/core/storage/json';
import {CODECS, KEYS} from '@/core/storage/keys';
import {kv} from '@/core/storage/kv';

export function isSignInHintShown(): boolean {
  return readValue(kv, KEYS.titleUi, CODECS.titleUi)?.signInHintShown === true;
}

export function markSignInHintShown(): void {
  writeValue(kv, KEYS.titleUi, CODECS.titleUi, {signInHintShown: true});
}

import type {WelcomeState} from '@/core/storage/keys';
import {kv} from '@/core/storage/kv';
import {useStore} from '@/core/store/createStore';
import {createWelcomeStore} from '../stores/welcome';
import {answerConsentPrompt} from './consent';

const welcome = createWelcomeStore({kv});

function selectConfirmed(state: WelcomeState | null): boolean {
  return state !== null;
}

export function isWelcomeConfirmed(): boolean {
  return welcome.isConfirmed();
}

export function subscribeWelcome(listener: () => void): () => void {
  return welcome.subscribe(listener);
}

export function useWelcomeConfirmed(): boolean {
  return useStore(welcome.store, selectConfirmed);
}

export function confirmWelcome(analytics: boolean): void {
  answerConsentPrompt(analytics);
  welcome.confirm();
}

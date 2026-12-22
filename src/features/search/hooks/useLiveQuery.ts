import {useEffect, useRef, useState} from 'react';
import type {Cancel} from '../liveSearch';
import {initialField, LIVE_SEARCH_DELAY_MS, markSent, reconcileField, scheduleCommit} from '../liveSearch';

export interface LiveQuery {
  text: string;
  onChangeText(text: string): void;
  submit(text: string): void;
}

export function useLiveQuery(source: string | null, commit: (q: string) => void): LiveQuery {
  const [field, setField] = useState(() => initialField(source));
  const current = reconcileField(field, source);
  if (current !== field) setField(current);
  const latestCommit = useRef(commit);
  const pending = useRef<Cancel | null>(null);

  useEffect(() => {
    latestCommit.current = commit;
  });

  useEffect(() => () => {
    pending.current?.();
    pending.current = null;
  }, []);

  const cancel = () => {
    pending.current?.();
    pending.current = null;
  };

  const send = (text: string) => {
    cancel();
    setField((previous) => markSent(previous, text));
    latestCommit.current(text);
  };

  return {
    text: current.text,
    onChangeText: (text) => {
      setField((previous) => ({...previous, text}));
      cancel();
      pending.current = scheduleCommit(() => send(text), LIVE_SEARCH_DELAY_MS);
    },
    submit: (text) => {
      setField((previous) => ({...previous, text}));
      send(text);
    },
  };
}

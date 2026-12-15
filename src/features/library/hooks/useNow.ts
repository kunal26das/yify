import {useEffect, useState} from 'react';
import {clock} from '../stores/clock';

export const NOW_REFRESH_MS = 60_000;

function readNow(): number {
  return clock.now();
}

export function useNow(refreshMs: number = NOW_REFRESH_MS): number {
  const [now, setNow] = useState(readNow);
  useEffect(() => {
    const timer = setInterval(() => setNow(readNow()), refreshMs);
    return () => clearInterval(timer);
  }, [refreshMs]);
  return now;
}

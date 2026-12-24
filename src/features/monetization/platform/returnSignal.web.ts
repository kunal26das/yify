export function subscribeReturn(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const onFocus = () => listener();
  window.addEventListener('focus', onFocus);
  return () => window.removeEventListener('focus', onFocus);
}

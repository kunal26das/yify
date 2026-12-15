export function startStoreUpdates(): void {
  return;
}

export function holdStoreUpdates(): () => void {
  return () => undefined;
}

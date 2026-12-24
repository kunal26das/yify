export function isClientRuntime(): boolean {
  return typeof window !== 'undefined';
}

export interface SignOutDependencies {
  currentUid(): string | null;
  prepareSignOut(uid: string): Promise<void>;
  signOut(): Promise<void>;
}

export function createSignOut(deps: SignOutDependencies): () => Promise<void> {
  let running: Promise<void> | null = null;
  return () => {
    running ??= (async () => {
      const uid = deps.currentUid();
      if (uid !== null) await deps.prepareSignOut(uid).catch(() => undefined);
      await deps.signOut();
    })().finally(() => {
      running = null;
    });
    return running;
  };
}

interface Entry {
  expiresAt: number;
  promise: Promise<unknown>;
}

export class ResponseCache {
  private readonly entries = new Map<string, Entry>();
  private readonly maxEntries: number;

  constructor(maxEntries = 120) {
    this.maxEntries = maxEntries;
  }

  getOrLoad<T>(key: string, ttlMs: number, load: () => Promise<T>, onCached?: (state: 'hit' | 'shared') => void): Promise<T> {
    const cached = this.entries.get(key);
    if (cached && cached.expiresAt > Date.now()) {
      try { onCached?.(cached.expiresAt === Infinity ? 'shared' : 'hit'); } catch {}
      this.entries.delete(key);
      this.entries.set(key, cached);
      return cached.promise as Promise<T>;
    }

    const entry: Entry = {expiresAt: Infinity, promise: Promise.resolve()};
    entry.promise = Promise.resolve().then(load).then((value) => {
      entry.expiresAt = Date.now() + ttlMs;
      return value;
    }, (error: unknown) => {
      if (this.entries.get(key) === entry) this.entries.delete(key);
      throw error;
    });
    this.entries.delete(key);
    this.entries.set(key, entry);
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
    return entry.promise as Promise<T>;
  }
}

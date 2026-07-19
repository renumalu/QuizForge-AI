// In-memory LRU-ish cache with TTL. Per-isolate — used to speed up repeated
// AI/transcript reads within a single Worker instance and short-window demo
// bursts. Not a substitute for durable caching; the DB remains the source
// of truth (study_kits / kit_chunks persist across isolates).

interface Entry<V> {
  v: V;
  exp: number;
}

export class TTLCache<K, V> {
  private map = new Map<K, Entry<V>>();
  constructor(private max = 200, private ttlMs = 60 * 60 * 1000) {}

  get(key: K): V | undefined {
    const e = this.map.get(key);
    if (!e) return undefined;
    if (Date.now() > e.exp) {
      this.map.delete(key);
      return undefined;
    }
    // refresh recency
    this.map.delete(key);
    this.map.set(key, e);
    return e.v;
  }

  set(key: K, value: V, ttlMs = this.ttlMs) {
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, { v: value, exp: Date.now() + ttlMs });
    if (this.map.size > this.max) {
      const oldest = this.map.keys().next().value as K | undefined;
      if (oldest !== undefined) this.map.delete(oldest);
    }
  }

  delete(key: K) {
    this.map.delete(key);
  }
}

// Shared caches used by transcript + Q&A pipelines.
export const transcriptCache = new TTLCache<string, unknown>(100, 2 * 60 * 60 * 1000); // 2h
export const embeddingCache = new TTLCache<string, number[]>(500, 6 * 60 * 60 * 1000); // 6h

import type { DedupeStore } from "./types.ts";

export function createMemoryDedupe(maxEntries = 10000): DedupeStore {
  const set = new Set<string>();

  return {
    has: (key: string) => set.has(key),
    put: (key: string) => {
      if (set.has(key)) return;
      set.add(key);
      if (set.size > maxEntries) {
        const first = set.values().next().value;
        if (first) set.delete(first);
      }
    },
  };
}

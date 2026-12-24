/** A repeatable 0…1 random source: the same tent looks the same after a reload. */
export function seeded(seed: number): () => number {
  let s = (Math.abs(Math.floor(seed)) * 7919 + 13) % 2147483646 + 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

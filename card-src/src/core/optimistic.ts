// Optimistic overlays: a value the user just asked for, shown until the device
// confirms it, a timeout passes, or the service call fails (rollback).
//
// Replaces the hand-rolled `_devPend`, `_outPend`, `_pendLevel`,
// `modePick`, `dirPick` maps: same keys, same 8 s backstop, same "confirmed when
// the live state matches" rule, plus rollback on error.

export class Optimistic<V> {
  private readonly items = new Map<string, { value: V; until: number }>();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();

  /**
 * @param onChange called whenever an entry appears, expires or is dropped
 * @param ttlMs default lifetime; Infinity = until confirmed/cleared (modePick)
 */
  constructor(private readonly onChange: () => void, private readonly ttlMs = 8000) {}

  set(key: string, value: V, ttlMs = this.ttlMs): void {
    this.clearTimer(key);
    const until = Number.isFinite(ttlMs) ? Date.now() + ttlMs : Infinity;
    this.items.set(key, { value, until });
    if (Number.isFinite(ttlMs)) this.arm(key, ttlMs);
    this.onChange();
  }

  /** Expiry timer of one entry (drops it and re-renders when it runs out). */
  private arm(key: string, ms: number): void {
    this.timers.set(key, setTimeout(() => {
      this.timers.delete(key);
      const it = this.items.get(key);
      if (it && it.until <= Date.now() + 5) {
        this.items.delete(key);
        this.onChange();
      }
    }, ms));
  }

  get(key: string): V | undefined {
    const it = this.items.get(key);
    if (!it) return undefined;
    if (it.until < Date.now()) return undefined;
    return it.value;
  }

  has(key: string): boolean {
    return this.get(key) !== undefined;
  }

  /** Remove one entry (e.g. rollback after a failed call). */
  delete(key: string): void {
    if (!this.items.has(key)) return;
    this.items.delete(key);
    this.clearTimer(key);
    this.onChange();
  }

  /** Drop every entry the predicate confirms (live state now matches). */
  confirm(isConfirmed: (key: string, value: V) => boolean): boolean {
    let changed = false;
    for (const [k, it] of [...this.items]) {
      if (it.until < Date.now() || isConfirmed(k, it.value)) {
        this.items.delete(k);
        this.clearTimer(k);
        changed = true;
      }
    }
    if (changed) this.onChange();
    return changed;
  }

  clear(): void {
    if (!this.items.size) return;
    this.items.clear();
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
    this.onChange();
  }

  get size(): number {
    return this.items.size;
  }

  keys(): string[] {
    return [...this.items.keys()];
  }

  entries(): [string, V][] {
    return [...this.items].filter(([, it]) => it.until >= Date.now()).map(([k, it]) => [k, it.value]);
  }

  /** Stop timers (card removed). */
  dispose(): void {
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
  }

  /** Card attached again: re-arm the expiry of the entries that outlived dispose(). */
  resume(): void {
    let changed = false;
    for (const [k, it] of [...this.items]) {
      if (!Number.isFinite(it.until) || this.timers.has(k)) continue;
      const left = it.until - Date.now();
      if (left > 0) this.arm(k, left);
      else { this.items.delete(k); changed = true; }
    }
    if (changed) this.onChange();
  }

  private clearTimer(key: string): void {
    const t = this.timers.get(key);
    if (t) {
      clearTimeout(t);
      this.timers.delete(key);
    }
  }
}

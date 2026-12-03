// Tile ordering: saved order per section, the unified
// panel's pinned quick rows, draft moves and the rearrange dirty check. Pure;
// test/unit/overview/order.test.ts snapshots them.
import type { TileOrder } from "../../../../core/settings/codecs";
import type { TileItem } from "../../api";

export type Sec = "params" | "devices" | "outlets" | "all";
export const SECS: readonly Sec[] = ["params", "devices", "outlets", "all"];

/**
 * Saved-and-present first in saved order, then present-but-unseen in default
 * order. Empty order -> items unchanged.
 */
export function applyOrder<T>(items: T[], idOf: (t: T) => string, order: string[]): T[] {
  if (!order || order.length === 0) return items;
  const pos = new Map<string, number>();
  order.forEach((id, i) => pos.set(id, i));
  const seen = items.filter((it) => pos.has(idOf(it)))
    .sort((a, b) => (pos.get(idOf(a)) as number) - (pos.get(idOf(b)) as number));
  const rest = items.filter((it) => !pos.has(idOf(it)));
  return [...seen, ...rest];
}

/** Unified order: full-width rows not yet in the saved order are pinned to the top. */
export function unifiedOrder(items: TileItem[], savedAll: string[]): TileItem[] {
  const saved = new Set(savedAll);
  const isUnseenFull = (t: TileItem) => !!t.full && !saved.has(t.id);
  const pinned = items.filter(isUnseenFull);
  const rest = items.filter((t) => !isUnseenFull(t));
  return [...pinned, ...applyOrder(rest, (t) => t.id, savedAll)];
}

/** `dragId` moved to where `targetId` sits; null when nothing moves. */
export function moveId(list: string[], dragId: string, targetId: string): string[] | null {
  if (dragId === targetId) return null;
  const arr = [...list];
  const from = arr.indexOf(dragId), to = arr.indexOf(targetId);
  if (from < 0 || to < 0) return null;
  arr.splice(from, 1);
  arr.splice(to, 0, dragId);
  return arr;
}

const hidNorm = (m: Record<string, boolean>) => Object.keys(m).filter((k) => m[k]).sort().join("\u0001");

/** The rearrange draft differs from what was showing on entry (drives Apply). */
export function orderDirty(
  draft: TileOrder | null, base: TileOrder | null,
  hiddenDraft: Record<string, boolean> | null, hidden: Record<string, boolean>,
): boolean {
  if (!draft || !base) return false;
  const norm = (a: string[]) => a.join("\u0001");
  const orderChanged = SECS.some((s) => norm(draft[s]) !== norm(base[s]));
  return orderChanged || hidNorm(hiddenDraft ?? {}) !== hidNorm(hidden);
}

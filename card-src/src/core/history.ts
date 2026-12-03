// Recorder history over `history/history_during_period`, shared by every graph,
// timeline and trend of a card (one shared cache). Same request
// (minimal_response, no_attributes), plus:
// - one cache per entity covering the widest window fetched so far,
// - staleness: a request older than maxAgeMs fetches only the new tail
// (incremental) instead of the whole window again,
// - in-flight de-duplication,
// - errors are kept.
//
// Tail replies start with HA's start-time row (include_start_time_state: the
// state AT start_time, stamped start_time). It is not a state change, so tail
// rows that repeat the last known state are dropped. After every tail merge the
// cache is trimmed to the widest window asked for (+ TRIM_MARGIN_MS), keeping
// the last row before it as the start state, so a view left open for days does
// not grow without bound.

import type { HomeAssistant } from "./hass";

export interface Sample { t: number; v: number }
export interface Transition { t: number; on: boolean }

interface Row { t: number; s: string }
interface Entry {
  rows: Row[];
  from: number;      // window start covered (ms)
  to: number;        // end of the last fetch (ms)
  span: number;      // widest window asked for (ms): the trim keeps this much
  fetchedAt: number; // when the last fetch landed (ms)
  loading: boolean;
  error?: string;
}

export interface Series<T> {
  data: T[] | undefined;
  loading: boolean;
  error?: string;
}

type RawRow = { s?: string; state?: string; lu?: number; lc?: number; last_updated?: string; last_changed?: string };

function rowTime(r: RawRow): number {
  return r.lu != null ? r.lu * 1000 : Date.parse(r.last_updated ?? r.last_changed ?? "");
}

/** Tail rows after the cached ones that change the state (HA's start-time row repeats it). */
function newRows(cached: Row[], tail: Row[]): Row[] {
  const last = cached.length ? cached[cached.length - 1] : undefined;
  let state = last?.s;
  const out: Row[] = [];
  for (const r of tail) {
    if (last && r.t <= last.t) continue;
    if (r.s === state) continue;
    out.push(r);
    state = r.s;
  }
  return out;
}

/** Drop rows older than the widest window (+ margin); the last older row stays as the start state. */
function trim(e: Entry, now: number): void {
  const cutoff = now - e.span - HistoryClient.TRIM_MARGIN_MS;
  if (e.from >= cutoff) return;
  let i = 0;
  while (i < e.rows.length && e.rows[i].t < cutoff) i++;
  if (i > 1) e.rows = e.rows.slice(i - 1);
  e.from = cutoff;
}

export class HistoryClient {
  /** Delay before a failed request is retried. */
  static RETRY_MS = 15000;
  /** History kept beyond the widest window before the trim drops it. */
  static TRIM_MARGIN_MS = 30 * 60 * 1000;
  private readonly cache = new Map<string, Entry>();

  constructor(
    private readonly hass: () => HomeAssistant | undefined,
    private readonly onLoad: () => void,
    private readonly now: () => number = () => Date.now(),
  ) {}

  /**
 * Make sure `eid` has history for the last `hours`, re-fetching the new tail
 * when the cache is older than maxAgeMs (Infinity = never refresh; e.g. the VPD trend and outlet log).
 */
  ensure(eid: string, hours: number, maxAgeMs = 15000): void {
    const h = this.hass();
    if (!h?.callWS) return;
    const now = this.now();
    const span = hours * 3600 * 1000;
    const start = now - span;
    const e = this.cache.get(eid);
    if (e && span > e.span) e.span = span;
    if (e?.loading) return;
 // After a failed request wait before retrying (no render -> fail -> render loop).
    if (e?.error && now - e.fetchedAt < HistoryClient.RETRY_MS) return;
    if (e && !e.error && e.from <= start) {
      if (now - e.fetchedAt < maxAgeMs) return;
      void this.fetch(eid, e.to - 1000, now, false);
      return;
    }
    void this.fetch(eid, start, now, true);
  }

  private async fetch(eid: string, from: number, to: number, full: boolean): Promise<void> {
    const h = this.hass();
    if (!h?.callWS) return;
    const prev = this.cache.get(eid);
    const entry: Entry = prev && !full
      ? { ...prev, loading: true }
      : { rows: prev?.rows ?? [], from, to, span: Math.max(prev?.span ?? 0, to - from), fetchedAt: prev?.fetchedAt ?? 0, loading: true };
    this.cache.set(eid, entry);
    try {
      const res = await h.callWS<Record<string, RawRow[]>>({
        type: "history/history_during_period",
        start_time: new Date(from).toISOString(),
        end_time: new Date(to).toISOString(),
        entity_ids: [eid],
        minimal_response: true,
        no_attributes: true,
      });
      const rows: Row[] = ((res && res[eid]) || [])
        .map((r) => ({ t: rowTime(r), s: String(r.s ?? r.state) }))
        .filter((r) => Number.isFinite(r.t));
      if (full || !prev) {
        entry.rows = rows;
        entry.from = from;
      } else {
        entry.rows = [...prev.rows, ...newRows(prev.rows, rows)];
        trim(entry, to);
      }
      entry.to = to;
      entry.fetchedAt = this.now();
      entry.error = undefined;
    } catch (e) {
      entry.error = e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : "error";
      if (full) entry.rows = [];
      entry.fetchedAt = this.now();
    } finally {
      entry.loading = false;
      this.onLoad();
    }
  }

  private window(eid: string, hours: number): { rows: Row[] | undefined; e?: Entry } {
    const e = this.cache.get(eid);
    if (!e) return { rows: undefined };
    if (e.error && !e.rows.length) return { rows: [], e };
    const start = this.now() - hours * 3600 * 1000;
    if (e.from > start + 1000 && e.loading) return { rows: undefined, e };
 // Rows inside the window, led by the state at the window start (as HA returns it).
    const out: Row[] = [];
    let before: Row | undefined;
    for (const r of e.rows) {
      if (r.t < start) before = r;
      else out.push(r);
    }
    if (before && e.from < start) out.unshift({ t: start, s: before.s });
    return { rows: out, e };
  }

  /** Numeric samples of the last `hours` (non-numeric states dropped). */
  numeric(eid: string, hours: number): Series<Sample> {
    const { rows, e } = this.window(eid, hours);
    return {
      data: rows?.map((r) => ({ t: r.t, v: parseFloat(r.s) })).filter((p) => Number.isFinite(p.v)),
      loading: !!e?.loading,
      error: e?.error,
    };
  }

  /** On/off transitions of the last `hours`. */
  onoff(eid: string, hours: number): Series<Transition> {
    const { rows, e } = this.window(eid, hours);
    return { data: rows?.map((r) => ({ t: r.t, on: r.s === "on" })), loading: !!e?.loading, error: e?.error };
  }

  isLoading(eid: string): boolean {
    return !!this.cache.get(eid)?.loading;
  }

  /** Drop everything (card removed / panel changed). */
  clear(): void {
    this.cache.clear();
  }
}

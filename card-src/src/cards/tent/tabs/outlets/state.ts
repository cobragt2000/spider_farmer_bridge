// State and helpers shared by the outlet tiles, pops, quick row and logs
//: the open
// pop, copy panels, staged edits (schedule periods, names, fresh-mode config,
// S-Station device type), custom names, Light Env directions and the quick-toggle
// snapshots. Custom names and directions live in card_options (dynamic keys).

import { OUTLET_MODE_FIELDS } from "../../../../core/constants";
import { ids, type Domain } from "../../../../core/ids";
import type { TentContext } from "../../context";
import {
  fmtClock, isEnvOutletMode, outletKey, outletModeDetail, type OutletPeriod,
} from "./detail";
import { optionEntries, outletName, outletNames, stripLabel } from "../../outlet-names";

/** Saved outlet state for quick-on: mode + mode config (+ Time Slot periods). */
export interface QuickSnap {
  mode: string;
  config: Record<string, string>;
  periods?: OutletPeriod[];
}

/** S-Station device-type draft. */
export interface StationDraft {
  type?: string;
  blower?: string;
  fan?: string;
  light?: string;
}

/** Every domain an outlet field entity may have. */
const FIELD_DOMAINS: Domain[] = ["binary_sensor", "button", "fan", "light", "number", "select", "sensor", "switch", "text"];

function parseSnap(raw: string | undefined): QuickSnap | null {
  if (!raw) return null;
  try {
    const v: unknown = JSON.parse(raw);
    if (!v || typeof v !== "object") return null;
 // Used as stored (a snapshot without config restores with none, as before).
    const o = v as Partial<QuickSnap>;
    return typeof o.mode === "string" && o.mode ? (o as QuickSnap) : null;
  } catch {
    return null;
  }
}

export class OutletState {
  /** Open pop: outlet key "<slot>_<n>" or null. */
  open: string | null = null;
  copyOpen = false;
  copyFromOpen = false;
  /** Copy-to selection: outlet key -> checked. */
  copySel: Record<string, boolean> = {};
  /** Time Slot working copies, by outlet key. */
  sched: Record<string, OutletPeriod[]> = {};
  /** Staged custom names, by outlet key. */
  nameDraft: Record<string, string> = {};
  /** Staged config of a freshly picked mode (or Light Env direction), by outlet key. */
  cfg: Record<string, Record<string, string>> = {};
  /** S-Station device-type drafts, by outlet key. */
  station: Record<string, StationDraft> = {};
  /** Quick-toggle snapshots of this session, by outlet key. */
  private quickMem: Record<string, QuickSnap> = {};

  constructor(readonly ctx: TentContext) {}

  private update(): void {
    this.ctx.requestUpdate();
  }

  /** Open / close an outlet's pop (closes the copy panels). */
  setOpen(key: string | null): void {
    this.open = key;
    this.copyOpen = false;
    this.copyFromOpen = false;
    this.copySel = {};
    this.update();
  }

  /** Leaving the tab abandons staged edits. */
  dropDrafts(): void {
    this.sched = {};
    this.nameDraft = {};
    this.cfg = {};
    this.station = {};
  }

  /** New panel: forget everything. */
  reset(): void {
    this.setOpen(null);
    this.dropDrafts();
    this.quickMem = {};
  }

 // ── card_options (dynamic keys) ─────────────────────────────────────────
  /** Custom names: outlet key -> name (outlet_name_<slot>_<n>). */
  names(): Record<string, string> {
    return outletNames(this.ctx);
  }
  /** Display name: the custom name when enabled and set, else "Outlet N". */
  name(slot: string, n: number): string {
    return outletName(this.ctx, slot, n);
  }
  /** Strip heading (device name or fallback). */
  stripLabel(slot: string, station = false): string {
    return stripLabel(this.ctx, slot, station);
  }
  stageName(slot: string, n: number, raw: string): void {
    this.nameDraft = { ...this.nameDraft, [outletKey(slot, n)]: raw };
    this.update();
  }
  nameDirty(slot: string, n: number): boolean {
    const k = outletKey(slot, n);
    return k in this.nameDraft && this.nameDraft[k].trim() !== (this.names()[k] ?? "").trim();
  }
  clearName(slot: string, n: number): void {
    const k = outletKey(slot, n);
    if (!(k in this.nameDraft)) return;
    const { [k]: _drop, ...rest } = this.nameDraft;
    this.nameDraft = rest;
    this.update();
  }
  /** Save a staged name ("" clears it). */
  commitName(slot: string, n: number): void {
    const k = outletKey(slot, n);
    if (!(k in this.nameDraft)) return;
    void this.ctx.options.setRaw(`outlet_name_${k}`, this.nameDraft[k].trim());
    this.clearName(slot, n);
  }

  /** Light Env direction ("Day" | "Night") saved for an outlet (oletdir_<slot>_<n>). */
  lightDir(key: string): string | undefined {
    const v = optionEntries(this.ctx, "oletdir_")[key];
    return v === "Day" || v === "Night" ? v : undefined;
  }
  setLightDir(key: string, dir: string): void {
    void this.ctx.options.setRaw(`oletdir_${key}`, dir);
  }

 // ── quick-toggle snapshots (olq_<slot>_<n>) ─────────────────────────────
  /** Mode + its config fields, read from the outlet's entities. */
  snapshot(slot: string, n: number): QuickSnap {
    const mode = this.ctx.r.get(ids.outletMode(slot, n))?.state || "Manual";
    const config: Record<string, string> = {};
    for (const f of OUTLET_MODE_FIELDS[mode] ?? []) {
      for (const dom of ["text", "number", "select", "switch"] as const) {
        const e = this.ctx.r.get(ids.outletField(dom, slot, n, f));
        if (e) { config[f] = e.state; break; }
      }
    }
    return { mode, config };
  }
  remember(slot: string, n: number, snap: QuickSnap): void {
    const k = outletKey(slot, n);
    this.quickMem[k] = snap;
    void this.ctx.options.setRaw(`olq_${k}`, JSON.stringify(snap));
  }
  /** Saved snapshot: this session's first, then the stored copy (own pending write, else server). */
  recall(slot: string, n: number): QuickSnap | null {
    const k = outletKey(slot, n);
 // Track the card_options carrier so an echoed snapshot re-renders the tile.
    this.ctx.r.get(ids.alarmSettings(this.ctx.panel));
    return this.quickMem[k] ?? parseSnap(this.ctx.options.raw(`olq_${k}`));
  }
  /** A non-Manual quick-toggle profile is saved ("Quick Toggle Active"). */
  quickActive(slot: string, n: number): boolean {
    const s = this.recall(slot, n);
    return !!(s && s.mode && s.mode !== "Manual");
  }
  /**
 * Forget a profile (any change other than a quick-toggle, or after quick-on
 * used it). A snapshot written but not yet echoed by HA is cleared too, so
 * the late echo cannot bring it back (same rule as the device dlq_ profiles).
 */
  forgetQuick(slot: string, n: number): void {
    const k = outletKey(slot, n);
    delete this.quickMem[k];
    if (this.ctx.options.raw(`olq_${k}`)) void this.ctx.options.setRaw(`olq_${k}`, "");
  }

 // ── Time Slot schedule drafts ───────────────────────────────────────────
  periods(slot: string, n: number): OutletPeriod[] {
    return this.sched[outletKey(slot, n)] ?? this.ctx.model.outletPeriodsLive<OutletPeriod>(slot, n);
  }
  editPeriods(slot: string, n: number, fn: (arr: OutletPeriod[]) => void): void {
    const k = outletKey(slot, n);
    const copy = JSON.parse(JSON.stringify(this.periods(slot, n))) as OutletPeriod[];
    fn(copy);
    this.sched = { ...this.sched, [k]: copy };
    this.update();
  }
  clearPeriods(slot: string, n: number): void {
    const k = outletKey(slot, n);
    if (!(k in this.sched)) return;
    const { [k]: _drop, ...rest } = this.sched;
    this.sched = rest;
    this.update();
  }
  /** Write a staged schedule (sf.set_outlet_schedule). */
  savePeriods(slot: string, n: number): void {
    const periods = this.sched[outletKey(slot, n)];
    if (!periods) return;
    void this.ctx.services.call("sf", "set_outlet_schedule", { entity_id: ids.outletMode(slot, n), periods });
    this.clearPeriods(slot, n);
  }

 // ── fresh-mode config drafts ────────────────────────────────────────────
  setCfg(key: string, patch: Record<string, string>): void {
    this.cfg = { ...this.cfg, [key]: { ...(this.cfg[key] ?? {}), ...patch } };
    this.update();
  }
  clearCfg(key: string): void {
    if (!(key in this.cfg)) return;
    const { [key]: _drop, ...rest } = this.cfg;
    this.cfg = rest;
    this.update();
  }
  clearStation(key: string): void {
    if (!(key in this.station)) return;
    const { [key]: _drop, ...rest } = this.station;
    this.station = rest;
    this.update();
  }

 // ── entities and environment control ────────────────────────────────────
  /** Existing entities of an outlet's config fields (any domain), sorted by id. */
  fieldEntities(slot: string, n: number, fields: string[]): string[] {
    const out: string[] = [];
    for (const f of fields)
      for (const dom of FIELD_DOMAINS) {
        const id = ids.outletField(dom, slot, n, f);
        if (this.ctx.r.get(id)) out.push(id);
      }
    return out.sort();
  }

  /** The card's own strip runs on an external (3rd-party) temperature source. */
  isExternal(slot: string): boolean {
    return slot === this.ctx.panel && this.ctx.options.get("tempSource") === "external";
  }

  /** Route an env mode to the integration's engine, or hand control back (sf.set_outlet_env). */
  applyEnv(slot: string, n: number, mode: string, dir: string, rollback?: () => void): void {
    const env = isEnvOutletMode(mode);
    void this.ctx.services.call("sf", "set_outlet_env", {
      entity_id: ids.outletMode(slot, n), enabled: env, mode: env ? mode : "Temperature", direction: dir,
    }, { rollback });
  }

  /** Second tile line for the outlet's (staged) mode. */
  modeDetail(slot: string, n: number, mode: string): { text: string; cls: string } | null {
    const k = outletKey(slot, n);
    const hour12 = this.ctx.options.get("hour12");
    return outletModeDetail(mode, {
      field: (d, f) => this.ctx.r.get(ids.outletField(d, slot, n, f))?.state ?? "",
      pick: this.ctx.pend.dir.get(k) ?? "",
      lightDir: this.lightDir(k),
      periods: this.periods(slot, n),
    }, (s) => fmtClock(s, hour12));
  }
}

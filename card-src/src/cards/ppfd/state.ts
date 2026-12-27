// The PPFD card's settings: live values, the last-persisted snapshot, the
// persisted JSON blob and every edit rule (
// 11607-11711, 11736-11764, 11798-11873, 12042-12074).
//
// No DOM, no hass object: the card feeds readings in and persists blobs out.
// The snapshot (`saved`) never shares an array with the live state — a
// custom-placement drag could edit the saved snapshot through a
// shared array (audit f2.mjs); every copy here is a deep copy.
//
// test/unit/ppfd/state.test.ts drives this class
// through the same edit sequences and compares the JSON byte for byte.

import type { HassEntity } from "../../core/hass";
import type { PpfdCardConfig } from "./config";
import { lightOf, lightOrDefault } from "./lights";
import {
  isPlacement, plantPositions, ppfdAt, ppfdCalRefIn, ppfdCopyPos, brightnessOf,
  type Placement, type PosList, type PpfdCalRef, type PlantPos,
} from "./model";

const IN_PER: Record<string, number> = { mm: 1 / 25.4, cm: 1 / 2.54, m: 100 / 2.54, ft: 12 };
/** A length in the entity's own unit as inches, to 2 decimals; without a known unit it is inches. */
export function toInches(v: number, unit: unknown): number {
  const k = IN_PER[String(unit ?? "").trim()];
  return k ? Math.round(v * k * 100) / 100 : v;
}

export interface PpfdState {
  /** Tent width / length / height in metres. */
  tW: number; tL: number; tH: number;
  model: string;
  /** Light height and plant height in inches. */
  hin: number; plantIn: number;
  numPlants: number;
  /** Brightness in effect (manual value or the auto-read one), %. */
  dim: number;
  /** Manual photoperiod, hours. */
  photo: number;
  metric: boolean;
  placement: Placement; rows: number; cols: number; margin: number;
  cal: number; calRef: PpfdCalRef;
  custom: PosList;
}

/** The persisted JSON (card_options "ppfd:<id>" and localStorage). Key order is fixed. */
export interface PpfdBlob {
  model: string; hin: number; plantIn: number; numPlants: number; photo: number; dim: number;
  placement: Placement; rows: number; cols: number; margin: number; cal: number; calRef: PpfdCalRef;
  custom: PosList; tW: number; tL: number; tH: number; auto: boolean; src: string;
}

/** Inputs of the card that change state: the four range/number fields of both tabs. */
export type SliderField = "hin" | "plantIn" | "numPlants" | "dim" | "photo" | "rows" | "cols" | "margin";
/** Settings-tab inputs among them (staged; the others save as you drag). */
export const STAGED_SLIDERS: readonly SliderField[] = ["numPlants", "photo", "rows", "cols", "margin"];

const initialState = (): PpfdState => ({
  tW: 0.61, tL: 1.22, tH: 1.981, model: "SE4500",
  hin: 18, plantIn: 12, numPlants: 2, dim: 100, photo: 18, metric: false,
  placement: "row", rows: 1, cols: 2, margin: 0.14, cal: 1, calRef: "",
  custom: [],
});

/** A number from a stored blob: finite numbers and numeric strings, else undefined. */
function blobNum(v: unknown): number | undefined {
  if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

export class PpfdSettings {
  s: PpfdState = initialState();
  /** The manual brightness (persisted as "dim"; s.dim may follow a light instead). */
  manualDim = 100;
  auto = false;
  brightSrc = "";
  /** Last-persisted blob: the reference for the Settings tab's Apply/Discard. */
  saved: PpfdBlob | null = null;

 /** Values from the card config. */
  configure(config: PpfdCardConfig, metric: boolean): void {
    const d = config.defaults || {}, tent = config.tent || {};
    const s = this.s;
    s.model = lightOf(config.light_model) ? (config.light_model as string) : "SE4500";
    s.hin = d.height_inches ?? 18;
    s.plantIn = d.plant_height_inches ?? 12;
    s.numPlants = d.num_plants ?? 2;
    s.placement = isPlacement(d.plant_layout) ? d.plant_layout : "row";
    s.rows = d.plant_rows ?? 1;
    s.cols = d.plant_cols ?? 2;
    s.margin = d.plant_margin ?? 0.14;
    s.cal = d.ppfd_cal ?? 1;
    s.calRef = ppfdCalRefIn(d.ppfd_cal_ref);
    s.custom = Array.isArray(d.plant_positions) ? ppfdCopyPos(d.plant_positions) : [];
    s.dim = d.dimmer_percent ?? 100;
    this.manualDim = s.dim;
    s.photo = d.photoperiod_hours ?? 18;
    s.tW = Math.max(0.3, (tent.width_ft ?? 2) * 0.3048);
    s.tL = Math.max(0.6, (tent.length_ft ?? 4) * 0.3048);
    s.tH = Math.max(0.9, (tent.height_ft ?? 6.5) * 0.3048);
    s.metric = metric;
 // The config's brightness follow/source is the default; a saved setting overrides it.
    this.auto = !!d.auto_brightness;
    this.brightSrc = d.brightness_source || "";
    this.saved = this.blob();
  }

 // ── blob ────────────────────────────────────────────────────────────────────
  blob(): PpfdBlob {
    const s = this.s;
    return {
      model: s.model, hin: s.hin, plantIn: s.plantIn,
      numPlants: s.numPlants, photo: s.photo, dim: this.manualDim,
      placement: s.placement, rows: s.rows, cols: s.cols,
      margin: s.margin, cal: s.cal, calRef: copyCalRef(s.calRef), custom: ppfdCopyPos(s.custom),
      tW: s.tW, tL: s.tL, tH: s.tH,
      auto: !!this.auto, src: this.brightSrc || "",
    };
  }

  /** Adopt a stored blob (fields that are present; malformed values are ignored). */
  applyBlob(raw: unknown): void {
    if (!raw || typeof raw !== "object") return;
    const b = raw as Record<string, unknown>;
    const s = this.s;
    if (typeof b.model === "string" && lightOf(b.model)) s.model = b.model;
    const n = (k: string): number | undefined => (b[k] != null ? blobNum(b[k]) : undefined);
    const set = (k: string, f: (v: number) => void) => { const v = n(k); if (v !== undefined) f(v); };
    set("hin", (v) => (s.hin = v));
    set("plantIn", (v) => (s.plantIn = v));
    set("numPlants", (v) => (s.numPlants = v));
    if (isPlacement(b.placement)) s.placement = b.placement;
    set("rows", (v) => (s.rows = v));
    set("cols", (v) => (s.cols = v));
    set("margin", (v) => (s.margin = v));
    set("cal", (v) => (s.cal = v));
    if (b.calRef != null) s.calRef = ppfdCalRefIn(b.calRef);
    if (Array.isArray(b.custom)) s.custom = ppfdCopyPos(b.custom);
    set("photo", (v) => (s.photo = v));
    set("dim", (v) => { this.manualDim = v; s.dim = v; });
    set("tW", (v) => (s.tW = v));
    set("tL", (v) => (s.tL = v));
    set("tH", (v) => (s.tH = v));
    if (s.placement !== "grid") s.numPlants = Math.min(12, s.numPlants); // see setPlace
    this.auto = !!b.auto;
    this.brightSrc = typeof b.src === "string" ? b.src : "";
  }

  /** Nothing staged: the current values are the persisted ones. */
  snapshot(): void {
    this.saved = this.blob();
  }

  /**
 * The blob a View-tab save persists: the live View fields, the Settings fields
 * pinned at their last-saved values (a pending Settings edit is not written).
 */
  viewBlob(): PpfdBlob {
    const b = this.blob();
    const sv = this.saved;
    if (sv) {
 // Assigning existing keys keeps the JSON key order.
      b.auto = sv.auto; b.src = sv.src; b.numPlants = sv.numPlants; b.photo = sv.photo;
      b.tW = sv.tW; b.tL = sv.tL; b.tH = sv.tH; b.placement = sv.placement;
      b.rows = sv.rows; b.cols = sv.cols; b.margin = sv.margin; b.custom = ppfdCopyPos(sv.custom);
    }
    return b;
  }

  /** A Settings-tab field differs from the snapshot (enables Apply/Discard). */
  dirty(): boolean {
    const sv = this.saved;
    if (!sv) return false;
    const s = this.s;
    return (!!this.auto) !== (!!sv.auto)
      || (this.brightSrc || "") !== (sv.src || "")
      || s.numPlants !== sv.numPlants
      || s.placement !== (sv.placement ?? "row")
      || s.rows !== (sv.rows ?? 1) || s.cols !== (sv.cols ?? 2)
      || (s.margin ?? 0.14) !== (sv.margin ?? 0.14)
      || JSON.stringify(s.custom || []) !== JSON.stringify(sv.custom || [])
      || s.photo !== (sv.photo ?? s.photo)
      || s.tW !== sv.tW || s.tL !== sv.tL || s.tH !== sv.tH;
  }

  /**
 * Discard: the Settings fields back to the snapshot. Returns true when the
 * brightness must be re-read from the light (auto on); otherwise the manual
 * brightness is back in effect.
 */
  restoreSaved(): boolean {
    const sv = this.saved;
    if (!sv) return false;
    const s = this.s;
    this.auto = !!sv.auto;
    this.brightSrc = sv.src || "";
    s.numPlants = sv.numPlants;
    s.placement = sv.placement ?? "row";
    s.rows = sv.rows ?? 1; s.cols = sv.cols ?? 2;
    s.margin = sv.margin ?? 0.14;
    s.custom = Array.isArray(sv.custom) ? ppfdCopyPos(sv.custom) : [];
    s.photo = sv.photo ?? s.photo;
    s.tW = sv.tW; s.tL = sv.tL; s.tH = sv.tH;
    if (this.auto) return true;
    s.dim = this.manualDim;
    return false;
  }

 // ── edits ───────────────────────────────────────────────────────────────────
  tentInches(): number {
    return Math.round(this.s.tH / 0.0254);
  }

 /** A slider / number input moved (`v` = Number(input.value)). */
  setSlider(field: SliderField, v: number): void {
    const s = this.s;
    const ti = this.tentInches();
    const clampInt = (lo: number, hi: number, dflt: number) => (isNaN(v) ? dflt : Math.max(lo, Math.min(hi, Math.round(v))));
    if (field === "hin") s.hin = Math.min(v, ti);
    else if (field === "plantIn") s.plantIn = Math.min(v, ti);
    else if (field === "numPlants") s.numPlants = clampInt(1, 12, 1);
    else if (field === "photo") s.photo = clampInt(1, 24, 18);
    else if (field === "rows") { s.rows = clampInt(1, 12, 1); s.numPlants = Math.max(1, s.rows * Math.max(1, s.cols)); }
    else if (field === "cols") { s.cols = clampInt(1, 12, 1); s.numPlants = Math.max(1, Math.max(1, s.rows) * s.cols); }
    else if (field === "margin") s.margin = isNaN(v) ? 0.14 : Math.max(0, Math.min(0.45, v / 100));
    else if (field === "dim") { if (!this.auto) { s.dim = v; this.manualDim = v; } }
  }

  /** Placement mode; Custom is seeded from the current layout so dragging starts where plants are. */
  setPlace(m: Placement): void {
    const s = this.s;
    if (m === "grid") s.numPlants = Math.max(1, s.rows) * Math.max(1, s.cols);
 // Only Grid goes past the 12 the Number of plants input allows (up to 12×12).
    else s.numPlants = Math.min(12, s.numPlants);
    if (m === "custom") {
      s.custom = plantPositions(s).slice(0, s.numPlants).map(([x, z]): PlantPos => [x / s.tW, z / s.tL]);
    }
    s.placement = m;
  }

  /** One custom plant moved (copy on write: the snapshot never sees it). */
  setCustom(i: number, pos: PlantPos): void {
    const next = this.s.custom.slice();
    next[i] = [pos[0], pos[1]];
    this.s.custom = next;
  }

  /** Tent dimension typed in the display unit (m or ft); light/plant height clamped into the tent. */
  setTent(which: "tW" | "tL" | "tH", raw: number): void {
    const s = this.s;
    const mult = s.metric ? 1 : 0.3048;
    const meters = isNaN(raw) ? s[which] : raw * mult;
    if (which === "tW") s.tW = Math.max(0.3, meters);
    else if (which === "tL") s.tL = Math.max(0.6, meters);
    else s.tH = Math.max(0.9, meters);
    const ti = this.tentInches();
    if (s.hin > ti) s.hin = ti;
    if (s.plantIn > ti) s.plantIn = ti;
  }

  /** Auto-read on/off; turning it on with no source picks `firstSource`. Returns true when a live read is due. */
  setAuto(on: boolean, firstSource: string | undefined): boolean {
    this.auto = on;
    if (on) {
      if (!this.brightSrc && firstSource) this.brightSrc = firstSource;
      return true;
    }
    this.s.dim = this.manualDim;
    return false;
  }

  /** Brightness follows a light whose brightness can be read (disables the slider). */
  get followsLight(): boolean {
    return this.auto && !!this.brightSrc;
  }

  /** Photoperiod follows the light's schedule (a Spider Farmer light as the source). */
  get photoFollowsLight(): boolean {
    return !!this.auto && (this.brightSrc || "").startsWith("light.");
  }

 // ── live readings ───────────────────────────────────────────────────────────
  /**
 * Dimmer / height entities and the auto-read brightness.
 * Returns true when a displayed value changed.
 */
  readLive(ents: PpfdCardConfig["entities"], get: (id: string) => HassEntity | undefined): boolean {
    const s = this.s;
    let chg = false;
    const e = ents || {};
    if (e.dimmer_percent) {
      const st = get(e.dimmer_percent);
      if (st) {
        const v = parseFloat(st.state);
        if (!isNaN(v)) {
          const nd = Math.max(10, Math.min(100, v));
          if (nd !== s.dim && !this.auto) { s.dim = nd; this.manualDim = nd; chg = true; }
        }
      }
    }
    if (e.height_inches) {
      const st = get(e.height_inches);
      if (st) {
        const v = parseFloat(st.state);
        if (!isNaN(v)) { const nh = Math.max(8, toInches(v, st.attributes?.unit_of_measurement)); if (nh !== s.hin) { s.hin = nh; chg = true; } }
      }
    }
    if (this.auto && this.brightSrc) {
      const p = brightnessOf(get(this.brightSrc));
      if (p !== s.dim) { s.dim = p; chg = true; }
    }
    return chg;
  }

 // ── calibration ─────────────────────────────────────────────────────────────
  /** Scale to the panel's PPFD sensor at the current height and brightness. False when not possible. */
  calibrateSensor(sensorVal: number): boolean {
    const s = this.s;
    const eff = Math.max(1, s.hin - s.plantIn);
    const base = ppfdAt(lightOrDefault(s.model), eff, s.dim).center;
    if (base <= 0) return false;
    s.cal = sensorVal / base;
    s.calRef = { src: "sensor" };
    return true;
  }

  /**
 * Least-squares single scale through meter readings taken at full brightness
 * at 12 in and/or 24 in (0 = no reading). False when nothing usable.
 */
  calibrateMeter(m12: number, m24: number): boolean {
    const light = lightOrDefault(this.s.model);
    const pts: [number, number][] = [];
    if (m12) pts.push([m12, ppfdAt(light, 12, 100).center]);
    if (m24) pts.push([m24, ppfdAt(light, 24, 100).center]);
    const usable = pts.filter(([, b]) => b > 0);
    if (!usable.length) return false;
    const num = usable.reduce((a, [m, b]) => a + m * b, 0);
    const den = usable.reduce((a, [, b]) => a + b * b, 0);
    if (den <= 0) return false;
    this.s.cal = num / den;
    const at: number[] = [];
    if (m12) at.push(12);
    if (m24) at.push(24);
    this.s.calRef = { src: "meter", in: at };
    return true;
  }

  resetCal(): void {
    this.s.cal = 1;
    this.s.calRef = "";
  }
}

function copyCalRef(r: PpfdCalRef): PpfdCalRef {
  if (typeof r === "string") return r;
  return r.src === "meter" ? { src: "meter", in: [...r.in] } : { src: "sensor" };
}

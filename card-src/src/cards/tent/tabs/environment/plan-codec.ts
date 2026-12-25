// Planting-plan data helpers: date
// codes, °C/°F conversion, the editor draft built from the plan sensor, the
// set_plan payload built from the draft, and the built-in templates.
//
// Pure functions. Key
// order of every object is fixed, because "My templates" store the
// draft as JSON and the set_plan payload is compared byte for byte.

import { loc } from "../../../../core/i18n";
import { numOpts, type Opt } from "../../../../core/util";

/** A draft value: a number from the sensor/preset or the string a <select> produced. */
export type PlanVal = string | number;
/** A stage's light1/light2 block (mode, ts_*, ppfd_*, go_dark, turn_off …). */
export type PlanLight = Record<string, unknown>;

/** One stage of the editor draft, in display units (°F on a °F device). */
export interface DraftStage {
  stageId: unknown;
  label: string;
  start: string;
  end: string;
  alarm: string;
  temp_day: PlanVal;
  temp_night: PlanVal;
  temp_dz: PlanVal;
  humi_day: PlanVal;
  humi_night: PlanVal;
  humi_dz: PlanVal;
  co2_day: PlanVal;
  co2_night: PlanVal;
  co2_dz: PlanVal;
  light1: PlanLight | null;
  light2: PlanLight | null;
  /** The climate's day ("08:00"–"20:00") of an app template; not edited here, only kept. */
  day?: PlanDay;
}

export interface PlanDay { start: string; end: string }

/** Which plan parts this controller has (sensor / light entity exists). */
export interface PlanCaps {
  temp: boolean;
  humi: boolean;
  co2: boolean;
  light1: boolean;
  light2: boolean;
}

/** A saved "My template": a whole plan draft under a name. */
export interface PlanTemplate {
  name: string;
  stages: DraftStage[];
}

export interface PlanPreset {
  key: string;
  label: string;
  emoji: string;
  tC: number;
  tCn: number;
  tDz: number;
  hd: number;
  hn: number;
  hDz: number;
  cd?: number;
  cn?: number;
  cDz?: number;
  ppfd: number;
  on?: string;
  off?: string;
  fade?: number;
}

/** card_options key of "My templates" and the legacy localStorage key. */
export const TEMPLATES_KEY = "plan_templates";
export const LEGACY_TEMPLATES_KEY = "sf-plan-templates";

// ── date codes ─────────────────────────────────────────────────────────────
/** Decode a stage date code: ((year*12+month+494344) << 8) | day-of-month. */
export function decodePlanDate(code: unknown): Date | null {
  const n = Number(code);
  if (!Number.isFinite(n) || n <= 0) return null;
  const day = n & 0xff;
  const months = (n >> 8) - 494344;
  if (months <= 0 || day < 1 || day > 31) return null;
  const d = new Date(Math.floor((months - 1) / 12), (months - 1) % 12, day);
  return isNaN(d.getTime()) ? null : d;
}

/** "Jun 1 – Oct 31 · 153 days" for a stage's start/end codes, or "". */
export function planStageDates(s: { start?: unknown; end?: unknown }): string {
  const a = decodePlanDate(s.start), b = decodePlanDate(s.end);
  if (!a || !b) return "";
  const fmt = (d: Date) => d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const days = Math.round((b.getTime() - a.getTime()) / 86400000) + 1;
  const yr = a.getFullYear() !== b.getFullYear() ? `, ${b.getFullYear()}` : "";
  return `${fmt(a)} – ${fmt(b)}${yr} · ${loc(days === 1 ? "{n} day" : "{n} days", { n: days })}`;
}

/** "YYYY-MM-DD" -> stage date code (null when not a date). */
export function encodePlanCode(dateStr: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr || "");
  if (!m) return null;
  const y = +m[1], mo = +m[2], d = +m[3];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return ((y * 12 + mo + 494344) << 8) | d;
}

/** Stage date code -> <input type=date> value. */
export function codeToInputDate(code: unknown): string {
  const d = decodePlanDate(code);
  if (!d) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** epoch seconds -> "YYYY-MM-DDTHH:MM" (datetime-local, local time). */
export function epochToLocalInput(epoch: unknown): string {
  const n = Number(epoch);
  if (!Number.isFinite(n) || n <= 0) return "";
  const d = new Date(n * 1000);
  const p = (x: number) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function localInputToEpoch(s: string): number | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(s || "");
  if (!m) return undefined;
  return Math.floor(new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime() / 1000);
}

// ── go-dark / turn-off thresholds (device stores °C, 0 = off) ──────────────
export function threshToDisp(c: unknown, isF: boolean): string {
  const n = Number(c);
  if (!Number.isFinite(n) || n === 0) return "0";
  return String(isF ? Math.round((n * 9) / 5 + 32) : Math.round(n));
}
export function threshToC(v: unknown, isF: boolean): number {
  const n = Number(v);
  if (!Number.isFinite(n) || n === 0) return 0;
  return isF ? Math.round((((n - 32) * 5) / 9) * 1e4) / 1e4 : n;
}
export function threshOpts(isF: boolean): Opt[] {
  const u = isF ? "°F" : "°C";
  return [{ label: "Off", value: "0" }, ...numOpts(isF ? 59 : 15, isF ? 122 : 50, 1, (n) => `${n}${u}`)];
}

/** "18h 00m" between two "HH:MM" times (over midnight), "" when not times. */
export function durText(start: unknown, stop: unknown): string {
  const a = /^(\d{2}):(\d{2})/.exec(String(start || "")), b = /^(\d{2}):(\d{2})/.exec(String(stop || ""));
  if (!a || !b) return "";
  const mins = (+b[1] * 60 + +b[2] - (+a[1] * 60 + +a[2]) + 1440) % 1440;
  const h = Math.floor(mins / 60), m = mins % 60;
  return `${h}h ${String(m).padStart(2, "0")}m`;
}

// ── light blocks ───────────────────────────────────────────────────────────
/** Time Slot 05:00–23:00 at 100 % (new stages, a light the plan lacks). */
export function defaultPlanLight(): PlanLight {
  return {
    mode: "Time Slot", ts_start: "05:00", ts_stop: "23:00", ts_bri: 100, ts_fade: 0,
    ppfd_target: 300, ppfd_start: "05:00", ppfd_stop: "23:00", ppfd_fade: 0,
    ppfd_min: 11, ppfd_max: 100, go_dark: 0, turn_off: 0,
  };
}

/** Manual and everything off: written for a light this device does not have. */
export function offPlanLight(): PlanLight {
  return {
    mode: "Manual", ts_start: "05:00", ts_stop: "23:00", ts_bri: 0, ts_fade: 0,
    ppfd_target: 0, ppfd_start: "05:00", ppfd_stop: "23:00", ppfd_fade: 0,
    ppfd_min: 0, ppfd_max: 0, go_dark: 0, turn_off: 0,
  };
}

/** An empty stage ("New stage"); `light2` differs between "Custom" and "+ Add stage". */
export function blankStage(light2: PlanLight | null): DraftStage {
  return {
    stageId: null, label: "New stage", start: "", end: "", alarm: "",
    temp_day: "", temp_night: "", temp_dz: "", humi_day: "", humi_night: "",
    humi_dz: "", co2_day: "", co2_night: "", co2_dz: "",
    light1: defaultPlanLight(), light2,
  };
}

const pv = (v: unknown): PlanVal => (typeof v === "number" || typeof v === "string" ? v : "");

/** The editor draft from the plan sensor's stages (°C -> display unit). */
export function draftFromStages(stages: Record<string, unknown>[], isF: boolean): DraftStage[] {
  const c = (v: unknown): PlanVal => {
    const n = Number(v);
    if (v == null || v === "" || !Number.isFinite(n)) return "";
    return isF ? Math.round((n * 9) / 5 + 32) : Math.round(n * 10) / 10;
  };
  const dz = (v: unknown): PlanVal => {
    const n = Number(v);
    if (v == null || v === "" || !Number.isFinite(n)) return "";
    return isF ? Math.round((n * 9) / 5) : Math.round(n * 10) / 10;
  };
  const lite = (L: unknown): PlanLight | null => {
    if (!L || typeof L !== "object") return null;
    const o = L as PlanLight;
    return { ...o, go_dark: threshToDisp(o.go_dark, isF), turn_off: threshToDisp(o.turn_off, isF) };
  };
  return stages.map((s) => ({
    stageId: s.stageId, label: (s.label as string) || "",
    start: codeToInputDate(s.start), end: codeToInputDate(s.end),
    alarm: epochToLocalInput(s.alarm),
    temp_day: c(s.temp_day), temp_night: c(s.temp_night), temp_dz: dz(s.temp_dz),
    humi_day: pv(s.humi_day), humi_night: pv(s.humi_night), humi_dz: pv(s.humi_dz),
    co2_day: pv(s.co2_day), co2_night: pv(s.co2_night), co2_dz: pv(s.co2_dz),
    light1: lite(s.light1) ?? defaultPlanLight(), light2: lite(s.light2),
    ...(s.day ? { day: s.day as PlanDay } : {}),
  }));
}

/**
 * The sf.set_plan `stages` from the draft (display unit -> °C, date codes, alarm
 * epoch). The controller rejects a plan with missing parts, so a metric whose
 * sensor this device lacks gets a default, and a light it lacks is written off.
 */
export function stagesForSave(draft: DraftStage[], isF: boolean, has: PlanCaps): Record<string, unknown>[] {
  const num = (v: unknown): number | undefined => {
    const n = Number(v);
    return v === "" || v == null || !Number.isFinite(n) ? undefined : n;
  };
  const toC = (v: unknown) => {
    const n = num(v);
    if (n === undefined) return undefined;
    return isF ? Math.round((((n - 32) * 5) / 9) * 1e4) / 1e4 : n;
  };
  const dzC = (v: unknown) => {
    const n = num(v);
    if (n === undefined) return undefined;
    return isF ? Math.round(((n * 5) / 9) * 1e4) / 1e4 : n;
  };
  const light = (L: PlanLight | null): PlanLight | undefined => {
    if (!L) return undefined;
    return { ...L, go_dark: threshToC(L.go_dark, isF), turn_off: threshToC(L.turn_off, isF) };
  };
  const orDef = (converted: number | undefined, present: boolean, def: number) =>
    converted !== undefined ? converted : present ? undefined : def;
  return draft.map((s) => {
    const start = encodePlanCode(s.start);
    const end = encodePlanCode(s.end);
 // Alarm reminder: an explicit datetime, else noon of the start date.
    let alarm = localInputToEpoch(s.alarm);
    if (alarm === undefined) {
      const sd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.start || "");
      if (sd) alarm = Math.floor(new Date(+sd[1], +sd[2] - 1, +sd[3], 12, 0, 0).getTime() / 1000);
    }
    const t: Record<string, Record<string, number>> = {};
    const put = (metric: string, day?: number, night?: number, dead?: number) => {
      const b: Record<string, number> = {};
      if (day !== undefined) b.day = day;
      if (night !== undefined) b.night = night;
      if (dead !== undefined) b.dz = dead;
      if (Object.keys(b).length) t[metric] = b;
    };
    put("temp", orDef(toC(s.temp_day), has.temp, 25), orDef(toC(s.temp_night), has.temp, 20), orDef(dzC(s.temp_dz), has.temp, 2));
    put("humi", orDef(num(s.humi_day), has.humi, 60), orDef(num(s.humi_night), has.humi, 55), orDef(num(s.humi_dz), has.humi, 5));
    put("co2", orDef(num(s.co2_day), has.co2, 500), orDef(num(s.co2_night), has.co2, 500), orDef(num(s.co2_dz), has.co2, 100));
    const out: Record<string, unknown> = { stageId: s.stageId, label: s.label, start, end, alarm, target: s.day ? { ...t, day: s.day } : t };
    out.light1 = light(has.light1 ? (s.light1 ?? defaultPlanLight()) : offPlanLight());
    out.light2 = light(has.light2 ? (s.light2 ?? defaultPlanLight()) : offPlanLight());
    return out;
  });
}

// ── templates ──────────────────────────────────────────────────────────────
/** Built-in templates in °C / %RH / ppm. Vegetative and Flowering are captured from the controller. */
export const PLAN_PRESETS: readonly PlanPreset[] = [
  { key: "seedling", label: "Seedling cultivation", emoji: "🌱",
    tC: 22.78, tCn: 22.78, tDz: 2.78, hd: 75, hn: 75, hDz: 10, cd: 600, cn: 400, cDz: 200, ppfd: 200, on: "05:00", off: "23:00", fade: 30 },
  { key: "clone", label: "Cloning and seedling", emoji: "🌿",
    tC: 23.89, tCn: 22.22, tDz: 2.78, hd: 75, hn: 75, hDz: 10, cd: 400, cn: 400, cDz: 100, ppfd: 150, on: "05:00", off: "23:00", fade: 30 },
  { key: "veg", label: "Vegetative growth", emoji: "🌿",
    tC: 29.4444, tCn: 23.8889, tDz: 2.7778, hd: 70, hn: 65, hDz: 10, cd: 1000, cn: 500, cDz: 200, ppfd: 600, on: "05:00", off: "23:00", fade: 30 },
  { key: "flower", label: "Flowering period", emoji: "🌸",
    tC: 25, tCn: 22.7778, tDz: 2.7778, hd: 55, hn: 55, hDz: 5, cd: 1000, cn: 400, cDz: 200, ppfd: 900, on: "05:00", off: "17:00", fade: 30 },
  { key: "dry", label: "Dry", emoji: "🍂",
    tC: 15.56, tCn: 15.56, tDz: 1.67, hd: 55, hn: 55, hDz: 5, ppfd: 0 },
];

/** Spider Farmer's own presets arrive with Chinese names, whatever language is asked for. */
const CLOUD_PRESET_KEYS: Record<string, string> = {
  "种子育苗": "seedling", "克隆育苗": "clone", "营养生长": "veg", "花期": "flower", "干燥": "dry",
};

/** English name (a loc() key) of a Spider Farmer preset, or the name as it came. */
export function cloudPresetLabel(name: string): string {
  const key = CLOUD_PRESET_KEYS[name.trim()];
  return PLAN_PRESETS.find((p) => p.key === key)?.label ?? name;
}

/** The account's name for each stage of a template (an account template is one stage). */
export function cloudNames(t: PlanTemplate): string[] {
  const stages = Array.isArray(t.stages) ? t.stages : [];
  if (stages.length < 2) return stages.map(() => t.name);
  const seen = new Set<string>();
  return stages.map((s, i) => {
    let name = `${t.name} - ${s.label || i + 1}`;
    if (seen.has(name)) name += ` (${i + 1})`;
    seen.add(name);
    return name;
  });
}

/** A draft stage from a built-in template, temperatures in the display unit. */
export function presetDraftStage(p: PlanPreset, isF: boolean): DraftStage {
  const c = (v: number) => (isF ? Math.round((v * 9) / 5 + 32) : Math.round(v * 10) / 10);
  const dz = (v: number) => (isF ? Math.round((v * 9) / 5) : Math.round(v * 10) / 10);
  const on = (): PlanLight => ({
    mode: "PPFD", ts_start: "05:00", ts_stop: "23:00", ts_bri: 100, ts_fade: 0,
    ppfd_target: p.ppfd ?? 300, ppfd_start: p.on ?? "05:00", ppfd_stop: p.off ?? "23:00",
    ppfd_fade: p.fade ?? 30, ppfd_min: 11, ppfd_max: 100, go_dark: 0, turn_off: 0,
  });
  const off = (): PlanLight => ({
    mode: "Time Slot", ts_start: "00:00", ts_stop: "00:00", ts_bri: 11, ts_fade: 0,
    ppfd_target: 300, ppfd_start: "05:00", ppfd_stop: "23:00", ppfd_fade: 0,
    ppfd_min: 11, ppfd_max: 100, go_dark: 0, turn_off: 0,
  });
  const L = () => (p.key === "dry" ? off() : on());
  return {
    stageId: null, label: p.label, start: "", end: "", alarm: "",
    temp_day: c(p.tC), temp_night: c(p.tCn), temp_dz: dz(p.tDz),
    humi_day: p.hd, humi_night: p.hn, humi_dz: p.hDz,
    co2_day: p.cd ?? "", co2_night: p.cn ?? "", co2_dz: p.cDz ?? "",
    light1: L(), light2: L(),
  };
}

/** "My templates" from a stored JSON string; null when absent or not a JSON array. */
export function parseTemplates(raw: string | null | undefined): PlanTemplate[] | null {
  if (!raw) return null;
  try {
    const a = JSON.parse(raw) as unknown;
    return Array.isArray(a) ? (a as PlanTemplate[]) : null;
  } catch {
    return null;
  }
}

/** Deep copy through JSON. */
export function cloneStages(stages: unknown): DraftStage[] {
  const c = JSON.parse(JSON.stringify(stages ?? [])) as unknown;
  return Array.isArray(c) ? (c as DraftStage[]) : [];
}

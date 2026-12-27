// Targets, ranges and highlight colours shared by Overview tiles, the
// Environment tab and the VPD tab (
// 5853-5858, 5871-5909). One implementation instead of per-tab copies.

import { PARAM_ALARM, PARAM_ENV_TARGET, type ColorMode } from "../../core/constants";
import type { HassEntity } from "../../core/hass";
import { ids, sfId } from "../../core/ids";
import { hhmmToMin } from "../../core/util";
import type { TentContext } from "./context";

export type Oor = "above" | "below" | "near" | null;
export interface Highlight { mode: ColorMode; color: string; state: "above" | "below" | "near" | "in" }
export interface Band { lo: number; hi: number; margin: number }

/** One alarm-threshold entry of the alarm_settings block. */
export interface AlarmMetric { key?: string; enabled?: unknown; min?: unknown; max?: unknown; [k: string]: unknown }
export interface AlarmSettings { climate?: AlarmMetric[]; substrate?: AlarmMetric[]; [k: string]: unknown }

/** Saturation vapour pressure (Tetens), kPa. */
export const svp = (tc: number): number => 0.6108 * Math.exp((17.27 * tc) / (tc + 237.3));

export class Targets {
  constructor(private readonly ctx: TentContext) {}

  private get p(): string {
    return this.ctx.panel;
  }
  private get(id: string): HassEntity | undefined {
    return this.ctx.r.get(id);
  }

  /** Day cycle now? daytime_schedule sensor, else the env day window; null = unknown. */
  cycleIsDay(): boolean | null {
    const sched = this.get(sfId("binary_sensor", this.p, "daytime_schedule"));
    if (sched && (sched.state === "on" || sched.state === "off")) return sched.state === "on";
    const s = hhmmToMin(this.get(sfId("text", this.p, "env_day_start"))?.state);
    const e = hhmmToMin(this.get(sfId("text", this.p, "env_day_end"))?.state);
    if (s == null || e == null) return null;
    const now = new Date();
    const m = now.getHours() * 60 + now.getMinutes();
    return s <= e ? m >= s && m < e : m >= s || m < e;
  }

  /** The controller's alarm thresholds (alarm_settings.attributes.settings). */
  alarmSettings(): AlarmSettings | null {
    const s = this.get(ids.alarmSettings(this.p))?.attributes.settings;
    return s && typeof s === "object" ? (s as AlarmSettings) : null;
  }

  private alarmMetric(key: string, settings = this.alarmSettings()): AlarmMetric | undefined {
    if (!settings) return undefined;
    return [...(settings.climate || []), ...(settings.substrate || [])].find((x) => x && x.key === key);
  }

  /** Above/below the enabled alarm limits of `alarmKey`. */
  outOfRange(alarmKey: string, value: number, settings = this.alarmSettings()): "above" | "below" | null {
    if (!settings || !Number.isFinite(value)) return null;
    const m = this.alarmMetric(alarmKey, settings);
    if (!m || !m.enabled) return null;
    const max = Number(m.max), min = Number(m.min);
    if (Number.isFinite(max) && value > max) return "above";
    if (Number.isFinite(min) && value < min) return "below";
    return null;
  }

  /** Highlight for a verdict, honouring the out-of-range / in-range colour modes. */
  colorForOor(oor: Oor): Highlight | null {
    const o = this.ctx.options;
    const mode = o.get("colorMode");
    if (oor === "above") return mode === "off" ? null : { mode, color: o.get("colHi"), state: "above" };
    if (oor === "below") return mode === "off" ? null : { mode, color: o.get("colLo"), state: "below" };
    if (oor === "near") return mode === "off" ? null : { mode, color: o.get("colWarn"), state: "near" };
    const modeIn = o.get("colorModeIn");
    return modeIn === "off" ? null : { mode: modeIn, color: o.get("colIn"), state: "in" };
  }

  readingColor(alarmKey: string | undefined, valueStr: string): Highlight | null {
    const v = parseFloat(valueStr);
    if (!Number.isFinite(v)) return null;
    return this.colorForOor(alarmKey ? this.outOfRange(alarmKey, v) : null);
  }

  /** Leaf VPD target bounds from the leaf_vpd_min/max numbers. */
  leafVpdRange(): { min: number | null; max: number | null } {
    const num = (e?: HassEntity) => (e && Number.isFinite(+e.state) ? +e.state : null);
    return {
      min: num(this.get(sfId("number", this.p, "leaf_vpd_min"))),
      max: num(this.get(sfId("number", this.p, "leaf_vpd_max"))),
    };
  }

  /** The plan stage driving the controller now (progress.stageId), or null. */
  planStageCurrent(): Record<string, unknown> | null {
    const plan = this.ctx.model.planInfo();
    if (!plan.active || !plan.stages.length) return null;
    const id = plan.progress ? plan.progress.stageId : undefined;
    return plan.stages.find((s) => s.stageId === id) || plan.stages[0];
  }

  /** The temperature targets are in Fahrenheit: their own unit, else Home Assistant's. */
  tempIsF(): boolean {
    const u = this.get(sfId("number", this.p, "env_temp_day"))?.attributes?.unit_of_measurement
      ?? this.ctx.hass?.config?.unit_system?.temperature;
    return u === "°F" || u === "℉";
  }

  /** Targets and alarm limits are in Home Assistant's unit, but a sensor can be given its own unit
   * in its settings there. 1: that sensor shows °F and they are °C, -1: the other way, 0: the same. */
  private otherUnit(suffix: string): number {
    const u = this.get(sfId("sensor", this.p, suffix))?.attributes?.unit_of_measurement;
    if (u !== "°C" && u !== "°F") return 0;
    return Number(u === "°F") - Number(this.tempIsF());
  }
  /** A target or limit in the unit of the tile's sensor. */
  private shown(suffix: string, v: number): number {
    const o = this.otherUnit(suffix);
    return o ? Math.round((o > 0 ? (v * 9) / 5 + 32 : ((v - 32) * 5) / 9) * 10) / 10 : v;
  }
  /** The tile's reading in the unit of the alarm limits. */
  toLimitUnit(suffix: string, v: number): number {
    const o = this.otherUnit(suffix);
    return o ? (o > 0 ? ((v - 32) * 5) / 9 : (v * 9) / 5 + 32) : v;
  }

  /** Active (day/night, plan-aware) target + dead zone of a tile suffix, in its sensor's unit. */
  targetInfo(suffix: string): { target: number; dead: number } | null {
    const t = this.targetRaw(suffix), o = t ? this.otherUnit(suffix) : 0;
    if (!t || !o) return t;
    return { target: this.shown(suffix, t.target), dead: Math.round((o > 0 ? (t.dead * 9) / 5 : (t.dead * 5) / 9) * 10) / 10 };
  }

  /** The same in the unit of the target numbers. */
  private targetRaw(suffix: string): { target: number; dead: number } | null {
    const metric = PARAM_ENV_TARGET[suffix];
    if (!metric) return null;
    const p = this.p;
    const isDay = this.cycleIsDay() !== false;
    const cur = this.planStageCurrent();
    if (cur) {
      const raw = cur[`${metric}_${isDay ? "day" : "night"}`];
      if (raw != null && Number.isFinite(Number(raw))) {
        let target = Number(raw);
        let dead = Number(cur[`${metric}_dz`]);
        if (metric === "temp" && this.tempIsF()) {
          target = (target * 9) / 5 + 32;
          if (Number.isFinite(dead)) dead = (dead * 9) / 5;
        }
        if (!Number.isFinite(dead)) dead = Number(this.get(sfId("number", p, `env_${metric}_deadband`))?.state ?? 0) || 0;
        return { target: Math.round(target * 10) / 10, dead: Math.round(dead * 10) / 10 };
      }
    }
    const tE = this.get(sfId("number", p, `env_${metric}_${isDay ? "day" : "night"}`));
    const dE = this.get(sfId("number", p, `env_${metric}_deadband`));
    if (!tE || !dE) return null;
    const target = parseFloat(tE.state), dead = parseFloat(dE.state);
    if (!Number.isFinite(target) || !Number.isFinite(dead)) return null;
    return { target, dead };
  }

  /** VPD range (kPa) implied by a temp/humidity setpoint pair and the dead zones. */
  vpdRangeNums(tempId: string, humiId: string): { lo: number; hi: number } | null {
    const te = this.get(tempId), he = this.get(humiId);
    if (!te || !he) return null;
    const t = Number(te.state), h = Number(he.state);
    if (!Number.isFinite(t) || !Number.isFinite(h)) return null;
    const tDz = Number(this.get(sfId("number", this.p, "env_temp_deadband"))?.state ?? 0) || 0;
    const hDz = Number(this.get(sfId("number", this.p, "env_humi_deadband"))?.state ?? 0) || 0;
    const isC = te.attributes.unit_of_measurement === "°C";
    const toC = (v: number) => (isC ? v : ((v - 32) * 5) / 9);
    const lo = Math.max(0, svp(toC(t - tDz)) * (1 - Math.min(100, h + hDz) / 100));
    const hi = Math.max(0, svp(toC(t + tDz)) * (1 - Math.max(0, h - hDz) / 100));
    return { lo, hi };
  }

 /** "0.85 – 1.32": the same range as text. */
  vpdRangeText(tempId: string, humiId: string): string | null {
    const r = this.vpdRangeNums(tempId, humiId);
    return r ? `${r.lo.toFixed(2)} – ${r.hi.toFixed(2)}` : null;
  }

  /** Air VPD's healthy range from the active (plan-aware) temp + humidity targets. */
  airVpdRange(): { lo: number; hi: number } | null {
    const p = this.p;
    const t = this.targetRaw("temperature");
    const h = this.targetRaw("humidity");
    if (!t || !h) {
      const s = this.cycleIsDay() !== false ? "day" : "night";
      return this.vpdRangeNums(sfId("number", p, `env_temp_${s}`), sfId("number", p, `env_humi_${s}`));
    }
    const isC = !this.tempIsF();
    const toC = (v: number) => (isC ? v : ((v - 32) * 5) / 9);
    const tC = toC(t.target);
    const tdC = isC ? t.dead : (t.dead * 5) / 9;
    const hLo = Math.max(0, h.target - h.dead), hHi = Math.min(100, h.target + h.dead);
    const lo = Math.max(0, svp(tC - tdC) * (1 - hHi / 100));
    const hi = Math.max(0, svp(tC + tdC) * (1 - hLo / 100));
    return hi > lo ? { lo, hi } : null;
  }

  /** The target-derived band of a tile suffix (independent of the colour source). */
  targetBandRaw(suffix: string): Band | null {
    const ti = this.targetInfo(suffix);
    if (ti) return { lo: ti.target - ti.dead, hi: ti.target + ti.dead, margin: ti.dead };
    if (suffix === "vpd") {
      const r = this.airVpdRange();
      return r && r.hi > r.lo ? { lo: r.lo, hi: r.hi, margin: (r.hi - r.lo) * 0.15 } : null;
    }
    if (suffix === "leaf_vpd") {
      const { min, max } = this.leafVpdRange();
      return min != null && max != null && max > min ? { lo: min, hi: max, margin: (max - min) * 0.15 } : null;
    }
    if (suffix.startsWith("soil_avg_")) {
      const a = this.alarmRange(suffix);
      if (a) return { lo: a.lo, hi: a.hi, margin: (a.hi - a.lo) * 0.06 };
    }
    return null;
  }

  /** Enabled alarm min/max of a tile suffix in its sensor's unit, or null. */
  alarmRange(suffix: string): { lo: number; hi: number } | null {
    const key = PARAM_ALARM[suffix];
    if (!key) return null;
    const m = this.alarmMetric(key);
    if (!m || !m.enabled) return null;
    const lo = Number(m.min), hi = Number(m.max);
    return Number.isFinite(lo) && Number.isFinite(hi) && hi > lo ? { lo: this.shown(suffix, lo), hi: this.shown(suffix, hi) } : null;
  }

  /** The band compared/shown, following the colour source (Leaf VPD always its own). */
  metricBand(suffix: string): Band | null {
    const t = this.targetBandRaw(suffix);
    if (suffix === "leaf_vpd") return t;
    const src = this.ctx.options.get("colorSource");
    if (src === "targets") return t;
    const a = this.alarmRange(suffix);
    const aband = a ? { lo: a.lo, hi: a.hi, margin: 0 } : null;
    if (src === "alarms") return aband;
    return t ?? aband;
  }

  /** above/below beyond the margin, near inside the margin, null within the band. */
  targetOutOfRange(suffix: string, v: number): Oor {
    const b = this.metricBand(suffix);
    if (!b) return null;
    if (v > b.hi + b.margin) return "above";
    if (v < b.lo - b.margin) return "below";
    if (v > b.hi || v < b.lo) return "near";
    return null;
  }

  /** "26°" / "79°": a °C plan value in the panel's display unit. */
  fmtTemp(c: unknown): string {
    if (c == null || c === "") return "–";
    const n = Number(c);
    if (!Number.isFinite(n)) return "–";
    return this.tempIsF() ? `${Math.round((n * 9) / 5 + 32)}°` : `${Math.round(n)}°`;
  }
}

export function fmtNum(v: unknown): string {
  if (v == null || v === "") return "–";
  const n = Number(v);
  return Number.isFinite(n) ? `${Math.round(n)}` : String(v);
}

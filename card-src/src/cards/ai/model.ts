// What the adaptive-climate learning publishes on sensor.sf_<panel>_ai_confidence
// (backend: sensor.py SfAiSensor, ai_learn.py _summarize/_assemble), and the
// pure helpers the card derives from it.
// The learning is observe-only: nothing here controls a device.

import { loc } from "../../core/i18n";

/** Forecast self-test of one model (ai_readiness.forecast_selftest). */
export interface AiForecast {
  status?: "passed" | "failed" | "pending" | string;
  skill?: number;
  windows?: number;
  horizon_min?: number;
  /** Skill at "15", "60", "180" minutes ahead (the fields above stay the 15-min result). */
  horizons?: Record<string, number | null>;
}

/** How far a learned effect can be told apart from noise. */
export type AiGainStatus = "significant" | "uncertain" | "inactive" | "pending";

/** One metric's response model: d(metric)/dt ≈ drift + Σ gain·output. */
export interface AiModel {
  drift: number;
  gains: Record<string, number>;
  /** Ventilation gains (device -> Δmetric/min per output-% per intake-gap unit). */
  vent?: Record<string, number>;
  n: number;
  r2?: number;
  /** 0…1 */
  confidence: number;
  forecast?: AiForecast;
  /** Standard error of each gain (units of `gains`; null = not determined yet). */
  gain_se?: Record<string, number | null>;
  gain_status?: Record<string, AiGainStatus>;
  /** On/off switchings seen per device. */
  switches?: Record<string, number>;
  /** Devices that always switch together; their joint gain is split equally in `gains`. */
  groups?: string[][];
}

/** The day / night model sets (present when the panel or zone has grow lights). */
export interface AiRegimeSet {
  models?: Record<string, AiModel>;
  samples?: number;
  /** 0…100 */
  confidence?: number;
}

/** Measured switch-on response of a device for one metric. */
export interface AiStep {
  events?: number;
  change: number;
  start_min?: number | null;
  t63_min?: number | null;
}

/** Per-device labels: outlets (mode, SF direction, assigned role), zone devices, externals. */
export interface AiDeviceMeta {
  panel?: string;
  base?: string;
  kind?: string;
  mode?: string;
  dir?: string | null;
  role?: string | null;
  external?: boolean;
  entity_id?: string;
}

export interface AiZonePanel {
  slot?: string;
  sensor?: boolean;
  devices?: number;
}

export interface AiZone {
  id?: string;
  name?: string;
  sensor_panel?: string;
  panels?: AiZonePanel[];
  external?: number;
}

/** A saved learning profile (ai_store.list_profiles). */
export interface AiProfile {
  id: number;
  name: string;
  panel?: string;
  created?: number;
  meta?: { devices?: string[] };
  samples?: number;
}

/** One input of the heat model: a device, or devices that always switch together. */
export interface AiThermalInput {
  members: string[];
  /** Measured power in W, or effort 0…100 %. */
  unit: "W" | "%" | string;
  /** Full level `rise` refers to (max 1-h mean seen). */
  level: number;
  /** Steady-state temperature change at `level` (difference in the model's unit). */
  rise: number | null;
  rise_se: number | null;
  status: AiGainStatus | string;
  switches: number;
}

export interface AiThermalNight {
  start: number;
  end: number;
  with_heater: number | null;
  without_heater: number | null;
  expected: number | null;
}

/** Two-store heat model of the tent (air + thermal mass, loss to the ambient). */
export interface AiThermal {
  status: "ok" | "pending" | string;
  reason?: string;
  /** "°C" or "°F": unit of every temperature and temperature difference below. */
  unit: string;
  days: number;
  ambient: string | null;
  ambient_now: number | null;
  loss_w_per_k: number | null;
  loss_w_per_k_se: number | null;
  loss_per_h: number | null;
  tau_fast_min: number | null;
  tau_slow_h: number | null;
  inputs: Record<string, AiThermalInput>;
  heaters: string[];
  heater_rise: number | null;
  heater_rise_se: number | null;
  /** Minutes ahead -> predicted tent temperature. */
  forecast: Record<string, number | null>;
  night: AiThermalNight | null;
  /** Minutes ahead -> 1 − MAE / MAE(no change) on held-out data. */
  skill: Record<string, number | null>;
  mae: Record<string, number | null>;
  mae_persistence: Record<string, number | null>;
  /** 0…100 */
  confidence: number;
  anomalies: Array<{ kind: "lamp_no_heat" | "heater_no_effect" | string; device: string; at: number }>;
  fitted_at: number;
}

/** Attributes of sensor.sf_<panel>_ai_confidence (state = overall confidence 0…100). */
/** One command the shadow controller would issue (features/ai/controller.plan_summary). */
export interface AiControlCommand {
  key: string; metric: string; output: number; display?: string; reason: string;
  /** +1 raises the metric, -1 lowers it. */
  need?: number;
  /** main: strongest device / assist: joins it / hold: keeps the metric in its band. */
  why?: "main" | "assist" | "hold" | string;
}
/** The resolved setpoint of the VPD controller. */
export interface AiControlSetpoint {
  rh: number; temp_c: number; achievable_vpd: number; clamped: boolean;
  /** Where the temperature target comes from. */
  source?: "manual" | "plan" | "current" | string;
}
/** VPD-control state published on the ai_confidence sensor (res["control"]). */
/** What the controller works with now: the panel's own Environment / plan and calibration values. */
export interface AiControlLimits {
  rh_min: number; rh_max: number;
  /** "manual": the panel has no humidity target, the card's own bounds are used. */
  rh_source: "plan" | "environment" | "manual" | string;
  temp_dead: number;
  /** K below the air. */
  leaf_offset: number;
  leaf_source: "calibration" | "manual" | "none" | string;
}
export interface AiControl {
  limits?: AiControlLimits;
  mode: string;
  enabled: boolean;
  shadow: boolean;
  allow: boolean;
  target_vpd: number;
  leaf_offset: number;
  measured_vpd?: number;
  /** measured_vpd - target_vpd (kPa); shown as Delta, no sensor. */
  vpd_error?: number;
  setpoint?: AiControlSetpoint;
  dispatch?: boolean;
  commands?: AiControlCommand[];
  notes?: string[];
}

export interface AiAttributes {
  models?: Record<string, AiModel>;
  samples?: number;
  day?: AiRegimeSet | null;
  night?: AiRegimeSet | null;
  history_days?: number | null;
  store_enabled?: boolean;
  store_rows?: number | null;
  store_recent?: number | null;
  store_recent_s?: number | null;
  store_days?: number | null;
  store_bytes?: number | null;
  store_first?: number | null;
  store_last?: number | null;
  device_meta?: Record<string, AiDeviceMeta>;
  steps?: Record<string, Record<string, AiStep>>;
  zone?: AiZone | null;
  last_fit?: number | null;
  profiles?: AiProfile[];
  thermal?: AiThermal | null;
  /** Seconds between model refits (hourly: 3600). */
  refit_s?: number;
  /** Per metric 0…1 scores the overall state is the mean of. */
  confidence_parts?: Record<string, { score: number; source: "thermal" | "rate" | string }>;
  /** VPD shadow-control state (features/ai/controller.plan_summary). */
  control?: AiControl | null;
}

export type Regime = "all" | "day" | "night";

export interface RegimeData {
  models: Record<string, AiModel>;
  samples: number;
  confidence: number;
}

export const AI_METRIC_META: Record<string, { label: string; unit: string; icon: string }> = {
  temperature: { label: "Temperature", unit: "°/min", icon: "mdi:thermometer" },
  humidity: { label: "Humidity", unit: "%/min", icon: "mdi:water-percent" },
  vpd: { label: "VPD", unit: "kPa/min", icon: "mdi:water-opacity" },
};

export const metricMeta = (mk: string): { label: string; unit: string; icon: string } =>
  AI_METRIC_META[mk] || { label: mk, unit: "/min", icon: "mdi:chart-line" };

/** English metric label (render with loc()). */
export const metricLabel = (mk: string): string => AI_METRIC_META[mk]?.label || mk;

export const AI_DEVICE_LABEL: Record<string, string> = {
  blower: "Blower", fan: "Fan", heater: "Heater",
  humidifier: "Humidifier", dehumidifier: "Dehumidifier",
  light_1: "Light 1", light_2: "Light 2",
};

/** Learning roles a plug outlet can be given (backend OUTLET_ROLES: external roles minus fan/other). */
export const AI_OUTLET_ROLES = ["humidifier", "heater", "dehumidifier", "cooler", "light"] as const;

/** Outlet modes in which SF itself drives the outlet: learned automatically. */
export const ENV_OUTLET_MODES = new Set(["Temperature", "Humidity", "CO2"]);

export const capitalize = (s: string): string => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/** Gauge / chip colour of a confidence 0…100. */
export function confColor(c: number): string {
  return c >= 66 ? "#3bbf6b" : c >= 33 ? "#e0a53b" : "#d1495b";
}

/** What a device physically is (built-in key, else its published or assigned role). */
export function devKind(dev: string, meta: AiDeviceMeta | undefined, roles: Record<string, string>): string {
  if (/^light_\d+$/.test(dev) || dev === "se_light") return "light";
  if (["heater", "humidifier", "dehumidifier", "blower", "fan", "cooler"].includes(dev)) return dev;
  return (meta?.role as string) || roles[dev] || "";
}

/**
 * Allowed direction of a device's effect on a metric: +1 can only raise, -1 can
 * only lower, 0 unconstrained. A gain against it is physically impossible and
 * is drawn neutral.
 */
export function allowedSign(kind: string, mk: string): number {
  if (mk === "temperature") {
    if (kind === "light" || kind === "heater") return 1;
    if (kind === "cooler") return -1;
  } else if (mk === "humidity") {
    if (kind === "humidifier") return 1;
    if (kind === "dehumidifier" || kind === "heater") return -1;
  }
  return 0;
}

/** Day and night models exist (the panel or zone has grow lights). */
export function hasDayNight(a: AiAttributes): boolean {
  return !!(a.day && a.night);
}

/** Models, sample count and confidence of the selected regime. */
export function regimeData(state: string | undefined, a: AiAttributes, regime: Regime): RegimeData {
  if (regime !== "all" && hasDayNight(a)) {
    const d: AiRegimeSet = a[regime] || {};
    return { models: d.models || {}, samples: Number(d.samples ?? 0), confidence: Number(d.confidence ?? 0) };
  }
  return {
    models: a.models && typeof a.models === "object" ? a.models : {},
    samples: Number(a.samples ?? 0),
    confidence: parseFloat(state ?? "") || 0,
  };
}

/** Devices the models know (union of gain keys), sorted — the profile-load match check. */
export function modelDevices(models: Record<string, AiModel>): string[] {
  const s = new Set<string>();
  for (const k of Object.keys(models)) for (const d of Object.keys(models[k].gains || {})) s.add(d);
  return [...s].sort();
}

// ── gains with uncertainty and merged devices ─────────────────────────────
// Only the backend's additive keys (gain_status, gain_se, groups) change what
// these return; without them a model yields one row per gain, in order.

/** One gain row: a device, or a group of devices that always switch together. */
export interface GainRow {
  /** Device key, or the members joined with "+". */
  key: string;
  members: string[];
  /** Gain (a group: the sum of its members' equal parts). */
  g: number;
  /** Standard error (a group: the sum of its members' parts); undefined = not published. */
  se?: number | null;
  status?: AiGainStatus;
}

/** Each grouped device -> its group (groups of two or more, first one wins). */
export function deviceGroups(models: AiModel[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const md of models) {
    for (const grp of Array.isArray(md.groups) ? md.groups : []) {
      if (!Array.isArray(grp) || grp.length < 2 || grp.some((d) => out.has(d))) continue;
      for (const d of grp) out.set(d, grp);
    }
  }
  return out;
}

/** Gain, uncertainty and status of a device or group in one model. */
export function combineGain(md: AiModel, members: string[]): Omit<GainRow, "key" | "members"> {
  const gains = md.gains || {};
  const g = members.reduce((s, d) => s + (gains[d] ?? 0), 0);
  const r: Omit<GainRow, "key" | "members"> = { g };
  if (md.gain_se) {
    const ses = members.map((d) => md.gain_se?.[d]);
    r.se = ses.every((v) => typeof v === "number") ? (ses as number[]).reduce((s, v) => s + v, 0) : null;
  }
  const st = members.map((d) => md.gain_status?.[d]).find((v) => v);
  if (st) r.status = st;
  return r;
}

/** Drawn without a bar: the effect can't be told from noise yet. */
export const isUnsure = (status: AiGainStatus | string | undefined): boolean =>
  !!status && status !== "significant";

/**
 * Tooltip part of an effect with its uncertainty: "+0.012 ± 0.004",
 * "+0.003 ± 0.009 · not significant", "+0.010 · uncertainty not determined yet";
 * "" when neither an error nor a status is published.
 */
export function uncertaintyNote(
  v: string, se: number | null | undefined, status: string | undefined, dp: number, unit = "",
): string {
  const base = `${v}${typeof se === "number" ? ` ± ${se.toFixed(dp)}` : ""}${unit}`;
  if (status === "uncertain") return `${base} · ${loc("not significant")}`;
  if (status === "pending") return `${base} · ${loc("uncertainty not determined yet")}`;
  return typeof se === "number" ? base : "";
}

/** Allowed direction of devices that always switch together: theirs if they agree, else 0. */
export const jointSign = (signs: number[]): number =>
  signs.length && signs.every((s) => s === signs[0]) ? signs[0] : 0;

/** The rows of one model's gains: groups merged, inactive devices left out. */
export function gainRows(md: AiModel, groups: Map<string, string[]> = deviceGroups([md])): GainRow[] {
  const rows: GainRow[] = [];
  const done = new Set<string>();
  for (const dev of Object.keys(md.gains || {})) {
    if (done.has(dev)) continue;
    const members = groups.get(dev) || [dev];
    for (const m of members) done.add(m);
    const r = combineGain(md, members);
    if (r.status === "inactive") continue;
    rows.push({ key: members.join("+"), members, ...r });
  }
  return rows;
}

/** Device rows of the cross-coupling grid: groups merged across the metrics. */
export function gridRows(models: Record<string, AiModel>, metrics: string[]): { key: string; members: string[] }[] {
  const groups = deviceGroups(metrics.map((k) => models[k]));
  const rows: { key: string; members: string[] }[] = [];
  const done = new Set<string>();
  for (const dev of metrics.flatMap((k) => Object.keys(models[k].gains || {}))) {
    if (done.has(dev)) continue;
    const members = groups.get(dev) || [dev];
    for (const m of members) done.add(m);
 // a device inactive in every metric has nothing to show
    if (metrics.every((k) => combineGain(models[k], members).status === "inactive")) continue;
    rows.push({ key: members.join("+"), members });
  }
  return rows;
}

const pad2 = (n: number) => String(n).padStart(2, "0");

/** Local wall-clock time of an epoch in seconds: 24h "HH:MM", or 12h "H:MM AM/PM". */
export function fmtClock(epochS: number, hour12 = false): string {
  const d = new Date(epochS * 1000);
  const h = d.getHours(), m = pad2(d.getMinutes());
  if (!hour12) return `${pad2(h)}:${m}`;
  return `${((h + 11) % 12) + 1}:${m} ${h < 12 ? "AM" : "PM"}`;
}

export function fmtBytes(b: number): string {
  if (!b) return "—";
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(0)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MB`;
  return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

// ── device labels ──────────────────────────────────────────────────────────
// Built-ins use AI_DEVICE_LABEL; plug outlets become "Outlet 3 · Cooling"; zone
// devices of another controller "AC5-O4 · Light" / "AC5 · Heater"; external HA
// devices their friendly name + role.

/** Outlet suffix: its SF direction in an env mode, else the assigned role. */
export function roleTag(meta: AiDeviceMeta | undefined): string {
  if (meta?.dir) return loc(meta.dir);
  if (meta?.role && meta.role !== "other") return loc(capitalize(meta.role));
  return "";
}

export function baseLabel(base: string, meta: AiDeviceMeta | undefined): string {
  if (AI_DEVICE_LABEL[base]) return loc(AI_DEVICE_LABEL[base]);
  const m = base.match(/^outlet_(\d+)$/);
  if (m) {
    const t = roleTag(meta);
    return `${loc("Outlet {n}", { n: m[1] })}${t ? ` · ${t}` : ""}`;
  }
  return base;
}

/** Display label of a device key; `friendlyName` resolves an external entity's name. */
export function devLabel(
  dev: string, meta: AiDeviceMeta | undefined, friendlyName: (entityId: string) => string,
): string {
  const m = meta || {};
  if (m.external || /^ext_\d+$/.test(dev)) {
    const role = m.role && m.role !== "other" ? loc(capitalize(m.role)) : loc("External");
    const fn = m.entity_id ? friendlyName(m.entity_id) : "";
    return fn ? `${fn} · ${role}` : loc("{role} (external)", { role });
  }
  const pm = dev.match(/^([a-z0-9]+):(.+)$/i);
  if (pm && m.panel) {
    const om = pm[2].match(/^outlet_(\d+)$/);
    if (om) {
      const t = roleTag(m);
      return `${String(m.panel).toUpperCase()}-O${om[1]}${t ? ` · ${t}` : ""}`;
    }
    return `${String(m.panel).toUpperCase()} · ${baseLabel(pm[2], m)}`;
  }
  return baseLabel(dev, m);
}

// card_options of the AI card (spider-ai-card), one entry per key, stored via
// sf.set_card_option on sensor.sf_<panel>_alarm_settings.
//
// ORDER MATTERS: Apply writes the changed draft keys in registry order, which is
// a fixed order. ai_closed_models is not
// staged: the model headers write it at once.
//
// Every key falls back to its development-build twin (DEV_TWINS) while the
// ai_* key is absent (nullish fallback; the backend's
// card_opt in ai_learn.py reads ai_outlet_roles / ai_learn_level /
// ai_ambient_* the same way). AiStore.raw below does that for every read, so
// the dirty check and the Apply batch compare against what is displayed.

import { bool01, numLoose, oneOf, str, type Codec } from "../../core/settings/codecs";
import { OptionsStore, spec, type StoreDeps, type Values } from "../../core/settings/store";

export const LEARN_LEVELS = ["slow", "medium", "fast", "now"] as const;
export type LearnLevel = (typeof LEARN_LEVELS)[number];

export const VPD_MODES = ["off", "temp_priority", "joint"] as const;
export type VpdMode = (typeof VPD_MODES)[number];

/** One manual gain override: a value and whether it is authoritative (vs blended). */
export interface GainOverrideVal { value: number; locked: boolean }

/** ai_days: Number(raw) within 1…90, else not adopted. */
export const daysCodec: Codec<number> = {
  parse: (r) => {
    const d = Number(r);
    return d >= 1 && d <= 90 ? d : undefined;
  },
  serialize: (v) => String(v),
};

/** The History window input: whole days 1…90, 10 when empty/0. */
export function clampDays(v: number): number {
  return Math.max(1, Math.min(90, Math.round(v) || 10));
}

/** Tolerant JSON-object parse: anything that is not an object reads as {}. */
export function parseMap<V>(raw: unknown): Record<string, V> {
  if (!raw) return {};
  try {
    const o: unknown = typeof raw === "string" ? JSON.parse(raw) : raw;
    return o && typeof o === "object" ? (o as Record<string, V>) : {};
  } catch {
    return {};
  }
}

/** ai_outlet_roles / ai_closed_models: a JSON object string. */
export function jsonMap<V>(): Codec<Record<string, V>> {
  return {
    parse: (r) => parseMap<V>(r),
    serialize: (v) => JSON.stringify(v),
    equals: (a, b) => JSON.stringify(a) === JSON.stringify(b),
  };
}

/** ai_learn_level: case-insensitive, anything unknown (or empty) is "slow". */
export const learnLevelCodec: Codec<LearnLevel> = {
  parse: (r) => {
    const lv = String(r || "slow").toLowerCase();
    return (LEARN_LEVELS as readonly string[]).includes(lv) ? (lv as LearnLevel) : "slow";
  },
  serialize: (v) => v,
};

export const AI_OPTIONS = {
 // ── Settings draft keys, in the fixed Apply order ──
  hideTabs: spec("ai_hide_tabs", bool01, false),
  /** This card's own 12-hour-clock toggle; the tent card overrides it while this is an embedded tab. */
  hour12: spec("ai_time_12h", bool01, false),
  days: spec("ai_days", daysCodec, 10),
  /** "<panel>:outlet_<n>" -> role (humidifier, heater, dehumidifier, cooler, light). */
  outletRoles: spec("ai_outlet_roles", jsonMap<string>(), {} as Record<string, string>),
  ambientTemp: spec("ai_ambient_temp", str, ""),
  ambientHumidity: spec("ai_ambient_humidity", str, ""),
  learnLevel: spec("ai_learn_level", learnLevelCodec, "slow" as LearnLevel),
 // ── VPD control (draft keys; read by features/ai/vpd_settings.py) ──
  vpdMode: spec("ai_vpd_mode", oneOf(VPD_MODES), "off" as VpdMode),
  vpdTarget: spec("ai_vpd_target", numLoose, 1.2),
  /** "" = the Calibration tab's leaf offset; else K the leaf runs BELOW the air (< 0: warmer). */
  vpdLeafOffset: spec("ai_vpd_leaf_offset", str, ""),
  vpdRhMin: spec("ai_vpd_rh_min", numLoose, 0),
  vpdRhMax: spec("ai_vpd_rh_max", numLoose, 100),
  vpdConfidence: spec("ai_vpd_confidence", numLoose, 0.5),
  /** "" = follow the plan / hold; a number string sets a fixed target (Celsius). */
  vpdTempTarget: spec("ai_vpd_temp_target", str, ""),
  vpdShadow: spec("ai_vpd_shadow", bool01, true),
  vpdAllow: spec("ai_vpd_allow", bool01, false),
  vpdGains: spec("ai_vpd_gains", jsonMap<GainOverrideVal>(), {} as Record<string, GainOverrideVal>),
 // ── Written immediately by the Overview's model headers ──
 /** metric -> collapsed. */
  closedModels: spec("ai_closed_models", jsonMap<boolean>(), {} as Record<string, boolean>),
};

export type AiOptions = typeof AI_OPTIONS;
export type AiValues = Values<AiOptions>;

/** Keys the AI card's development build wrote; read only while the ai_* key is
 * absent. Spelled out so the contract tests can see them. */
export const DEV_TWINS: Readonly<Record<string, string>> = {
  ai_hide_tabs: "dev_ai_hide_tabs",
  ai_time_12h: "dev_ai_time_12h",
  ai_days: "dev_ai_days",
  ai_outlet_roles: "dev_ai_outlet_roles",
  ai_ambient_temp: "dev_ai_ambient_temp",
  ai_ambient_humidity: "dev_ai_ambient_humidity",
  ai_learn_level: "dev_ai_learn_level",
  ai_vpd_mode: "dev_ai_vpd_mode",
  ai_vpd_target: "dev_ai_vpd_target",
  ai_vpd_leaf_offset: "dev_ai_vpd_leaf_offset",
  ai_vpd_rh_min: "dev_ai_vpd_rh_min",
  ai_vpd_rh_max: "dev_ai_vpd_rh_max",
  ai_vpd_confidence: "dev_ai_vpd_confidence",
  ai_vpd_temp_target: "dev_ai_vpd_temp_target",
  ai_vpd_shadow: "dev_ai_vpd_shadow",
  ai_vpd_allow: "dev_ai_vpd_allow",
  ai_vpd_gains: "dev_ai_vpd_gains",
  ai_closed_models: "dev_ai_closed_models",
};

export class AiStore extends OptionsStore<AiOptions> {
  /** The ai_* value, else its DEV_TWINS fallback — only while the ai_* key is absent (`??`). */
  override raw(key: string): string | undefined {
    const v = super.raw(key);
    const twin = DEV_TWINS[key];
    if ((v !== undefined && v !== null) || !twin) return v;
    return super.raw(twin);
  }

  /** The AI keys (and dev twins) as stored on the server: a hass update that
 * changes this must re-render even when no rendered entity changed. */
  signature(): string {
    const co = this.server();
    if (!co) return "";
    return JSON.stringify(Object.values(AI_OPTIONS).map((sp) => [co[sp.key], co[DEV_TWINS[sp.key] ?? ""]]));
  }
}

export function createAiStore(deps: StoreDeps): AiStore {
  return new AiStore(AI_OPTIONS, deps);
}

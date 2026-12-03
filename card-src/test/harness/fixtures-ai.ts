// Fake installations for the AI card: the dp1 panel of fixtures.ts plus its
// adaptive-climate sensor (shapes from sensor.py SfAiSensor / ai_learn.py), a
// zone with the nested ac5 strip, an external heater, saved profiles, and an
// optional second panel dp2.
import type { HassEntity } from "../../src/core/hass";
import { makeHass, st, type FakeHass } from "./fake-hass";
import { panelRegistry, panelStates } from "./fixtures";

export interface AiFixtureOpts {
  /** Durable store on (default) or off (recorder history + History window input). */
  store?: boolean;
  /** dp1 is the sensor panel of a zone with ac5 + one external device (default true). */
  zone?: boolean;
  /** Day / night model sets (default true). */
  dayNight?: boolean;
  /** Add panel dp2 with its own learning sensor and alarm_settings. */
  secondPanel?: boolean;
  /** dp2's card_options. */
  dp2Options?: Record<string, string>;
  /** Leave out the learning sensor of dp1. */
  noSensor?: boolean;
  /** State of the learning sensor (default "47.3"). */
  state?: string;
  language?: string;
  /** The backend's heat model attribute `thermal` (absent by default). */
  thermal?: "ok" | "pending";
  /**
   * The backend's additive uncertainty keys: gain_se / gain_status / switches /
   * groups / forecast.horizons in the combined models, refit_s, confidence_parts.
   */
  uncertainty?: boolean;
}

const ALL_MODELS = {
  temperature: {
    drift: 0.01234,
    gains: { blower: -0.0021, fan: -0.0004, heater: 0.01873, light_1: 0.00942, dehumidifier: 0.00311, "ac5:outlet_1": -0.00521, ext_1: 0.00612 },
    vent: { blower: -0.000412 },
    n: 5120, r2: 0.62, confidence: 0.71,
    forecast: { status: "passed", skill: 0.312, windows: 42, horizon_min: 15 },
  },
  humidity: {
    drift: -0.04102,
    gains: { blower: -0.01204, fan: 0.0002, heater: 0.00451, light_1: -0.00813, dehumidifier: -0.03914, "ac5:outlet_1": 0.02881, ext_1: -0.00193 },
    vent: { blower: 0.000603 },
    n: 5120, r2: 0.48, confidence: 0.55,
    forecast: { status: "failed", skill: -0.051, windows: 42, horizon_min: 15 },
  },
  vpd: {
    drift: 0.00091,
    gains: { blower: 0.00112, heater: 0.00213, light_1: 0.00131, dehumidifier: 0.00192, "ac5:outlet_1": -0.00244 },
    vent: {},
    n: 5120, r2: 0.29, confidence: 0.22,
    forecast: { status: "pending", skill: 0, windows: 0, horizon_min: 15 },
  },
};

const DAY = {
  models: {
    temperature: { drift: 0.02105, gains: { blower: -0.0035, heater: 0.0102, light_1: 0.0151 }, vent: {}, n: 3100, r2: 0.57, confidence: 0.64 },
    humidity: { drift: -0.0512, gains: { blower: -0.0144, dehumidifier: -0.0402, light_1: -0.0099 }, vent: {}, n: 3100, r2: 0.41, confidence: 0.49 },
  },
  samples: 11021, confidence: 58.2,
};
const NIGHT = {
  models: {
    temperature: { drift: -0.00811, gains: { blower: -0.0012, heater: 0.0221 }, vent: {}, n: 2020, r2: 0.33, confidence: 0.31 },
  },
  samples: 7213, confidence: 31.4,
};

// ── opt-in: what the backend's heat model / honest-uncertainty update adds ──
// (the default fixture above keeps the plain shape the snapshot runs use)

/** Combined models with the uncertainty keys; blower + fan always switch together. */
export const UNCERTAIN_MODELS = {
  temperature: {
    ...ALL_MODELS.temperature,
    // the backend splits a group's gain into equal parts
    gains: { ...ALL_MODELS.temperature.gains, blower: -0.0013, fan: -0.0013 },
    groups: [["blower", "fan"]],
    gain_se: { blower: 0.0006, fan: 0.0006, heater: 0.0021, light_1: 0.0016, dehumidifier: 0.0042, "ac5:outlet_1": null, ext_1: null },
    gain_status: {
      blower: "significant", fan: "significant", heater: "significant", light_1: "significant",
      dehumidifier: "uncertain", "ac5:outlet_1": "inactive", ext_1: "pending",
    },
    switches: { blower: 40, fan: 40, heater: 61, light_1: 24, dehumidifier: 9, "ac5:outlet_1": 1, ext_1: 4 },
    forecast: { ...ALL_MODELS.temperature.forecast, horizons: { "15": 0.312, "60": 0.241, "180": 0.118 } },
  },
  humidity: {
    ...ALL_MODELS.humidity,
    gains: { ...ALL_MODELS.humidity.gains, blower: -0.006, fan: -0.006 },
    groups: [["blower", "fan"]],
    forecast: { ...ALL_MODELS.humidity.forecast, horizons: { "15": -0.051, "60": null, "180": null } },
  },
  vpd: ALL_MODELS.vpd,
};

/** A fitted heat model (°C, one lamp metered in W, two heaters, blower + fan merged). */
export const THERMAL_OK = {
  status: "ok", unit: "°C", days: 12.4,
  ambient: "sensor.cellar_temperature", ambient_now: 14.2,
  loss_w_per_k: 3.214, loss_w_per_k_se: 0.418, loss_per_h: 0.352,
  tau_fast_min: 18.4, tau_slow_h: 6.53,
  inputs: {
    light_1: { members: ["light_1"], unit: "W", level: 240, rise: 4.83, rise_se: 0.31, status: "significant", switches: 24 },
    heater: { members: ["heater"], unit: "%", level: 100, rise: 2.14, rise_se: 0.52, status: "significant", switches: 61 },
    ext_1: { members: ["ext_1"], unit: "W", level: 93, rise: 0.41, rise_se: 0.36, status: "uncertain", switches: 12 },
    "blower+fan": { members: ["blower", "fan"], unit: "%", level: 47, rise: -1.62, rise_se: 0.28, status: "significant", switches: 40 },
    "ac5:outlet_1": { members: ["ac5:outlet_1"], unit: "W", level: 25, rise: 0.2, rise_se: null, status: "pending", switches: 5 },
    dehumidifier: { members: ["dehumidifier"], unit: "%", level: 100, rise: null, rise_se: null, status: "inactive", switches: 1 },
  },
  heaters: ["heater", "ext_1"], heater_rise: 2.56, heater_rise_se: 0.63,
  forecast: { "15": 22.41, "60": 22.93, "180": 23.48, "360": 20.97 },
  // dark period 20:00 -> 06:00 UTC
  night: { start: 1795204800, end: 1795240800, with_heater: 19.12, without_heater: 16.84, expected: 18.3 },
  skill: { "15": 0.62, "60": 0.48, "180": 0.3, "360": null },
  mae: { "15": 0.12, "60": 0.21, "180": 0.35, "360": null },
  mae_persistence: { "15": 0.32, "60": 0.41, "180": 0.5, "360": null },
  confidence: 47,
  anomalies: [
    { kind: "lamp_no_heat", device: "light_1", at: 1795170000 },
    { kind: "heater_no_effect", device: "ext_1", at: 1795160000 },
  ],
  fitted_at: 1795175990,
};

/** Not enough data yet. */
export const THERMAL_PENDING = {
  status: "pending", reason: "short", unit: "°C", days: 1.6,
  ambient: null, ambient_now: null, loss_w_per_k: null, loss_w_per_k_se: null, loss_per_h: null,
  tau_fast_min: null, tau_slow_h: null, inputs: {}, heaters: [], heater_rise: null, heater_rise_se: null,
  forecast: {}, night: null, skill: {}, mae: {}, mae_persistence: {}, confidence: 0, anomalies: [],
  fitted_at: 1795175990,
};

/** Devices of the combined models, sorted (what a matching profile saved). */
export const AI_DEVICES = ["ac5:outlet_1", "blower", "dehumidifier", "ext_1", "fan", "heater", "light_1"];

export function aiAttributes(o: AiFixtureOpts = {}): Record<string, unknown> {
  const store = o.store ?? true;
  const zone = o.zone ?? true;
  const a: Record<string, unknown> = {
    unit_of_measurement: "%",
    friendly_name: "SF Display Panel 4E01 AI confidence",
    models: ALL_MODELS,
    samples: 18234,
    day: (o.dayNight ?? true) ? DAY : null,
    night: (o.dayNight ?? true) ? NIGHT : null,
    history_days: 12,
    store_enabled: store,
    store_rows: store ? 18234 : null,
    store_recent: store ? 37 : null,
    store_recent_s: store ? 300 : null,
    store_days: store ? 12.4 : null,
    store_bytes: store ? 7340032 : null,
    store_first: store ? 1794103200 : null,
    store_last: store ? 1795175940 : null,
    device_meta: {
      "ac5:outlet_1": { panel: "ac5", base: "outlet_1", kind: "outlet", mode: "Manual", dir: null, role: "humidifier" },
      ext_1: { external: true, role: "heater", entity_id: "switch.space_heater" },
      blower: { panel: "dp1", base: "blower", mode: "Environment" },
      dehumidifier: { panel: "dp1", base: "dehumidifier", mode: "Environment" },
    },
    steps: {
      temperature: {
        heater: { events: 14, change: 1.42, start_min: 2, t63_min: 9 },
        light_1: { events: 30, change: 2.1, start_min: 5, t63_min: 22 },
        blower: { events: 55, change: -0.8, start_min: 1, t63_min: null },
      },
      humidity: {
        dehumidifier: { events: 21, change: -6.3, start_min: 3, t63_min: 12 },
        "ac5:outlet_1": { events: 9, change: 4.8, start_min: null, t63_min: null },
      },
    },
    zone: zone ? {
      id: "z1", name: "Main tent", sensor_panel: "dp1",
      panels: [{ slot: "dp1", sensor: true, devices: 5 }, { slot: "ac5", sensor: false, devices: 1 }],
      external: 1,
    } : null,
    last_fit: 1795175990,
    profiles: [
      { id: 3, name: "Autumn grow", panel: "dp1", created: 1790933400, meta: { devices: [...AI_DEVICES].reverse() }, samples: 9120 },
      { id: 1, name: "Old tent", panel: "dp1", created: 1781546400, meta: { devices: ["light_1", "blower", "fan"] }, samples: 2400 },
    ],
  };
  if (o.thermal) a.thermal = o.thermal === "ok" ? THERMAL_OK : THERMAL_PENDING;
  if (o.uncertainty) {
    a.models = UNCERTAIN_MODELS;
    a.refit_s = 3600;
    a.confidence_parts = {
      temperature: { score: 0.47, source: "thermal" }, humidity: { score: 0.31, source: "rate" }, vpd: { score: 0.12, source: "rate" },
    };
  }
  return a;
}

export function aiSensor(panel = "dp1", attrs: Record<string, unknown> = aiAttributes(), state = "47.3"): HassEntity {
  return st(`sensor.sf_${panel}_ai_confidence`, state, attrs);
}

/** Second panel dp2: air sensors, alarm_settings and a small learning sensor (store off, no zone). */
export function dp2States(cardOptions: Record<string, string> = {}): HassEntity[] {
  return [
    st("sensor.sf_dp2_temperature", "22.1", { unit_of_measurement: "°C", device_class: "temperature" }),
    st("sensor.sf_dp2_humidity", "51", { unit_of_measurement: "%", device_class: "humidity" }),
    st("sensor.sf_dp2_alarm_settings", "0 on", { settings: {}, card_options: cardOptions }),
    aiSensor("dp2", {
      models: {
        temperature: { drift: 0.002, gains: { fan: -0.0011 }, vent: {}, n: 400, r2: 0.12, confidence: 0.09 },
      },
      samples: 812, day: null, night: null, history_days: 3, store_enabled: false,
      device_meta: {}, steps: {}, zone: null, profiles: [],
    }, "8.5"),
  ];
}

export function aiStates(cardOptions: Record<string, string> = {}, o: AiFixtureOpts = {}): HassEntity[] {
  const states = panelStates(cardOptions);
  // ac5 outlet 2 runs in an SF environment mode: learned automatically.
  const out = states.map((e) => e.entity_id === "select.sf_ac5_outlet_2_mode"
    ? st(e.entity_id, "Humidity", e.attributes) : e);
  out.push(st("switch.space_heater", "off", { friendly_name: "Space Heater" }));
  if (!o.noSensor) out.push(aiSensor("dp1", aiAttributes(o), o.state ?? "47.3"));
  if (o.secondPanel) out.push(...dp2States(o.dp2Options));
  return out;
}

export function aiHass(cardOptions: Record<string, string> = {}, o: AiFixtureOpts = {}): FakeHass {
  return makeHass({ states: aiStates(cardOptions, o), ...panelRegistry(), language: o.language });
}

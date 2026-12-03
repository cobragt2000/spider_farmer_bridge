// Overview fixtures. The device and outlet tiles belong to other modules, so
// most Overview snapshots use a panel without devices/outlets ("sensor panel")
// to compare only what the Overview renders itself.
import type { HassEntity } from "../../src/core/hass";
import { makeHass, st, type FakeHass } from "./fake-hass";
import { panelRegistry, panelStates, stationStates } from "./fixtures";

const DEVICE_RE = /^(light|fan)\.|^switch\.sf_dp1_(heater|humidifier|dehumidifier)$|sf_ac5_/;

/** Alarm limits in the integration's real shape (climate / substrate lists). */
export const ALARM_LIMITS = {
  climate: [
    { key: "temp", enabled: true, min: 18, max: 24 },
    { key: "humi", enabled: true, min: 40, max: 70 },
    { key: "vpd", enabled: false, min: 0.4, max: 1.6 },
    { key: "co2", enabled: true, min: 400, max: 800 },
    { key: "ppfd", enabled: true, min: 100, max: 900 },
  ],
  substrate: [
    { key: "tempSoil", enabled: true, min: 18, max: 22 },
    { key: "humiSoil", enabled: true, min: 41.5, max: 60 },
    { key: "ECSoil", enabled: false, min: 0.5, max: 3 },
  ],
};

export interface OverviewFixture {
  cardOptions?: Record<string, string>;
  /** Replace / add entities (null removes one). */
  patch?: Record<string, HassEntity | null>;
  /** Use ALARM_LIMITS as alarm_settings.settings. */
  alarms?: boolean;
  /** History rows per entity id: values at now-n·step … now-step (oldest first). */
  history?: Record<string, number[]>;
  /** Spacing of the history rows (ms, default 1 h). */
  stepMs?: number;
}

/** wsReply answering history/history_during_period from `history`. */
export function historyReply(history: Record<string, number[]> = {}, stepMs = 3600_000) {
  return (msg: Record<string, unknown>): unknown => {
    if (msg.type !== "history/history_during_period") return {};
    const end = Date.parse(String(msg.end_time));
    const out: Record<string, { s: string; lu: number }[]> = {};
    for (const eid of (msg.entity_ids as string[]) ?? []) {
      const vals = history[eid];
      if (!vals) continue;
      out[eid] = vals.map((v, i) => ({ s: String(v), lu: (end - (vals.length - i) * stepMs) / 1000 }));
    }
    return out;
  };
}

function build(base: HassEntity[], f: OverviewFixture): Record<string, HassEntity> {
  const states: Record<string, HassEntity> = Object.fromEntries(base.map((e) => [e.entity_id, e]));
  if (f.alarms) {
    for (const [id, e] of Object.entries(states)) {
      if (id.endsWith("_alarm_settings")) states[id] = st(id, e.state, { ...e.attributes, settings: ALARM_LIMITS });
    }
  }
  for (const [k, v] of Object.entries(f.patch ?? {})) {
    if (v === null) delete states[k];
    else states[k] = v;
  }
  return states;
}

/** dp1 with air + soil sensors, env targets and plan, but no devices and no outlets. */
export function sensorPanelHass(f: OverviewFixture = {}): FakeHass {
  const base = panelStates(f.cardOptions ?? {}).filter((e) => !DEVICE_RE.test(e.entity_id));
  return makeHass({ states: build(base, f), ...panelRegistry(), wsReply: historyReply(f.history, f.stepMs) });
}

/** S-Station st1 with its own air sensor (so it is not outlet-only and shows Overview). */
export function stationOverviewHass(f: OverviewFixture = {}): FakeHass {
  const base = stationStates(f.cardOptions ?? {});
  base.push(st("sensor.sf_st1_temperature", "23.1", { unit_of_measurement: "°C", device_class: "temperature" }));
  base.push(st("sensor.sf_st1_humidity", "51", { unit_of_measurement: "%", device_class: "humidity" }));
  return makeHass({ states: build(base, f), wsReply: historyReply(f.history, f.stepMs) });
}

export { st };

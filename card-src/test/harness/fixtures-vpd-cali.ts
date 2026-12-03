// Fixtures for the VPD, Calibration, Alerts and Log tabs: the dp1 panel of
// fixtures.ts with a realistic alarm block, alarm events, an active plan,
// °F readings and a VPD history reply.
import type { HassEntity } from "../../src/core/hass";
import { makeHass, st, type FakeHass } from "./fake-hass";
import { panelRegistry, panelStates } from "./fixtures";

const NOW = Date.parse("2026-11-20T12:00:00Z");
const utc = (iso: string) => Date.parse(iso) / 1000;

type Patch = Record<string, HassEntity | null>;

function build(cardOptions: Record<string, string>, patch: Patch = {}, wsReply?: (m: Record<string, unknown>) => unknown): FakeHass {
  const states: Record<string, HassEntity> = Object.fromEntries(panelStates(cardOptions).map((e) => [e.entity_id, e]));
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) delete states[k];
    else states[k] = v;
  }
  return makeHass({ states, ...panelRegistry(), wsReply });
}

/** 24 h of sensor.sf_dp1_vpd history in the minimal_response shape ({s, lu}). */
export function vpdHistoryRows(n = 30): { s: string; lu: number }[] {
  const rows: { s: string; lu: number }[] = [];
  for (let i = 0; i < n; i++) {
    const t = NOW - 24 * 3600 * 1000 + (i * 24 * 3600 * 1000) / n;
    rows.push({ s: (0.9 + 0.4 * Math.sin(i / 4)).toFixed(2), lu: t / 1000 });
  }
  rows.push({ s: "unavailable", lu: (NOW - 60_000) / 1000 });
  return rows;
}

const historyReply = (m: Record<string, unknown>) =>
  m.type === "history/history_during_period" ? { "sensor.sf_dp1_vpd": vpdHistoryRows() } : {};

export interface VpdFixture {
  /** Plan sensor active, current stage "Flower" (band 1.2–1.6). */
  plan?: boolean;
  /** Air temperature in °F (77 °F). */
  fahrenheit?: boolean;
  /** No air temperature sensor (waiting state). */
  noTemp?: boolean;
  /** No leaf_vpd sensor (legacy −2 °C leaf offset). */
  noLeafSensor?: boolean;
}

export function vpdHass(cardOptions: Record<string, string> = {}, f: VpdFixture = {}): FakeHass {
  const patch: Patch = {};
  if (f.plan) {
    patch["sensor.sf_dp1_plan"] = st("sensor.sf_dp1_plan", "active", {
      active: true,
      stages: [{ stageId: "s1", name: "Veg week 1" }, { stageId: "s2", name: "Flower" }],
      progress: { stageId: "s2", day: 3 },
    });
    patch["switch.sf_dp1_plan_enabled"] = st("switch.sf_dp1_plan_enabled", "on");
  }
  if (f.fahrenheit) {
    patch["sensor.sf_dp1_temperature"] = st("sensor.sf_dp1_temperature", "77", {
      unit_of_measurement: "°F", device_class: "temperature", friendly_name: "SF Display Panel 4E01 Temperature",
    });
  }
  if (f.noTemp) patch["sensor.sf_dp1_temperature"] = null;
  if (f.noLeafSensor) patch["sensor.sf_dp1_leaf_vpd"] = null;
  return build(cardOptions, patch, historyReply);
}

/** The alarm block as the backend's decode_alarm_settings publishes it (°C install). */
export function alarmBlock(): Record<string, unknown> {
  return {
    climate: [
      { key: "temp", label: "Air Temp", unit: "°C", kind: "range", step: 1, is_temp: true, enabled: 1, max: 30, min: 18 },
      { key: "humi", label: "Air Humi", unit: "%", kind: "range", step: 1, is_temp: false, enabled: 1, max: 70, min: 40 },
      { key: "vpd", label: "VPD", unit: "kPa", kind: "range", step: 0.1, is_temp: false, enabled: 0, max: 1.6, min: 0.4 },
      { key: "co2", label: "CO2", unit: "ppm", kind: "range", step: 10, is_temp: false, enabled: 0, max: 1500, min: 400 },
      { key: "ppfd", label: "PPFD", unit: "µmol/m²/s", kind: "range", step: 10, is_temp: false, enabled: 1, max: 1000 },
    ],
    substrate: [
      { key: "tempSoil", label: "Soil Temp", unit: "°C", kind: "range", step: 1, is_temp: true, enabled: 0, max: 28, min: 15 },
      { key: "humiSoil", label: "WC", unit: "%", kind: "range", step: 1, is_temp: false, enabled: 1, max: 80, min: 20 },
      { key: "ECSoil", label: "Soil EC", unit: "mS/cm", kind: "max", step: 0.1, is_temp: false, enabled: 1, max: 3 },
    ],
    other: [
      { key: "devOffline", label: "Device Offline", kind: "bool", enabled: 1 },
      { key: "dehumiWaterFull", label: "Dehumidifier Water Full", kind: "bool", enabled: 0 },
    ],
  };
}

export function alertsHass(cardOptions: Record<string, string> = {}, settings: unknown = alarmBlock()): FakeHass {
  return build(cardOptions, {
    "sensor.sf_dp1_alarm_settings": st("sensor.sf_dp1_alarm_settings", "6 on", {
      settings, card_options: cardOptions, wifi_rssi: -58, wifi_online: true, eth_online: false,
    }),
  });
}

/** No alarm_settings sensor at all (alerts not reported yet). */
export function noAlarmSettingsHass(): FakeHass {
  return build({}, { "sensor.sf_dp1_alarm_settings": null });
}

/** Alarm events of the panel and of the nested AC5 strip. */
export function logHass(cardOptions: Record<string, string> = {}): FakeHass {
  const ev = (iso: string, devType: number | null, device: string | null, alarmType: number | null, alarm: string) =>
    ({ id: Math.round(utc(iso)) % 100000, epoch: utc(iso), time: iso.replace("Z", "+00:00"), devType, device, alarmType, alarm });
  const panel = [
    ev("2026-11-21T01:00:00Z", 1, "Air Temp", 1, "Above threshold"),
    ev("2026-11-20T11:30:00Z", 3, "VPD", 1, "Above threshold"),
    ev("2026-11-20T11:00:00Z", 3, "VPD", null, "Restoring normal"),
    ev("2026-11-20T10:50:00Z", 3, "VPD", 1, "Above threshold"),
    ev("2026-11-20T10:40:00Z", 3, "VPD", null, "Restoring normal"),
    ev("2026-11-20T10:30:00Z", 3, "VPD", 2, "Below threshold"),
    ev("2026-11-20T10:00:00Z", 2, "Humidity", null, "Restoring normal"),
    ev("2026-11-20T09:30:00Z", 2, "Humidity", 1, "Above threshold"),
    ev("2026-11-20T09:00:00Z", 17, "4-in-1 Sensor", 3, "Current device is offline"),
    ev("2026-11-20T09:00:00Z", 18, "4-in-1 Sensor", 3, "Current device is offline"),
    ev("2026-11-20T08:45:00Z", 1, "Air Temp", null, "Restoring normal"),
    ev("2026-11-20T08:15:00Z", 1, "Air Temp", 1, "Above threshold"),
    ev("2026-11-20T07:00:00Z", 42, null, 7, "Alarm 7"),
    ev("2026-11-19T22:00:00Z", 2, "Humidity", 2, "Below threshold"),
    ev("2026-11-19T21:00:00Z", 2, "Humidity", null, "Restoring normal"),
  ];
  const strip = [
    ev("2026-11-20T11:15:00Z", 26, "Dehumidification", 5, "Dehumidifier water tank is full"),
    ev("2026-11-19T20:00:00Z", 26, "Dehumidification", null, "Restoring normal"),
  ];
  return build(cardOptions, {
    "sensor.sf_dp1_alarms": st("sensor.sf_dp1_alarms", panel[1].time, { events: panel, count: panel.length }),
    "sensor.sf_ac5_alarms": st("sensor.sf_ac5_alarms", strip[0].time, { events: strip, count: strip.length }),
  });
}

/**
 * A TentContext over a fake host (no element): enough for module methods that
 * only read entities (caliIds, readings, sources) in unit tests.
 */
export async function fakeTentContext(hass: FakeHass, panel = "dp1", outlets: string[] = ["ac5"]) {
  const { TentContext } = await import("../../src/cards/tent/context");
  const host = {
    hass,
    requestUpdate() {},
    addController() {},
    removeController() {},
    dispatchEvent() { return true; },
    isConnected: true,
    updateComplete: Promise.resolve(true),
  };
  const ctx = new TentContext(host as unknown as ConstructorParameters<typeof TentContext>[0]);
  ctx.config = { type: "custom:spider-farmer-card", panel, outlets };
  return ctx;
}

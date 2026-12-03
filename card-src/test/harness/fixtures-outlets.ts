// Outlet / log fixtures on top of fixtures.ts (which stays unchanged): extra AC5
// outlets in Cycle / Humidity mode, the strip's operating-mode select, German
// variants, a standalone AC strip on an external temperature source, and a
// recorder-history reply for the log timelines.
import type { HassEntity } from "../../src/core/hass";
import { makeHass, st, type FakeHass } from "./fake-hass";
import { panelRegistry, panelStates, stationStates } from "./fixtures";

const AC5_MODES = ["Manual", "Time Slot", "Cycle", "Temperature", "Humidity", "CO2"];
const num = (id: string, state: string, min: number, max: number, step: number, unit = "") =>
  st(id, state, { min, max, step, unit_of_measurement: unit });

/** AC5 outlets 3 (Cycle with its config entities) and 4 (Humidity / Dehumidifying, Light Env offered). */
export function outletExtraStates(): HassEntity[] {
  return [
    st("text.sf_ac5_outlet_2_ts_start", "08:00"),
    st("text.sf_ac5_outlet_2_ts_stop", "20:00"),
    st("switch.sf_ac5_outlet_3", "on"),
    st("select.sf_ac5_outlet_3_mode", "Cycle", { options: AC5_MODES }),
    st("text.sf_ac5_outlet_3_cycle_start", "06:00"),
    num("number.sf_ac5_outlet_3_cycle_run", "30", 0, 1440, 1, "min"),
    num("number.sf_ac5_outlet_3_cycle_off", "90", 0, 1440, 1, "min"),
    num("number.sf_ac5_outlet_3_cycle_times", "2", 0, 100, 1),
    st("switch.sf_ac5_outlet_4", "off"),
    st("select.sf_ac5_outlet_4_mode", "Humidity", { options: [...AC5_MODES, "Light Env"] }),
    st("select.sf_ac5_outlet_4_humidity_device", "Dehumidifying", { options: ["Humidifying", "Dehumidifying"] }),
    st("select.sf_ac5_operating_mode", "Standalone", { options: ["Standalone", "Smart"] }),
  ];
}

function patched(states: HassEntity[], patch: Record<string, string>): HassEntity[] {
  return states.map((e) => (e.entity_id in patch ? { ...e, state: patch[e.entity_id] } : e));
}

/** dp1 + nested ac5 with four outlets. `patch` overrides entity states (entity id -> state). */
export function panelOutletsHass(
  cardOptions: Record<string, string> = {}, language = "en", patch: Record<string, string> = {},
): FakeHass {
  return makeHass({ states: patched([...panelStates(cardOptions), ...outletExtraStates()], patch), ...panelRegistry(), language });
}

/** The S-Station st1 in any language. */
export function stationHassLang(cardOptions: Record<string, string> = {}, language = "en", patch: Record<string, string> = {}): FakeHass {
  return makeHass({ states: patched(stationStates(cardOptions), patch), language });
}

/** The AC5 strip as its own card panel, on an external temperature source. */
export function acStripHass(cardOptions: Record<string, string> = {}): FakeHass {
  const states = [
    ...panelStates().filter((e) => e.entity_id.includes("sf_ac5_")),
    ...outletExtraStates(),
    st("sensor.sf_ac5_alarm_settings", "0 on", {
      settings: {}, card_options: { temp_source: "external", ext_temp: "sensor.room_temperature", ...cardOptions },
    }),
    st("sensor.room_temperature", "21.0", { device_class: "temperature", friendly_name: "Room Temperature" }),
  ];
  return makeHass({ states });
}

const FIXTURE_T0 = Date.parse("2026-11-20T12:00:00Z");
const H = 3600_000;
/** Recorded switch changes [ms before FIXTURE_T0, state]: off for the last 3 h. */
const OFF_NOW: [number, string][] = [
  [30 * 24 * H, "off"], [5 * 24 * H, "on"], [4 * 24 * H, "off"],
  [18 * H, "on"], [12 * H, "off"], [5 * H, "on"], [3 * H, "off"],
];
/** The same, then switched twice in the last hour and on now. */
const ON_NOW: [number, string][] = [...OFF_NOW, [50 * 60_000, "on"], [35 * 60_000, "off"], [20 * 60_000, "on"]];
const ON_NOW_IDS = new Set(["switch.sf_ac5_outlet_1"]);

/**
 * Recorder reply for history/history_during_period, answering like HA's
 * recorder (include_start_time_state): first the state AT start_time (stamped
 * start_time), then the real changes inside the window. The changes are fixed
 * in time (see OFF_NOW / ON_NOW), so a refresh that asks again later gets no
 * new transitions — a fixture that invented on/off switches inside every
 * requested window would hide AUDIT-K3.
 */
export function historyReply(msg: Record<string, unknown>): unknown {
  if (msg.type !== "history/history_during_period") return {};
  const start = Date.parse(String(msg.start_time));
  const end = Date.parse(String(msg.end_time));
  const out: Record<string, { s: string; lu: number }[]> = {};
  for (const eid of (msg.entity_ids as string[]) ?? []) {
    const changes = (ON_NOW_IDS.has(eid) ? ON_NOW : OFF_NOW).map(([ago, s]) => [FIXTURE_T0 - ago, s] as const);
    const rows: { s: string; lu: number }[] = [];
    const before = changes.filter(([t]) => t <= start);
    if (before.length) rows.push({ s: before[before.length - 1][1], lu: start / 1000 });
    for (const [t, s] of changes) if (t > start && t <= end) rows.push({ s, lu: t / 1000 });
    out[eid] = rows;
  }
  return out;
}

/** dp1 + ac5 whose websocket answers history requests with historyReply(). */
export function panelHistoryHass(cardOptions: Record<string, string> = {}): FakeHass {
  return makeHass({ states: panelStates(cardOptions), ...panelRegistry(), wsReply: historyReply });
}

/** A TentContext on a fake host (no card element) for unit tests of outlet helpers. */
export async function outletContext(hass: FakeHass, panel = "dp1", outlets: string[] = ["ac5"]) {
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

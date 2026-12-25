// Pure helpers of the outlet tiles and pops (
// 7342-7358, 7669, 7681-7683, 7496-7501). test/unit/outlets compares them with
// the card's own methods.

import { loc } from "../../../../core/i18n";

/** One Time Slot period of an outlet schedule (days: 0 = Sunday … 6 = Saturday). */
export interface OutletPeriod {
  days: number[];
  start: string;
  end: string;
}

/** "<slot>_<n>": key of an outlet in drafts, card options and the open pop. */
export const outletKey = (slot: string, n: number): string => `${slot}_${n}`;

/**
 * Split an outlet key on its LAST underscore: the outlet number is the trailing
 * segment, and the slot may contain an underscore itself ("ac5_2_3").
 */
export function splitOutletKey(key: string): { slot: string; n: number } | null {
  const i = key.lastIndexOf("_");
  if (i < 0) return null;
  const slot = key.slice(0, i);
  const n = Number(key.slice(i + 1));
  return slot && Number.isFinite(n) ? { slot, n } : null;
}

/** "HH:MM" as shown on tiles: unchanged, or "5:00am" with the 12-hour setting. */
export function fmtClock(hhmm: string, hour12: boolean): string {
  if (!hour12) return hhmm;
  const m = /^(\d{1,2}):(\d{2})/.exec(hhmm || "");
  if (!m) return hhmm;
  let h = +m[1];
  const ap = h >= 12 ? "pm" : "am";
  h = h % 12 || 12;
  return `${h}:${m[2]}${ap}`;
}

/** Modes whose direction the integration can drive on a sensorless strip. */
export const isEnvOutletMode = (mode: string): boolean =>
  mode === "Temperature" || mode === "Humidity" || mode === "Light Env";

/** What the second tile line needs to know about an outlet. */
export interface DetailSource {
  /** Live state of an outlet field entity ("" when absent). */
  field(domain: "select" | "text" | "number", field: string): string;
  /** Optimistic direction picked on Apply ("" when none). */
  pick: string;
  /** Saved Light Env direction (card option oletdir_<slot>_<n>). */
  lightDir?: string;
  /** Time Slot periods (draft first). */
  periods: OutletPeriod[];
}

/**
 * The current mode in full: env modes show their direction, scheduled modes a
 * schedule summary; null for Manual / Drip and when nothing is known yet.
 * Text is display text (translated); class names.
 */
export function outletModeDetail(
  mode: string, src: DetailSource, clock: (hhmm: string) => string,
): { text: string; cls: string } | null {
  const g = (d: "select" | "text" | "number", f: string) => src.field(d, f);
  if (mode === "Light Env") {
    const d = src.pick || src.lightDir || "Day";
    return d === "Night" ? { text: loc("Night"), cls: "od-night" } : { text: loc("Day"), cls: "od-day" };
  }
  if (mode === "Temperature") {
    const d = g("select", "temp_device") || src.pick;
    if (d === "Heating") return { text: loc("Heating"), cls: "od-heat" };
    if (d === "Cooling") return { text: loc("Cooling"), cls: "od-cool" };
    return null;
  }
  if (mode === "Humidity") {
    const d = g("select", "humidity_device") || src.pick;
    if (d === "Humidifying") return { text: loc("Humidifying"), cls: "od-hum" };
    if (d === "Dehumidifying") return { text: loc("Dehumidifying"), cls: "od-dehum" };
    return null;
  }
  if (mode === "CO2") {
    const d = g("select", "co2_device");
    if (d === "Aeration") return { text: loc("Aeration"), cls: "od-aer" };
    if (d === "Exhaust") return { text: loc("Exhaust"), cls: "od-exh" };
    return null;
  }
  if (mode === "Time Slot") {
    const ps = src.periods;
    if (ps.length) {
      const win = `${clock(ps[0].start)}–${clock(ps[0].end)}`;
      return { text: ps.length > 1 ? `${win} +${ps.length - 1}` : win, cls: "od-sched" };
    }
    const a = g("text", "ts_start");
    const b = g("text", "ts_stop");
    if (a && b) return { text: `${clock(a)}–${clock(b)}`, cls: "od-sched" };
    return null;
  }
  if (mode === "Substrate Heating") {
    const on = g("number", "heat_trigger");
    const to = g("number", "heat_target");
    return on && to ? { text: `${Math.round(Number(on))}° → ${Math.round(Number(to))}°`, cls: "od-heat" } : null;
  }
  if (mode === "Auto Refill") {
    const m = g("number", "refill_max");
    return m ? { text: loc("max {n} min", { n: Math.round(Number(m)) }), cls: "od-hum" } : null;
  }
  if (mode === "Cycle") {
    const mins = (v: string) => {
      const x = Number(v);
      return Number.isFinite(x) && x >= 60 && x % 60 === 0 ? `${x / 60}h` : `${x}m`;
    };
    const run = g("number", "cycle_run");
    const off = g("number", "cycle_off");
    if (!run || !off) return null;
    let t = loc("{run} on · {off} off", { run: mins(run), off: mins(off) });
    const times = g("number", "cycle_times");
    if (times && Number(times) > 1) t += ` · ×${Math.round(Number(times))}`;
    const start = g("text", "cycle_start");
    if (start && start !== "00:00") t += ` @ ${clock(start)}`;
    return { text: t, cls: "od-sched" };
  }
  return null;
}

/** S-Station "Device Type" label (English data, see ST_DEVICE_TYPES) from mode + direction. */
export function stationDeviceType(mode: string, dir: (field: string) => string): string {
  if (mode === "Light Env") return "Light Env";
  if (mode.startsWith("Blower")) return "Blower";
  if (mode.startsWith("Fan (")) return "Fan";
  if (mode === "Substrate Heating") return "Heating Pad";
  if (mode === "Drip Irrigation" || mode === "Auto Refill") return mode;
  if (mode === "Time Slot") return "Timer period";
  if (mode === "Cycle") return "Timer loop";
  if (mode === "Temperature") return dir("temp_device") === "Cooling" ? "Cooler" : "Heater";
  if (mode === "Humidity") return dir("humidity_device") === "Dehumidifying" ? "Dehumidification" : "Humidification";
  if (mode === "CO2") return dir("co2_device") === "Exhaust" ? "Exhaust fan" : "CO2 Injection";
  return "General device";
}

/** S-Station fan sub-mode (key of ST_FAN_MODE) from the outlet mode. */
export const stationFanMode = (mode: string): string =>
  /^Fan \((.+)\)$/.exec(mode)?.[1] ?? "Temperature Priority";

/** S-Station blower sub-mode (key of ST_BLOWER_MODE) from the outlet mode. */
export const stationBlowerMode = (mode: string): string =>
  mode === "Blower (Humidity Priority)" ? "Humidity Priority" : "Temperature Priority";

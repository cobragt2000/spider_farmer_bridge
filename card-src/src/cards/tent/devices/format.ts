// Text helpers of the device tiles. test/unit/devices/format.test.ts snapshots them.

import type { HassEntity } from "../../../core/hass";
import { isUnavailable } from "../../../core/hass";
import { loc } from "../../../core/i18n";
import { offOpts, type Opt } from "../../../core/util";
import type { TentContext } from "../context";

/**
 * Running state of an ON device: brightness / speed %, the heater/humidifier
 * level L1-L10, the dehumidifier Low/High. "On"/"Off"/"Offline" are translated
 *.
 */
export function deviceStateText(ctx: TentContext, d: { domain: string; suffix: string }, e: HassEntity): string {
  if (isUnavailable(e)) return loc("Offline");
  if (d.domain === "light") {
    if (e.state !== "on") return loc("Off");
    return `${Math.round((Number(e.attributes.brightness ?? 0) / 255) * 100)}%`;
  }
  if (d.domain === "fan") {
    if (e.state !== "on") return loc("Off");
    const pct = Math.round(Number(e.attributes.percentage ?? 0));
    return pct ? `${pct}%` : loc("On");
  }
  if (e.state !== "on") return loc("Off");
  if (d.suffix === "dehumidifier") {
    const lv = ctx.r.get(ctx.model.eid("sensor", "dehumidifier_level"))?.state;
    return lv && lv !== "Off" && lv !== "unknown" ? loc(lv) : loc("On");   // "High"/"Low" in the UI language
  }
  if (d.suffix === "heater" || d.suffix === "humidifier") {
    const lv = ctx.r.get(ctx.model.eid("sensor", `${d.suffix}_level`))?.state;
    return lv && lv !== "0" && lv !== "unknown" ? `L${lv}` : loc("On");
  }
  return loc("On");
}

export type Fault = "EMPTY" | "FULL" | "Alarm";

/** Live accessory fault from the status frames (out of water / tank full / heater alarm). */
export function deviceFault(ctx: TentContext, suffix: string): Fault | null {
  const st = (s: string) => ctx.r.get(ctx.model.eid("sensor", s))?.state;
  if (suffix === "humidifier" && st("humidifier_tank") === "Empty") return "EMPTY";
  if (suffix === "dehumidifier" && st("dehumidifier_tank") === "Full") return "FULL";
  if (suffix === "heater" && st("heater_status") === "Alarm") return "Alarm";
  return null;
}

/** Display text of a fault. */
export function faultText(f: Fault): string {
  return f === "EMPTY" ? loc("EMPTY") : f === "FULL" ? loc("FULL") : loc("Alarm");
}

/** "05:00" -> "5:00am" when 12-hour time is on, else unchanged. */
export function fmtClock(hhmm: string, hour12: boolean): string {
  if (!hour12) return hhmm;
  const m = /^(\d{1,2}):(\d{2})/.exec(hhmm || "");
  if (!m) return hhmm;
  let h = +m[1];
  const ap = h >= 12 ? "pm" : "am";
  h = h % 12 || 12;
  return `${h}:${m[2]}${ap}`;
}

/** "01:30:00" -> "1h30m", "00:00:45" -> "45s". */
export function shortDur(v: string): string {
  const m = /^(\d+):(\d{2})(?::(\d{2}))?$/.exec((v || "").trim());
  if (!m) return v || "";
  const h = +m[1], mi = +m[2], sec = +(m[3] ?? 0);
  if (h) return mi ? `${h}h${mi}m` : `${h}h`;
  if (mi) return sec ? `${mi}m${sec}s` : `${mi}m`;
  return `${sec}s`;
}

/** On-duration of a light period as "18:00hrs". */
export function hrsText(start: string, stop: string): string {
  const a = /^(\d{1,2}):(\d{2})/.exec(start || ""), b = /^(\d{1,2}):(\d{2})/.exec(stop || "");
  if (!a || !b) return "";
  const mins = ((+b[1] * 60 + +b[2]) - (+a[1] * 60 + +a[2]) + 1440) % 1440;
  return loc("{time}hrs", { time: `${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, "0")}` });
}

/** Seconds -> "2:05". */
export function fmtMMSS(s: number): string {
  s = Math.max(0, Math.round(s));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Minutes between two "HH:MM" text entities (start == end -> 24 h), null when unset. */
export function durMinutes(ctx: TentContext, startId: string, endId: string): number | null {
  const toMin = (s: string) => {
    const m = /^(\d{1,2}):(\d{2})/.exec(s);
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  };
  const a = toMin(ctx.r.liveState(startId));
  const b = toMin(ctx.r.liveState(endId));
  if (a == null || b == null) return null;
  let d = (b - a + 1440) % 1440;
  if (d === 0) d = 1440;
  return d;
}

/** "18h 00min". */
export function durationText(ctx: TentContext, startId: string, endId: string): string | null {
  const d = durMinutes(ctx, startId, endId);
  if (d == null) return null;
  return `${Math.floor(d / 60)}h ${String(d % 60).padStart(2, "0")}min`;
}

/** Off + the go-dark / turn-off temperature range in the user's unit (°F when HA does not say). */
export function tempThresholdOpts(ctx: TentContext): Opt[] {
  const unit = ctx.hass?.config?.unit_system?.temperature || "°F";
  const c = unit.includes("C");
  return offOpts(c ? 15 : 59, c ? 50 : 122, 1, (n) => `${n}${unit}`);
}

/** Environment run modes abbreviated for the tile summary, keyed lower-case. */
export const RUN_ABBR: Record<string, string> = {
  "prioritize temperature": "Pri Temp",
  "prioritize humidity": "Pri Humid",
  "temperature only": "Temperature",
  "humidity only": "Humidity",
  "temperature & humidity": "Temp+Humid",
};

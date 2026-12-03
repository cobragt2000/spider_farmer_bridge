// "Device mode summary" lines under a device tile's arrow (Settings → Tile
// extras, tile_summary;): mode, schedule / cycle and key
// speeds in 2-3 short lines. Manual adds nothing beyond "Manual".
// The lines come back translated: each word is passed through loc before the
// parts are joined (translating whole composed lines would show German like
//  "Humidity · High", "Stby 20%" …). English output is unchanged.

import { html, nothing } from "lit";
import { loc } from "../../../core/i18n";
import type { TentContext } from "../context";
import { RUN_ABBR, fmtClock, hrsText, shortDur } from "./format";
import { lightSchedule } from "./light-info";

const isBlank = (mode: string) => !mode || mode === "unavailable" || mode === "unknown";

export function deviceSummaryLines(ctx: TentContext, d: { domain: string; suffix: string }): string[] {
  const s = d.suffix;
  const m = ctx.model;
  const st = (id: string) => ctx.r.liveState(id);
  const modeOf = (id: string) => ctx.staging.modeOf(id);
  const hour12 = ctx.options.get("hour12");
  const clock = (v: string) => fmtClock(v, hour12);
  const lines: string[] = [];

  if (d.domain === "light") {
    const mode = modeOf(m.eid("select", `${s}_mode`)) || "";
    if (isBlank(mode)) return [];
    lines.push(loc(mode));
 // The schedule line only applies to a schedule-driven mode (Manual holds a fixed brightness).
    if (mode !== "Manual") {
      const [a, b] = lightSchedule(ctx, s, mode);
      if (a && b && (a !== "00:00" || b !== "00:00")) {
        lines.push(`${clock(a)}–${clock(b)}`);
        const dur = hrsText(a, b);
        if (dur) lines.push(loc("LD - {duration}", { duration: dur }));
      }
    }
    return lines;
  }

  const schedLine = () => {
    const a = st(m.eid("text", `${s}_schedule_start`));
    const b = st(m.eid("text", `${s}_schedule_stop`));
    if (a && b) lines.push(`${clock(a)}–${clock(b)}`);
  };
  const cycleLine = () => {
    const r = st(m.eid("text", `${s}_cycle_run`));
    const o = st(m.eid("text", `${s}_cycle_off`));
    if (r && o) lines.push(loc("{run} on · {off} off", { run: shortDur(r), off: shortDur(o) }));
  };

  if (s === "blower" || s === "fan") {
    const mode = modeOf(m.eid("select", `${s}_mode_set`)) || "";
    if (isBlank(mode)) return [];
    if (mode === "Manual") return [loc("Manual")];
    const runId = s === "blower" ? m.eid("number", "blower_running_speed") : m.eid("number", "fan_schedule_gear");
    const fmt = (v: string) => (s === "blower" ? `${v}%` : `L${v}`);
    const runRaw = st(runId);
    const sbRaw = st(m.eid("number", `${s}_standby_speed`));
    const runTxt = runRaw === "0" ? loc("Auto") : runRaw ? fmt(runRaw) : "";
    const sbTxt = sbRaw && sbRaw !== "0" ? fmt(sbRaw) : loc("Off");
 // The fan shows its speeds in the lower-right badge; only the blower gets a speed line.
    const speedLine = s === "blower" && runTxt ? `${runTxt} · ${loc("Stby {speed}", { speed: sbTxt })}` : "";
    if (mode === "Environment") {
      const run = modeOf(m.eid("select", `${s}_run_mode`));
      lines.push(loc("Environment"));
      if (run) lines.push(loc(RUN_ABBR[run.toLowerCase()] ?? run));
      if (speedLine) lines.push(speedLine);
    } else if (mode === "Time Slot") {
      lines.push(loc("Time Slot"));
      schedLine();
      if (speedLine) lines.push(speedLine);
    } else if (mode === "Cycle") {
      lines.push(loc("Cycle"));
      cycleLine();
      if (speedLine) lines.push(speedLine);
    }
    return lines;
  }

  if (s === "heater" || s === "humidifier" || s === "dehumidifier") {
    const mode = modeOf(m.eid("select", `${s}_mode_set`)) || "";
    if (isBlank(mode)) return [];
    if (mode === "Manual") return [loc("Manual")];
    if (mode === "Time Slot") {
      lines.push(loc("Time Slot"));
      schedLine();
    } else if (mode === "Cycle") {
      lines.push(loc("Cycle"));
      cycleLine();
    } else {
 // Temperature / Humidity is the controller's Environment (auto) mode: direction + gear.
      lines.push(loc("Environment"));
      if (s === "humidifier" || s === "heater") {
 // The gear reads "unknown" while idle -> Automatic.
        const g = st(m.eid("select", `${s}_gear`));
        lines.push(loc(mode));
        lines.push(!g || g === "Automatic" ? loc("Auto") : loc("Auto - Lvl {level}", { level: g }));
      } else {
        const gear = st(m.eid("select", "dehumidifier_gear")) || st(m.eid("select", "dehumidifier_level_set")) || "";
        lines.push(gear ? `${loc(mode)} · ${loc(gear)}` : loc(mode));
      }
    }
    return lines;
  }
  return [];
}

export function deviceSummaryRow(ctx: TentContext, d: { domain: string; suffix: string }): unknown {
  const lines = deviceSummaryLines(ctx, d);
  return lines.length
    ? html`<div class="tile-summary">
          ${lines.map((l) => html`<span>${l}</span>`)}
        </div>`
    : nothing;
}

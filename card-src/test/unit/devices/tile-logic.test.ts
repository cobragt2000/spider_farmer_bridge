// Light schedule / DLI, fan badge, mode summary and quick-toggle helpers.
import { describe, expect, it } from "vitest";
import { lightDli, lightSchedule } from "../../../src/cards/tent/devices/light-info";
import { QuickToggles } from "../../../src/cards/tent/devices/quick";
import { deviceSummaryLines } from "../../../src/cards/tent/devices/summary";
import { fanBadgeItems } from "../../../src/cards/tent/devices/tile";
import type { HassEntity } from "../../../src/core/hass";
import { st } from "../../harness/fake-hass";
import { modeSel } from "../../harness/fixtures-devices";
import { DEVICES, pair } from "./helpers";

const LIGHT_MODES = ["Manual", "Time Slot", "PPFD", "PPFD - Plan"];
const MODES = ["Manual", "Time Slot", "Cycle", "Environment"];

const plan = (active: boolean, light1?: Record<string, unknown>) => st("sensor.sf_dp1_plan", active ? "active" : "inactive", {
  active, progress: { stageId: "b" },
  stages: [{ stageId: "a", light1: { ppfd_target: 900 } }, { stageId: "b", ...(light1 ? { light1 } : {}) }],
});

/** Light variants: mode × schedule texts × plan. */
function lightVariants(): Record<string, HassEntity | null>[] {
  const out: Record<string, HassEntity | null>[] = [];
  const scheds: [string, string, string, string][] = [
    ["06:00", "00:00", "06:00", "00:00"], ["06:00", "18:00", "00:00", "00:00"], ["unknown", "18:00", "08:00", "20:00"],
    ["07:00", "07:00", "", ""],
  ];
  const plans = [plan(false), plan(true, { ppfd_target: 10, ppfd_start: "05:00", ppfd_stop: "23:00" }), plan(true), plan(true, { ppfd_target: 300 })];
  const targets = ["600", "unknown", "0", "-5"];
  for (const mode of LIGHT_MODES) for (const [a, b, pa, pb] of scheds) for (const pl of plans) for (const tgt of targets) {
    out.push({
      "select.sf_dp1_light_1_mode": modeSel("light_1_mode", mode, LIGHT_MODES),
      "text.sf_dp1_light_1_schedule_start": st("text.sf_dp1_light_1_schedule_start", a),
      "text.sf_dp1_light_1_schedule_stop": st("text.sf_dp1_light_1_schedule_stop", b),
      "text.sf_dp1_light_1_ppfd_start": pa ? st("text.sf_dp1_light_1_ppfd_start", pa) : null,
      "text.sf_dp1_light_1_ppfd_stop": pb ? st("text.sf_dp1_light_1_ppfd_stop", pb) : null,
      "number.sf_dp1_light_1_ppfd_target": st("number.sf_dp1_light_1_ppfd_target", tgt),
      "sensor.sf_dp1_plan": pl,
    });
  }
  return out;
}

describe("light schedule and DLI", () => {
  it("lightSchedule / lightDli over modes, schedules, plans and targets", () => {
    let shown = 0, hidden = 0;
    for (const patch of lightVariants()) {
      const p = pair({ patch });
      for (const mode of LIGHT_MODES) {
        expect(lightSchedule(p.ctx, "light_1", mode), mode).toMatchSnapshot();
      }
      const d = { domain: "light", suffix: "light_1" };
      const mine = lightDli(p.ctx, d);
      expect(mine ? { ppfd: Math.round(mine.ppfd), dli: mine.dli.toFixed(1) } : null, JSON.stringify(patch["sensor.sf_dp1_plan"]?.attributes))
        .toMatchSnapshot();
      if (mine) shown++;
      else hidden++;
    }
    expect(shown).toBeGreaterThan(20);
    expect(hidden).toBeGreaterThan(20);
  });
});

describe("fan badge", () => {
  it("oscillation / natural wind / standby", () => {
    for (const osc of ["0", "3", "unknown", null]) for (const nw of ["on", "off", null]) for (const mode of MODES)
      for (const sb of ["0", "4", "unknown"]) {
        const p = pair({ patch: {
          "number.sf_dp1_fan_oscillation": osc === null ? null : st("number.sf_dp1_fan_oscillation", osc),
          "sensor.sf_dp1_fan_oscillation": osc === null ? st("sensor.sf_dp1_fan_oscillation", "2") : null,
          "switch.sf_dp1_fan_natural_wind": nw === null ? null : st("switch.sf_dp1_fan_natural_wind", nw),
          "select.sf_dp1_fan_mode_set": modeSel("fan_mode_set", mode, MODES),
          "number.sf_dp1_fan_standby_speed": st("number.sf_dp1_fan_standby_speed", sb),
        } });
        for (const d of DEVICES) {
          expect(fanBadgeItems(p.ctx, d), `${d.suffix} ${osc} ${nw} ${mode} ${sb}`).toMatchSnapshot();
        }
      }
  });
});

describe("device mode summary", () => {
  const climate = ["Manual", "Time Slot", "Cycle", "Temperature", "Humidity", "unknown"];
  const variants: { patch: Record<string, HassEntity | null>; hour12: boolean }[] = [];
  for (const mode of ["Manual", "Time Slot", "Cycle", "Environment", "unavailable"]) for (const hour12 of [false, true]) {
    variants.push({ hour12, patch: {
      "select.sf_dp1_fan_mode_set": modeSel("fan_mode_set", mode, MODES),
      "select.sf_dp1_blower_mode_set": modeSel("blower_mode_set", mode, MODES),
      "text.sf_dp1_blower_cycle_run": st("text.sf_dp1_blower_cycle_run", "01:30:00"),
      "text.sf_dp1_blower_cycle_off": st("text.sf_dp1_blower_cycle_off", "00:00:45"),
      "number.sf_dp1_blower_running_speed": st("number.sf_dp1_blower_running_speed", mode === "Cycle" ? "0" : "60"),
      "number.sf_dp1_blower_standby_speed": st("number.sf_dp1_blower_standby_speed", mode === "Time Slot" ? "0" : "20"),
      // Run mode: abbreviated, missing (falls back to "Manual"), or verbatim.
      "select.sf_dp1_blower_run_mode": hour12 ? modeSel("blower_run_mode", "Prioritize Temperature", []) : null,
      "select.sf_dp1_fan_run_mode": modeSel("fan_run_mode", hour12 ? "Temperature & Humidity" : "Custom", []),
    } });
  }
  for (const mode of climate) for (const gear of ["Automatic", "3", "unknown"]) {
    variants.push({ hour12: false, patch: {
      "select.sf_dp1_heater_mode_set": modeSel("heater_mode_set", mode, climate),
      "select.sf_dp1_humidifier_mode_set": modeSel("humidifier_mode_set", mode, climate),
      "select.sf_dp1_dehumidifier_mode_set": modeSel("dehumidifier_mode_set", mode, climate),
      "select.sf_dp1_heater_gear": st("select.sf_dp1_heater_gear", gear),
      "select.sf_dp1_humidifier_gear": st("select.sf_dp1_humidifier_gear", gear),
      "select.sf_dp1_dehumidifier_gear": gear === "unknown" ? null : st("select.sf_dp1_dehumidifier_gear", gear),
      "text.sf_dp1_humidifier_cycle_run": st("text.sf_dp1_humidifier_cycle_run", "00:10:00"),
      "text.sf_dp1_humidifier_cycle_off": st("text.sf_dp1_humidifier_cycle_off", "02:00:00"),
    } });
  }
  for (const patch of lightVariants().filter((_, i) => i % 7 === 0)) variants.push({ hour12: true, patch });

  it("for every device across modes", () => {
    const seen = new Set<string>();
    for (const v of variants) {
      const p = pair({ patch: v.patch, cardOptions: v.hour12 ? { time_12h: "1" } : {} });
      for (const d of DEVICES) {
        const lines = deviceSummaryLines(p.ctx, d);
        expect(lines, d.suffix).toMatchSnapshot();
        for (const l of lines) seen.add(l);
      }
    }
    // The variants reach every branch: schedules, cycles, gears, run modes, 12-hour times.
    for (const l of ["Pri Temp", "Temp+Humid", "1h30m on · 45s off", "Auto", "Auto - Lvl 3", "Humidity · 3", "6:00am–12:00am", "Off"]) {
      expect([...seen].some((x) => x.includes(l)), l).toBe(true);
    }
  });

  it("honours an optimistic mode pick", () => {
    const p = pair();
    p.ctx.staging.modePick.set("select.sf_dp1_fan_mode_set", "Time Slot");
    expect(deviceSummaryLines(p.ctx, DEVICES[2])).toMatchSnapshot();
    expect(deviceSummaryLines(p.ctx, DEVICES[2])[0]).toBe("Time Slot");
  });
});

describe("quick-toggle helpers", () => {
  it("deviceEnabled and the saved profile marker", () => {
    for (const state of ["on", "off"]) for (const mode of ["Manual", "Time Slot", "Environment"])
      for (const dlq of [undefined, '{"mode":"Cycle"}', '{"mode":"Manual"}', "{bad", ""]) {
        const cardOptions: Record<string, string> = dlq === undefined ? {} : { dlq_fan: dlq };
        const p = pair({ cardOptions, patch: {
          "fan.sf_dp1_fan": st("fan.sf_dp1_fan", state),
          "select.sf_dp1_fan_mode_set": modeSel("fan_mode_set", mode, MODES),
          "select.sf_dp1_heater_mode_set": null,
        } });
        const q = new QuickToggles(p.ctx);
        for (const d of DEVICES) {
          expect(q.enabled(d), `${d.suffix} ${state} ${mode}`).toMatchSnapshot();
          expect(q.has(d.suffix), `${d.suffix} ${dlq}`).toMatchSnapshot();
        }
      }
  });
});

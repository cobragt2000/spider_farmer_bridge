// Device text helpers (English UI).
import { describe, expect, it } from "vitest";
import {
  deviceFault, deviceStateText, durMinutes, durationText, fmtClock, fmtMMSS, hrsText, shortDur, tempThresholdOpts,
} from "../../../src/cards/tent/devices/format";
import { deviceLevelSensor } from "../../../src/cards/tent/devices/shared";
import type { HassEntity } from "../../../src/core/hass";
import { st } from "../../harness/fake-hass";
import { DEVICES, pair } from "./helpers";

const TIMES = ["00:00", "05:00", "5:07", "11:59", "12:00", "12:30", "23:59", "24:00", "", "abc", "7:5", "06:00:00"];

describe("device text helpers", () => {
  it("fmtClock (24 h and 12 h)", () => {
    for (const hour12 of [false, true]) {
      for (const t of TIMES) expect(fmtClock(t, hour12), `${t} ${hour12}`).toMatchSnapshot();
    }
  });

  it("shortDur / hrsText / fmtMMSS", () => {
    for (const v of ["00:15:00", "01:30:00", "01:00:00", "00:00:45", "00:01:05", "12:00", "0:00", "", "x", " 02:05:00 "]) {
      expect(shortDur(v), v).toMatchSnapshot();
    }
    for (const a of TIMES) for (const b of TIMES) expect(hrsText(a, b), `${a}-${b}`).toMatchSnapshot();
    for (const s of [0, 1, 59, 60, 61, 179.4, 179.6, 3600, -5]) expect(fmtMMSS(s)).toMatchSnapshot();
  });

  it("durMinutes / durationText over text entities", () => {
    for (const [a, b] of [["06:00", "00:00"], ["06:00", "06:00"], ["22:00", "04:30"], ["unknown", "06:00"], ["6:00", "18:15"]]) {
      const p = pair({ patch: { "text.sf_dp1_x_start": st("text.sf_dp1_x_start", a), "text.sf_dp1_x_stop": st("text.sf_dp1_x_stop", b) } });
      expect(durMinutes(p.ctx, "text.sf_dp1_x_start", "text.sf_dp1_x_stop")).toMatchSnapshot();
      expect(durationText(p.ctx, "text.sf_dp1_x_start", "text.sf_dp1_x_stop")).toMatchSnapshot();
    }
    const p = pair();
    expect(durMinutes(p.ctx, "text.sf_dp1_none", "text.sf_dp1_x")).toMatchSnapshot();
  });

  it("go-dark / turn-off options follow HA's temperature unit", () => {
    for (const unit of ["°C", "°F", undefined]) {
      const p = pair();
      p.hass.config = { unit_system: unit ? { temperature: unit } : {} };
      expect(tempThresholdOpts(p.ctx)).toMatchSnapshot();
    }
  });

  it("deviceStateText for every device and state", () => {
    const states = ["on", "off", "unavailable", "unknown"];
    const attrs = [{}, { brightness: 0 }, { brightness: 128 }, { brightness: 255 }, { brightness: null }, { percentage: 0 }, { percentage: 33.4 }, { percentage: 100 }];
    const levels: (string | null)[] = [null, "0", "3", "unknown", "Off", "High"];
    for (const d of DEVICES) for (const s of states) for (const a of attrs) for (const lv of levels) {
      const lvId = d.suffix === "dehumidifier" ? "sensor.sf_dp1_dehumidifier_level" : `sensor.sf_dp1_${d.suffix}_level`;
      const p = pair({ patch: { [lvId]: lv === null ? null : st(lvId, lv) } });
      const e = st(d.id, s, a);
      expect(deviceStateText(p.ctx, d, e), `${d.suffix} ${s} ${JSON.stringify(a)} ${lv}`).toMatchSnapshot();
    }
  });

  it("deviceFault", () => {
    const cases: [string, string][] = [
      ["humidifier_tank", "Empty"], ["humidifier_tank", "OK"], ["dehumidifier_tank", "Full"], ["dehumidifier_tank", "OK"],
      ["heater_status", "Alarm"], ["heater_status", "OK"],
    ];
    for (const [sensor, v] of cases) {
      const p = pair({ patch: { [`sensor.sf_dp1_${sensor}`]: st(`sensor.sf_dp1_${sensor}`, v) } });
      for (const d of DEVICES) expect(deviceFault(p.ctx, d.suffix), `${sensor}=${v} ${d.suffix}`).toMatchSnapshot();
    }
  });

  it("deviceLevelSensor", () => {
    const patches: Record<string, HassEntity | null>[] = [{}, { "sensor.sf_dp1_heater_level": null, "sensor.sf_dp1_light_1_brightness": null }];
    for (const patch of patches) {
      const p = pair({ patch });
      for (const d of DEVICES) expect(deviceLevelSensor(p.ctx, d.suffix), d.suffix).toMatchSnapshot();
    }
  });
});

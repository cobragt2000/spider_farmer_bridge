// Pure geometry and time helpers.
import { describe, expect, it } from "vitest";
import { arcPath, hhmmToMin, numOpts, polar, stepDecimals } from "../../../src/core/util";
import { deviceModeGroup, outletGroup, tint, OUTLET_MODE_FIELDS, ST_DEVICE_TYPES } from "../../../src/core/constants";

describe("geometry and time helpers", () => {
  it("polar / arcPath", () => {
    for (const r of [10, 47.5, 90]) for (const deg of [-90, 0, 45, 135, 270, 405]) {
      expect(polar(50, 60, r, deg)).toMatchSnapshot();
    }
    for (const f0 of [0, 0.1, 0.5]) for (const f1 of [0, 0.25, 0.5, 0.75, 1]) {
      expect(arcPath(100, 100, 80, f0, f1)).toMatchSnapshot();
    }
  });
  it("stepDecimals", () => {
    for (const s of [1, 0.1, 0.01, 0.5, 10, 2.25, 100]) expect(stepDecimals(s)).toMatchSnapshot();
  });
  it("hhmmToMin", () => {
    for (const v of ["00:00", "6:30", "23:59", "24:00", "12:60", "", undefined, "abc", "07:5", "7:05:00"]) {
      expect(hhmmToMin(v)).toMatchSnapshot();
    }
  });
  it("mode groups and tint", () => {
    for (const m of ["Manual", "Time Slot", "Cycle", "Temperature", "Humidity", "CO2", "Light Env", "Drip Irrigation",
      "Environment", "PPFD", "PPFD - Plan", "Blower (Temperature Priority)", ""]) {
      expect(outletGroup(m)).toMatchSnapshot();
      expect(deviceModeGroup(m)).toMatchSnapshot();
    }
    for (const c of ["#ff7a1a", "45b6ff", "", "nope", "#FFFFFF"]) for (const a of [0.16, 0.42]) expect(tint(c, a)).toMatchSnapshot();
  });
  it("tables", () => {
    expect(OUTLET_MODE_FIELDS).toMatchSnapshot();
    expect(ST_DEVICE_TYPES).toMatchSnapshot();
  });
  it("numOpts equals the card's numOpts", () => {
    for (const [min, max, step] of [[0, 100, 10], [-5, 5, 0.1], [10, 40, 0.5], [400, 2000, 50], [1, 1, 1]]) {
      expect(numOpts(min, max, step)).toMatchSnapshot();
    }
  });
});

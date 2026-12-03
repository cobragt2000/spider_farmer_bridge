// Alerts tab helpers: bounds, min-picker ceiling, option lists, temp unit, draft edits.
import { describe, expect, it } from "vitest";
import {
  alertBounds, editSettings, groupRows, minPickerTop, tempUnit, toggleEnabled,
} from "../../../src/cards/tent/tabs/alerts/model";
import { numOpts } from "../../../src/core/util";
import { alarmBlock } from "../../harness/fixtures-vpd-cali";
import type { AlarmSettings } from "../../../src/cards/tent/targets";

const KEYS = ["temp", "tempSoil", "humi", "humiSoil", "vpd", "co2", "ppfd", "ECSoil", "devOffline", undefined, ""];

describe("alert bounds", () => {
  for (const c of [true, false]) {
    for (const key of KEYS) {
      it(`${String(key)} ${c ? "°C" : "°F"}`, () => {
        expect(alertBounds(key, c)).toMatchSnapshot();
      });
    }
  }
  it("PPFD Min tops out 100 below the Max ceiling, other metrics share the range", () => {
    expect(minPickerTop("ppfd", 0, 4000)).toBe(3900);
    expect(minPickerTop("ppfd", 0, 50)).toBe(0);
    expect(minPickerTop("co2", 0, 5000)).toBe(5000);
  });
  it("option lists over a few ranges and steps", () => {
    for (const [lo, hi, step] of [[0, 6, 0.1], [0, 3900, 10], [32, 122, 1], [0, 10, 0.1]]) {
      expect(numOpts(lo, hi, step)).toMatchSnapshot();
    }
  });
});

describe("temperature unit", () => {
  for (const hass of [undefined, {}, { config: {} }, { config: { unit_system: { temperature: "°C" } } }, { config: { unit_system: { temperature: "°F" } } }]) {
    it(JSON.stringify(hass), () => {
      expect(tempUnit(hass)).toMatchSnapshot();
      expect(tempUnit(hass).includes("C")).toMatchSnapshot();
    });
  }
});

describe("draft edits", () => {
  it("deep-copies the settings and flips enabled as 1/0", () => {
    const base = alarmBlock() as AlarmSettings;
    const before = JSON.stringify(base);
    const mine = editSettings(base, (x) => toggleEnabled(groupRows(x, "climate")[2]));
    expect(mine).toMatchSnapshot();
    expect(JSON.stringify(base)).toBe(before);       // the original is untouched (deep copy)
    expect(groupRows(mine, "climate")[2].enabled).toBe(1);
    expect(groupRows(editSettings(mine, (x) => toggleEnabled(groupRows(x, "climate")[2])), "climate")[2].enabled).toBe(0);
  });
  it("tolerates malformed groups", () => {
    expect(groupRows({ climate: "x" as unknown as never }, "climate")).toEqual([]);
    expect(groupRows({}, "other")).toEqual([]);
  });
});

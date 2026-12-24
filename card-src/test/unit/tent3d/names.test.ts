// Names of everything that can be put into the picture: nothing without one, nothing twice
// in a menu, and the menus hold every kind there is.
import { describe, expect, it } from "vitest";
import { setLanguage } from "../../../src/core/i18n";
import { CATALOG, EXHAUST_LOOKS, LIGHT_LOOKS, lookOf, looksOf, PUMP_LOOKS, READS, RUNS_ALONE } from "../../../src/cards/tent3d/catalog";
import { deviceName, isStrain, loadGroups, loadName, lookName, plantGroups, plantName, strainName } from "../../../src/cards/tent3d/names";
import { LOAD_KINDS, PLANT_KINDS, STRAIN_KINDS, type LoadKind } from "../../../src/cards/tent3d/settings";

const LANGUAGES = ["en", "de", "es", "fr", "it", "pl"];
const each = (f: (lang: string) => void): void => { for (const l of LANGUAGES) { setLanguage({ language: l }); f(l); } setLanguage({ language: "en" }); };
const twice = (list: readonly string[]): string[] => list.filter((x, i) => list.indexOf(x) !== i);

describe("names", () => {
  it("the menu of devices holds every kind once, under a heading", () => {
    const all = loadGroups().flatMap((g) => g.kinds);
    expect(twice(all)).toEqual([]);
    expect([...all].sort()).toEqual([...LOAD_KINDS].sort());
    for (const k of Object.keys(CATALOG)) expect(LOAD_KINDS).toContain(k);
  });
  it("the menu of plants holds every kind but the two of the flowering plant", () => {
    const all = plantGroups().flatMap((g) => g.kinds);
    expect(twice(all)).toEqual([]);
    expect([...all, "flower", "veg"].sort()).toEqual([...PLANT_KINDS].sort());
    for (const k of STRAIN_KINDS) expect(isStrain(k)).toBe(true);
    for (const k of PLANT_KINDS) expect(isStrain(k)).toBe(false);
  });
  it("in every language each has a name of its own", () => each((l) => {
    for (const list of [LOAD_KINDS.map(loadName), PLANT_KINDS.map(plantName), STRAIN_KINDS.map(strainName), loadGroups().map((g) => g.title), plantGroups().map((g) => g.title)]) {
      expect(twice(list), l).toEqual([]);
      for (const n of list) expect(n.trim(), l).not.toBe("");
    }
    for (const k of [...LOAD_KINDS, "blower"]) {
      const looks = looksOf(k), names = looks.map((x) => lookName(k, x));
      if (looks.length > 1) { expect(twice(names), `${l} ${k}`).toEqual([]); for (const n of names) expect(n, `${l} ${k}`).not.toBe(""); }
    }
  }));
  it("a look that is a thing of its own names the device, the others do not", () => {
    expect(deviceName("heater", undefined)).toBe("Heater");
    expect(deviceName("heater", "ceramic")).toBe("Heater");
    expect(deviceName("heater", "mat")).toBe("Heat mat");
    expect(deviceName("safety", "extinguisher")).toBe("Fire extinguisher");
    expect(deviceName("fishtank", undefined)).toBe("Aquarium");
    expect(deviceName("light", "bar")).toBe("Extra light");
    expect(deviceName("dehumidifier", "pro")).toBe("Dehumidifier");
    expect(deviceName("pump", "no such look")).toBe("Water pump");
  });
  it("a look a kind does not have falls back to its first", () => {
    expect(looksOf("pump")).toEqual(PUMP_LOOKS); expect(looksOf("exhaust")).toEqual(EXHAUST_LOOKS); expect(looksOf("blower")).toEqual(EXHAUST_LOOKS); expect(looksOf("light")).toEqual(Object.keys(LIGHT_LOOKS));
    expect(looksOf("fan")).toEqual([]); expect(looksOf("toString")).toEqual([]); expect(looksOf("__proto__")).toEqual([]);
    expect(lookOf("heater", "mini")).toBe("ceramic"); expect(lookOf("heater", undefined)).toBe("ceramic"); expect(lookOf("other", "x")).toBe("");
    for (const k of [...RUNS_ALONE, ...READS] as LoadKind[]) expect(LOAD_KINDS).toContain(k);
  });
});

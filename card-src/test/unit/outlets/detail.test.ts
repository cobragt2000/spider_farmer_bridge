// Outlet helpers: clock formatting, mode detail text, S-Station device type and
// blower mode, env-mode test, the quick-toggle snapshot and outlet-key split.
import { describe, expect, it } from "vitest";
import {
  fmtClock, isEnvOutletMode, outletModeDetail, splitOutletKey, stationBlowerMode, stationDeviceType,
  type OutletPeriod,
} from "../../../src/cards/tent/tabs/outlets/detail";
import { outletName, stripLabel } from "../../../src/cards/tent/outlet-names";
import { OutletState } from "../../../src/cards/tent/tabs/outlets/state";
import type { HassEntity } from "../../../src/core/hass";
import { makeHass, st } from "../../harness/fake-hass";
import { panelHass } from "../../harness/fixtures";
import { outletContext, panelOutletsHass, stationHassLang } from "../../harness/fixtures-outlets";


describe("fmtClock", () => {
  for (const h12 of [false, true]) {
    it(`hour12=${h12}`, () => {
      for (const s of ["00:00", "05:00", "11:59", "12:00", "12:30", "13:05", "23:59", "7:5", "9:30", "", "x", "24:10:00"]) {
        expect(fmtClock(s, h12), s).toMatchSnapshot();
      }
    });
  }
});

describe("outletModeDetail", () => {
  const P1: OutletPeriod[] = [{ days: [1, 2], start: "08:00", end: "20:00" }];
  const P3: OutletPeriod[] = [...P1, { days: [0], start: "21:00", end: "23:00" }, { days: [6], start: "01:00", end: "02:00" }];
  const field = (dom: string, f: string, v: string): HassEntity => st(`${dom}.sf_ac5_outlet_1_${f}`, v);
  const cases: { mode: string; ents: HassEntity[]; pick?: string; light?: string; periods?: OutletPeriod[] }[] = [
    { mode: "Manual", ents: [] },
    { mode: "Drip Irrigation", ents: [] },
    { mode: "Light Env", ents: [] },
    { mode: "Light Env", ents: [], light: "Night" },
    { mode: "Light Env", ents: [], pick: "Day", light: "Night" },
    { mode: "Light Env", ents: [], pick: "Night" },
    { mode: "Temperature", ents: [] },
    { mode: "Temperature", ents: [], pick: "Heating" },
    { mode: "Temperature", ents: [field("select", "temp_device", "Cooling")], pick: "Heating" },
    { mode: "Temperature", ents: [field("select", "temp_device", "Other")] },
    { mode: "Humidity", ents: [field("select", "humidity_device", "Humidifying")] },
    { mode: "Humidity", ents: [], pick: "Dehumidifying" },
    { mode: "CO2", ents: [field("select", "co2_device", "Aeration")] },
    { mode: "CO2", ents: [field("select", "co2_device", "Exhaust")] },
    { mode: "CO2", ents: [], pick: "Exhaust" },
    { mode: "Time Slot", ents: [], periods: P1 },
    { mode: "Time Slot", ents: [], periods: P3 },
    { mode: "Time Slot", ents: [field("text", "ts_start", "06:00"), field("text", "ts_stop", "18:30")] },
    { mode: "Time Slot", ents: [field("text", "ts_start", "06:00")] },
    { mode: "Cycle", ents: [field("number", "cycle_run", "30"), field("number", "cycle_off", "90")] },
    { mode: "Cycle", ents: [field("number", "cycle_run", "120"), field("number", "cycle_off", "60"),
      field("number", "cycle_times", "3.4"), field("text", "cycle_start", "07:15")] },
    { mode: "Cycle", ents: [field("number", "cycle_run", "45"), field("number", "cycle_off", "15"),
      field("number", "cycle_times", "1"), field("text", "cycle_start", "00:00")] },
    { mode: "Cycle", ents: [field("number", "cycle_run", "30")] },
  ];
  for (const h12 of [false, true]) {
    for (const c of cases) {
      it(`${c.mode} ${c.ents.map((e) => e.state).join(",")} pick=${c.pick ?? ""} light=${c.light ?? ""} h12=${h12}`, () => {
        const states = Object.fromEntries(c.ents.map((e) => [e.entity_id, e]));
        const periods = c.periods ?? [];
        const got = outletModeDetail(c.mode, {
          field: (d, f) => states[`${d}.sf_ac5_outlet_1_${f}`]?.state ?? "",
          pick: c.pick ?? "", lightDir: c.light, periods,
        }, (s) => fmtClock(s, h12));
        expect(got).toMatchSnapshot();
      });
    }
  }
});

describe("S-Station device type", () => {
  const modes = ["", "Manual", "Light Env", "Blower (Temperature Priority)", "Blower (Humidity Priority)", "Time Slot", "Cycle",
    "Temperature", "Humidity", "CO2", "Drip Irrigation"];
  const dirs = ["", "Cooling", "Heating", "Dehumidifying", "Humidifying", "Exhaust", "Aeration"];
  it("label from mode + direction", () => {
    for (const mode of modes) {
      for (const dir of dirs) {
        const states: Record<string, HassEntity> = { "select.sf_st1_outlet_1_mode": st("select.sf_st1_outlet_1_mode", mode) };
        for (const f of ["temp_device", "humidity_device", "co2_device"]) states[`select.sf_st1_outlet_1_${f}`] = st(`select.sf_st1_outlet_1_${f}`, dir);
        expect(stationDeviceType(mode, () => dir), `${mode}/${dir}`).toMatchSnapshot();
        expect(stationBlowerMode(mode), mode).toMatchSnapshot();
      }
    }
  });
  it("env modes", () => {
    for (const mode of modes) expect(isEnvOutletMode(mode), mode).toMatchSnapshot();
  });
});

describe("outlet keys", () => {
  it("split on the last underscore", () => {
    expect(splitOutletKey("ac5_3")).toEqual({ slot: "ac5", n: 3 });
    expect(splitOutletKey("ac5_2_3")).toEqual({ slot: "ac5_2", n: 3 });
    expect(splitOutletKey("st1_10")).toEqual({ slot: "st1", n: 10 });
    expect(splitOutletKey("nounderscore")).toBeNull();
    expect(splitOutletKey("_3")).toBeNull();
    expect(splitOutletKey("ac5_x")).toBeNull();
  });
});

describe("outlet snapshot (quick toggle / copy)", () => {
  it("snapshot for every outlet", async () => {
    const h = panelOutletsHass();
    const ctx = await outletContext(h);
    const state = new OutletState(ctx);
    for (const n of [1, 2, 3, 4]) {
      expect(state.snapshot("ac5", n), `outlet ${n}`).toMatchSnapshot();
    }
  });
  it("unknown / missing outlet", async () => {
    const h = makeHass({ states: [st("select.sf_ac5_outlet_1_mode", "Blower (Humidity Priority)")] });
    const ctx = await outletContext(h);
    const state = new OutletState(ctx);
    const get = (id: string) => h.states[id];
    expect(state.snapshot("ac5", 1)).toMatchSnapshot();
    expect(state.snapshot("ac5", 7)).toMatchSnapshot();
  });
});

describe("names", () => {
  const opts = { custom_outlet_names: "1", outlet_name_ac5_1: "  Fan ", outlet_name_ac5_2: "   " };
  for (const on of [true, false]) {
    it(`outlet names (custom names ${on ? "on" : "off"})`, async () => {
      const h = panelOutletsHass({ ...opts, custom_outlet_names: on ? "1" : "0" });
      const ctx = await outletContext(h);
      const fake = { customOutletNames: on, outletNames: { ac5_1: "  Fan ", ac5_2: "   " } };
      for (const n of [1, 2, 3]) expect(outletName(ctx, "ac5", n)).toMatchSnapshot();
    });
  }
  it("strip labels: device name, S-Station, <SLOT> Power Strip", async () => {
    const ctx = await outletContext(panelHass());
    expect(stripLabel(ctx, "ac5", true)).toBe("SF Power Strip AC5 9A3C");
    expect(stripLabel(await outletContext(stationHassLang(), "st1", []), "st1", true)).toBe("SF S-Station 77AA");
    const bare = makeHass({ states: [st("switch.sf_st1_outlet_1", "on"), st("select.sf_st1_outlet_1_mode", "Manual")] });
    const sctx = await outletContext(bare, "st1", []);
    expect(stripLabel(sctx, "st1", true)).toBe("S-Station");
    expect(stripLabel(sctx, "st1")).toBe("ST1 Power Strip");
  });
});

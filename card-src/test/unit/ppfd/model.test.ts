// PPFD maths, catalogue and layouts.
import { describe, expect, it } from "vitest";
import { PPFD_LIGHTS } from "../../../src/cards/ppfd/lights";
import {
  brightnessOf, fitDistance, lightPhotoperiod, mapGeom, plantPositions, plantPpfds, ppfdAt, ppfdCalRefIn, ppfdColor,
  ppfdCopyPos, ppfdGrouped, ppfdSeriesOf, ppfdZone, radialPpfd, PLACE_LABEL, PPFD_SERIES, type LayoutInput, type Placement,
} from "../../../src/cards/ppfd/model";
import { st } from "../../harness/fake-hass";

const MODELS = Object.keys(PPFD_LIGHTS);
const HEIGHTS = [-5, 0, 1, 4, 7.9, 8, 8.5, 9, 10, 11.3, 12, 17, 18, 24, 31.99, 32, 33, 36, 40, 47.5, 48, 60, 71, 72, 83, 84, 85, 120];
const DIMS = [0, 10, 35, 50, 75, 99, 100, 120];

describe("PPFD catalogue", () => {
  it("exposes the PPFD catalogue", () => {
    expect(JSON.parse(JSON.stringify(PPFD_LIGHTS))).toMatchSnapshot();
    expect(Object.keys(PPFD_LIGHTS)).toMatchSnapshot();
  });
  it("groups by series", () => {
    expect(ppfdGrouped()).toMatchSnapshot();
    expect(PPFD_SERIES).toMatchSnapshot();
    for (const c of [...MODELS, "X100", "", "Gx", "SEx", "sf"]) expect(ppfdSeriesOf(c)).toMatchSnapshot();
    expect(PLACE_LABEL).toMatchSnapshot();
  });
});

describe("PPFD maths", () => {
  it("ppfdAt over all models, heights and dimmer levels", () => {
    let n = 0;
    for (const m of MODELS) for (const h of HEIGHTS) for (const d of DIMS) {
      expect(ppfdAt(PPFD_LIGHTS[m], h, d), `${m} ${h} ${d}`).toMatchSnapshot();
      n++;
    }
    expect(n).toBeGreaterThan(4000);
  });
  it("ppfdColor over the scale", () => {
    for (const mx of [700, 1000, 1890, 2688]) for (let v = -50; v <= 3000; v += 7) {
      expect(ppfdColor(v, mx)).toMatchSnapshot();
    }
  });
  it("ppfdZone and radialPpfd", () => {
    for (let a = -10; a < 1300; a += 13) expect(ppfdZone(a)).toMatchSnapshot();
    for (const a of [199.9, 200, 399, 400, 599.5, 600, 800, 999, 1000]) expect(ppfdZone(a)).toMatchSnapshot();
    for (let r = 0; r <= 1.2; r += 0.01) expect(radialPpfd(1250, 960, 650, r)).toMatchSnapshot();
  });
  it("ppfdCalRefIn reads every stored form", () => {
    const inputs: unknown[] = [
      "", "  ", null, undefined, 0, 1, "panel sensor", "Panel-Sensor", "PANEL SENSOR", "panel  sensor",
      '12" + 24"', '12"', "30 cm + 61 cm", "30 cm", '12" + 61 cm', '0"', '12" + x', "irgendwas", "12 + 24",
      { src: "sensor" }, { src: "meter", in: [12, 24] }, { src: "meter", in: ["12", 0, -3, "x", 24] }, { src: "meter" },
      { src: "other" }, {}, [], [12, 24], true,
    ];
    for (const v of inputs) expect(ppfdCalRefIn(v), JSON.stringify(v)).toMatchSnapshot();
  });
  it("ppfdCopyPos copies deeply with the same JSON", () => {
    const sparse: unknown[] = []; sparse[2] = [0.1, -0.2];
    for (const a of [undefined, null, [], [[0.1, 0.2]], [[0.1, 0.2, 9], null, undefined, [-0.4, 0.4]], sparse]) {
      const got = ppfdCopyPos(a as unknown[]);
      expect(JSON.stringify(got)).toMatchSnapshot();
      if (Array.isArray(a) && a[0]) expect(got[0]).not.toBe(a[0]);
    }
  });
  it("brightnessOf lights and numbers", () => {
    const cases = [
      undefined, st("light.sf_dp1_light_1", "on", { brightness: 191 }), st("light.sf_dp1_light_1", "on", { brightness: 0 }),
      st("light.sf_dp1_light_1", "on", {}), st("light.sf_dp1_light_1", "on", { brightness: null }),
      st("light.sf_dp1_light_1", "off", { brightness: 255 }), st("light.x", "on", { brightness: "128" }),
      st("number.sf_dp1_light_1_schedule_brightness", "75"), st("number.x", "-4"), st("number.x", "140"),
      st("number.x", "33.5"), st("number.x", "unknown"),
    ];
    for (const e of cases) expect(brightnessOf(e)).toMatchSnapshot();
  });
  it("fitDistance and mapGeom", () => {
    for (const [tW, tL, tH] of [[0.61, 1.22, 1.981], [1.5, 1.5, 2], [3, 3.6, 3.6], [0.3, 0.6, 0.9], [2.4, 0.6, 2]]) {
      expect(fitDistance(tW, tL, tH)).toMatchSnapshot();
      expect(mapGeom(tW, tL)).toMatchSnapshot();
    }
  });
});

describe("plant layouts", () => {
  it("plantPositions / plantPpfds for every placement", () => {
    const sparse: (([number, number]) | null)[] = []; sparse[1] = [0.3, -0.1];
    const customs = [[], [[0.1, 0.2], [-0.3, 0.4]], sparse, [null, [0.48, 0.48]]];
    let n = 0;
    for (const placement of ["row", "grid", "perimeter", "custom"] as Placement[])
      for (const [tW, tL] of [[0.61, 1.22], [1.22, 0.61], [0.9, 0.9], [1.5, 3]])
        for (const numPlants of [0, 1, 2, 5, 12, 30])
          for (const [rows, cols] of [[1, 2], [3, 4], [0, 1], [12, 12]])
            for (const margin of [0.14, 0, 0.45, 0.6, -1])
              for (const custom of placement === "custom" ? customs : [[]]) {
                const s = { tW, tL, numPlants, margin, placement, rows, cols, custom, cal: 0.87 } as LayoutInput & { cal: number };
                expect(plantPositions(s)).toMatchSnapshot();
                expect(plantPpfds(s, 1250, 960, 650)).toMatchSnapshot();
                n++;
              }
    expect(n).toBeGreaterThan(1000);
  });
});

describe("photoperiod from the light's schedule", () => {
  it("every mode and window", () => {
    const windows: [string, string][] = [["06:00", "00:00"], ["00:00", "00:00"], ["", ""], ["20:00", "08:00"], ["6:30", "18:45"], ["x", "12:00"]];
    const modes = ["Time Slot", "PPFD", "PPFD - Plan", "Manual", "unknown", "", "Other"];
    for (const mode of modes) for (const ppfdWin of windows) for (const slotWin of windows) {
      const states: Record<string, { entity_id: string; state: string; attributes: object }> = {};
      const put = (id: string, v: string) => { if (v !== "") states[id] = { entity_id: id, state: v, attributes: {} }; };
      put("select.sf_dp1_light_1_mode", mode);
      put("text.sf_dp1_light_1_ppfd_start", ppfdWin[0]); put("text.sf_dp1_light_1_ppfd_stop", ppfdWin[1]);
      put("text.sf_dp1_light_1_schedule_start", slotWin[0]); put("text.sf_dp1_light_1_schedule_stop", slotWin[1]);
      for (const src of ["light.sf_dp1_light_1", "number.sf_dp1_light_1_schedule_brightness", "", "light.other"]) {
        const g = (id: string) => { const e = states[id]; return e && e.state !== "unknown" && e.state !== "unavailable" ? e.state : ""; };
        expect(lightPhotoperiod(src, g), `${src} ${mode} ${ppfdWin} ${slotWin}`).toMatchSnapshot();
      }
    }
  });
});

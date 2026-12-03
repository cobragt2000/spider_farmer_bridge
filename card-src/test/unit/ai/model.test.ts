// Pure AI-card helpers: labels, kinds, sign priors, regimes, sizes, colours.
import { describe, expect, it } from "vitest";
import {
  AI_DEVICE_LABEL, AI_METRIC_META, AI_OUTLET_ROLES, allowedSign, combineGain, confColor, devKind, devLabel,
  deviceGroups, fmtBytes, fmtClock, gainRows, gridRows, isUnsure, jointSign, modelDevices, regimeData,
  uncertaintyNote, type AiAttributes, type AiDeviceMeta, type AiModel, type Regime,
} from "../../../src/cards/ai/model";
import { UNCERTAIN_MODELS, aiAttributes } from "../../harness/fixtures-ai";


const META: Record<string, AiDeviceMeta> = {
  "ac5:outlet_1": { panel: "ac5", base: "outlet_1", kind: "outlet", mode: "Manual", dir: null, role: "humidifier" },
  "ac5:outlet_2": { panel: "ac5", base: "outlet_2", kind: "outlet", mode: "Temperature", dir: "Cooling" },
  "ac5:heater": { panel: "ac5", base: "heater" },
  "ac10:outlet_3": { panel: "ac10", base: "outlet_3", role: "other" },
  outlet_4: { kind: "outlet", mode: "Humidity", dir: "Humidifying" },
  outlet_5: { kind: "outlet", mode: "Manual", role: "light" },
  outlet_6: {},
  ext_1: { external: true, role: "heater", entity_id: "switch.space_heater" },
  ext_2: { external: true, role: "other", entity_id: "switch.gone" },
  ext_3: { external: true, role: "cooler" },
  big_fan: { external: true, entity_id: "fan.big" },
};
const DEVS = [
  ...Object.keys(META), "blower", "fan", "heater", "humidifier", "dehumidifier", "light_1", "light_2", "light_3",
  "se_light", "cooler", "outlet_7", "ext_9", "dp2:fan", "weird:thing", "plain",
];
const FRIENDLY: Record<string, string> = { "switch.space_heater": "Space Heater", "fan.big": "Big Fan" };

describe("AI model helpers", () => {
  it("constants", () => {
    expect(AI_METRIC_META.temperature).toEqual({ label: "Temperature", unit: "°/min", icon: "mdi:thermometer" });
    expect(Object.keys(AI_DEVICE_LABEL)).toEqual(["blower", "fan", "heater", "humidifier", "dehumidifier", "light_1", "light_2"]);
    expect([...AI_OUTLET_ROLES]).toEqual(["humidifier", "heater", "dehumidifier", "cooler", "light"]);
  });

  it("devLabel (built-ins, outlets, zone devices, externals)", () => {
    for (const dev of DEVS) {
      expect(devLabel(dev, META[dev], (eid) => FRIENDLY[eid] ?? ""), dev).toMatchSnapshot();
    }
  });

  it("devKind (with staged outlet roles)", () => {
    const roles = { "ac5:outlet_1": "cooler", outlet_6: "heater", "ac10:outlet_3": "light" };
    for (const dev of DEVS) expect(devKind(dev, META[dev], roles), dev).toMatchSnapshot();
  });

  it("allowedSign", () => {
    for (const kind of ["light", "heater", "cooler", "humidifier", "dehumidifier", "blower", "fan", "", "other"]) {
      for (const mk of ["temperature", "humidity", "vpd", "co2"]) {
        expect(allowedSign(kind, mk), `${kind}/${mk}`).toMatchSnapshot();
      }
    }
  });

  it("confColor and fmtBytes", () => {
    for (const c of [0, 32.9, 33, 65.9, 66, 100, NaN]) expect(confColor(c)).toMatchSnapshot();
    for (const b of [0, 1, 1023, 1024, 5000, 1048575, 1048576, 7340032, 1073741823, 1073741824, 5e10, NaN]) {
      expect(fmtBytes(b), String(b)).toMatchSnapshot();
    }
  });

  it("regimeData and the devices of the models", () => {
    const variants: [string, Record<string, unknown>][] = [
      ["47.3", aiAttributes()],
      ["unknown", aiAttributes({ dayNight: false })],
      ["12", { ...aiAttributes(), models: null, samples: undefined }],
      ["5", { ...aiAttributes(), day: { samples: 3 }, night: { models: {} } }],
      ["5", { ...aiAttributes(), day: null }],
    ];
    for (const [state, attrs] of variants) {
      for (const regime of ["all", "day", "night"] as Regime[]) {
        const mine = regimeData(state, attrs as AiAttributes, regime);
        expect(mine, `${state}/${regime}`).toMatchSnapshot();
        expect(modelDevices(mine.models)).toMatchSnapshot();
      }
    }
  });
});

// Without the backend's additive keys the helpers fall back to a one-row-per-gain view.
describe("gain rows with uncertainty and merged devices", () => {
  const plain = aiAttributes().models as Record<string, AiModel>;
  const rich = UNCERTAIN_MODELS as unknown as Record<string, AiModel>;

  it("without the new keys: one row per gain, in order, value unchanged", () => {
    for (const [mk, md] of Object.entries(plain)) {
      expect(gainRows(md), mk).toEqual(Object.entries(md.gains).map(([d, g]) => ({ key: d, members: [d], g })));
    }
    const metrics = Object.keys(plain);
    const devices = Array.from(new Set(metrics.flatMap((k) => Object.keys(plain[k].gains))));
    expect(gridRows(plain, metrics)).toEqual(devices.map((d) => ({ key: d, members: [d] })));
  });

  it("merges groups (sum of the equal parts), drops inactive, keeps status and error", () => {
    expect(gainRows(rich.temperature)).toEqual([
      { key: "blower+fan", members: ["blower", "fan"], g: -0.0026, se: 0.0012, status: "significant" },
      { key: "heater", members: ["heater"], g: 0.01873, se: 0.0021, status: "significant" },
      { key: "light_1", members: ["light_1"], g: 0.00942, se: 0.0016, status: "significant" },
      { key: "dehumidifier", members: ["dehumidifier"], g: 0.00311, se: 0.0042, status: "uncertain" },
      { key: "ext_1", members: ["ext_1"], g: 0.00612, se: null, status: "pending" },
    ]);
    // a model without groups of its own still merges with the groups of the others (grid)
    expect(gridRows(rich, ["temperature", "humidity", "vpd"]).map((r) => r.key))
      .toEqual(["blower+fan", "heater", "light_1", "dehumidifier", "ac5:outlet_1", "ext_1"]);
    expect(combineGain(rich.vpd, ["blower", "fan"])).toEqual({ g: 0.00112 });
    // a device inactive in every metric has no grid row
    const allOff = { t: { ...rich.temperature, gain_status: { ...rich.temperature.gain_status, heater: "inactive" } } } as Record<string, AiModel>;
    expect(gridRows(allOff, ["t"]).map((r) => r.key)).not.toContain("heater");
  });

  it("groups: two or more members, first one wins", () => {
    const g = deviceGroups([{ groups: [["a"], ["b", "c"], ["c", "d"]] } as unknown as AiModel, { groups: [["d", "e"]] } as unknown as AiModel]);
    expect([...g.entries()]).toEqual([["b", ["b", "c"]], ["c", ["b", "c"]], ["d", ["d", "e"]], ["e", ["d", "e"]]]);
    expect(deviceGroups([{ groups: "x" } as unknown as AiModel]).size).toBe(0);
  });

  it("uncertainty note, joint sign, unsure, clock", () => {
    expect(uncertaintyNote("+0.012", 0.0041, "significant", 3)).toBe("+0.012 ± 0.004");
    expect(uncertaintyNote("+0.012", 0.0041, undefined, 3)).toBe("+0.012 ± 0.004");
    expect(uncertaintyNote("+0.4", 0.36, "uncertain", 1, " K")).toBe("+0.4 ± 0.4 K · not significant");
    expect(uncertaintyNote("+0.2", null, "pending", 1, " K")).toBe("+0.2 K · uncertainty not determined yet");
    expect(uncertaintyNote("+0.012", undefined, undefined, 3)).toBe("");
    expect(uncertaintyNote("+0.012", null, "significant", 3)).toBe("");
    expect([jointSign([1, 1]), jointSign([1, 0]), jointSign([-1]), jointSign([])]).toEqual([1, 0, -1, 0]);
    expect(["significant", "uncertain", "pending", "inactive", undefined].map(isUnsure)).toEqual([false, true, true, true, false]);
    expect(fmtClock(1795240800)).toBe("06:00"); // TZ=UTC in the test run
    expect(fmtClock(1795175990)).toBe("11:59");
  });
});

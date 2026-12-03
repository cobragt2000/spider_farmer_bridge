// Formatting helpers of the AI card's heat model section and the refit /
// forecast-horizon / confidence-part texts (backend additions).
import { describe, expect, it } from "vitest";
import type { AiThermal, AiThermalInput } from "../../../src/cards/ai/model";
import { confidencePartsText, horizonsText, refitText } from "../../../src/cards/ai/parts";
import {
  diffSymbol, heaterText, horizonLabel, horizons, levelText, lossText, nightText, riseText, signed, tauText,
} from "../../../src/cards/ai/thermal";
import { THERMAL_OK } from "../../harness/fixtures-ai";

const T = THERMAL_OK as unknown as AiThermal;
const inp = (o: Partial<AiThermalInput>): AiThermalInput =>
  ({ members: ["heater"], unit: "%", level: 100, rise: 2.14, rise_se: 0.52, status: "significant", switches: 9, ...o });

describe("heat model formatting", () => {
  it("signs, units, horizons", () => {
    expect([signed(3.21), signed(-1.62), signed(-0.04), signed(0), signed(0.0004, 3)]).toEqual(["+3.2", "-1.6", "+0.0", "+0.0", "+0.000"]);
    expect([diffSymbol("°C"), diffSymbol("°F"), diffSymbol("")]).toEqual(["K", "°F", "K"]);
    expect(["15", 60, "180", "360", "90"].map(horizonLabel)).toEqual(["+15 min", "+1 h", "+3 h", "+6 h", "+1.5 h"]);
    expect(horizons({ ...T, forecast: { "60": 1, "15": 2 }, skill: { "360": null, "15": 0.2, x: 1 } })).toEqual(["15", "60", "360"]);
    expect(horizons({ ...T, forecast: undefined, skill: undefined } as unknown as AiThermal)).toEqual([]);
  });

  it("loss, time constants, heater capacity", () => {
    expect(lossText(T)).toBe("3.2 ± 0.4 W/K");
    expect(lossText({ ...T, loss_w_per_k_se: null })).toBe("3.2 W/K");
    expect(lossText({ ...T, loss_w_per_k: null })).toBe("0.35 K/h per K");
    expect(lossText({ ...T, loss_w_per_k: null, unit: "°F" })).toBe("0.35 °F/h per °F");
    expect(lossText({ ...T, loss_w_per_k: null, loss_per_h: null })).toBeNull();
    expect(tauText(T)).toBe("Time constants: fast 18 min · slow 6.5 h");
    expect(tauText({ ...T, tau_slow_h: null })).toBe("Time constants: fast 18 min");
    expect(tauText({ ...T, tau_fast_min: null, tau_slow_h: null })).toBe("");
    expect(heaterText(T)).toBe("+2.6 ± 0.6 K");
    expect(heaterText({ ...T, heater_rise_se: null, unit: "°F" })).toBe("+2.6 °F");
    expect(heaterText({ ...T, heater_rise: null })).toBeNull();
  });

  it("night forecast", () => {
    const n = T.night!;
    expect(nightText(T)).toBe("with heater 19.1°C · without 16.8°C");
    expect(nightText({ ...T, night: { ...n, with_heater: null } })).toBe("16.8°C");
    expect(nightText({ ...T, night: { ...n, without_heater: null } })).toBe("with heater 19.1°C");
    expect(nightText({ ...T, night: { ...n, with_heater: null, without_heater: null } })).toBeNull();
    expect(nightText({ ...T, night: null })).toBeNull();
  });

  it("input rise and level", () => {
    expect(riseText(inp({}), "°C")).toBe("+2.1 K");
    expect(riseText(inp({ status: "uncertain", rise: 0.41, rise_se: 0.36 }), "°C")).toBe("+0.4 ± 0.4 K");
    expect(riseText(inp({ status: "pending", rise: 0.2, rise_se: null }), "°F")).toBe("+0.2 °F");
    expect(riseText(inp({ rise: null }), "°C")).toBe("—");
    expect([levelText(inp({})), levelText(inp({ unit: "W", level: 46.6 }))]).toEqual(["at 100 %", "at 47 W"]);
  });
});

describe("refit, forecast horizons, confidence parts", () => {
  it("refit interval with the time of the last fit", () => {
    expect(refitText(3600, 1795175990)).toBe("Refits hourly · last 11:59");
    expect(refitText(900, 1795175990)).toBe("Refits every 15 min · last 11:59");
    expect(refitText(3600, null)).toBe("Refits hourly");
  });

  it("forecast skill at 1 h and 3 h, only when published", () => {
    expect(horizonsText({ status: "passed", skill: 0.3 })).toBe("");
    expect(horizonsText({ status: "passed", horizons: { "15": 0.3, "60": 0.241, "180": -0.04 } })).toBe(" Skill 1 h 24% · 3 h -4%");
    expect(horizonsText({ status: "pending", horizons: { "15": null } })).toBe(" Skill 1 h — · 3 h —");
  });

  it("per-metric scores of the overall confidence", () => {
    expect(confidencePartsText(undefined)).toBe("");
    expect(confidencePartsText({ temperature: { score: 0.474, source: "thermal" }, vpd: { score: 0.1, source: "rate" } }))
      .toBe("Temperature 47% (heat model)\nVPD 10%");
  });
});

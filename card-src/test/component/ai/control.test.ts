// Control tab, Device gains: every lever the controller uses is listed, and a
// temperature gain is stored per °C whatever unit it is typed in.
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { gainLevers } from "../../../src/cards/ai/control";
import { mount, unmountAll, type Driver } from "../../harness/driver";
import { st } from "../../harness/fake-hass";
import { aiAttributes, aiHass, aiSensor } from "../../harness/fixtures-ai";

beforeAll(async () => { await import("../../../src/index"); });
afterEach(() => unmountAll());

const gains = {
  light_1: 0, "ac10:outlet_8": 0, "ac10:outlet_3": 0.0468,
  dehumidifier: -0.068, humidifier: 0.05, heater: 0.0016, blower: -0.0016,
};
const roles = { "ac10:outlet_3": "humidifier", "ac10:outlet_8": "light" };
const model = { gains, confidence: 0.1, n: 10, r2: 0, drift: 0 };
const attrs = (): Record<string, unknown> => ({
  ...aiAttributes(), models: { temperature: model, humidity: model },
  device_meta: { "ac10:outlet_3": { panel: "ac10", base: "outlet_3", kind: "outlet", role: "humidifier" } },
});
const open = async (unit: string, extra: Record<string, string> = {}): Promise<Driver> => {
  const h = aiHass().with({
    "sensor.sf_dp1_ai_confidence": aiSensor("dp1", attrs()),
    "sensor.sf_dp1_temperature": st("sensor.sf_dp1_temperature", "75", { unit_of_measurement: unit }),
    "sensor.sf_dp1_alarm_settings": st("sensor.sf_dp1_alarm_settings", "3 on", { settings: {}, card_options: {
      ai_vpd_mode: "temp_priority", ai_outlet_roles: JSON.stringify(roles), ...extra } }),
  });
  const d = await mount("spider-ai-card", { type: "custom:spider-ai-card", panel: "dp1" }, h);
  await d.tab("Control");
  return d;
};
const input = (d: Driver, label: string): HTMLInputElement =>
  d.root.querySelector(`input[aria-label="${label} · Override"]`) as HTMLInputElement;
const labels = (d: Driver): string[] =>
  d.all("input[aria-label$=Override]").map((e) => e.getAttribute("aria-label")!.replace(" · Override", ""));

describe("Device gains", () => {
  it("lists the built-in accessories, the blower per metric, and role outlets; never lights", async () => {
    expect(labels(await open("°F"))).toEqual([
      "Blower · Temperature", "Blower · Humidity", "Heater · Temperature",
      "Humidifier · Humidity", "Dehumidifier · Humidity", "AC10-O3 · Humidifier · Humidity",
    ]);
  });

  it("covers zone accessories and external devices, and an explicit role wins", () => {
    const a = { device_meta: { "ac5:heater": {}, ext_1: { external: true, role: "cooler" }, ext_2: { external: true, role: "fan" } } };
    expect(gainLevers(a, { "ac5:outlet_1": "dehumidifier" })).toEqual([
      { key: "ac5:heater", metric: "temperature", sign: 1 },
      { key: "ac5:outlet_1", metric: "humidity", sign: -1 },
      { key: "ext_1", metric: "temperature", sign: -1 },
    ]);
    expect(gainLevers({}, {})).toEqual([]);
  });

  it.each([["°F", 0.01], ["°C", 0.018]])("stores a temperature gain typed in %s per °C", async (unit, stored) => {
    const d = await open(unit);
    const i = input(d, "Heater · Temperature");
    i.value = "0.018";
    i.dispatchEvent(new Event("change"));
    await d.settle();
    expect(Number(input(d, "Heater · Temperature").value)).toBeCloseTo(0.018, 6);
    await d.click(d.find("button", "Apply"));
    for (let n = 0; n < 4; n++) await d.settle();
    const call = d.hass.calls.find((c) => (c[2] as { key?: string }).key === "ai_vpd_gains")!;
    const saved = JSON.parse((call[2] as { value: string }).value);
    expect(saved["heater:temperature"].value).toBeCloseTo(stored, 8);
  });

  it("marks a learned gain that points the wrong way, until it is overridden", async () => {
    const wrongGains = { ...gains, humidifier: -0.0491 };
    const patch = { "sensor.sf_dp1_ai_confidence": aiSensor("dp1", { ...attrs(),
      models: { temperature: { ...model, gains: wrongGains }, humidity: { ...model, gains: wrongGains } } }) };
    const marked = (d: Driver): string[] => d.all(".gain-wrong").map((e) => e.closest(".toggle-row")!.textContent!.trim().split(/\s+/)[0]);
    const d = await open("°F");
    await d.setHass(d.hass.with(patch));
    expect(marked(d)).toEqual(["Humidifier"]);
    const fixed = await open("°F", { ai_vpd_gains: JSON.stringify({ "humidifier:humidity": { value: 0.05, locked: true } }) });
    await fixed.setHass(fixed.hass.with(patch));
    expect(marked(fixed)).toEqual([]);
  });

  it("does not convert humidity gains", async () => {
    const d = await open("°F", { ai_vpd_gains: JSON.stringify({
      "humidifier:humidity": { value: 0.05, locked: true }, "blower:temperature": { value: -0.01, locked: true } }) });
    expect(input(d, "Humidifier · Humidity").value).toBe("0.05");
    expect(input(d, "Blower · Temperature").value).toBe("-0.018");
  });
});

describe("Live state", () => {
  const live = async (control: Record<string, unknown>): Promise<Driver> => {
    const d = await open("°F");
    await d.setHass(d.hass.with({ "sensor.sf_dp1_ai_confidence": aiSensor("dp1", { ...attrs(), control: {
      enabled: true, shadow: true, measured_vpd: 1.02, target_vpd: 1.45, ...control } }) }));
    return d;
  };
  const rows = (d: Driver): string[] => d.texts(".would-run").map((t) => t.replace(/\s+/g, " ").trim());

  it("gives every suggested device its own line with its job", async () => {
    const d = await live({ setpoint: { rh: 53.6, temp_c: 25, clamped: false, source: "plan" }, commands: [
      { key: "blower", metric: "humidity", output: 100, display: "100%", need: -1, why: "main" },
      { key: "dehumidifier", metric: "humidity", output: 50, display: "low", need: -1, why: "assist" },
      { key: "heater", metric: "temperature", output: 30, display: "level 3/10", need: 1, why: "hold" }] });
    expect(rows(d)).toEqual(["Blower Lower humidity 100%", "Dehumidifier Lower humidity low",
      "Heater Hold temperature level 3/10"]);
    expect(d.texts(".ss-row").join(" ")).toMatch(/Setpoint\s+from the plan\s+54% RH @ 77.0°F/);
  });

  const limits = { rh_min: 54, rh_max: 60, rh_source: "plan", temp_dead: 1.1111, leaf_offset: -1, leaf_source: "calibration" };
  const follow = (d: Driver): string[] => d.texts(".follow-row").map((t) => t.replace(/\s+/g, " ").trim());
  const field = (d: Driver, l: string): HTMLInputElement | null => d.root.querySelector(`input[aria-label="${l}"]`);

  it("shows the ranges it follows instead of asking for them", async () => {
    const d = await live({ limits, setpoint: { rh: 54.2, temp_c: 25, clamped: false, source: "plan" }, commands: [] });
    expect(follow(d)).toEqual(["Temperature range from the plan 75 – 79 °F", "Humidity range from the plan 54 – 60 %"]);
    expect(field(d, "Minimum humidity")).toBeNull();
    expect(field(d, "Temperature target")!.placeholder).toBe("77");
    expect([field(d, "Leaf offset")!.value, field(d, "Leaf offset")!.placeholder]).toEqual(["", "1.8"]);
  });

  it("keeps its own humidity bounds for a panel without a humidity target", async () => {
    const d = await live({ limits: { ...limits, rh_source: "manual", leaf_source: "none", leaf_offset: 0 }, commands: [],
      setpoint: { rh: 54.2, temp_c: 25, clamped: false, source: "current" } });
    expect(follow(d)).toEqual([]);
    expect(field(d, "Minimum humidity")).not.toBeNull();
    expect(field(d, "Leaf offset")!.placeholder).toBe("0");
  });

  it.each([["-3.6", 2], ["1.8", -1], ["", ""]])("stores a leaf offset of %s °F (leaf minus air)", async (typed, stored) => {
    const d = await open("°F", { ai_vpd_leaf_offset: "0.5" });
    const i = field(d, "Leaf offset")!;
    expect(i.value).toBe("-0.9");
    i.value = typed;
    i.dispatchEvent(new Event("change"));
    await d.settle();
    await d.click(d.find("button", "Apply"));
    for (let n = 0; n < 4; n++) await d.settle();
    const v = (d.hass.calls.find((c) => (c[2] as { key?: string }).key === "ai_vpd_leaf_offset")![2] as { value: string }).value;
    if (stored === "") expect(v).toBe(""); else expect(Number(v)).toBeCloseTo(Number(stored), 6);
  });

  it("still reads an older integration without jobs, and says when nothing is needed", async () => {
    const d = await live({ commands: [{ key: "blower", metric: "humidity", output: 36.4 }] });
    expect(rows(d)).toEqual(["Blower Humidity 36%"]);
    const idle = await live({ commands: [] });
    expect(rows(idle)).toEqual([]);
    expect(idle.texts(".ss-row").join(" ")).toContain("Holding (within range)");
  });
});

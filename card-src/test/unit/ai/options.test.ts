// Every AI card_options key: reads each encoding (and the dev_ai_* fallback),
// round-trips what it writes, applies in a fixed order and agrees on "dirty".
import { describe, expect, it } from "vitest";
import { ServiceClient } from "../../../src/core/services";
import {
  AI_OPTIONS, clampDays, createAiStore, daysCodec, jsonMap, learnLevelCodec, parseMap,
  type AiStore, type AiValues,
} from "../../../src/cards/ai/options";
import { bool01, str } from "../../../src/core/settings/codecs";
import { makeHass, st, type FakeHass } from "../../harness/fake-hass";

type Name = keyof typeof AI_OPTIONS;

/** Raw encodings tried for every key. */
const SAMPLES: string[] = [
  "1", "0", "", "true", "2", "yes",
  "10", "90", "91", "-5", "2.5", " 7 ", "0x1e", "1e1", "abc", "Infinity",
  "{\"temperature\":true}", "{\"ac5:outlet_1\":\"heater\",\"dp1:outlet_2\":\"light\"}", "{}", "[1,2]", "null", "5",
  "\"str\"", "{bad", "sensor.room_temperature", " sensor.x ",
  "slow", "medium", "fast", "now", "FAST", "Now", "turbo", " fast",
];

function hassWith(co: Record<string, string> | undefined): FakeHass {
  return makeHass({ states: co ? [st("sensor.sf_dp1_alarm_settings", "1 on", { card_options: co })] : [] });
}
function storeFor(h: { current: FakeHass }): AiStore {
  return createAiStore({
    hass: () => h.current, panel: () => "dp1",
    services: new ServiceClient(() => h.current, () => {}), onChange: () => {},
  });
}

describe("AI card_options registry", () => {
  it("has exactly the AI keys (settings + VPD control)", () => {
    expect(Object.values(AI_OPTIONS).map((s) => s.key).sort()).toEqual([
      "ai_ambient_humidity", "ai_ambient_temp", "ai_closed_models", "ai_days", "ai_hide_tabs",
      "ai_learn_level", "ai_outlet_roles", "ai_time_12h",
      "ai_vpd_allow", "ai_vpd_confidence", "ai_vpd_gains", "ai_vpd_leaf_offset", "ai_vpd_mode",
      "ai_vpd_rh_max", "ai_vpd_rh_min", "ai_vpd_shadow", "ai_vpd_target", "ai_vpd_temp_target",
    ]);
  });

  for (const [name, sp] of Object.entries(AI_OPTIONS) as [Name, (typeof AI_OPTIONS)[Name]][]) {
    describe(sp.key, () => {
      const h = { current: hassWith({}) };
      const store = storeFor(h);
      const mine = (co: Record<string, string>) => { h.current = hassWith(co); return store.get(name); };

      it("reads every encoding", () => {
        for (const raw of SAMPLES) {
          const co = { [sp.key]: raw };
          expect(mine(co), `${sp.key}=${JSON.stringify(raw)}`).toMatchSnapshot();
        }
      });

      it("falls back to dev_ai_* only while ai_* is absent (like `??`)", () => {
        const dev = `dev_${sp.key}`;
        for (const raw of SAMPLES) {
          for (const co of [
            { [dev]: raw },
            { [sp.key]: "", [dev]: raw },
            { [sp.key]: raw, [dev]: "1" },
            { [sp.key]: raw, [dev]: "fast" },
          ]) {
            expect(mine(co), JSON.stringify(co)).toMatchSnapshot();
          }
        }
      });

      it("absent key (and no sensor at all) -> default", () => {
        expect(mine({})).toEqual(sp.def);
        h.current = hassWith(undefined);
        expect(store.get(name)).toEqual(sp.def);
      });
    });
  }

  it("round-trips what it writes", () => {
    const cases: { [K in Name]: AiValues[K][] } = {
      hideTabs: [true, false],
      hour12: [true, false],
      days: [1, 7, 10, 90],
      outletRoles: [{}, { "ac5:outlet_1": "heater" }, { "dp1:outlet_2": "light", "ac10:outlet_3": "cooler" }],
      ambientTemp: ["", "sensor.room_temperature"],
      ambientHumidity: ["", "sensor.room_humidity"],
      learnLevel: ["slow", "medium", "fast", "now"],
      closedModels: [{}, { temperature: true }, { humidity: false, vpd: true }],
      vpdMode: ["off", "temp_priority", "joint"],
      vpdTarget: [1.2, 1.3, 0.8],
      vpdLeafOffset: ["", "0", "-1.5"],
      vpdRhMin: [0, 40],
      vpdRhMax: [100, 85],
      vpdConfidence: [0.5, 0.25],
      vpdTempTarget: ["", "26"],
      vpdShadow: [true, false],
      vpdAllow: [true, false],
      vpdGains: [{}, { "hum:humidity": { value: 0.02, locked: true } }],
    };
    for (const name of Object.keys(cases) as Name[]) {
      const codec = AI_OPTIONS[name].codec as { parse(r: string): unknown; serialize(v: unknown): string };
      for (const v of cases[name]) expect(codec.parse(codec.serialize(v)), `${name}`).toEqual(v);
    }
  });

  it("writes the expected encodings", () => {
    expect(bool01.serialize(true)).toBe("1");
    expect(daysCodec.serialize(30)).toBe("30");
    expect(jsonMap<string>().serialize({ "ac5:outlet_1": "heater" })).toBe("{\"ac5:outlet_1\":\"heater\"}");
    expect(str.serialize("sensor.x")).toBe("sensor.x");
    expect(learnLevelCodec.serialize("now")).toBe("now");
    // ai_closed_models keeps false entries (the toggle spreads the old map)
    expect(jsonMap<boolean>().serialize({ humidity: false, temperature: true })).toBe("{\"humidity\":false,\"temperature\":true}");
  });

  it("parseMap, also for non-string input", () => {
    for (const raw of [...SAMPLES, undefined, null, 0, { a: "b" }, ["x"]] as unknown[]) {
      expect(parseMap(raw), JSON.stringify(raw)).toMatchSnapshot();
    }
  });

  it("clampDays rounds and clamps to 1..90", () => {
    for (const v of [0, 1, 1.4, 1.5, 7, 89.6, 90, 91, 500, -3, NaN, Infinity, Number("abc")]) {
      expect(clampDays(v), String(v)).toMatchSnapshot();
    }
  });
});

describe("AI options: apply and dirty", () => {
  const DRAFT = {
    hideTabs: true, days: 30, outletRoles: { "ac5:outlet_1": "light" },
    ambientTemp: "sensor.room_temperature", ambientHumidity: "sensor.room_humidity", learnLevel: "fast",
  } as const;

  it("Apply writes the changed keys", async () => {
    const h = { current: hassWith({}) };
    const store = storeFor(h);
    store.stage({ ...DRAFT, outletRoles: { ...DRAFT.outletRoles } });
    expect(await store.apply()).toBe(true);
    expect(h.current.calls).toMatchSnapshot();
    expect(store.draft).toBeNull();
    // shown at once (pending) although the server has not echoed it yet
    expect(store.get("learnLevel")).toBe("fast");
    expect(store.get("outletRoles")).toEqual({ "ac5:outlet_1": "light" });
  });

  it("dirty tracks the committed values (dev_ai_* fallback included)", () => {
    const committed = { dev_ai_learn_level: "fast", ai_days: "14", ai_outlet_roles: "{\"ac5:outlet_1\":\"heater\"}", dev_ai_ambient_temp: "sensor.t" };
    const drafts: Partial<AiValues>[] = [
      {}, { learnLevel: "fast" }, { learnLevel: "slow" }, { days: 14 }, { days: 15 },
      { outletRoles: { "ac5:outlet_1": "heater" } }, { outletRoles: {} }, { ambientTemp: "sensor.t" },
      { ambientTemp: "" }, { hideTabs: false }, { hideTabs: true }, { ambientHumidity: "" },
    ];
    const h = { current: hassWith(committed) };
    const store = storeFor(h);
    for (const draft of drafts) {
      store.discard();
      store.stage(draft);
      expect(store.dirty(), JSON.stringify(draft)).toMatchSnapshot();
    }
  });

  it("without an alarm_settings sensor the value is kept for the session and nothing is called", async () => {
    const h = { current: hassWith(undefined) };
    const store = storeFor(h);
    store.stage({ learnLevel: "now" });
    await store.apply();
    expect(h.current.calls).toEqual([]);
    expect(store.get("learnLevel")).toBe("now");
  });

  it("signature follows the AI keys and their dev twins only", () => {
    const h = { current: hassWith({ ai_days: "5", colors: "tile" }) };
    const store = storeFor(h);
    const s0 = store.signature();
    h.current = hassWith({ ai_days: "5", colors: "text", hide_tabs: "1" });
    expect(store.signature()).toBe(s0);
    h.current = hassWith({ ai_days: "6", colors: "text" });
    expect(store.signature()).not.toBe(s0);
    h.current = hassWith({ ai_days: "5", colors: "tile", dev_ai_learn_level: "now" });
    expect(store.signature()).not.toBe(s0);
  });

  it("dev_ai_* fallback is only for ai_* keys", () => {
    const h = { current: hassWith({ dev_hide_tabs: "1", dev_ai_days: "3" }) };
    const store = storeFor(h);
    expect(store.raw("hide_tabs")).toBeUndefined();
    expect(store.raw("ai_days")).toBe("3");
  });
});

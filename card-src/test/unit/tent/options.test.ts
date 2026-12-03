// Every tent card_options key: how the card reads each encoding, and that its codec round-trips.
import { beforeEach, describe, expect, it } from "vitest";
import { ServiceClient } from "../../../src/core/services";
import { TENT_OPTIONS, createTentStore, type TentStore } from "../../../src/cards/tent/options";
import { makeHass, st, type FakeHass } from "../../harness/fake-hass";

/** Raw encodings to try per codec family. */
const SAMPLES: string[] = [
  "1", "0", "true", "", "off", "tile", "text", "bogus", "alarms", "targets", "both", "#12ab3F", "#12ab3", "12ab3f",
  "70", "69", "150", "151", "100", "2", "5", "6", "3", "abc", "12.5", "-3", "0.5", "300", "86400",
  "avg", "sensor", "split", "replace", "keep", "stats", "sections", "unified", "sf", "external",
  "prop", "veg", "flower", "custom", "grid", "trend", "power", "voltage", "06:30", "camera.tent",
  "[0.9,1.3]", "[1]", "{\"enabled\":true,\"target\":55}", "{bad", "a,b,,c", "{\"params\":[\"vpd\",3],\"all\":[\"x\"]}", "[]",
];

function hassWith(co: Record<string, string>): FakeHass {
  return makeHass({ states: [st("sensor.sf_dp1_alarm_settings", "1 on", { card_options: co })] });
}
function storeFor(h: { current: FakeHass }): TentStore {
  return createTentStore({
    hass: () => h.current, panel: () => "dp1",
    services: new ServiceClient(() => h.current, () => {}), onChange: () => {}, cacheKey: () => null,
  });
}
describe("tent card_options registry", () => {
  for (const [name, sp] of Object.entries(TENT_OPTIONS)) {
    it(`${sp.key} reads every encoding`, () => {
      const h = { current: hassWith({}) };
      const store = storeFor(h);
      for (const raw of SAMPLES) {
        h.current = hassWith({ [sp.key]: raw });
        expect(store.get(name as keyof typeof TENT_OPTIONS), `${sp.key}=${JSON.stringify(raw)}`).toMatchSnapshot();
      }
      // absent key -> default
      h.current = hassWith({});
      expect(store.get(name as keyof typeof TENT_OPTIONS)).toEqual(sp.def);
    });

    it(`${sp.key} round-trips its own encoding`, () => {
      const v = store0().get(name as keyof typeof TENT_OPTIONS);
      const raw = sp.codec.serialize(v as never);
      expect(sp.codec.parse(raw)).toEqual(v);
    });
  }
});

function store0(): TentStore {
  return storeFor({ current: hassWith({}) });
}

describe("dynamic keys and adoption", () => {
  let h: { current: FakeHass };
  let store: TentStore;
  beforeEach(() => {
    h = { current: hassWith({ outlet_name_ac5_1: "Exhaust", outlet_name_ac5_2: "", oletdir_st1_1: "Night", colors: "tile" }) };
    store = storeFor(h);
  });

  it("reads outlet names and Light Env directions", () => {
    const co = h.current.states["sensor.sf_dp1_alarm_settings"].attributes.card_options as Record<string, string>;
    const fake = { config: { panel: "dp1" }, get: (id: string) => h.current.states[id] };
    expect(Object.fromEntries(store.rawEntries("outlet_name_"))).toMatchSnapshot();
    const dirs = Object.fromEntries(store.rawEntries("oletdir_").filter(([, v]) => v === "Day" || v === "Night"));
    expect(dirs).toMatchSnapshot();
    expect(co.colors).toBe("tile");
  });

  it("an applied value shows at once, then follows the server", async () => {
    store.stage({ colorMode: "text", showTrend: true });
    expect(store.dirty()).toBe(true);
    await store.apply();
    expect(h.current.calls.map((c) => [c[2].key, c[2].value])).toEqual([["colors", "text"], ["show_trend", "1"]]);
    expect(store.get("colorMode")).toBe("text");           // pending
    h.current = hassWith({ colors: "text", show_trend: "1" });
    expect(store.get("colorMode")).toBe("text");           // confirmed
    h.current = hassWith({ colors: "off", show_trend: "1" }); // changed on another device
    expect(store.get("colorMode")).toBe("off");
  });

  it("a failed write rolls the value back", async () => {
    h.current.failNext.set("sf.set_card_option", "Device control is disabled");
    const ok = await store.set("hideTabs", true);
    expect(ok).toBe(false);
    expect(store.get("hideTabs")).toBe(false);
  });

  it("without an alarm_settings sensor the value is kept for the session only", async () => {
    h.current = makeHass({ states: [] });
    await store.set("hideTabs", true);
    expect(h.current.calls).toEqual([]);
    expect(store.get("hideTabs")).toBe(true);
  });

  it("reads and writes the legacy localStorage blob (incl. the plain-string mode)", () => {
    localStorage.setItem("sf-colors-dp1", "text");
    const s = createTentStore({
      hass: () => makeHass({ states: [] }), panel: () => "dp1", services: new ServiceClient(() => undefined, () => {}),
      onChange: () => {}, cacheKey: () => "sf-colors-dp1",
    });
    s.loadCache("mode");
    expect(s.get("colorMode")).toBe("text");
    localStorage.setItem("sf-colors-dp1", JSON.stringify({ mode: "tile", showTrend: true, scale: 120, cols: 9, outletNames: { ac5_1: "Fan" } }));
    s.loadCache("mode");
    expect([s.get("colorMode"), s.get("showTrend"), s.get("cardScale"), s.get("tileCols")]).toEqual(["tile", true, 120, 3]);
    expect(s.rawEntries("outlet_name_")).toEqual([["ac5_1", "Fan"]]);
    s.writeCache();
    const blob = JSON.parse(localStorage.getItem("sf-colors-dp1")!);
    expect(blob.mode).toBe("tile");
    expect(blob.outletNames).toEqual({ ac5_1: "Fan" });
    // The full field set written by cacheColors().
    expect(Object.keys(blob).sort()).toEqual([
      "connCustom", "connSignal", "cols", "customLayout", "customNames", "dcAuto", "dcManual", "dcSched", "deviceQuickRemember",
      "dmode", "hi", "hide2", "hideTabs", "hour12", "in", "lo", "mode", "modeIn", "ocDrip", "ocEnv", "ocManual", "ocSched",
      "omode", "outletNames", "outletQuickNames", "outletQuickRemember", "scale", "showAiTab", "showAiTile", "showBand",
      "showConn", "showDeviceLog", "showDeviceQuick", "showLeafVpd", "showOutletQuick", "showOutletsLog", "showPpfdTab",
      "showTargets", "showTrend", "showVpd", "soilKeep", "soilMode", "source", "tileSummary", "vpdLeaf", "warn",
    ].sort());
    localStorage.clear();
  });
});

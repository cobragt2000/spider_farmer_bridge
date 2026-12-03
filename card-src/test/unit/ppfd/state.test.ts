// PpfdSettings: edit sequences give stable persisted JSON, staged/dirty state and values.
import { describe, expect, it } from "vitest";
import type { PpfdCardConfig } from "../../../src/cards/ppfd/config";
import { PpfdSettings, type SliderField } from "../../../src/cards/ppfd/state";
import type { Placement } from "../../../src/cards/ppfd/model";
import { st } from "../../harness/fake-hass";
import type { HassEntity } from "../../../src/core/hass";

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Rolling FNV-1a hash, to lock a long sequence of states in one compact snapshot. */
function fnv(prev: number, s: string): number {
  let h = prev >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

const STATES: HassEntity[] = [
  st("light.sf_dp1_light_1", "on", { brightness: 191, friendly_name: "Light 1" }),
  st("light.sf_dp1_light_2", "off", { friendly_name: "Light 2" }),
  st("number.sf_dp1_light_1_schedule_brightness", "65", {}),
  st("sensor.sf_dp1_ppfd", "640", {}),
  st("sensor.sf_dp1_alarm_settings", "0 on", { card_options: {} }),
  st("sensor.dimmer", "55", {}),
  st("sensor.height", "26.5", {}),
];

function settings(config: PpfdCardConfig, lengthUnit: string) {
  const states = Object.fromEntries(STATES.map((e) => [e.entity_id, e]));
  const hass = { states, config: { unit_system: { length: lengthUnit } }, language: "en", callService: () => undefined };
  const mine = new PpfdSettings();
  const metric = config.unit_system === "metric" ? true : config.unit_system === "imperial" ? false : lengthUnit !== "mi";
  mine.configure(config, metric);
  const written: string[] = [];
  const get = (id: string) => states[id];
  const brightFirst = Object.keys(states).filter((id) => id.startsWith("light.sf_") || (id.startsWith("number.sf_") && /schedule_brightness/i.test(id))).sort()[0];
  return { mine, written, get, brightFirst, hass };
}

function snapshot(card: { blob(): unknown; saved: unknown; s: object; manualDim: number; auto: boolean; brightSrc: string }, dirty: boolean) {
  return {
    blob: JSON.stringify(card.blob()), saved: JSON.stringify(card.saved), s: JSON.stringify(card.s),
    manualDim: card.manualDim, auto: !!card.auto, brightSrc: card.brightSrc, dirty,
  };
}

const CONFIGS: PpfdCardConfig[] = [
  { type: "custom:ppfd-3d-card", card_id: "a" },
  { type: "custom:ppfd-3d-card", card_id: "b", panel: "dp1", light_model: "SF2000", unit_system: "metric",
    defaults: { height_inches: 24, plant_height_inches: 10, num_plants: 4, dimmer_percent: 80, photoperiod_hours: 12, auto_brightness: true, brightness_source: "light.sf_dp1_light_1" },
    tent: { width_ft: 4, length_ft: 4, height_ft: 7 } },
  { type: "custom:ppfd-3d-card", card_id: "c", unit_system: "imperial", light_model: "G1000W",
    entities: { dimmer_percent: "sensor.dimmer", height_inches: "sensor.height" },
    defaults: { plant_layout: "custom", plant_positions: [[0.1, 0.2], [-0.2, 0.3]], num_plants: 3, plant_margin: 0.2, ppfd_cal: 0.9, ppfd_cal_ref: '12" + 24"', plant_rows: 2, plant_cols: 3 },
    tent: { width_ft: 5, length_ft: 3, height_ft: 6.5 } },
  { type: "custom:ppfd-3d-card", light_model: "nope", defaults: { plant_layout: "grid", plant_rows: 12, plant_cols: 12, num_plants: 144 } },
];

const FIELDS: SliderField[] = ["hin", "plantIn", "numPlants", "dim", "photo", "rows", "cols", "margin"];
const VALUES = ["18", "0", "", "abc", "7.5", "100", "40", "3", "12", "200", "-4", "24", "9"];
const PLACES: Placement[] = ["row", "grid", "perimeter", "custom"];

describe("PPFD settings", () => {
  it("configure() gives stable values and blob", () => {
    for (const c of CONFIGS) for (const lu of ["cm", "mi"]) {
      const { mine } = settings(c, lu);
      expect(snapshot(mine, mine.dirty())).toMatchSnapshot();
    }
  });

  it("random edit sequences give stable JSON", () => {
    const rand = rng(20261120);
    const pick = <T,>(a: readonly T[]): T => a[Math.floor(rand() * a.length)];
    let steps = 0;
    let digest = 0x811c9dc5;
    for (let seq = 0; seq < 240; seq++) {
      const cfg = CONFIGS[seq % CONFIGS.length];
      const { mine, written, get, brightFirst } = settings(cfg, seq % 3 ? "cm" : "mi");
      const log: string[] = [];
      for (let k = 0; k < 30; k++) {
        const op = Math.floor(rand() * 14);
        if (op <= 2) {
          const f = pick(FIELDS), v = pick(VALUES);
          log.push(`slider ${f}=${v}`);
          mine.setSlider(f, Number(v));
        } else if (op === 3) {
          const m = pick(PLACES);
          log.push(`place ${m}`);
          mine.setPlace(m);
        } else if (op === 4) {
          const w = pick(["tW", "tL", "tH"] as const), v = pick(["0.5", "1.2", "", "x", "3", "7.5", "12"]);
          log.push(`tent ${w}=${v}`);
          mine.setTent(w, Number(v));
        } else if (op === 5) {
          const on = rand() < 0.5;
          log.push(`auto ${on}`);
          const first = on && !mine.brightSrc ? brightFirst : undefined;
          if (mine.setAuto(on, first)) mine.readLive(cfg.entities, get);
        } else if (op === 6) {
          const v = pick(["", "light.sf_dp1_light_1", "light.sf_dp1_light_2", "number.sf_dp1_light_1_schedule_brightness"]);
          log.push(`src ${v}`);
          mine.brightSrc = v;
          if (mine.auto) mine.readLive(cfg.entities, get);
        } else if (op === 7) {
          const i = Math.floor(rand() * 5), x = Math.round((rand() - 0.5) * 96) / 100, z = Math.round((rand() - 0.5) * 96) / 100;
          if (mine.s.placement !== "custom") continue;
          log.push(`drag ${i} ${x} ${z}`);
          mine.setCustom(i, [x, z]);
        } else if (op === 8) {
          log.push("apply");
          const b = mine.blob(); written.push(JSON.stringify(b)); mine.saved = b;
        } else if (op === 9) {
          log.push("discard");
          if (mine.saved && mine.restoreSaved()) mine.readLive(cfg.entities, get);
        } else if (op === 10) {
          log.push("saveView");
          const b = mine.viewBlob(); written.push(JSON.stringify(b)); mine.saved = b;
        } else if (op === 11) {
          const m12 = pick(["", "900", "0", "1200"]), m24 = pick(["", "450", "-1"]);
          log.push(`calibrate ${m12} ${m24}`);
          const v = (x: string) => (Number(x) > 0 ? Number(x) : 0);
          if (mine.calibrateMeter(v(m12), v(m24))) { const b = mine.viewBlob(); written.push(JSON.stringify(b)); mine.saved = b; }
        } else if (op === 12) {
          log.push("sensor calibrate / reset");
          if (rand() < 0.5) {
            if (mine.calibrateSensor(640)) { const b = mine.viewBlob(); written.push(JSON.stringify(b)); mine.saved = b; }
          } else {
            mine.resetCal(); const b = mine.viewBlob(); written.push(JSON.stringify(b)); mine.saved = b;
          }
        } else {
          log.push("readLive");
          mine.readLive(cfg.entities, get);
        }
        steps++;
        digest = fnv(digest, `${log.join(" | ")}#${JSON.stringify(snapshot(mine, mine.dirty()))}#${written.join(";")}`);
      }
    }
    expect(steps).toBeGreaterThan(5000);
    expect(digest.toString(16)).toMatchSnapshot();
  });

  it("adopting stored blobs (old and odd values) is stable", () => {
    const blobs: unknown[] = [
      { model: "SE5000", hin: 30, plantIn: 14, numPlants: 5, photo: 20, dim: 70, placement: "perimeter", rows: 2, cols: 3, margin: 0.2, cal: 1.1, calRef: '12" + 24"', custom: [[0.1, 0.1]], tW: 1.2, tL: 1.2, tH: 2, auto: true, src: "light.sf_dp1_light_1" },
      { calRef: "panel sensor", cal: 0.8 }, { calRef: "30 cm + 61 cm" }, { calRef: { src: "meter", in: [12] } },
      { numPlants: 144, placement: "row" }, { numPlants: 144, placement: "grid", rows: 12, cols: 12 },
      { model: "SF1000", hin: null, auto: 0 }, {}, null,
    ];
    for (const b of blobs) {
      const { mine } = settings(CONFIGS[1], "cm");
      mine.applyBlob(b);
      expect(snapshot(mine, mine.dirty()), JSON.stringify(b)).toMatchSnapshot();
    }
  });

  it("ignores malformed stored values", () => {
    const { mine } = settings(CONFIGS[1], "cm");
    mine.applyBlob({ model: "toString", hin: "abc", placement: "weird", src: 5, custom: [[0.1, 0.2], 7] });
    expect(mine.s.model).toBe("SF2000");
    expect(mine.s.hin).toBe(24);
    expect(mine.s.placement).toBe("row");
    expect(mine.brightSrc).toBe("");
    expect(mine.s.custom).toEqual([[0.1, 0.2], null]);
    mine.applyBlob({ hin: "30", numPlants: "3" });
    expect([mine.s.hin, mine.s.numPlants]).toEqual([30, 3]);
  });

  it("the snapshot never shares the custom positions with the live state (audit f2)", () => {
    const { mine } = settings(CONFIGS[0], "cm");
    mine.setPlace("custom");
    mine.setCustom(0, [0.1, 0.1]);
    const b = mine.blob(); mine.saved = b;
    expect(mine.s.custom).not.toBe(mine.saved.custom);
    mine.setCustom(0, [-0.3, 0.3]);
    expect(mine.dirty()).toBe(true);
    expect(mine.saved.custom[0]).toEqual([0.1, 0.1]);
    mine.restoreSaved();
    expect(mine.s.custom[0]).toEqual([0.1, 0.1]);
    expect(mine.s.custom).not.toBe(mine.saved.custom);
    mine.setCustom(1, [0.2, 0.2]);
    expect(JSON.stringify(mine.viewBlob().custom)).toBe(JSON.stringify(mine.saved.custom));
  });
});

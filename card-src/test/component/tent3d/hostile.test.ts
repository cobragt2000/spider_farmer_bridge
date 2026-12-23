// Whatever Home Assistant holds — odd names, missing attributes, unknown states, older
// versions without registries — the card draws what it can and never throws.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { HassEntity } from "../../../src/core/hass";
import { SpiderTent3dCard } from "../../../src/cards/tent3d/card";
import { guessLoad } from "../../../src/cards/tent3d/guess";
import { seeded } from "../../../src/cards/tent3d/kit";
import { mount, unmountAll } from "../../harness/driver";
import type { FakeHass } from "../../harness/fake-hass";
import { hassOf, SETUPS, slot } from "../../harness/fixtures-tent3d";
import { installThree, restoreThree, type Gpu } from "../../harness/real-three";

const TAG = "spider-tent-3d-card";
let gpu: Gpu;
let errors: unknown[];
beforeAll(() => { if (!customElements.get(TAG)) customElements.define(TAG, SpiderTent3dCard); });
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] }); localStorage.clear(); gpu = installThree(); errors = [];
  for (const k of ["error", "warn"] as const) vi.spyOn(console, k).mockImplementation((...a) => { errors.push(a); });
});
afterEach(() => { unmountAll(); restoreThree(); vi.useRealTimers(); vi.restoreAllMocks(); });

const ODD = ["", " ", "unknown", "unavailable", "none", "None", "null", "NaN", "Infinity", "-1", "1e9", "on", "off", "ON", "idle", "0", "100", "<img src=x onerror=alert(1)>", "🌱🌿".repeat(40), "a".repeat(400), "__proto__", "constructor"];

describe("odd installations", () => {
  it("random states, attributes and names", async () => {
    const r = seeded(11), pick = <T,>(a: readonly T[]): T => a[Math.floor(r() * a.length)];
    for (let k = 0; k < 40; k++) {
      const s = SETUPS[pick(Object.keys(SETUPS))](), patch: Record<string, HassEntity> = {};
      for (const id of Object.keys(s.hass.states)) {
        const e = s.hass.states[id], a: Record<string, unknown> = { ...e.attributes };
        for (const n of Object.keys(a)) { const q = r(); if (q < 0.15) delete a[n]; else if (q < 0.35) a[n] = pick([null, undefined, [], {}, 5, -5, true, ...ODD]); }
        patch[id] = { ...e, state: r() < 0.35 ? pick(ODD) : e.state, attributes: a };
      }
      const d = await mount(TAG, s.config, s.hass.with(patch)); gpu.run(4, 60);
      const c = d.el as unknown as SpiderTent3dCard;
      expect(c.engine.attached).toBe(true);
      for (const id of c.devices.slice(0, 30)) { (c as unknown as { sel: string }).sel = id.id; c.requestUpdate(); await d.settle(); }
      expect(d.all(".ov img, .info img")).toHaveLength(0);
      expect(errors, JSON.stringify(errors[0])).toEqual([]);
      unmountAll();
    }
  }, 60000);

  it("older or partial Home Assistant objects", async () => {
    for (const cut of [["entities"], ["devices"], ["entities", "devices"], ["themes"], ["config"], ["locale"], ["entities", "devices", "themes", "config", "locale", "language", "user"]]) {
      const h = SETUPS.full().hass as FakeHass & Record<string, unknown>, bare = Object.create(Object.getPrototypeOf(h), Object.getOwnPropertyDescriptors(h));
      for (const k of cut) Object.defineProperty(bare, k, { value: undefined, configurable: true, writable: true });
      const d = await mount(TAG, { type: TAG, card_id: "t" }, bare); gpu.run(3);
      expect((d.el as unknown as SpiderTent3dCard).devices.length, cut.join()).toBeGreaterThan(20);
      expect(errors, cut.join()).toEqual([]);
      unmountAll();
    }
  });

  it("an outlet of every kind, by name in every language", async () => {
    const names = ["Camera", "Cámara", "Caméra", "Kamera", "Telecamera", "Pump", "Bomba", "Pompe", "Pumpe", "Pompa", "Heater", "Calefactor", "Heizung", "Chauffage", "Riscaldamento", "Grzejnik", "Humidifier", "Humidificador", "Dehumidifier", "Deshumidificador", "Entfeuchter",
      "Fan", "Ventilador", "Lüfter", "Extractor", "Abluft", "Light", "Luz", "Licht", "Lampe", "CO2", "Air purifier", "Air pump", "AC", "Klimaanlage", "Kettle", "?", "123"];
    const kinds = new Set(names.map((n) => guessLoad(n)));
    expect(kinds.size).toBeGreaterThanOrEqual(12);
    for (let i = 0; i < names.length; i += 10) {
      const d = await mount(TAG, { type: TAG, card_id: "t" }, hassOf([...slot("dp1"), ...slot("ac10", { outlets: names.slice(i, i + 10).map((n) => [n, true] as [string, boolean]) })])); gpu.run(3);
      expect(errors, names.slice(i, i + 10).join()).toEqual([]);
      expect((d.el as unknown as SpiderTent3dCard).devices.filter((x) => x.kind === "load").length).toBeGreaterThan(0);
      unmountAll();
    }
  });

  it("wrong YAML", async () => {
    const h = SETUPS.full().hass;
    for (const bad of [{ height: "abc" }, { height: -5 }, { height: 1e9 }, { title: 5 }, { title: null }, { panel: 7 }, { panel: "" }, { panel: "nope" }, { slots: "dp1" }, { slots: [1, null, "ac10"] }, { slots: {} }, { outlets: "ac5" }, { outlets: [null] }, { defaults: "x" }, { defaults: [] }, { defaults: { tent: null, pos: 5 } }, { card_id: 5 }, { card_id: null }, { unit_system: "furlong" }]) {
      const d = await mount(TAG, { type: TAG, ...bad }, h); gpu.run(2);
      expect(errors, JSON.stringify(bad)).toEqual([]);
      expect((d.el as unknown as SpiderTent3dCard).engine.attached).toBe(true);
      unmountAll();
    }
    for (const bad of [null, undefined, 5, "x"]) expect(() => (document.createElement(TAG) as unknown as SpiderTent3dCard).setConfig(bad as never)).toThrow();
  });

  it("no hass, late hass, hass taken away", async () => {
    const el = document.createElement(TAG) as unknown as SpiderTent3dCard & HTMLElement;
    el.setConfig({ type: TAG, card_id: "t" } as never);
    document.body.appendChild(el); await el.updateComplete; gpu.run(2);
    el.hass = SETUPS.full().hass; await el.updateComplete; await Promise.resolve(); await el.updateComplete; gpu.run(2);
    expect(el.devices.length).toBeGreaterThan(20);
    el.hass = undefined; await el.updateComplete; gpu.run(2);
    el.hass = SETUPS.watering().hass; await el.updateComplete; gpu.run(2);
    expect(errors).toEqual([]);
    el.remove();
  });
});

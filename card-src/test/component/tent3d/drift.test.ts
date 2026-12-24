// A card that has lived through hundreds of changes must show exactly what a freshly
// opened one shows: same models, colours, glow, places and labels. Finds anything that
// is set when built but forgotten when updated.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type * as THREE from "three";
import type { HassEntity } from "../../../src/core/hass";
import { SCENE_MS, SpiderTent3dCard } from "../../../src/cards/tent3d/card";
import { looksOf } from "../../../src/cards/tent3d/catalog";
import { HOLIDAYS } from "../../../src/cards/tent3d/decor";
import { seeded } from "../../../src/cards/tent3d/kit";
import { CYLINDER_KG, FAN_KINDS, LOAD_KINDS, PLANT_KINDS, POT_KINDS, BASES, STRAIN_KINDS, SYSTEMS, TANK_KINDS, type Settings } from "../../../src/cards/tent3d/settings";
import { mount, unmountAll, type Driver } from "../../harness/driver";
import { st } from "../../harness/fake-hass";
import { SETUPS } from "../../harness/fixtures-tent3d";
import { installThree, restoreThree, type Gpu } from "../../harness/real-three";

const TAG = "spider-tent-3d-card";
let gpu: Gpu;
beforeAll(() => { if (!customElements.get(TAG)) customElements.define(TAG, SpiderTent3dCard); });
beforeEach(() => { vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] }); localStorage.clear(); gpu = installThree(); });
afterEach(() => { unmountAll(); restoreThree(); vi.useRealTimers(); });

const n2 = (v: number): number => Math.round(v * 50) / 50;
/** What is drawn, one line per item (without the phase of moving parts and blinking lamps). */
function picture(c: SpiderTent3dCard): string[] {
  const e = c.engine as unknown as { built: Map<string, { item: { place: Record<string, number> }; part: { group: THREE.Group } }>; links: { l: { group: THREE.Group } }; tent: { part: { group: THREE.Group } }; decor: { part: { group: THREE.Group } } | null };
  const where = (m: THREE.Mesh): number => { const a = m.geometry.attributes.position?.array as ArrayLike<number> ?? []; let t = 0; for (let i = 0; i < a.length; i++) t += a[i] * (1 + (i % 7)); return Math.round(t); };
  const looks = (g: THREE.Object3D, shape = false): string => {
    const out: string[] = [];
    g.traverseVisible((o) => {
      const m = o as THREE.Mesh, mat = m.material as THREE.MeshStandardMaterial | undefined;
      if (!m.geometry || !mat) return;
      // Air strokes and drops come and go on their own.
      if (o.userData.air || (mat.transparent && (mat as { vertexColors?: boolean }).vertexColors)) return;
      out.push([o.type, m.geometry.attributes.position?.count ?? 0, mat.color?.getHexString?.() ?? "", mat.emissive ? `${mat.emissive.getHexString()}${mat.emissiveIntensity > 0.5 ? " lit" : mat.emissiveIntensity > 0.05 ? " dim" : ""}` : "", n2(mat.opacity), shape ? where(m) : ""].join("/"));
    });
    return out.sort().join(" ");
  };
  return [
    ...[...e.built].map(([id, b]) => `${id} @${["x", "y", "z", "ry"].map((k) => n2(b.item.place[k])).join(",")} ${looks(b.part.group)}`),
    `links ${looks(e.links.l.group, true)}`, `tent ${looks(e.tent.part.group, true)}`, `decor ${e.decor ? looks(e.decor.part.group, true) : ""}`,
  ].sort();
}
const labels = (d: Driver): string[] => d.all(".lb").map((l) => `${l.className.replace(/ in$/, "")}|${l.textContent}`).sort();
const settle = async (d: Driver): Promise<void> => { await d.settle(SCENE_MS + 5); gpu.run(90, 100); };

describe("a long-lived picture equals a fresh one", () => {
  for (let seed = 1; seed <= (Number(process.env.LIVES) || 8); seed++) it(`random life ${seed}`, async () => {
    const r = seeded(seed * 97), pick = <T,>(a: readonly T[]): T => a[Math.floor(r() * a.length)], names = Object.keys(SETUPS);
    let s = SETUPS[pick(["watering", "full", "big", "tomato", "rdwc", "nft", "dwc"])]();
    const d = await mount(TAG, { type: TAG, card_id: "t", defaults: { quality: "high" } }, s.hass), c = d.el as unknown as SpiderTent3dCard; // no stepping down
    await settle(d);
    for (let k = 0; k < 9; k++) {
      if (r() < 0.25) { s = SETUPS[pick(names)](); await d.setHass(s.hass); }
      const patch: Record<string, HassEntity> = {};
      for (const id of Object.keys(d.hass.states)) {
        const q = r(), e = d.hass.states[id];
        if (q < 0.12) patch[id] = { ...e, state: "unavailable", attributes: { friendly_name: e.attributes.friendly_name } };
        else if (q < 0.4 && /^(switch|fan|light|binary_sensor)\./.test(id)) patch[id] = { ...e, state: e.state === "on" ? "off" : "on", attributes: { ...e.attributes, percentage: Math.round(r() * 100), brightness: Math.round(r() * 255) } };
        else if (q < 0.4 && !Number.isNaN(Number(e.state))) patch[id] = { ...e, state: String(n2(r() * 100)) };
        else if (q > 0.97) patch[id] = st(id, "unknown");
      }
      await d.setHass(d.hass.with(patch));
      if (r() < 0.8) c.change((x: Settings) => {
        x.tent.w = 40 + Math.round(r() * 260); x.tent.d = 40 + Math.round(r() * 200); x.tent.h = 80 + Math.round(r() * 160);
        x.plants.system = r() < 0.3 ? "pots" : pick(SYSTEMS); x.plants.channels = Math.floor(r() * 6); x.plants.kind = pick(PLANT_KINDS); x.plants.pot = pick(POT_KINDS); x.plants.base = pick(BASES); x.plants.count = Math.floor(r() * 14); x.plants.net = r() < 0.4; x.plants.flat = r() < 0.4; x.plants.height = 10 + Math.round(r() * 120);
        x.tank.kind = pick(TANK_KINDS); x.tank.show = pick(["auto", "yes", "no"] as const); x.tank.back = r() < 0.5; x.tank.level = r() < 0.5 ? "sensor.tank_level" : ""; x.tank.ph = r() < 0.5 ? "sensor.tank_ph" : "";
        x.decor = r() < 0.4 ? "none" : pick(HOLIDAYS);
        for (const o of ["ac5:1", "ac5:2", "ac10:1", "ac10:4", "st1:1"]) x.outlets[o] = { kind: pick(LOAD_KINDS), pots: r() < 0.5 ? [1 + Math.floor(r() * 6)] : [] };
        for (const f of ["dp1", "ac5"]) x.fans[f] = pick(FAN_KINDS);
        x.plants.strain = pick(STRAIN_KINDS); x.plants.mix = r() < 0.5 ? {} : { [1 + Math.floor(r() * 6)]: pick([...PLANT_KINDS, ...STRAIN_KINDS]), 2: pick(STRAIN_KINDS) };
        x.looks = r() < 0.3 ? {} : Object.fromEntries(["load:ac5:1", "load:ac5:2", "load:ac10:1", "load:ac10:4", "extra:e1", "heater:dp1", "humidifier:dp1", "dehumidifier:dp1", "blower:dp1"].map((id) => [id, pick(looksOf(pick(LOAD_KINDS)).concat("none"))]));
        x.co2 = { bottles: 1 + Math.floor(r() * 4), kg: pick(CYLINDER_KG), flow: r() < 0.5 ? 0 : 5, limit: pick([800, 2000]), ring: r() < 0.6 };
        x.extras = r() < 0.5 ? [] : [{ id: "e1", kind: pick(LOAD_KINDS), entity: "", name: "Mine" }];
        x.pos = r() < 0.5 ? {} : { "pot:2": { x: 10, y: 0, z: -12, ry: 1 }, tank: { x: -200, y: 0, z: 40, ry: 0.5 } };
      });
      await settle(d);
    }
    const old = { pic: picture(c), lab: labels(d) };
    const f = await mount(TAG, { type: TAG, card_id: "fresh", defaults: JSON.parse(JSON.stringify(c.settings)) }, d.hass);
    await settle(f);
    const now = { pic: picture(f.el as unknown as SpiderTent3dCard), lab: labels(f) };
    expect((f.el as unknown as SpiderTent3dCard).settings).toEqual(c.settings);
    for (let i = 0; i < Math.max(old.pic.length, now.pic.length); i++) expect(old.pic[i]).toBe(now.pic[i]);
    expect(old.lab).toEqual(now.lab);
  }, 60000);
});

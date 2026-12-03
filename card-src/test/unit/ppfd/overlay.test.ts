// HTML labels: priority culling, element reuse, the probe tooltip; and the
// geometry parts the scene merges (plants, fixture, frame, textures).
import { afterEach, describe, expect, it } from "vitest";
import { cullPins, PinOverlay, pinRect, type Placed } from "../../../src/cards/ppfd/overlay";
import type { Pin } from "../../../src/cards/ppfd/scene-build";
import {
  fadeTexture, fixture, floorGrid, glowTexture, lightCone, paletteOf, plantCrown, plantDims, plants, tentFrame, tentWalls,
} from "../../../src/cards/ppfd/scene-parts";
import { PPFD_LIGHTS } from "../../../src/cards/ppfd/lights";

const pin = (key: string, kind: Pin["kind"], prio: number, text = "123"): Pin => ({ key, at: [0, 0, 0], text, kind, prio });
const at = (p: Pin, x: number, y: number, ok = true): Placed => ({ pin: p, x, y, ok });

describe("cullPins", () => {
  it("keeps the higher priority on overlap, drops what leaves the viewport or is behind the camera", () => {
    const plant = pin("p", "plant", 3), contour = pin("c", "contour", 2), dim = pin("d", "dim", 1);
    const keep = cullPins([at(dim, 100, 80), at(contour, 102, 82), at(plant, 100, 100), at(pin("x", "dim", 1), 5, 5),
      at(pin("y", "contour", 2), 300, 200, false)], 400, 300);
    expect([...keep].sort()).toEqual(["p"]);
    expect(cullPins([at(contour, 200, 150), at(dim, 300, 150)], 400, 300)).toEqual(new Set(["c", "d"]));
  });

  it("gives way to blocked areas (the scene's own sprite labels)", () => {
    const c = pin("c", "contour", 2);
    expect(cullPins([at(c, 200, 150)], 400, 300, [{ x: 190, y: 140, w: 30, h: 20 }]).size).toBe(0);
    expect(cullPins([at(c, 200, 150)], 400, 300, [{ x: 10, y: 10, w: 30, h: 20 }]).size).toBe(1);
  });

  it("plant pins stand above their point, the others are centred on it", () => {
    const r = pinRect(pin("p", "plant", 3, "268"), 100, 100);
    expect(r.y + r.h).toBeLessThanOrEqual(100);
    const c = pinRect(pin("c", "contour", 2, "200"), 100, 100);
    expect(c.y + c.h / 2).toBe(100);
    expect(c.x + c.w / 2).toBe(100);
  });
});

describe("PinOverlay", () => {
  let root: HTMLElement;
  afterEach(() => root?.remove());

  it("creates, reuses and removes label elements; culled ones are hidden", () => {
    root = document.createElement("div");
    document.body.appendChild(root);
    const ov = new PinOverlay(root);
    const a = { ...pin("a", "plant", 3, "268"), color: "rgb(1,2,3)" }, b = pin("b", "contour", 2, "200");
    ov.place([at(a, 100, 100), at(b, 300, 200)], 400, 300);
    expect(root.querySelectorAll(".pin").length).toBe(2);
    const elA = root.querySelector(".pin-plant") as HTMLElement;
    expect(elA.textContent).toBe("268");
    expect((elA.querySelector("i") as HTMLElement).style.background).toContain("rgb(1, 2, 3)");
    expect(elA.style.transform).toContain("translate(100.0px, 100.0px)");
    ov.place([at(a, 120, 100), at(b, 121, 101)], 400, 300); // b now overlaps a
    expect(root.querySelector(".pin-plant")).toBe(elA);
    expect(ov.visibleTexts()).toEqual(["268"]);
    ov.place([at(b, 50, 50)], 400, 300);
    expect(root.querySelectorAll(".pin").length).toBe(1);
    expect(ov.visibleTexts("contour")).toEqual(["200"]);
    ov.clear();
    expect(root.children.length).toBe(0);
  });

  it("shows the probe next to the point, flipped near the right and top edges", () => {
    root = document.createElement("div");
    document.body.appendChild(root);
    const ov = new PinOverlay(root);
    ov.showProbe(100, 200, "212", "μmol/m²/s", ["28 cm from centre", "23 cm left · 15 cm front"], 400, 300);
    const tip = root.querySelector(".probe") as HTMLElement;
    expect(tip.textContent).toBe("212 μmol/m²/s28 cm from centre23 cm left · 15 cm front");
    expect(tip.getAttribute("role")).toBe("status");
    expect(tip.style.transform).toContain("translate(14px, calc(-100% - 10px))");
    ov.showProbe(390, 20, "212", "μmol/m²/s", [], 400, 300);
    expect(tip.style.transform).toContain("translate(calc(-100% - 14px), 14px)");
    expect(ov.probeShown).toBe(true);
    ov.hideProbe();
    expect(ov.probeShown).toBe(false);
    expect((root.querySelector(".probe-mark") as HTMLElement).style.display).toBe("none");
  });
});

describe("scene parts", () => {
  it("plants: the pot belongs to the plant height, the crown rises just above it", () => {
    for (const h of [0.05, 0.3, 0.9]) {
      const { potH } = plantDims(h);
      expect(potH).toBeLessThan(h);
      const md = plants([[0, 0], [0.2, -0.1]], h);
      let top = 0;
      for (let i = 1; i < md.pos.length; i += 3) top = Math.max(top, md.pos[i]);
      expect(top).toBeGreaterThan(h);
      expect(top).toBeLessThan(h + plantCrown(h) * 1.6);
      expect(md.idx.length % 3).toBe(0);
      expect(Math.max(...md.idx)).toBeLessThan(md.vertexCount);
    }
  });

  it("fixture: one bar per bar of the model, ropes only below the roof", () => {
    const bar = fixture(PPFD_LIGHTS.SE3000, 0.42, 1.8);
    expect(bar.led.vertexCount).toBe(4 * 24); // 4 LED strips, 24 vertices per box
    expect(bar.ropes.length).toBe(4 * 6);
    expect(fixture(PPFD_LIGHTS.SE3000, 1.79, 1.8).ropes).toEqual([]);
    const panel = fixture(PPFD_LIGHTS.SF2000, 0.5, 2);
    expect(panel.led.vertexCount).toBe(24);
    const cone = lightCone(PPFD_LIGHTS.SE3000, 0.42, 0.05, 1, 1);
    for (let i = 0; i < cone.pos.length; i += 3) expect(Math.abs(cone.pos[i])).toBeLessThanOrEqual(0.5);
  });

  it("tent: walls, frame, floor grid; textures have the right size", () => {
    const pal = paletteOf(true);
    expect(tentWalls(1, 1, 1.8, 0.42, pal).empty).toBe(false);
    expect(tentFrame(1, 1, 1.8, pal).vertexCount).toBe(8 * 24);
    const g = floorGrid(1, 1, 0.1);
    expect(g.major.length / 6).toBe(2);   // the centre lines (the walls are the frame)
    expect(g.minor.length / 6).toBe(16);
    expect(glowTexture(16).length).toBe(16 * 16 * 4);
    const fade = fadeTexture(8);
    expect(fade[3]).toBeLessThan(fade[7 * 4 + 3]);
    expect(paletteOf(false).dark).toBe(false);
  });
});

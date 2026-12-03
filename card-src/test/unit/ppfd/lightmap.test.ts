// The canopy light map samples exactly the model's field: every probe and texel
// value equals the per-plant formula (plantPpfds), the contour levels are round
// and inside the range, labels land on their levels.
// The legend's area average (ppfdAt's footprint average) is within 1 % of the drawn field's mean.
import { describe, expect, it } from "vitest";
import {
  bakeLightMap, contourLabelPoints, contourLevels, fieldOf, fieldRange, gridPoints, gridStep, luminance, mapSize,
  ppfdAtXZ, probePpfd, radiusOf, scaleColor, scaleGradientCss, scaleZones, SCALE_MAX, SCALE_STOPS, texelToWorld,
  type Field,
} from "../../../src/cards/ppfd/lightmap";
import { PPFD_LIGHTS } from "../../../src/cards/ppfd/lights";
import { plantPositions, plantPpfds, ppfdAt, ppfdZone, type LayoutInput, type Placement } from "../../../src/cards/ppfd/model";

const OWNER = { model: "SE3000", hin: 42 / 2.54, plantIn: 5 / 2.54, dim: 25, cal: 1, tW: 1, tL: 1 };
const owner = (): Field => fieldOf(OWNER.model, Math.max(1, OWNER.hin - OWNER.plantIn), OWNER.dim, OWNER.cal, OWNER.tW, OWNER.tL);

describe("field sampling equals the model", () => {
  it("the owner's tent: centre 268, average ring 197, corners 124 (the stat tiles' numbers)", () => {
    const f = owner();
    const raw = ppfdAt(PPFD_LIGHTS.SE3000, OWNER.hin - OWNER.plantIn, 25);
    expect(probePpfd(f, 0, 0)).toBe(Math.round(raw.center));
    expect(probePpfd(f, 0, 0)).toBe(268);
    expect(probePpfd(f, 0.5, 0.5)).toBe(124);
    const r = 0.577 * Math.hypot(0.5, 0.5);
    expect(probePpfd(f, r, 0)).toBe(Math.round(raw.avg));
    expect(fieldRange(f)).toEqual({ min: 124, max: 268 });
    // The legend's "area avg" is the fixture's footprint average; the drawn field averages the same over the tent.
    let sum = 0;
    for (let i = 0; i < 200; i++) for (let j = 0; j < 200; j++) sum += ppfdAtXZ(f, -0.5 + (i + 0.5) / 200, -0.5 + (j + 0.5) / 200);
    expect(Math.abs(sum / 40000 - raw.avg) / raw.avg).toBeLessThan(0.01);
  });

  it("a probe at every plant equals plantPpfds", () => {
    const placements: Placement[] = ["row", "grid", "perimeter", "custom"];
    let n = 0;
    for (const model of ["SE3000", "SE4500", "SF2000", "G1000W", "SF300"]) for (const [tW, tL] of [[1, 1], [0.6096, 1.2192], [1.5, 0.9]])
      for (const placement of placements) for (const cal of [1, 1.17]) {
        const s: LayoutInput & { cal: number } = {
          tW, tL, numPlants: 5, margin: 0.12, placement, rows: 3, cols: 2, cal,
          custom: [[0.1, -0.2], [-0.4, 0.4], [0, 0], [0.33, 0.1], [-0.05, -0.45]],
        };
        const raw = ppfdAt(PPFD_LIGHTS[model], 16, 60);
        const f: Field = { tW, tL, center: raw.center, avg: raw.avg, edge: raw.edge, cal };
        const mine = plantPositions(s).map(([x, z]) => probePpfd(f, x, z));
        expect(mine).toEqual(plantPpfds(s, raw.center, raw.avg, raw.edge));
        expect(mine).toMatchSnapshot();
        n += mine.length;
      }
    expect(n).toBeGreaterThan(500);
  });

  it("every texel holds the field at its centre; row 0 is the front edge, column 0 the left", () => {
    for (const f of [owner(), fieldOf("SE4500", 6, 100, 1.1, 0.6096, 1.2192)]) {
      const img = bakeLightMap(f, { maxPx: 64, levels: [], grid: 0 });
      expect([img.w, img.h]).toEqual(mapSize(f.tW, f.tL, 64));
      for (let j = 0; j < img.h; j += 7) for (let i = 0; i < img.w; i += 5) {
        const [x, z] = texelToWorld(f, img.w, img.h, i, j);
        expect(img.values[j * img.w + i]).toBe(Math.fround(ppfdAtXZ(f, x, z)));
      }
      const [x0, z0] = texelToWorld(f, img.w, img.h, 0, 0);
      expect(x0).toBeCloseTo(-f.tW / 2 + f.tW / img.w / 2);
      expect(z0).toBeCloseTo(f.tL / 2 - f.tL / img.h / 2);
    }
  });

  it("paints the scale colour where no line passes, and marks contour lines", () => {
    const f = owner();
    const img = bakeLightMap(f, { maxPx: 128, levels: [200], grid: 0 });
    const px = (i: number, j: number) => [...img.data.slice((j * img.w + i) * 4, (j * img.w + i) * 4 + 3)];
    // Near the centre, far from the 200 ring: exactly the scale colour.
    const c = Math.floor(img.w / 2);
    expect(px(c, c)).toEqual(scaleColor(img.values[c * img.w + c]));
    // The texel closest to the 200 level along the centre row is drawn as a line (lighter on this dark blue).
    let best = 0, bestD = Infinity;
    for (let i = 0; i < img.w; i++) { const d = Math.abs(img.values[c * img.w + i] - 200); if (d < bestD) { bestD = d; best = i; } }
    const base = scaleColor(img.values[c * img.w + best]);
    expect(px(best, c).reduce((a, b) => a + b, 0)).toBeGreaterThan(base.reduce((a, b) => a + b, 0) + 60);
    expect(img.data[3]).toBe(255);
  });
});

describe("colour scale and zones", () => {
  it("runs through the stops; the zone bands use the zone order", () => {
    for (const [v, h] of SCALE_STOPS) expect(scaleColor(v)).toEqual([1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16)));
    expect(scaleColor(-5)).toEqual(scaleColor(0));
    expect(scaleColor(SCALE_MAX * 3)).toEqual(scaleColor(SCALE_MAX));
    expect(scaleColor(Number.NaN)).toEqual(scaleColor(0));
    expect(luminance(scaleColor(0))).toBeLessThan(luminance(scaleColor(700)));
    expect(scaleGradientCss()).toContain("#121c4a 0.00%");
    expect(scaleGradientCss()).toContain("#9e1238 100.00%");
    expect(scaleZones().map((z) => z.label)).toEqual([100, 300, 500, 700, 900, 1100].map((v) => ppfdZone(v).label));
    expect(scaleZones()[5].hi).toBe(Infinity);
  });
});

describe("contours and labels", () => {
  it("round levels strictly inside the range, never more than asked", () => {
    expect(contourLevels(124, 268)).toEqual([150, 200, 250]);
    expect(contourLevels(900, 1800)).toEqual([1000, 1200, 1400, 1600]);
    expect(contourLevels(500, 500)).toEqual([]);
    expect(contourLevels(0, 0)).toEqual([]);
    for (const [lo, hi] of [[3, 9], [10, 2000], [1000, 1010], [55, 70], [0, 3000]]) {
      const l = contourLevels(lo, hi, 5);
      expect(l.length).toBeLessThanOrEqual(5);
      for (const v of l) { expect(v).toBeGreaterThan(lo); expect(v).toBeLessThan(hi); }
    }
  });

  it("radiusOf finds the ring of a level; contour labels sit on their level inside the tent", () => {
    const f = owner();
    for (const L of [150, 200, 250]) {
      const r = radiusOf(f, L)!;
      expect(ppfdAtXZ(f, r, 0)).toBeCloseTo(L, 6);
    }
    expect(radiusOf(f, 500)).toBeNull();
    const pts = contourLabelPoints(f, [150, 200, 250], [[0, 0]]);
    expect(pts.map((p) => p.level)).toEqual([150, 200, 250]);
    for (const p of pts) {
      expect(ppfdAtXZ(f, p.x, p.z)).toBeCloseTo(p.level, 4);
      expect(Math.abs(p.x)).toBeLessThan(0.5);
      expect(Math.abs(p.z)).toBeLessThan(0.5);
    }
  });

  it("value grid: spacing keeps labels apart, points inside the tent and symmetric", () => {
    expect(gridStep(300)).toBe(0.2);
    expect(gridStep(400)).toBe(0.1);
    expect(gridStep(5000)).toBe(0.05);
    const pts = gridPoints(owner(), 0.2);
    expect(pts.length).toBe(25);
    for (const [x, z] of pts) { expect(Math.abs(x)).toBeLessThan(0.5); expect(Math.abs(z)).toBeLessThan(0.5); }
    expect(pts).toContainEqual([0, 0]);
  });
});

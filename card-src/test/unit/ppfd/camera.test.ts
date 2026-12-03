// Camera maths of the PPFD view: projection / picking match each other, the
// presets frame the tent, gestures stay in bounds, transitions take the short way.
import { describe, expect, it } from "vitest";
import {
  basisOf, canopyHit, distLimits, dragOrbit, ease, eyeOf, fitOrbit, framePoints, hitPlaneY, indicatorXZ, lerpOrbit,
  ndcBounds, ndcExtent, orbitBy, panBy, pinchFactor, PITCH_MAX, presetOrbit, presetYaw, project, screenRay, sub, length,
  wheelFactor, wrapAngle, zoomBy, KEY_ZOOM, TOOLBAR_PX, type Orbit, type SceneBox, type Screen, type Vec3, type ViewMode,
} from "../../../src/cards/ppfd/camera";

const OWNER: SceneBox = { tW: 1, tL: 1, tH: 1.8, lampY: 0.42, canopyY: 0.05, lampW: 0.61, lampL: 0.61 };
const STOCK: SceneBox = { tW: 0.6096, tL: 1.2192, tH: 1.9812, lampY: 0.4572, canopyY: 0.3048, lampW: 0.369, lampL: 1.163 };
const WIDE: SceneBox = { tW: 1.5, tL: 0.9, tH: 2, lampY: 1.2, canopyY: 0.6 };
const BOXES = [OWNER, STOCK, WIDE];
const SCREENS: Screen[] = [{ w: 500, h: 375 }, { w: 374, h: 355 }, { w: 1200, h: 640 }, { w: 400, h: 300 }];
const MODES: ViewMode[] = ["3d", "top", "side"];
const close = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) <= eps;

describe("projection and picking", () => {
  const o: Orbit = { yaw: 0.62, pitch: 0.6, dist: 2.4, target: [0, 0.25, 0], fov: 34 };
  const s: Screen = { w: 500, h: 375 };

  it("projects the target to the centre and is the inverse of screenRay", () => {
    const b = basisOf(o);
    const c = project(b, s, o.target);
    expect(close(c.x, 250, 1e-9) && close(c.y, 187.5, 1e-9)).toBe(true);
    for (const p of [[0.3, 0.1, -0.2], [-0.5, 0, 0.5], [0.1, 0.9, 0.4]] as Vec3[]) {
      const q = project(b, s, p);
      const ray = screenRay(b, s, q.x, q.y);
      // The point lies on the ray: distance from the line ~ 0.
      const v = sub(p, ray.o);
      const t = v[0] * ray.d[0] + v[1] * ray.d[1] + v[2] * ray.d[2];
      expect(length(sub(v, [ray.d[0] * t, ray.d[1] * t, ray.d[2] * t]))).toBeLessThan(1e-9);
    }
  });

  it("uses three.js' camera frame: right = forward x up, screen y downwards", () => {
    const b = basisOf({ ...o, yaw: 0, pitch: 0 });
    expect(b.r.map((x) => +x.toFixed(9))).toEqual([1, 0, 0]);
    expect(b.u.map((x) => +x.toFixed(9))).toEqual([0, 1, 0]);
    expect(b.f.map((x) => +x.toFixed(9))).toEqual([0, 0, -1]);
    const up = project(b, s, [0, 1, 0]);
    expect(up.y).toBeLessThan(s.h / 2);
  });

  it("canopyHit returns the canopy point under a pixel and null outside the tent", () => {
    for (const box of BOXES) for (const mode of MODES) {
      const ob = presetOrbit(mode, box, s);
      const b = basisOf(ob);
      for (const [x, z] of [[0, 0], [box.tW * 0.3, -box.tL * 0.2], [-box.tW * 0.45, box.tL * 0.45]]) {
        const q = project(b, s, [x, box.canopyY, z]);
        const hit = canopyHit(ob, s, q.x, q.y, box);
        if (mode === "side") continue; // grazing angle: not used for picking precision
        expect(hit).not.toBeNull();
        expect(Math.abs(hit![0] - x)).toBeLessThan(1e-6);
        expect(Math.abs(hit![1] - z)).toBeLessThan(1e-6);
      }
      const out = project(b, s, [box.tW, box.canopyY, 0]);
      expect(canopyHit(ob, s, out.x, out.y, box)).toBeNull();
    }
  });

  it("hitPlaneY: null for rays parallel to or pointing away from the plane", () => {
    expect(hitPlaneY({ o: [0, 1, 0], d: [1, 0, 0] }, 0)).toBeNull();
    expect(hitPlaneY({ o: [0, 1, 0], d: [0, 1, 0] }, 0)).toBeNull();
    expect(hitPlaneY({ o: [0, 1, 0], d: [0, -1, 0] }, 0.25)).toEqual([0, 0.25, 0]);
  });
});

describe("preset views", () => {
  it("frame what they promise, centred and tight, for every tent and viewport", () => {
    for (const box of BOXES) for (const s of SCREENS) for (const mode of MODES) {
      const o = presetOrbit(mode, box, s);
      const pts = framePoints(mode, box);
      const ext = ndcExtent(o, s, pts);
      expect(ext, `${mode} ${s.w}x${s.h}`).toBeLessThanOrEqual(0.8 + 1e-6);
      expect(ext).toBeGreaterThan(0.79);
      const [x0, x1, y0, y1] = ndcBounds(o, s, pts);
      expect(Math.abs(x0 + x1)).toBeLessThan(0.02);
      // The side view puts spare height above the picture; the others centre it.
      if (mode === "side") expect(Math.abs(y0 + 0.8)).toBeLessThan(0.02);
      else expect(Math.abs(y0 + y1)).toBeLessThan(0.02);
    }
  });

  it("keep the toolbar band clear: every framed point lies below it, the picture centred in the rest", () => {
    // 21.11.2026: in a sections cell the view is only ~250-290 px high; the height label went under the toolbar.
    for (const box of BOXES) for (const base of [...SCREENS, { w: 339, h: 250 }, { w: 498, h: 285 }, { w: 372, h: 170 }])
      for (const mode of MODES) {
        const s: Screen = { ...base, top: TOOLBAR_PX };
        const o = presetOrbit(mode, box, s);
        const pts = framePoints(mode, box);
        const bb = basisOf(o);
        const ys = pts.map((p) => project(bb, s, p).y);
        expect(Math.min(...ys), `${mode} ${s.w}x${s.h}`).toBeGreaterThanOrEqual(TOOLBAR_PX - 0.5);
        expect(Math.max(...ys)).toBeLessThanOrEqual(s.h + 0.5);
        expect(ndcExtent(o, s, pts)).toBeLessThanOrEqual(0.8 + 1e-6);
        const [x0, x1, y0, y1] = ndcBounds(o, s, pts);
        expect(Math.abs(x0 + x1)).toBeLessThan(0.02);
        const t = Math.min((2 * TOOLBAR_PX) / s.h, 0.8);
        if (mode !== "side") expect(Math.abs((y0 + y1) / 2 + t / 2)).toBeLessThan(0.02);
      }
    // without a band the framing is unchanged
    const plain = presetOrbit("3d", OWNER, SCREENS[0]);
    expect(presetOrbit("3d", OWNER, { ...SCREENS[0], top: 0 })).toEqual(plain);
  });

  it("top view: straight down, near-orthographic, back of the tent at the top", () => {
    const s = SCREENS[0];
    const o = presetOrbit("top", OWNER, s);
    expect(o.pitch).toBe(PITCH_MAX);
    expect(o.fov).toBe(12);
    const b = basisOf(o);
    expect(b.f[1]).toBeLessThan(-0.9999);
    const back = project(b, s, [0, OWNER.canopyY, -0.5]), front = project(b, s, [0, OWNER.canopyY, 0.5]);
    expect(back.y).toBeLessThan(front.y);
    // Near-orthographic: the lamp's corners land within 7 % of the canopy's.
    const lamp = project(b, s, [0.3, OWNER.lampY, 0.3]), can = project(b, s, [0.3, OWNER.canopyY, 0.3]);
    expect(Math.hypot(lamp.x - can.x, lamp.y - can.y) / s.w).toBeLessThan(0.07);
  });

  it("deep tents: the top and side views look at the long side", () => {
    expect(presetYaw("side", STOCK)).toBeCloseTo(Math.PI / 2);
    expect(presetYaw("top", STOCK)).toBeCloseTo(Math.PI / 2);
    expect(presetYaw("3d", STOCK)).toBeCloseTo(0.62);
    for (const b of [OWNER, WIDE]) expect(presetYaw("side", b)).toBe(0);
    const s = SCREENS[0];
    const b = basisOf(presetOrbit("top", STOCK, s));
    const a = project(b, s, [0, STOCK.canopyY, -STOCK.tL / 2]), c = project(b, s, [0, STOCK.canopyY, STOCK.tL / 2]);
    expect(Math.abs(a.x - c.x)).toBeGreaterThan(Math.abs(a.y - c.y)); // long axis across the picture
  });

  it("3D view looks from the front-right and from above; the height indicator stands outside the back-left corner", () => {
    const o = presetOrbit("3d", OWNER, SCREENS[0]);
    const e = eyeOf(o);
    expect(e[0]).toBeGreaterThan(0);
    expect(e[2]).toBeGreaterThan(0);
    expect(e[1]).toBeGreaterThan(OWNER.lampY);
    const [ix, iz] = indicatorXZ(OWNER);
    expect(ix).toBeLessThan(-OWNER.tW / 2);
    expect(iz).toBeLessThan(-OWNER.tL / 2);
  });

  it("fitOrbit converges for an off-centre box", () => {
    const pts: Vec3[] = [[2, 0, 2], [3, 0.5, 3], [2.5, 1, 2]];
    const s = SCREENS[0];
    const o = fitOrbit({ yaw: 0.3, pitch: 0.4, dist: 1, target: [0, 0, 0], fov: 34 }, s, pts, 0.7);
    const [x0, x1, y0, y1] = ndcBounds(o, s, pts);
    expect(Math.max(-x0, x1, -y0, y1)).toBeLessThanOrEqual(0.7 + 1e-6);
    expect(Math.abs(x0 + x1)).toBeLessThan(0.02);
  });
});

describe("gestures", () => {
  const o: Orbit = { yaw: 0.62, pitch: 0.6, dist: 2.4, target: [0, 0.25, 0], fov: 34 };

  it("drag: right turns the camera left (yaw down), down looks more from above; pitch clamped", () => {
    const r = dragOrbit(o, "3d", 50, 0);
    expect(r.yaw).toBeLessThan(o.yaw);
    expect(dragOrbit(o, "3d", 0, 40).pitch).toBeGreaterThan(o.pitch);
    expect(dragOrbit(o, "3d", 0, 1e5).pitch).toBe(PITCH_MAX);
    expect(dragOrbit(o, "3d", 0, -1e5).pitch).toBe(0);
  });

  it("top and side views keep their elevation; only the 3D view tilts", () => {
    for (const mode of ["top", "side"] as ViewMode[]) {
      const r = orbitBy(o, mode, 0.2, 0.3);
      expect(r.pitch).toBe(o.pitch);
      expect(r.yaw).toBeCloseTo(o.yaw + 0.2);
    }
  });

  it("wheel: down zooms out, up zooms in, symmetric, lines and pages scaled", () => {
    expect(wheelFactor(100)).toBeLessThan(1);
    expect(wheelFactor(-100)).toBeGreaterThan(1);
    expect(wheelFactor(100) * wheelFactor(-100)).toBeCloseTo(1, 12);
    expect(wheelFactor(3, 1)).toBeCloseTo(wheelFactor(48), 12);
    expect(wheelFactor(1e6)).toBe(wheelFactor(240)); // one notch never jumps further than this
  });

  it("zoom stays within the tent's limits; pinch apart zooms in", () => {
    const [lo, hi] = distLimits(OWNER, o.fov);
    expect(zoomBy(o, 1e6, OWNER).dist).toBeCloseTo(lo);
    expect(zoomBy(o, 1e-6, OWNER).dist).toBeCloseTo(hi);
    expect(zoomBy(o, KEY_ZOOM, OWNER).dist).toBeCloseTo(o.dist / KEY_ZOOM);
    expect(pinchFactor(100, 150)).toBe(1.5);
    expect(zoomBy(o, pinchFactor(100, 150), OWNER).dist).toBeLessThan(o.dist);
    expect(pinchFactor(0, 10)).toBe(1);
  });

  it("pan moves the target with the picture and keeps it inside the tent", () => {
    const s = { w: 500, h: 375 };
    const r = panBy(o, s, -40, 0, OWNER);
    const b = basisOf(o);
    const d = sub(r.target, o.target);
    expect(d[0] * b.r[0] + d[1] * b.r[1] + d[2] * b.r[2]).toBeGreaterThan(0); // drag left → target right
    const far = panBy(o, s, -1e5, 1e5, OWNER);
    expect(Math.abs(far.target[0])).toBeLessThanOrEqual(0.5);
    expect(Math.abs(far.target[2])).toBeLessThanOrEqual(0.5);
    expect(far.target[1]).toBeGreaterThanOrEqual(0);
    expect(far.target[1]).toBeLessThanOrEqual(OWNER.tH);
  });

  it("transitions take the short way round and ease in and out", () => {
    const a = { ...o, yaw: 3.0 }, b = { ...o, yaw: -3.0 };
    const mid = lerpOrbit(a, b, 0.5);
    expect(Math.abs(wrapAngle(mid.yaw))).toBeGreaterThan(3.1);
    expect(lerpOrbit(a, b, 0).yaw).toBe(3.0);
    expect(wrapAngle(lerpOrbit(a, b, 1).yaw)).toBeCloseTo(-3.0);
    expect(ease(0)).toBe(0);
    expect(ease(1)).toBe(1);
    expect(ease(0.5)).toBeCloseTo(0.5);
    expect(wrapAngle(Math.PI)).toBe(Math.PI);
    expect(wrapAngle(-Math.PI)).toBe(Math.PI);
  });
});

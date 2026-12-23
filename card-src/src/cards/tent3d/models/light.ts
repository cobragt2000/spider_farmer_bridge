// Grow light with the footprint and bar count of the chosen model (the PPFD card's
// catalogue), its ropes to the roof, a light cone and a glow that follow the dimmer.
import type * as THREE from "three";
import { srgb, type Vec } from "../kit";
import { Eased, type BuildCtx, type Part } from "../part";

export interface LightPart extends Part {
  /** Dimmer now shown, 0…1 (the engine's real light follows it). */
  glow(): number;
}

export function buildLight(c: BuildCtx): LightPart {
  const { T, M, tent } = c, L = c.item.light!, k = c.kit();
  const led = M.own({ color: 0x262a30, emissive: 0xfff1d6, emissiveIntensity: 0, roughness: 0.6 });
  // Bars run along the shorter side, spread over the longer one.
  const alongX = L.w >= L.l, span = Math.max(L.w, L.l), len = Math.min(L.w, L.l);
  const at = (u: number, y: number, v: number): Vec => (alongX ? [u, y, v] : [v, y, u]);
  const size = (u: number, y: number, v: number): Vec => (alongX ? [u, y, v] : [v, y, u]);
  if (L.bars > 0) {
    const narrow = span / len > 2.2; // long two-foot-deep models: bars along the long side
    const n = Math.max(1, L.bars), across = narrow ? len : span, run = narrow ? span : len, bw = Math.min(4.2, (across / n) * 0.55);
    const p = (q: number, y: number, r: number): Vec => (narrow ? at(r, y, q) : at(q, y, r));
    const z = (q: number, y: number, r: number): Vec => (narrow ? size(r, y, q) : size(q, y, r));
    for (let i = 0; i < n; i++) {
      const q = n === 1 ? 0 : -across / 2 + bw / 2 + ((across - bw) * i) / (n - 1);
      k.box("alu", z(bw, 1.5, run * 0.98), p(q, 1.3, 0)).box(led, z(bw * 0.72, 0.35, run * 0.94), p(q, 0.4, 0));
    }
    for (const s of [-1, 1]) k.box("steel", z(across, 2, 2.6), p(0, 3, s * run * 0.36));
  } else {
    k.box("black", size(span, 1.8, len), at(0, 1.4, 0)).box(led, size(span * 0.93, 0.35, len * 0.9), at(0, 0.4, 0));
    const fins = Math.min(14, Math.max(4, Math.round(span / 6)));
    for (let i = 0; i < fins; i++) k.box("steel", size(0.5, 1.8, len * 0.8), at(((i + 0.5) / fins - 0.5) * span * 0.9, 3, 0));
  }
  k.box("black", size(Math.min(24, span * 0.42), 4, Math.min(9, len * 0.4)), at(0, 5.4, 0));
  const group = k.build();
  const ropes = new T.LineSegments(new T.BufferGeometry(), M.get("rope"));
  group.add(ropes);
  const haze = new T.MeshBasicMaterial({ color: srgb(T, 0xffe2b0), transparent: true, opacity: 0, depthWrite: false, vertexColors: true, side: T.DoubleSide, blending: T.AdditiveBlending });
  const cone = new T.Mesh(new T.BufferGeometry(), haze);
  cone.userData.nopick = true; cone.renderOrder = 5;
  group.add(cone);
  const dim = new Eased(0, 4);
  const paint = (): void => { led.emissiveIntensity = dim.v * 1.5; haze.opacity = dim.v * 0.13; cone.visible = dim.v > 0.01; };
  paint();
  return {
    group, top: 12,
    set([d]) { dim.to = d && d.on ? Math.max(0.12, d.level) : 0; },
    tick(f) { if (dim.moving) { dim.step(f.dt); paint(); } },
    busy: () => dim.moving,
    glow: () => dim.v,
    moved(p) {
      const up = tent.h - 3 - p.y, u = span * 0.42, v = len * 0.4, pts: number[] = [];
      if (up > 6) for (const s of [-1, 1]) for (const q of [-1, 1]) pts.push(...at(s * u, 4, q * v), ...at(s * u * 0.55, up, 0));
      ropes.geometry.dispose();
      ropes.geometry = new T.BufferGeometry();
      ropes.geometry.setAttribute("position", new T.Float32BufferAttribute(pts, 3));
      // The cone widens towards the floor but stays inside the tent.
      const drop = Math.max(6, p.y - 3), grow = 1 + Math.min(0.9, (drop / Math.max(30, span)) * 0.45);
      const hx = Math.min(tent.w / 2 - Math.abs(p.x) * 0.6, (L.w / 2) * grow), hz = Math.min(tent.d / 2 - Math.abs(p.z) * 0.6, (L.l / 2) * grow);
      const a: Vec[] = [[-1, 0, -1], [1, 0, -1], [1, 0, 1], [-1, 0, 1]], v2: number[] = [];
      for (let i = 0; i < 4; i++) {
        const m = a[i], n = a[(i + 1) % 4];
        const t0 = [m[0] * L.w * 0.47, 0, m[2] * L.l * 0.47], t1 = [n[0] * L.w * 0.47, 0, n[2] * L.l * 0.47];
        const b0 = [m[0] * Math.max(5, hx), -drop, m[2] * Math.max(5, hz)], b1 = [n[0] * Math.max(5, hx), -drop, n[2] * Math.max(5, hz)];
        v2.push(...t0, ...b0, ...b1, ...t0, ...b1, ...t1);
      }
      cone.geometry.dispose();
      cone.geometry = new T.BufferGeometry();
      cone.geometry.setAttribute("position", new T.Float32BufferAttribute(v2, 3));
      // Strong at the fixture, gone near the floor (vertex order: top, low, low, top, low, top).
      cone.geometry.setAttribute("color", new T.Float32BufferAttribute(Array.from({ length: 4 }, () => [1, 0, 0, 1, 0, 1]).flat().flatMap((q) => [1, 1, 1, q]), 4));
    },
    dispose() { (haze as THREE.Material).dispose(); },
  };
}

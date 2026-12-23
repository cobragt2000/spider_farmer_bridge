// The tent: reflective inside (walls facing the viewer are not drawn, like a
// doll's house), poles, and per wall its zips, duct ports and mesh vents, which
// show only while that wall is seen from its inside. Style "room": floor only.
import type * as THREE from "three";
import { Kit, type Materials, type Three, type Vec } from "../kit";
import type { Spec } from "../layout";

export interface TentPart {
  group: THREE.Group;
  /** Show the details of the walls the camera looks into (camera position in cm). */
  view(x: number, y: number, z: number): void;
}

/** Grow-area floor, table or tray, and the net: rebuilt with the tent. */
export function buildTent(T: Three, M: Materials, spec: Spec): TentPart {
  const { w, d, h, style } = spec.tent, group = new T.Group();
  const k = new Kit(T, M);
  const walls: { g: THREE.Group; n: Vec; p: Vec }[] = [];
  if (style === "room") {
    k.box("floorIn", [w, 0.4, d], [0, -0.1, 0]);
    for (const [sx, sz, x, z] of [[w, 1, 0, -d / 2], [w, 1, 0, d / 2], [1, d, -w / 2, 0], [1, d, w / 2, 0]]) k.box("alu", [sx, 1.2, sz], [x, 0.6, z]);
    k.build(group);
  } else {
    const shell = new T.Mesh(new T.BoxGeometry(w, h, d), M.get("mylar"));
    const uv = shell.geometry.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * Math.max(1, Math.round(w / 32)), uv.getY(i) * Math.max(1, Math.round(h / 32)));
    shell.position.y = h / 2; shell.receiveShadow = true; shell.userData.nopick = true;
    group.add(shell);
    k.box("floorIn", [w - 1, 0.3, d - 1], [0, 0.1, 0]);
    // Spill tray lip and frame.
    for (const [sx, sz, x, z] of [[w, 1, 0, -d / 2 + 0.5], [w, 1, 0, d / 2 - 0.5], [1, d, -w / 2 + 0.5, 0], [1, d, w / 2 - 0.5, 0]]) k.box("rubber", [sx, 4, sz], [x, 2, z]);
    const X = w / 2 + 0.9, Z = d / 2 + 0.9, top = h + 0.9;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.rod("steel", [sx * X, 0, sz * Z], [sx * X, top, sz * Z], 0.9, 0.9, 8);
    for (const s of [-1, 1]) { k.rod("steel", [-X, top, s * Z], [X, top, s * Z], 0.9, 0.9, 8); k.rod("steel", [s * X, top, -Z], [s * X, top, Z], 0.9, 0.9, 8); }
    // Hanging bars; one per metre of depth, at least two.
    const bars = Math.max(2, Math.round(d / 60));
    for (let i = 0; i < bars; i++) { const z = ((i + 0.5) / bars - 0.5) * d; k.rod("alu", [-w / 2, h - 3, z], [w / 2, h - 3, z], 0.8, 0.8, 8); }
    k.build(group);
    const edges = new T.LineSegments(new T.EdgesGeometry(new T.BoxGeometry(w, h, d)), M.get("edge"));
    edges.position.y = h / 2; group.add(edges);

    const cloth = style === "light" ? "clothLight" : "clothDark";
    const wall = (n: Vec, p: Vec, rot: Vec, draw: (k: Kit) => void): void => {
      const g = new T.Group(), kk = new Kit(T, M);
      draw(kk); kk.build(g);
      g.position.set(...(p as [number, number, number])); g.rotation.set(rot[0], rot[1], rot[2]);
      g.traverse((o) => { o.castShadow = false; o.userData.nopick = true; });
      group.add(g); walls.push({ g, n, p });
    };
    // Local axes of a wall: x along it, y up, z out of the tent.
    const port = (kk: Kit, x: number, y: number, r: number): void => {
      kk.ring("zip", r + 0.8, 0.7, [x, y, 0.1]).disc("hole", r, [x, y, -0.3], [0, 0, 0], 28).cyl(cloth, r + 1, r + 0.4, 11, [x, y, 5.5], [Math.PI / 2, 0, 0], 22, true);
    };
    const vent = (kk: Kit, x: number, y: number, vw: number, vh: number): void => {
      kk.box("hole", [vw, vh, 0.1], [x, y, -0.2]);
      for (let i = 0; i <= 6; i++) kk.box("zip", [0.3, vh, 0.2], [x - vw / 2 + (vw * i) / 6, y, -0.3]);
      for (let i = 0; i <= 3; i++) kk.box("zip", [vw, 0.3, 0.2], [x, y - vh / 2 + (vh * i) / 3, -0.3]);
      kk.cyl(cloth, 1.2, 1.2, vw, [x, y + vh / 2 + 1.4, 0.8], [0, 0, Math.PI / 2], 10);
    };
    const r = Math.max(w, d) >= 120 ? 10 : 7.5, vw = (s: number) => Math.min(34, s * 0.4);
    const zip = (kk: Kit, x0: number, y0: number, x1: number, y1: number) => kk.box("zip", [Math.abs(x1 - x0) || 0.9, Math.abs(y1 - y0) || 0.9, 0.5], [(x0 + x1) / 2, (y0 + y1) / 2, 0]);
    const side = (span: number, vented: boolean) => (kk: Kit): void => {
      if (h > 70 && span > 50) port(kk, span * 0.22, h - 22, r);
      if (vented && span > 50) vent(kk, -span * 0.12, 24, vw(span), 12);
    };
    wall([0, 0, 1], [0, 0, -d / 2], [0, Math.PI, 0], side(w, true));
    wall([1, 0, 0], [-w / 2, 0, 0], [0, -Math.PI / 2, 0], side(d, true));
    wall([-1, 0, 0], [w / 2, 0, 0], [0, Math.PI / 2, 0], side(d, true));
    wall([0, 0, -1], [0, 0, d / 2], [0, 0, 0], (kk) => {
      const mx = Math.min(8, w * 0.08), top2 = h - 8;
      zip(kk, -w / 2 + mx, 6, -w / 2 + mx, top2); zip(kk, w / 2 - mx, 6, w / 2 - mx, top2); zip(kk, -w / 2 + mx, top2, w / 2 - mx, top2);
      if (w >= 120) zip(kk, 0, 6, 0, top2);
    });
  }

  // Tray or table under the pots.
  const b = new Kit(T, M), tw = w - 6, td = d - 6;
  if (spec.base !== "none") {
    const y = spec.baseY - 2;
    b.box("tray", [tw, 1.4, td], [0, y + 0.7, 0]);
    for (const [sx, sz, x, z] of [[tw, 1.4, 0, -td / 2], [tw, 1.4, 0, td / 2], [1.4, td, -tw / 2, 0], [1.4, td, tw / 2, 0]]) b.box("tray", [sx, 5, sz], [x, y + 2.5, z]);
    if (spec.base === "table") {
      const legs = Math.max(2, Math.ceil(tw / 150) + 1);
      for (let i = 0; i < legs; i++) for (const s of [-1, 1]) b.box("alu", [3, y, 3], [(i / (legs - 1) - 0.5) * (tw - 6), y / 2, s * (td / 2 - 3)]);
      for (const s of [-1, 1]) b.box("alu", [tw - 4, 2.5, 2.5], [0, y - 1.5, s * (td / 2 - 3)]);
    }
  }
  b.build(group);
  if (spec.net > 0) {
    const pts: number[] = [], y = spec.net, x1 = w / 2 - 1, z1 = d / 2 - 1, step = Math.max(8, Math.max(w, d) / 40);
    const nx = Math.max(1, Math.round((2 * x1) / step)), nz = Math.max(1, Math.round((2 * z1) / step));
    for (let i = 0; i <= nx; i++) { const x = -x1 + (2 * x1 * i) / nx; pts.push(x, y, -z1, x, y, z1); }
    for (let i = 0; i <= nz; i++) { const z = -z1 + (2 * z1 * i) / nz; pts.push(-x1, y, z, x1, y, z); }
    group.add(new Kit(T, M).lines("netLine", pts));
  }
  return {
    group,
    view(x, y, z) {
      for (const { g, n, p } of walls) g.visible = (x - p[0]) * n[0] + (y - p[1]) * n[1] + (z - p[2]) * n[2] > 0;
    },
  };
}

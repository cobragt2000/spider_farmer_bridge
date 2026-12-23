// Circulation fans (clip, wall, pedestal, tower) that spin and swing at the real
// speed, and the inline exhaust fan with its duct and optional carbon filter.
import type * as THREE from "three";
import type { Kit, Vec } from "../kit";
import { Eased, Puffs, type BuildCtx, type Part } from "../part";

export interface FanPart extends Part {
  /** Strength now, 0…1. */
  blow(): number;
  /** Unit vector the fan's centre line points to (x, z), without the swing. */
  aim(): [number, number];
}

const HALF = Math.PI / 2;

function blades(k: Kit, r: number, n: number): void {
  const T = k.T;
  for (let i = 0; i < n; i++) {
    const s = new T.Shape();
    s.moveTo(-r * 0.08, r * 0.12); s.quadraticCurveTo(-r * 0.32, r * 0.6, -r * 0.06, r * 0.9); s.quadraticCurveTo(r * 0.3, r * 0.92, r * 0.34, r * 0.55); s.quadraticCurveTo(r * 0.2, r * 0.3, r * 0.1, r * 0.1);
    k.add("blade", new T.ShapeGeometry(s, 6), k.matrix([0, 0, 0], [0, 0, (i / n) * Math.PI * 2]).multiply(k.matrix([0, 0, 0], [0, 0.42, 0])));
  }
}
function cage(k: Kit, r: number, low: boolean): void {
  k.ring("black", r, r * 0.07, [0, 0, 0], [0, 0, 0], 32);
  for (const z of [-r * 0.24, r * 0.24]) {
    for (const q of [0.35, 0.68, 0.97]) k.ring("steel", r * q, 0.16, [0, 0, z * (1.15 - q * 0.3)], [0, 0, 0], 28);
    const n = low ? 6 : 10;
    for (let i = 0; i < n; i++) k.box("steel", [0.22, r * 1.94, 0.22], [0, 0, z], [0, 0, (i / n) * Math.PI]);
  }
  k.cyl("black", r * 0.24, r * 0.24, r * 0.16, [0, 0, r * 0.27], [HALF, 0, 0], 20).cyl("black", r * 0.3, r * 0.36, r * 0.4, [0, 0, -r * 0.42], [HALF, 0, 0], 20);
}

export function buildFan(c: BuildCtx): FanPart {
  const { T } = c, kind = c.item.fan!, group = new T.Group(), swing = new T.Group(), rotor = new T.Group();
  group.add(swing);
  const tower = kind === "tower", r = kind === "pedestal" ? 19 : kind === "wall" ? 13 : 8.5;
  let foot: THREE.Group | null = null;
  if (tower) {
    c.kit().cyl("black", 13, 12, 3, [0, 1.5, 0], [0, 0, 0], 28).build(group);
    const k = c.kit().cyl("black", 7.5, 6.8, 76, [0, 42, 0], [0, 0, 0], 24);
    for (let i = 0; i < 9; i++) k.box("steel", [0.45, 56, 0.8], [-4.4 + i * 1.1, 44, 6.4]);
    k.box("white", [3, 1, 0.3], [0, 76, 7.2]).build(swing);
    const v = c.kit();
    for (let i = 0; i < 8; i++) v.box("blade", [0.3, 54, 2.6], [Math.cos(i * 0.785) * 3, 0, Math.sin(i * 0.785) * 3], [0, -i * 0.785, 0]);
    v.build(rotor); rotor.position.y = 44; swing.add(rotor);
  } else {
    const head = new T.Group(); head.rotation.x = kind === "pedestal" ? 0.08 : 0.24; swing.add(head);
    const k = c.kit(); cage(k, r, c.low); k.build(head);
    const v = c.kit(); blades(v, r * 0.96, 5); v.build(rotor); head.add(rotor);
    if (kind === "clip") c.kit().cyl("black", 1.6, 1.4, 5, [0, -r - 2, -1]).box("black", [4, 5, 5], [0, -r - 6.5, -1.5]).box("grey", [3, 1, 6], [0, -r - 8.5, -1.5]).build(group);
    else if (kind === "wall") c.kit().box("black", [8, 16, 1.6], [0, -3, -13]).rod("black", [0, -3, -12.4], [0, 0, -4], 1.3, 1.1, 10).build(group);
    else {
      foot = c.kit().cyl("steel", 1.2, 1.2, 1, [0, 0.5, 0], [0, 0, 0], 12).build(); group.add(foot);
      const base = c.kit().cyl("black", 18, 17, 2.4, [0, 1.2, 0], [0, 0, 0], 30).build(); base.name = "base"; group.add(base);
    }
  }
  const spd = new Eased(0, 1.6), amp = new Eased(0, 1.4);
  const puffs = new Puffs(T, c.low ? 12 : 22, 0xbfe4f7, (ph, i) => {
    const a = i * 2.4, q = (tower ? 4 : r * 0.8) * Math.sqrt(((i * 7) % 11) / 11) * (1 + ph * 0.9);
    return tower
      ? { pos: [Math.cos(a) * q, 44 + (((i * 5) % 13) / 13 - 0.5) * 52, 10 + ph * 62], dir: [0, 0, 6] }
      : { pos: [Math.cos(a) * q, Math.sin(a) * q - ph * 14, r * 0.5 + ph * 66], dir: [0, -1, 6] };
  }, 0.8);
  swing.add(puffs.lines);
  let phase = c.item.id.length * 1.7;
  return {
    group, top: tower ? 86 : r + 5,
    set([d]) { spd.to = d?.on ? Math.max(0.05, d.level) : 0; amp.to = d?.on ? d.swing : 0; },
    tick(f) {
      const v = spd.step(f.dt); amp.step(f.dt);
      if (tower) rotor.rotation.y -= f.dt * v * 16; else rotor.rotation.z -= f.dt * v * 24;
      if (amp.v > 0.01) phase += f.dt * 0.7; // one sweep in about nine seconds
      swing.rotation.y = Math.sin(phase) * amp.v * 0.78;
      puffs.tick(f.t, f.air ? v : 0);
    },
    busy: () => spd.v > 0 || spd.moving || amp.moving,
    moved(p) {
      if (!foot) return;
      // The mast reaches from the floor to the head.
      const L = Math.max(3, p.y - 4);
      foot.scale.y = L; foot.position.set(0, -p.y + 1, -7);
      group.getObjectByName("base")?.position.set(0, -p.y, -7);
    },
    blow: () => spd.v,
    aim: () => [Math.sin(group.rotation.y), Math.cos(group.rotation.y)],
    dispose: () => puffs.dispose(),
  };
}

export function buildBlower(c: BuildCtx): Part & { pull(): number } {
  const { T, M } = c, group = new T.Group(), k = c.kit();
  // Body along x: intake on the left (filter), outlet on the right (duct to the roof).
  k.cyl("black", 7.6, 7.6, 15, [0, 0, 0], [0, 0, HALF], 28).cyl("steel", 5.2, 7.2, 4, [9.4, 0, 0], [0, 0, -HALF], 28, true).cyl("steel", 5.2, 7.2, 4, [-9.4, 0, 0], [0, 0, HALF], 28, true);
  k.ring("grey", 7.7, 0.35, [-4, 0, 0], [0, HALF, 0]).ring("grey", 7.7, 0.35, [4, 0, 0], [0, HALF, 0]).box("black", [7, 4, 5], [0, 7.6, 0]);
  const L = c.item.filter ?? 0;
  if (L > 0) {
    k.cyl("carbon", 9.5, 9.5, L, [-12 - L / 2, 0, 0], [0, 0, HALF], 28);
    const n = Math.max(3, Math.round(L / 3.7));
    for (let i = 0; i <= n; i++) k.ring("grey", 9.6, 0.22, [-12 - (L * i) / n, 0, 0], [0, HALF, 0], 26);
    for (const x of [-12.4 - L, -11.6]) k.cyl("alu", 10, 10, 1.2, [x, 0, 0], [0, 0, HALF], 28);
  }
  k.build(group);
  const duct = new T.Mesh(new T.BufferGeometry(), M.get("alu2")); duct.castShadow = !c.low; group.add(duct);
  const rotor = new T.Group(), v = c.kit(); blades(v, 5, 6); v.build(rotor); rotor.rotation.y = HALF; rotor.position.x = 11.2; group.add(rotor);
  const spd = new Eased(0, 1.6);
  let mouth: Vec = [20, 30, 0];
  const puffs = new Puffs(T, c.low ? 12 : 24, 0xc7dbe8, (ph, i) => {
    const a = i * 2.4;
    if (i % 2) { const q = 1 + 3.4 * (((i * 5) % 7) / 7); return { pos: [mouth[0] + Math.cos(a) * q, mouth[1] + ph * 30, mouth[2] + Math.sin(a) * q], dir: [0, 5, 0] }; }
    // Drawn in: through the filter's side, or straight into the open intake.
    if (L > 0) { const q = 24 - ph * 14; return { pos: [-12 - L * (((i * 5) % 11) / 11), Math.cos(a) * q, Math.sin(a) * q], dir: [0, -Math.cos(a) * 4, -Math.sin(a) * 4] }; }
    const q = 9 * (1 - ph * 0.5); return { pos: [-34 + ph * 22, Math.cos(a) * q, Math.sin(a) * q], dir: [5, 0, 0] };
  }, 0.7);
  group.add(puffs.lines);
  return {
    group, top: 14,
    set([d]) { spd.to = d?.on ? Math.max(0.05, d.level) : 0; },
    tick(f) { rotor.rotation.x += f.dt * spd.step(f.dt) * 26; puffs.tick(f.t, f.air ? spd.v : 0); },
    busy: () => spd.v > 0 || spd.moving,
    moved(p) {
      // The duct bends up and leaves the tent through the roof, wherever the fan hangs.
      const up = Math.max(10, c.tent.h - p.y + 14);
      mouth = [22, up, 0];
      const path = new T.CatmullRomCurve3(([[10.5, 0, 0], [15.5, 0.6, 0], [20.5, 5, 0], [22, Math.min(up * 0.6, 14), 0], mouth] as Vec[]).map((q) => new T.Vector3(...q)));
      duct.geometry.dispose();
      const rings = Math.max(16, Math.round(up)), g = new T.TubeGeometry(path, rings, 5.3, c.low ? 10 : 16, false);
      // Corrugation: every other ring a little wider.
      const pos = g.attributes.position as THREE.BufferAttribute, nor = g.attributes.normal, per = (c.low ? 10 : 16) + 1;
      for (let i = 0; i < pos.count; i++) if (Math.floor(i / per) % 2) pos.setXYZ(i, pos.getX(i) + nor.getX(i) * 0.5, pos.getY(i) + nor.getY(i) * 0.5, pos.getZ(i) + nor.getZ(i) * 0.5);
      duct.geometry = g;
    },
    pull: () => spd.v,
    dispose: () => puffs.dispose(),
  };
}

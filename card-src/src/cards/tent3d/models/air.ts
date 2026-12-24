// The inline exhaust fan with its optional carbon filter, and the duct that reaches
// from it to wherever the user puts its end.
import type * as THREE from "three";
import { crossing, ductAim, ductPath, OUTLET, outlet, pathLength, ribbed } from "../duct";
import type { Kit, Vec } from "../kit";
import type { P3 } from "../layout";
import { Eased, Puffs, type BuildCtx, type Part } from "../part";
import type { DuctKind } from "../settings";
import { propeller } from "./shapes";

const HALF = Math.PI / 2;

/** A turned part along x: its outline as [x, radius] points. */
function turned(k: Kit, m: string, line: [number, number][], seg: number): void {
  k.add(m, new k.T.LatheGeometry(line.map(([x, r]) => new k.T.Vector2(r, x)), seg), k.matrix([0, 0, 0], [0, 0, -HALF]));
}
/** A steel band with its screw, `turn` round from the top. */
function clamp(k: Kit, x: number, r: number, turn: number, seg: number): void {
  const [s, c] = [Math.sin(turn), Math.cos(turn)];
  k.cyl("alu2", r, r, 1.1, [x, 0, 0], [0, 0, HALF], seg, true).box("grey", [1.5, 0.9, 1.9], [x, c * (r + 0.35), s * (r + 0.35)], [turn, 0, 0]);
  k.rod("alu", [x, c * (r + 0.75) + s * 1.3, s * (r + 0.75) - c * 1.3], [x, c * (r + 0.75) - s * 1.9, s * (r + 0.75) + c * 1.9], 0.38, 0.38, 8);
}

/** Inline exhaust fan. Body along x: the air comes in on the left (through the filter), the duct goes on the right. */
export function buildBlower(c: BuildCtx): Part & { pull(): number } {
  const { T, M, tent } = c, group = new T.Group(), k = c.kit(), seg = c.low ? 20 : 40, L = c.item.filter ?? 0, open = !c.item.ducted;
  turned(k, "black", [[-6.9, 6.7], [-6.7, 7.5], [-6.2, 7.75], [-5.3, 7.75], [-5.05, 7.4], [5.05, 7.4], [5.3, 7.75], [6.2, 7.75], [6.7, 7.5], [6.9, 6.7]], seg);
  for (const s of [-1, 1]) {
    const cone: [number, number][] = [[6.8, 7], [7.2, 6.75], [8.7, 5.5], [9, 5.35], [10.6, 5.35], [10.9, 5.6], [11.2, 5.35], [11.6, 5.35]];
    turned(k, "alu2", s > 0 ? cone : cone.map(([x, r]): [number, number] => [-x, r]).reverse(), seg);
    // The bands that hold the motor block.
    k.cyl("alu2", 7.95, 7.95, 0.8, [s * 5.75, 0, 0], [0, 0, HALF], seg, true).box("grey", [1.3, 2.2, 0.9], [s * 5.75, 2.6, 7.6]);
  }
  if (!c.low) for (let i = 0; i < 14; i++) { const q = (i / 14) * Math.PI * 2; if (Math.cos(q) < 0.8) k.box("black", [9, 0.75, 0.4], [0, Math.cos(q) * 7.6, Math.sin(q) * 7.6], [q, 0, 0]); }
  // Junction box with its cable gland; dark discs behind the rotor.
  k.box("black", [9, 3, 6], [0, 8.6, 0]).box("grey", [8.4, 0.5, 5.4], [0, 10.3, 0]).cyl("grey", 0.75, 0.75, 1.6, [-5.1, 8.9, 0], [0, 0, HALF], 12);
  for (const x of [-5.6, 7]) k.disc("rubber", 5.3, [x, 0, 0], [0, x < 0 ? -HALF : HALF, 0], seg);
  if (L > 0) {
    // Carbon filter: perforated sheet with its rings between two caps.
    const x = -12.6;
    clamp(k, -11, 5.75, -0.7, seg);
    turned(k, "black", [[x - 1.4, 9.6], [x - 1.2, 10], [x, 10], [x + 0.3, 9.4], [x + 0.5, 5.4], [-11.6, 5.4]], seg);
    turned(k, "black", [[x - L - 0.2, 0.01], [x - L - 0.2, 2.7], [x - L + 0.3, 3], [x - L + 0.3, 8.3], [x - L - 0.3, 8.6], [x - L - 0.3, 9.6], [x - L, 10], [x - L + 1.2, 10], [x - L + 1.4, 9.6]], seg);
    const sheet = new T.CylinderGeometry(9.45, 9.45, L - 2, c.low ? 24 : 48, 1, true), uv = sheet.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 34, uv.getY(i) * (L / 1.8));
    k.add("sheet", sheet, k.matrix([x - L / 2, 0, 0], [0, 0, HALF]));
    const n = Math.max(3, Math.round(L / 3.7));
    for (let i = 1; i < n; i++) k.ring("grey", 9.55, 0.2, [x - (L * i) / n, 0, 0], [0, HALF, 0], c.low ? 20 : 40);
  } else {
    // Without a filter the grille in front of the rotor shows.
    for (const r of [1.3, 2.7, 4.1, 5.2]) k.ring("grey", r, 0.14, [-11.4, 0, 0], [0, HALF, 0], 28);
    for (let i = 0; i < 4; i++) k.box("grey", [0.2, 10.5, 0.24], [-11.4, 0, 0], [(i / 4) * Math.PI, 0, 0]);
  }
  k.build(group);
  const rotor = new T.Group(), v = c.kit(); propeller(v, "fanBlade", 7, { r0: 1.5, r1: 5.2, chord: 3.4, root: 0.75, tip: 0.5, sweep: 0.5, cup: 0.08 }, "black"); v.build(rotor);
  const spin = new T.Group(); spin.add(rotor); spin.rotation.y = -HALF; spin.position.x = -9; group.add(spin);
  const lamp = M.own({ color: 0x1c2a1f, emissive: 0x30d158, emissiveIntensity: 0, roughness: 0.4 });
  c.kit().ball(lamp, 0.45, [3, 9, 3.05], 1, 10, 6).build(group);
  const ropes = new T.LineSegments(new T.BufferGeometry(), M.get("rope")); ropes.userData.nopick = true; group.add(ropes);
  const spd = new Eased(0, 1.6);
  const puffs = new Puffs(T, c.low ? 8 : 16, 0xc7dbe8, (ph, i) => {
    const a = i * 2.4;
    if (open && i % 2) { const q = 1 + 3.4 * (((i * 5) % 7) / 7); return { pos: [12 + ph * 30, Math.cos(a) * q, Math.sin(a) * q], dir: [5, 0, 0] }; }
    // Drawn in: through the filter's side, or straight into the open intake.
    if (L > 0) { const q = 24 - ph * 14; return { pos: [-13 - (L - 2) * (((i * 5) % 11) / 11), Math.cos(a) * q, Math.sin(a) * q], dir: [0, -Math.cos(a) * 4, -Math.sin(a) * 4] }; }
    const q = 9 * (1 - ph * 0.5); return { pos: [-34 + ph * 22, Math.cos(a) * q, Math.sin(a) * q], dir: [5, 0, 0] };
  }, 0.7);
  group.add(puffs.lines);
  return {
    group, top: 14,
    set([d]) { spd.to = d?.on ? Math.max(0.05, d.level) : 0; lamp.emissiveIntensity = d?.on ? 1.1 : 0; },
    tick(f) { rotor.rotation.z += f.dt * spd.step(f.dt) * 26; puffs.tick(f.t, f.air ? spd.v : 0); },
    busy: () => spd.v > 0 || spd.moving,
    moved(p) {
      // Hung from the roof, wherever it is under it.
      const up = tent.h - 2 - p.y, hung = up > 9 && p.y > tent.h * 0.45 && Math.abs(p.x) < tent.w / 2 && Math.abs(p.z) < tent.d / 2;
      ropes.geometry.dispose();
      ropes.geometry = new T.BufferGeometry();
      ropes.geometry.setAttribute("position", new T.Float32BufferAttribute(hung ? [-5.75, 7.9, 0, -5.75, up, 0, 5.75, 7.9, 0, 5.75, up, 0] : [], 3));
    },
    pull: () => spd.v,
    dispose: () => puffs.dispose(),
  };
}

/** r: radius, wave: from ridge to ridge (cm), of so many rings; depth of the ridges. */
const DUCTS: Record<DuctKind, { m: string; r: number; wave: number; rings: number; depth: number }> = {
  black: { m: "ductBlack", r: 5.75, wave: 1.7, rings: 4, depth: 0.4 },
  quiet: { m: "ductQuiet", r: 6.9, wave: 3.6, rings: 8, depth: 0.34 },
  alu: { m: "alu2", r: 5.75, wave: 1.5, rings: 4, depth: 0.4 },
};
/** The duct of an exhaust fan. Its place is where it ends; it stretches and bends to reach there from the fan. */
export function buildDuct(c: BuildCtx): Part {
  const { T, M, tent } = c, group = new T.Group(), D = DUCTS[c.item.duct ?? "black"], seg = c.low ? 20 : 40, f = D.r / 5.75;
  const tube = new T.Mesh(new T.BufferGeometry(), M.get(D.m)); tube.castShadow = tube.receiveShadow = !c.low; group.add(tube);
  // Rim at the end, clamp at the fan, and the sleeve of the tent's cloth it leaves through.
  const rim = c.kit().cyl("alu2", 6.15 * f, 6.15 * f, 1.8, [0, 0, -0.9], [HALF, 0, 0], seg, true).ring("alu", 6 * f, 0.34, [0, 0, 0], [0, 0, 0], seg).build();
  const kc = c.kit(); clamp(kc, OUTLET + 1, 6.15, 0.75, seg); const band = kc.build();
  const sleeve = c.kit().cyl("clothDark", 6.5 * f, 7.6 * f, 5, [0, 0, 2], [HALF, 0, 0], seg, true).ring("zip", 7.7 * f, 0.7, [0, 0, 0], [0, 0, 0], seg).ring("grey", 6.75 * f, 0.28, [0, 0, 3.4], [0, 0, 0], seg).build();
  group.add(rim, band, sleeve);
  const spd = new Eased(0, 1.6);
  const puffs = new Puffs(T, c.low ? 6 : 12, 0xc7dbe8, (ph, i) => { const a = i * 2.4, q = 1 + 3.4 * (((i * 5) % 7) / 7); return { pos: [Math.cos(a) * q, Math.sin(a) * q, ph * 30], dir: [0, 0, 5] }; }, 0.7);
  rim.add(puffs.lines);
  const Z = new T.Vector3(0, 0, 1);
  let end: Vec = [0, 0, 0], was = "";
  return {
    group, top: 8,
    set([d]) { spd.to = d?.on ? Math.max(0.05, d.level) : 0; },
    tick(q) { spd.step(q.dt); puffs.tick(q.t, q.air ? spd.v : 0); },
    busy: () => spd.v > 0 || spd.moving,
    moved(p) { end = [p.x, p.y, p.z]; },
    follow(fan) {
      const key = [fan.x, fan.y, fan.z, fan.ry, ...end].join();
      if (key === was) return;
      was = key;
      const { from, out } = outlet(fan), to: P3 = [...end], aim = ductAim(from, out, to, tent), long = pathLength(ductPath(from, out, to, aim));
      const waves = Math.max(4, Math.min(c.low ? 40 : 150, Math.round(long / D.wave))), rings = c.low ? 4 : D.rings, path = ductPath(from, out, to, aim, waves * rings);
      const { pos, nor, idx } = ribbed(path, D.r, long / waves, D.depth, c.low ? 10 : 22, rings, 5.75);
      // The group stands at the duct's end.
      for (let i = 0; i < pos.length; i++) pos[i] -= end[i % 3];
      const g = new T.BufferGeometry();
      g.setAttribute("position", new T.BufferAttribute(pos, 3)); g.setAttribute("normal", new T.BufferAttribute(nor, 3)); g.setIndex(new T.BufferAttribute(idx, 1));
      tube.geometry.dispose(); tube.geometry = g;
      rim.quaternion.setFromUnitVectors(Z, new T.Vector3(...aim));
      band.position.set(fan.x - end[0], fan.y - end[1], fan.z - end[2]); band.rotation.y = fan.ry;
      const hole = tent.style === "room" ? null : crossing(path, tent);
      sleeve.visible = !!hole && Math.hypot(hole.at[0] - to[0], hole.at[1] - to[1], hole.at[2] - to[2]) > 5;
      if (hole) { sleeve.position.set(hole.at[0] - end[0], hole.at[1] - end[1], hole.at[2] - end[2]); sleeve.quaternion.setFromUnitVectors(Z, new T.Vector3(...hole.way)); }
    },
    dispose: () => puffs.dispose(),
  };
}

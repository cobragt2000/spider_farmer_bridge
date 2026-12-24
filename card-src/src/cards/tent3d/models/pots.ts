// What plants in soil stand in: fabric pots with their folds, sewn hem and strap
// handles, plastic pots with their lip, rockwool blocks. In cm, standing on y = 0.
import type { Kit } from "../kit";
import type { PotSpec } from "../layout";

const TAU = Math.PI * 2;
const PLASTIC = { black: "plastic", beige: "=cbb592", white: "=e3e6e8" } as const;

/** A closed band of cloth or earth through the heights `ys`; `at` is its radius at an angle and height, `lift` moves points up. */
function band(k: Kit, m: string, ys: readonly number[], at: (a: number, y: number, i: number) => number, n: number, u: number, v: number, lift?: (a: number, i: number) => number): void {
  const T = k.T, pos: number[] = [], uv: number[] = [], idx: number[] = [], last = ys.length - 1;
  ys.forEach((y, i) => {
    for (let j = 0; j <= n; j++) {
      const a = (j / n) * TAU, q = j === n ? 0 : a, r = at(q, y, i);
      pos.push(Math.cos(a) * r, y + (lift ? lift(q, i) : 0), Math.sin(a) * r);
      uv.push((j / n) * u, (i / last) * v);
      if (i && j < n) { const p = (i - 1) * (n + 1) + j, o = p + n + 1; idx.push(p, o, p + 1, o, o + 1, p + 1); }
    }
  });
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // The same normal on both sides of where it closes, so no line shows there.
  const nor = g.attributes.normal, s = new T.Vector3(), e = new T.Vector3();
  for (let i = 0; i <= last; i++) {
    const p = i * (n + 1), q = p + n;
    s.set(nor.getX(p), nor.getY(p), nor.getZ(p)).add(e.set(nor.getX(q), nor.getY(q), nor.getZ(q))).normalize();
    nor.setXYZ(p, s.x, s.y, s.z); nor.setXYZ(q, s.x, s.y, s.z);
  }
  k.add(m, g);
}

/** Flat strap sewn to the outside that makes a handle above the rim. */
function strap(k: Kit, m: string, at: (a: number, y: number) => number, side: number, r: number, h: number): void {
  const T = k.T, gap = r * 0.265, w = Math.max(0.45, Math.min(1.2, r * 0.075)), way: [number, number, number, number][] = [], pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i < 5; i++) way.push([-gap, h * (0.52 + i * 0.095), 1, 0]);
  for (let i = 0; i <= 10; i++) { const a = Math.PI * (1 - i / 10); way.push([Math.cos(a) * gap, h + Math.sin(a) * gap * 1.05, -Math.cos(a), -Math.sin(a)]); }
  for (let i = 4; i >= 0; i--) way.push([gap, h * (0.52 + i * 0.095), -1, 0]);
  way.forEach(([z, y, nz, ny], i) => {
    for (const [q, out] of [[-w, 0.5], [w, 0.5], [w, 0.12], [-w, 0.12]]) {
      const zz = z + nz * q, yy = y + ny * q, a = zz / r, b = at(side > 0 ? a : Math.PI - a, Math.min(yy, h)) + out + Math.max(0, yy - h) * 0.1;
      pos.push(side * Math.cos(a) * b, yy, Math.sin(a) * b); uv.push(q / 6, i / 5);
    }
    if (i) for (let j = 0; j < 4; j++) { const p = (i - 1) * 4 + j, s = (i - 1) * 4 + ((j + 1) % 4); idx.push(p, p + 4, s, p + 4, s + 4, s); }
  });
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  const flat = g.toNonIndexed(); // hard edges
  g.dispose();
  flat.computeVertexNormals();
  k.add(m, flat);
}

function fabric(k: Kit, p: PotSpec, seg: number, low: boolean): void {
  const { r, h } = p, felt = `felt-${p.color}`, s = p.n * 1.7;
  if (low) { k.cyl(felt, r * 0.94, r, h, [0, h / 2, 0], [0, 0, 0], seg, true).ring(felt, r, Math.min(0.8, r * 0.06), [0, h, 0], [Math.PI / 2, 0, 0], seg); return; }
  const hem = Math.min(3.4, h * 0.13), waist = h - hem;
  // Full where the earth is, drawn in below the hem, soft folds towards the foot.
  const at = (a: number, y: number): number => {
    const t = Math.min(1, y / h), fold = r * 0.024 * (0.3 + (1 - t) ** 1.4);
    return r * (0.885 + 0.115 * Math.sin(Math.min(1, t * 1.25) * 1.5708)) - r * 0.06 * Math.max(0, 1 - y / (h * 0.05)) ** 2 - r * 0.016 * Math.exp(-(((y - waist) / (h * 0.045)) ** 2))
      + fold * (0.55 * Math.sin(a * 3 + s) + 0.45 * Math.sin(a * 7 + s * 2.1) + 0.3 * Math.sin(a * 12 - s * 1.3 + t * 2));
  };
  const round = Math.max(2, Math.round((TAU * r) / 13));
  band(k, felt, [0.1, h * 0.02, h * 0.05, h * 0.1, h * 0.2, h * 0.34, h * 0.5, h * 0.66, h * 0.8, waist], at, seg, round, h / 13);
  band(k, `hem-${p.color}`, [waist - 0.4, waist + 0.2, h], (a, y) => at(a, y) + 0.14, seg, Math.max(3, Math.round((TAU * r) / 8)), 1);
  band(k, felt, [h, h * 0.86], (a, y) => at(a, y) - 0.35, seg, round, 0.3);
  k.ring(felt, r, 0.32, [0, h, 0], [Math.PI / 2, 0, 0], seg + 6).disc(felt, r * 0.86, [0, 0.3, 0], [-Math.PI / 2, 0, 0], seg);
  for (const q of [-1, 1]) strap(k, felt, at, q, r, h);
}

/** Earth in a pot of radius `r`: uneven, and a little higher around the stem. */
function earth(k: Kit, m: string, r: number, y: number, n: number, seg: number): void {
  // From the wall inwards, so that it is seen from above.
  const rows = [5, 4, 3, 2, 1, 0];
  band(k, m, rows.map(() => y), (_a, _y, q) => Math.max(0.02, (r * rows[q]) / 5), seg, 4, r / 9,
    (a, q) => { const i = rows[q]; return r * 0.06 * (1 - i / 5) ** 1.5 + (i > 0 && i < 5 ? r * 0.018 * (Math.sin(a * 5 + i * 1.9 + n) + 0.7 * Math.sin(a * 9 - i * 3.3)) : 0); });
}

/** The pot of a plant in soil (or its block), filled up to `soilY`. */
export function drawPot(k: Kit, p: PotSpec, soil: string, soilY: number, seg: number, low: boolean): void {
  const { r, h } = p;
  if (p.pot === "block") { k.box("foil", [r * 1.6, h, r * 1.6], [0, h / 2, 0]).box("wool", [r * 1.55, 0.8, r * 1.55], [0, h, 0]); return; }
  if (p.pot === "square") {
    const s = r * 1.62, m = PLASTIC[p.color];
    for (const [x, z, sx, sz] of [[0, -s / 2, s, 0.8], [0, s / 2, s, 0.8], [-s / 2, 0, 0.8, s], [s / 2, 0, 0.8, s]]) k.box(m, [sx, h, sz], [x, h / 2, z]).box(m, [sx + (sx > 1 ? 1.6 : 0.8), Math.min(2, h * 0.09), sz + (sz > 1 ? 1.6 : 0.8)], [x, h - Math.min(1, h * 0.045), z]);
    k.box(m, [s, 0.6, s], [0, 0.3, 0]).box(soil, [s - 0.8, 0.6, s - 0.8], [0, soilY - 0.3, 0]);
    return;
  }
  if (p.pot === "fabric") fabric(k, p, seg, low);
  else if (p.pot === "bucket") {
    k.cyl("bucket", r * 0.8, r, h, [0, h / 2, 0], [0, 0, 0], seg, true).disc("bucket", r * 0.8, [0, 0.4, 0], [-Math.PI / 2, 0, 0], seg).ring("bucket", r, Math.min(0.8, r * 0.06), [0, h, 0], [Math.PI / 2, 0, 0], seg);
    k.cyl("bucket", r * 1.02, r * 1.02, 1.6, [0, h + 0.4, 0], [0, 0, 0], seg).cyl("black", r * 0.5, r * 0.5, 0.6, [0, h + 1.4, 0], [0, 0, 0], seg);
    return;
  } else {
    // Foot, wall that widens, and a lip that stands out.
    const m = PLASTIC[p.color], lip = Math.min(2.2, h * 0.1), wall: [number, number][] = [[r * 0.72, 0], [r * 0.79, 0], [r * 0.8, h * 0.05], [r * 0.775, h * 0.06], [r * 0.95, h - lip], [r * 1.02, h - lip], [r * 1.03, h - 0.2], [r * 1.0, h], [r * 0.95, h - 0.2], [r * 0.93, soilY - 1]];
    k.add(m, new k.T.LatheGeometry(wall.map(([x, y]) => new k.T.Vector2(x, y)), seg)).disc(m, r * 0.76, [0, 0.4, 0], [-Math.PI / 2, 0, 0], seg);
  }
  earth(k, soil, r * (p.pot === "fabric" ? 0.98 : 0.94), soilY, p.n, low ? 12 : 26);
}

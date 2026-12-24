// Building blocks of the 3D models. three.js r128 is the copy that ships beside
// the bundle (lazy, shared with the PPFD card); only its types are imported here.
//
// A Kit collects primitives per material and merges them into ONE mesh per
// material, so a device costs a handful of draw calls instead of dozens: a tent
// with 16 plants and every accessory stays usable on a wall tablet.
import type * as THREE from "three";
import { GREENS, HUSKS, paintHusks, paintLeaves } from "./greens";
import { seeded } from "./seed";

export { seeded };

export type Three = typeof THREE;
export type Vec = readonly [number, number, number];
type Mat = THREE.Material;

/** Parts of a plant too thin for their shadow to be missed. */
const FINE = /^(?:hair|sugar)/;
/** r128 takes colours as linear: convert the usual sRGB hex values. */
export const srgb = (T: Three, hex: number): THREE.Color => new T.Color(hex).convertSRGBToLinear();

/** Depth of the relief of leaves. */
const RELIEF = 0.02;

function canvasTexture(T: Three, w: number, h: number, paint: (g: CanvasRenderingContext2D) => void, colour = true): THREE.Texture | null {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d");
  if (!g) return null;
  paint(g);
  const t = new T.CanvasTexture(c);
  if (colour) t.encoding = T.sRGBEncoding;
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

const speckle = (g: CanvasRenderingContext2D, w: number, h: number, base: string, n: number, color: (r: () => number) => string, size: number): void => {
  const r = seeded(5);
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  for (let i = 0; i < n; i++) { g.fillStyle = color(r); g.fillRect(r() * w, r() * h, 0.6 + r() * size, 0.6 + r() * size); }
};

/** Shared materials, made on first use and disposed with the scene. */
export class Materials {
  private readonly shared = new Map<string, Mat>();
  private readonly owned = new Set<Mat>();
  /** Leaves and husks without their relief, which nobody sees from a distance. */
  private readonly flat = new Map<Mat, Mat>();
  private readonly textures: THREE.Texture[] = [];
  private dots: THREE.Texture | null = null;
  constructor(private readonly T: Three) {}

  private linear<P extends { color?: THREE.Color | string | number; emissive?: THREE.Color | string | number }>(p: P): P {
    const q = { ...p };
    if (typeof q.color === "number") q.color = srgb(this.T, q.color);
    if (typeof q.emissive === "number") q.emissive = srgb(this.T, q.emissive);
    return q;
  }
  private std(p: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial {
    return new this.T.MeshStandardMaterial(this.linear(p as object));
  }
  /** `colour`: false for a relief. */
  private tex(w: number, h: number, paint: (g: CanvasRenderingContext2D) => void, colour = true): THREE.Texture | null {
    const t = canvasTexture(this.T, w, h, paint, colour);
    if (t) this.textures.push(t);
    return t;
  }

  get(key: string): Mat {
    let m = this.shared.get(key);
    if (!m) { m = this.make(key); if (FINE.test(key)) m.userData.fine = true; this.shared.set(key, m); }
    return m;
  }
  /** The material something is drawn with from a distance: no relief, and one colour for its glow, so that a dot on the screen takes one look at a picture instead of three. */
  plain(m: Mat): Mat {
    if (!(m as THREE.MeshStandardMaterial).bumpMap) return m;
    let p = this.flat.get(m) as THREE.MeshStandardMaterial | undefined;
    if (!p) {
      const [key] = [...this.shared].find(([, x]) => x === m)!;
      p = (m as THREE.MeshStandardMaterial).clone(); p.bumpMap = p.emissiveMap = null; p.emissive = this.mean(key);
      this.flat.set(m, p);
    }
    return p;
  }
  /** What the leaves called `from` have to be multiplied by to look like those called `to`. */
  shift(from: string, to: string): Tint {
    const a = this.mean(from), b = this.mean(to);
    return [b.r / a.r, b.g / a.g, b.b / a.b];
  }
  /** Colour of leaves or husks on the whole. */
  private mean(key: string): THREE.Color {
    const all = key in GREENS ? GREENS[key].tints.slice(0, 3).map(([, mid]) => mid) : HUSKS[key].map(([, mid]) => mid), sum = new this.T.Color(0);
    for (const c of all) sum.add(srgb(this.T, parseInt(c.slice(1), 16)));
    return sum.multiplyScalar(1 / all.length);
  }
  /** A material of one device (its glow changes on its own); free it with `drop`. */
  own(p: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial {
    const m = this.std(p);
    this.owned.add(m);
    return m;
  }
  /** Diodes on their board, dark until `emissiveIntensity` rises. */
  lamp(): THREE.MeshStandardMaterial {
    let map = this.dots; // one picture for every light
    if (!map) map = this.dots = this.tex(32, 32, (g) => {
      g.fillStyle = "#8f8f8a"; g.fillRect(0, 0, 32, 32);
      g.fillStyle = "#fff"; g.fillRect(9, 9, 14, 14);
    });
    return this.own({ color: 0xb9b6a8, emissive: 0xfff1d6, emissiveIntensity: 0, roughness: 0.55, map, emissiveMap: map });
  }
  isOwn(m: Mat): boolean {
    return this.owned.has(m);
  }
  drop(m: Mat): void {
    if (this.owned.delete(m)) m.dispose();
  }
  /** Frees the pictures of leaves and husks of which no plant is left; made again when one comes back. */
  forget(gone: ReadonlySet<Mat>, used: ReadonlySet<Mat>): void {
    for (const [key, m] of [...this.shared]) {
      const { map, bumpMap } = m as THREE.MeshStandardMaterial, p = this.flat.get(m), any = (l: ReadonlySet<Mat>): boolean => l.has(m) || (!!p && l.has(p));
      if (!(key in GREENS || key in HUSKS) || !any(gone) || any(used)) continue;
      for (const t of [map, bumpMap]) if (t) { t.dispose(); const i = this.textures.indexOf(t); if (i >= 0) this.textures.splice(i, 1); }
      m.dispose(); this.shared.delete(key); p?.dispose(); this.flat.delete(m);
    }
  }
  dispose(): void {
    for (const m of [...this.shared.values(), ...this.flat.values(), ...this.owned]) m.dispose();
    for (const t of this.textures) t.dispose();
    this.shared.clear(); this.flat.clear(); this.owned.clear(); this.textures.length = 0; this.dots = null;
  }

  private make(key: string): Mat {
    const T = this.T, two = T.DoubleSide;
    switch (key) {
      case "white": return this.std({ color: 0xe8ebee, roughness: 0.5 });
      case "black": return this.std({ color: 0x1b1e22, roughness: 0.55, metalness: 0.15 });
      case "grey": return this.std({ color: 0x7a838c, roughness: 0.5, metalness: 0.4 });
      case "alu": return this.std({ color: 0xc3c9cf, roughness: 0.35, metalness: 0.75 });
      case "alu2": return this.std({ color: 0xb3bac1, roughness: 0.38, metalness: 0.7, side: two });
      case "ductBlack": return this.std({ color: 0x1d1f23, roughness: 0.46, metalness: 0.35, side: two });
      case "ductQuiet": return this.std({ color: 0x272a2f, roughness: 0.7, metalness: 0.05, side: two });
      case "sheet": return this.std({
        color: 0xffffff, roughness: 0.6, metalness: 0.4,
        map: this.tex(64, 64, (g) => {
          g.fillStyle = "#737b83"; g.fillRect(0, 0, 64, 64);
          g.fillStyle = "#15181b";
          for (let i = 0; i < 16; i++) { g.beginPath(); g.arc((i % 4) * 16 + (i & 4 ? 12 : 4), (i >> 2) * 16 + 8, 4.6, 0, 7); g.fill(); }
        }),
      });
      case "steel": return this.std({ color: 0x3a4047, roughness: 0.4, metalness: 0.6 });
      case "blade": return this.std({ color: 0x353b42, roughness: 0.45, side: two });
      case "bar": return this.std({ color: 0x3d444c, roughness: 0.42, metalness: 0.55 });
      case "fanBlade": return this.std({ color: 0x565e67, roughness: 0.38, metalness: 0.1, side: two });
      case "wire": return this.std({ color: 0x8d969f, roughness: 0.3, metalness: 0.75 });
      case "rubber": return this.std({ color: 0x24282d, roughness: 0.9 });
      case "glass": return this.std({ color: 0xbfe0f2, roughness: 0.1, transparent: true, opacity: 0.35, depthWrite: false, side: two });
      case "tank": return this.std({ color: 0x9fb6c4, roughness: 0.3, transparent: true, opacity: 0.42, depthWrite: false, side: two });
      case "water": return this.std({ color: 0x2a9fd0, roughness: 0.15, transparent: true, opacity: 0.72, depthWrite: false });
      case "waterClear": return this.std({ color: 0x2f9fd2, roughness: 0.12, transparent: true, opacity: 0.42, depthWrite: false });
      case "clear": return this.std({ color: 0xb9cbd6, roughness: 0.25, transparent: true, opacity: 0.22, depthWrite: false, side: two });
      case "clear2": return this.std({ color: 0xdfe9ef, roughness: 0.25, transparent: true, opacity: 0.6, depthWrite: false });
      case "smoke": return this.std({ color: 0x22323d, roughness: 0.3, transparent: true, opacity: 0.4, depthWrite: false, side: two });
      case "co2Label": return this.std({
        color: 0xffffff, roughness: 0.6,
        map: this.tex(256, 128, (g) => {
          g.fillStyle = "#f2f4f3"; g.fillRect(0, 0, 256, 128);
          g.fillStyle = "#1f8a4c"; g.fillRect(0, 0, 256, 18); g.fillRect(0, 112, 256, 16);
          // The green diamond of gases that do not burn.
          g.save(); g.translate(58, 65); g.rotate(Math.PI / 4); g.fillRect(-25, -25, 50, 50); g.strokeStyle = "#fff"; g.lineWidth = 2.5; g.strokeRect(-20, -20, 40, 40); g.restore();
          g.fillStyle = "#fff"; g.fillRect(53, 54, 10, 22); g.fillRect(55.5, 48, 5, 7);
          g.fillStyle = "#1b1f23"; g.font = "bold 50px sans-serif"; g.textBaseline = "middle"; g.fillText("CO", 108, 62); g.font = "bold 30px sans-serif"; g.fillText("2", 184, 78);
        }),
      });
      case "blue": return this.std({ color: 0x2d6fb7, roughness: 0.45 });
      case "wall": return this.std({ color: 0x9aa1a6, roughness: 0.95 });
      case "wood": return this.std({ color: 0x8a6a45, roughness: 0.9 });
      case "carbon": return this.std({ color: 0x3a3f45, roughness: 0.85, metalness: 0.2 });
      case "pvc": return this.std({ color: 0xb9c1c9, roughness: 0.45 });
      case "cable": return this.std({ color: 0x2b2f35, roughness: 0.8 });
      case "gas": return this.std({ color: 0x5d7f6a, roughness: 0.4, metalness: 0.3 });
      case "lens": return this.std({ color: 0x0b0d12, roughness: 0.05, metalness: 0.4 });
      case "tray": return this.std({ color: 0xdfe4e7, roughness: 0.5 });
      case "stem": return this.std({ color: 0x73864a, roughness: 0.82 });
      case "stemTomato": return this.std({ color: 0x5f8a3c, roughness: 0.85 });
      case "berry": case "berryPink": case "berryPale": return this.berry(key);
      case "blossom": return this.std({ color: 0xf2cf3a, roughness: 0.7, side: two });
      case "hair": return this.std({ color: 0xc4682a, roughness: 0.9 });
      case "hairYoung": return this.std({ color: 0xf3efdc, roughness: 0.9 });
      case "felt-black": case "felt-beige": case "felt-white": case "hem-black": case "hem-beige": case "hem-white": return this.felt(key);
      case "plastic": return this.std({ color: 0x2a2e33, roughness: 0.6, side: two });
      case "bucket": return this.std({ color: 0xe3e6e8, roughness: 0.45, side: two });
      case "root": return this.std({ color: 0xf0e8d2, roughness: 0.9 });
      case "clay": return this.std({ color: 0xa5603c, roughness: 0.95 });
      case "foam": return this.std({ color: 0xf4f6f7, roughness: 0.95 });
      case "bubble": return new T.PointsMaterial({
        color: 0xffffff, size: 0.075, transparent: true, opacity: 0.95, depthWrite: false,
        map: this.tex(32, 32, (g) => {
          g.clearRect(0, 0, 32, 32);
          // A light middle and a darker rim: seen against pale walls and against dark water.
          const c = g.createRadialGradient(13, 12, 1, 16, 16, 15);
          c.addColorStop(0, "rgba(255,255,255,1)"); c.addColorStop(0.45, "rgba(255,255,255,.85)"); c.addColorStop(0.78, "rgba(120,196,232,.9)"); c.addColorStop(0.94, "rgba(40,120,170,.95)"); c.addColorStop(1, "rgba(40,120,170,0)");
          g.fillStyle = c; g.beginPath(); g.arc(16, 16, 15, 0, 7); g.fill();
        }),
      });
      case "mist": return new T.PointsMaterial({
        color: 0xffffff, size: 0.3, transparent: true, opacity: 0.6, depthWrite: false,
        map: this.tex(32, 32, (g) => {
          g.clearRect(0, 0, 32, 32);
          const c = g.createRadialGradient(16, 16, 0, 16, 16, 16);
          c.addColorStop(0, "rgba(226,244,252,.75)"); c.addColorStop(0.5, "rgba(214,238,250,.32)"); c.addColorStop(1, "rgba(214,238,250,0)");
          g.fillStyle = c; g.fillRect(0, 0, 32, 32);
        }),
      });
      // Drawn around small lamps and as falling snow; coloured per point.
      case "halo": return new T.PointsMaterial({
        size: 0.17, vertexColors: true, transparent: true, depthWrite: false, blending: T.AdditiveBlending, map: this.dot(["rgba(255,255,255,.95)", "rgba(255,255,255,.28)"]),
      });
      case "flake": return new T.PointsMaterial({ size: 0.05, vertexColors: true, transparent: true, depthWrite: false, map: this.dot(["rgba(255,255,255,1)", "rgba(255,255,255,.75)"]) });
      case "wool": return this.std({ color: 0xcfc6a8, roughness: 1 });
      case "foil": return this.std({ color: 0xf0f2f4, roughness: 0.5 });
      case "soil": case "soilClay": case "soilCoco": case "soilPeat": return this.soil(key);
      case "floorIn": return this.std({ color: 0xaeb5bb, roughness: 0.85 });
      case "mylar": return this.std({
        color: 0xffffff, roughness: 0.42, metalness: 0.55, side: T.BackSide,
        map: this.tex(128, 128, (g) => {
          speckle(g, 128, 128, "#d5dbe1", 500, (r) => `rgba(150,160,172,${r() * 0.2})`, 2);
          g.strokeStyle = "rgba(255,255,255,.6)"; g.lineWidth = 1;
          for (let i = -128; i < 256; i += 16) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 128, 128); g.moveTo(i, 128); g.lineTo(i + 128, 0); g.stroke(); }
        }),
      });
      case "clothDark": return this.std({ color: 0x1a1d21, roughness: 0.95, side: two });
      case "clothLight": return this.std({ color: 0xe3e6ea, roughness: 0.95, side: two });
      case "sleeve": return this.std({ color: 0xaeb5bc, roughness: 0.62, metalness: 0.25, side: two });
      case "net": return this.std({
        color: 0xffffff, roughness: 0.9, side: two,
        map: this.tex(32, 32, (g) => { g.fillStyle = "#1b1e22"; g.fillRect(0, 0, 32, 32); g.strokeStyle = "#6c747d"; g.lineWidth = 2; for (let i = 4; i < 32; i += 8) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 32); g.moveTo(0, i); g.lineTo(32, i); g.stroke(); } }),
      });
      case "zip": return this.std({ color: 0x4a5058, roughness: 0.6, metalness: 0.3 });
      case "hole": return new T.MeshBasicMaterial(this.linear({ color: 0x07080a, side: two }));
      case "netLine": return new T.LineBasicMaterial(this.linear({ color: 0xe6eaee, transparent: true, opacity: 0.7 }));
      case "rope": return new T.LineBasicMaterial(this.linear({ color: 0xaab1ba, transparent: true, opacity: 0.7 }));
      case "edge": return new T.LineBasicMaterial(this.linear({ color: 0x8b98a6, transparent: true, opacity: 0.7 }));
      default: return key in GREENS || key in HUSKS ? this.green(key) : this.colour(key);
    }
  }
  /**
   * Plain colours by name: "#rrggbb" plastic, "*rrggbb" shiny metal, "~rrggbb" soft and dull,
   * "=rrggbb" paper seen from both sides, "^rrggbb" the skin of a fruit, "+rrggbb" lit from within.
   */
  private colour(key: string): Mat {
    const color = parseInt(key.slice(1), 16);
    switch (Number.isFinite(color) && key.length === 7 ? key[0] : "") {
      case "#": return this.std({ color, roughness: 0.5 });
      case "*": return this.std({ color, roughness: 0.24, metalness: 0.6 });
      case "~": return this.std({ color, roughness: 0.95 });
      case "=": return this.std({ color, roughness: 0.8, side: this.T.DoubleSide });
      case "^": return this.std({ color, roughness: 0.3 });
      case "+": return this.std({ color, emissive: color, emissiveIntensity: 0.38, roughness: 0.6, side: this.T.DoubleSide });
      default: return this.std({ color: 0x888888 });
    }
  }

  /** Thick cloth of fabric pots in its colour; "hem" with the two seams along the rim. */
  private felt(key: string): THREE.Material {
    const [part, name] = key.split("-"), color = { black: 0x3a3e44, beige: 0xd2b88e, white: 0xeeeeea }[name as "black"], hem = part === "hem", h = hem ? 64 : 128;
    return this.std({
      color, roughness: 1, side: this.T.DoubleSide,
      map: this.tex(128, h, (g) => {
        const r = seeded(9);
        g.fillStyle = "#d6d6d6"; g.fillRect(0, 0, 128, h);
        for (let i = 0; i < h * 16; i++) {
          const v = Math.round(r() < 0.5 ? 125 + r() * 60 : 225 + r() * 30), x = r() * 128, y = r() * h, a = r() * 6.28, l = 1.5 + r() * 3.5;
          g.strokeStyle = `rgba(${v},${v},${v},.42)`; g.lineWidth = 0.7; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
        }
        if (hem) for (const y of [16, 46]) for (let x = 2; x < 128; x += 12.8) {
          g.strokeStyle = "rgba(0,0,0,.45)"; g.lineWidth = 3.6; g.beginPath(); g.moveTo(x, y + 1); g.lineTo(x + 8, y + 1); g.stroke();
          g.strokeStyle = "#fff"; g.lineWidth = 2; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 8, y); g.stroke();
        }
      }),
    });
  }
  /** A soft round spot: colour in the middle and half way out. */
  private dot([a, b]: [string, string]): THREE.Texture | null {
    return this.tex(32, 32, (g) => {
      g.clearRect(0, 0, 32, 32);
      const c = g.createRadialGradient(16, 16, 0, 16, 16, 16);
      c.addColorStop(0, a); c.addColorStop(0.35, b); c.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = c; g.fillRect(0, 0, 32, 32);
    });
  }
  /**
   * Leaves and the husks of flowers: one picture with a column per tint (greens.ts) and its relief.
   * They let some of the light through (see `glow`) and are shaded per vertex.
   */
  private green(key: string): THREE.Material {
    const q = GREENS[key], w = q ? 512 : 256, h = q ? 256 : 128, paint = (relief: boolean) => (g: CanvasRenderingContext2D): void => (q ? paintLeaves(g, w, h, q, relief) : paintHusks(g, w, h, key, relief));
    const map = this.tex(w, h, paint(false)), bumpMap = this.tex(w, h, paint(true), false);
    return this.std({ color: 0xffffff, map, bumpMap, bumpScale: q ? RELIEF * (0.5 + q.bulge) : RELIEF, roughness: q ? q.rough : 0.72, side: q ? this.T.DoubleSide : this.T.FrontSide, vertexColors: true, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.03 });
  }
  /** Light 0…1 that falls on the plants: seen from below or behind, leaves are never black then. */
  glow(lit: number): void {
    for (const [key, m] of this.shared) if (key in GREENS || key in HUSKS) for (const x of [m, this.flat.get(m)]) if (x) (x as THREE.MeshStandardMaterial).emissiveIntensity = 0.02 + (key in HUSKS ? 0.06 : 0.1) * lit;
  }
  /** Skin of a strawberry with its seeds. */
  private berry(key: string): THREE.Material {
    const [skin, pit, seed] = { berry: ["#c4161c", "#8f0c14", "#f0d27a"], berryPink: ["#e07f62", "#b9563f", "#f2dd9c"], berryPale: ["#c9d59a", "#a3b26c", "#eef0c2"] }[key as "berry"];
    return this.std({
      color: 0xffffff, roughness: 0.36,
      map: this.tex(128, 64, (g) => {
        g.fillStyle = skin; g.fillRect(0, 0, 128, 64);
        for (let y = 0; y < 8; y++) for (let x = 0; x < 13; x++) { const px = (x + (y % 2) / 2) * 9.85 + 4, py = y * 8 + 4; g.fillStyle = pit; g.beginPath(); g.ellipse(px, py, 2.6, 2.3, 0, 0, 7); g.fill(); g.fillStyle = seed; g.beginPath(); g.ellipse(px, py, 1.1, 1.7, 0, 0, 7); g.fill(); }
      }),
    });
  }
  private soil(key: string): THREE.Material {
    const base = { soil: "#3b2b1e", soilClay: "#5a4536", soilCoco: "#6b4a2c", soilPeat: "#241a13" }[key as "soil"];
    return this.std({
      color: 0xffffff, roughness: 1,
      map: this.tex(64, 64, (g) => speckle(g, 64, 64, base, 420, (r) => (r() < 0.1 ? "rgba(214,196,156,.8)" : r() < 0.5 ? "rgba(0,0,0,.3)" : "rgba(150,118,80,.35)"), 2.6)),
    });
  }
}

/** What the material's colour is multiplied by in one piece: plants shade their inner leaves with it. */
export type Tint = readonly [number, number, number];
interface Piece { geo: THREE.BufferGeometry; m: THREE.Matrix4 | null; tint?: Tint }

/** Copies `n` points to `to`, from place `at` on, through the 4x4 matrix `e`. Plain arithmetic: a plant has tens of thousands of them. */
export function moved(from: ArrayLike<number>, n: number, e: ArrayLike<number> | null, to: Float32Array, at: number): void {
  if (!e) { for (let i = 0; i < n * 3; i++) to[at + i] = from[i]; return; }
  const a0 = e[0], a1 = e[1], a2 = e[2], b0 = e[4], b1 = e[5], b2 = e[6], c0 = e[8], c1 = e[9], c2 = e[10], d0 = e[12], d1 = e[13], d2 = e[14];
  for (let i = 0, o = at; i < n * 3; i += 3, o += 3) {
    const x = from[i], y = from[i + 1], z = from[i + 2];
    to[o] = a0 * x + b0 * y + c0 * z + d0; to[o + 1] = a1 * x + b1 * y + c1 * z + d1; to[o + 2] = a2 * x + b2 * y + c2 * z + d2;
  }
}
/** The same for directions, through a 3x3 matrix; they come out one long. */
export function turned(from: ArrayLike<number>, n: number, e: ArrayLike<number> | null, to: Float32Array, at: number): void {
  if (!e) { for (let i = 0; i < n * 3; i++) to[at + i] = from[i]; return; }
  const a0 = e[0], a1 = e[1], a2 = e[2], b0 = e[3], b1 = e[4], b2 = e[5], c0 = e[6], c1 = e[7], c2 = e[8];
  for (let i = 0, o = at; i < n * 3; i += 3, o += 3) {
    const x = from[i], y = from[i + 1], z = from[i + 2], p = a0 * x + b0 * y + c0 * z, q = a1 * x + b1 * y + c1 * z, r = a2 * x + b2 * y + c2 * z, l = Math.sqrt(p * p + q * q + r * r) || 1;
    to[o] = p / l; to[o + 1] = q / l; to[o + 2] = r / l;
  }
}

/** Merge geometries (position / normal / uv, and `tinted` a colour) into one; the inputs are disposed. */
export function mergeGeometries(T: Three, list: Piece[], tinted = false): THREE.BufferGeometry {
  let nv = 0, ni = 0;
  for (const { geo } of list) {
    nv += geo.attributes.position.count;
    ni += geo.index ? geo.index.count : geo.attributes.position.count;
  }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2);
  const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni), col = tinted ? new Float32Array(nv * 3).fill(1) : null;
  let v = 0, k = 0;
  const done = new Set<THREE.BufferGeometry>(), nm = new T.Matrix3();
  for (const { geo, m, tint } of list) {
    const n = geo.attributes.position.count, at = v * 3;
    if (col && tint) for (let i = at, end = i + n * 3; i < end; i += 3) { col[i] = tint[0]; col[i + 1] = tint[1]; col[i + 2] = tint[2]; }
    moved(geo.attributes.position.array, n, m?.elements ?? null, pos, at);
    if (geo.attributes.normal) turned(geo.attributes.normal.array, n, m ? nm.getNormalMatrix(m).elements : null, nor, at);
    if (geo.attributes.uv) uv.set(geo.attributes.uv.array, v * 2);
    if (geo.index) { const I = geo.index.array, c = geo.index.count; for (let i = 0; i < c; i++) idx[k++] = I[i] + v; }
    else for (let i = 0; i < n; i++) idx[k++] = v + i;
    v += n;
    done.add(geo);
  }
  for (const g of done) g.dispose();
  const out = new T.BufferGeometry();
  out.setAttribute("position", new T.BufferAttribute(pos, 3));
  out.setAttribute("normal", new T.BufferAttribute(nor, 3));
  out.setAttribute("uv", new T.BufferAttribute(uv, 2));
  if (col) out.setAttribute("color", new T.BufferAttribute(col, 3));
  out.setIndex(new T.BufferAttribute(idx, 1));
  return out;
}

/** A box whose edges bend over with radius `r`; `s` steps per edge. */
export function softBox(T: Three, size: Vec, r: number, s = 1): THREE.BufferGeometry {
  const n = 2 * s + 1, q = Math.min(r, size[0] / 2, size[1] / 2, size[2] / 2), g = new T.BoxGeometry(n, n, n, n, n, n);
  const pos = g.attributes.position as THREE.BufferAttribute, nor = g.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    // The middle cell of each side stays flat; the cells round it wrap over the edge.
    const p = [pos.getX(i), pos.getY(i), pos.getZ(i)], e = p.map((v) => Math.sign(v) * Math.max(0, Math.abs(v) - 0.5)), l = Math.hypot(e[0], e[1], e[2]);
    pos.setXYZ(i, ...(p.map((v, k) => Math.sign(v) * (size[k] / 2 - q) + (e[k] / l) * q) as [number, number, number]));
    nor.setXYZ(i, e[0] / l, e[1] / l, e[2] / l);
  }
  return g;
}

/** In the simple quality these share the material of a look-alike, which saves draw calls. */
const ALIKE: Record<string, string> = { rubber: "black", steel: "black", lens: "black", cable: "black", zip: "black", grey: "alu", wire: "alu" };

export class Kit {
  private readonly parts = new Map<Mat, Piece[]>();
  /** `low`: fewer faces and materials, for slow devices. `far`: the same thing with simpler parts, for as long as it is seen from a distance. */
  constructor(readonly T: Three, readonly M: Materials, readonly low = false, readonly far = false) {}

  mat(m: string | Mat): Mat {
    const x = typeof m === "string" ? this.M.get((this.low && ALIKE[m]) || m) : m;
    return this.far ? this.M.plain(x) : x;
  }
  /** Steps round a curved shape. */
  seg(n: number): number {
    return this.low && n > 8 ? Math.max(8, Math.round(n * 0.7)) : n;
  }
  matrix(pos: Vec = [0, 0, 0], rot: Vec = [0, 0, 0], scale: number | Vec = 1): THREE.Matrix4 {
    const T = this.T, s = typeof scale === "number" ? [scale, scale, scale] : scale;
    return new T.Matrix4().compose(
      new T.Vector3(...pos), new T.Quaternion().setFromEuler(new T.Euler(...(rot as [number, number, number]))), new T.Vector3(s[0], s[1], s[2]));
  }
  /** `geo` may be used several times in one kit; it is disposed by build(). `tint` counts for materials with colours per vertex. */
  add(m: string | Mat, geo: THREE.BufferGeometry, at: THREE.Matrix4 | null = null, tint?: Tint): this {
    const mat = this.mat(m), list = this.parts.get(mat);
    if (list) list.push({ geo, m: at, tint }); else this.parts.set(mat, [{ geo, m: at, tint }]);
    return this;
  }
  box(m: string | Mat, size: Vec, pos: Vec, rot: Vec = [0, 0, 0]): this {
    return this.add(m, new this.T.BoxGeometry(size[0], size[1], size[2]), this.matrix(pos, rot));
  }
  /** A box with soft edges of radius `r`. */
  soft(m: string | Mat, size: Vec, pos: Vec, rot: Vec = [0, 0, 0], r = 0.5, s = 1): this {
    // Small ones keep their sharp edges in the simple quality.
    return this.low && Math.max(...size) < 14 ? this.box(m, size, pos, rot) : this.add(m, softBox(this.T, size, r, this.low ? 1 : s), this.matrix(pos, rot));
  }
  /** Cylinder / cone: r1 at the bottom, r2 at the top, along y before `rot`. */
  cyl(m: string | Mat, r1: number, r2: number, h: number, pos: Vec, rot: Vec = [0, 0, 0], seg = 20, open = false): this {
    return this.add(m, new this.T.CylinderGeometry(r2, r1, h, this.seg(seg), 1, open), this.matrix(pos, rot));
  }
  ring(m: string | Mat, r: number, tube: number, pos: Vec, rot: Vec = [0, 0, 0], seg = 28, arc = Math.PI * 2): this {
    return this.add(m, new this.T.TorusGeometry(r, tube, this.low ? 4 : 6, this.seg(seg), arc), this.matrix(pos, rot));
  }
  disc(m: string | Mat, r: number, pos: Vec, rot: Vec = [0, 0, 0], seg = 24): this {
    return this.add(m, new this.T.CircleGeometry(r, this.seg(seg)), this.matrix(pos, rot));
  }
  ball(m: string | Mat, r: number, pos: Vec, scale: number | Vec = 1, w = 12, h = 8): this {
    return this.add(m, new this.T.SphereGeometry(r, this.seg(w), this.low ? Math.max(4, Math.round(h * 0.7)) : h), this.matrix(pos, [0, 0, 0], scale));
  }
  rod(m: string | Mat, a: Vec, b: Vec, r1: number, r2 = r1, seg = 6): this {
    const T = this.T, A = new T.Vector3(...a), B = new T.Vector3(...b), d = B.clone().sub(A), len = d.length();
    if (len < 1e-4) return this;
    const q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize());
    return this.add(m, new T.CylinderGeometry(r2, r1, len, this.seg(seg), 1, true),
      new T.Matrix4().compose(A.add(B).multiplyScalar(0.5), q, new T.Vector3(1, 1, 1)));
  }
  tube(m: string | Mat, pts: Vec[], r: number, seg = 24, sides = 8): this {
    const T = this.T, curve = new T.CatmullRomCurve3(pts.map((p) => new T.Vector3(...p)));
    return this.add(m, new T.TubeGeometry(curve, this.seg(seg), r, this.low ? Math.min(6, sides) : sides, false));
  }
  lines(m: string | Mat, pts: number[]): THREE.LineSegments {
    const T = this.T, g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(pts, 3));
    return new T.LineSegments(g, this.mat(m));
  }
  /** One merged mesh per material, added to `into`. */
  build(into: THREE.Group = new this.T.Group()): THREE.Group {
    for (const [mat, list] of this.parts) {
      const mesh = new this.T.Mesh(mergeGeometries(this.T, list, (mat as THREE.MeshStandardMaterial).vertexColors === true), mat);
      const solid = !mat.transparent && mat.type !== "MeshBasicMaterial";
      // Hairs and the frosted leaves between flowers are too thin for a shadow to be missed.
      mesh.castShadow = solid && !mat.userData.fine; mesh.receiveShadow = solid;
      into.add(mesh);
    }
    this.parts.clear();
    return into;
  }
}

/** Draws into another kit, moved, turned and scaled: for things made of many pieces. */
export class Local extends Kit {
  constructor(private readonly outer: Kit, private readonly base: THREE.Matrix4) {
    super(outer.T, outer.M, outer.low, outer.far);
  }
  override add(m: string | Mat, geo: THREE.BufferGeometry, at: THREE.Matrix4 | null = null, tint?: Tint): this {
    this.outer.add(m, geo, at ? this.base.clone().multiply(at) : this.base, tint);
    return this;
  }
}

/** Free an object tree: every geometry, and the materials that belong to one device. */
export function disposeTree(root: THREE.Object3D, M: Materials): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose?.();
    if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
    for (const x of Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) if (M.isOwn(x)) M.drop(x);
  });
}

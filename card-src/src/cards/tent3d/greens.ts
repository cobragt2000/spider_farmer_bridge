// Pictures of leaves. Each kind of leaf is painted once: four leaves side by side (dark,
// middle, light, turning yellow) with their veins, and the same again in grey for the
// relief. One material per kind, so that all leaves of a plant are one mesh; what differs
// from leaf to leaf (light, age) is a colour per vertex.
import { seeded } from "./seed";

type Pen = CanvasRenderingContext2D;
/** How the veins run: to both sides of a midrib, from one point to all sides, or along the leaf. */
type Veins = "rib" | "palm" | "along";
export interface Green {
  /** Edge and middle of the four leaves. */
  tints: readonly (readonly [string, string])[];
  vein: string;
  /** Pairs of side veins, and how far they climb to the edge (share of the leaf's length). */
  pairs: number; climb: number;
  /** How strongly the leaf bulges between its veins (0…1), and how matt it is. */
  bulge: number; rough: number;
  veins?: Veins;
  /** Grains of resin. */
  frost?: number;
}

const leaf = (tints: Green["tints"], vein: string, pairs: number, climb: number, bulge: number, rough: number, more: Partial<Green> = {}): Green => ({ tints, vein, pairs, climb, bulge, rough, ...more });
const HEMP: Green["tints"] = [["#1f4b1c", "#3d7a31"], ["#295c24", "#4f903d"], ["#376d2d", "#6aa54e"], ["#7b8230", "#b9ad4f"]];
const SUGAR: Green["tints"] = [["#4a753a", "#7ca257"], ["#578442", "#8db068"], ["#68914f", "#a1bf7b"], ["#93904c", "#bdb573"]];

/** The leaves there are; the names are those of the materials. */
export const GREENS: Readonly<Record<string, Green>> = {
  foliage: leaf(HEMP, "#c9dc9b", 9, 0.13, 0.5, 0.6),
  "foliage-dark": leaf([["#17401a", "#2f6a2c"], ["#1f4d21", "#3d7c37"], ["#2a5d2a", "#528f45"], ["#6f7a2c", "#a79f47"]], "#b4cf8e", 9, 0.13, 0.55, 0.58),
  "foliage-pale": leaf([["#2f6a22", "#569a38"], ["#3b7a2a", "#69aa47"], ["#4c8a35", "#85bd5b"], ["#8a9236", "#c4b956"]], "#d8e8ab", 9, 0.12, 0.45, 0.6),
  "foliage-purple": leaf([["#1f3a1f", "#3c6434"], ["#2e2c2e", "#565347"], ["#3d2b48", "#6c4f78"], ["#5e4034", "#94704c"]], "#bda9bd", 9, 0.13, 0.5, 0.58),
  sugar: leaf(SUGAR, "#dbe8bb", 6, 0.14, 0.4, 0.68, { frost: 520 }),
  "sugar-dark": leaf([["#3f6b36", "#6c9850"], ["#4b793d", "#7da75f"], ["#5b8849", "#92b771"], ["#8a8b46", "#b4ae6b"]], "#d3e3b5", 6, 0.14, 0.4, 0.68, { frost: 560 }),
  "sugar-pale": leaf([["#578a3d", "#8fb962"], ["#669a48", "#a1c874"], ["#79a857", "#b6d58a"], ["#a09a52", "#c9bf7b"]], "#e3efc4", 6, 0.14, 0.4, 0.68, { frost: 420 }),
  "sugar-purple": leaf([["#4f4260", "#7f6a92"], ["#5f4a72", "#93799f"], ["#715887", "#ad92b8"], ["#8a6a5c", "#b3977f"]], "#dccbe0", 6, 0.14, 0.4, 0.68, { frost: 560 }),
  "sugar-white": leaf([["#7f9a74", "#aec2a0"], ["#8ba582", "#bccdb0"], ["#9ab391", "#cbd9c1"], ["#aeb08c", "#d0cfae"]], "#eef4e2", 6, 0.14, 0.4, 0.75, { frost: 1500 }),
  // kitchen garden, herbs, house plants
  "leaf-basil": leaf([["#2f7a1f", "#4fa032"], ["#3a8a26", "#61b03d"], ["#4c9c30", "#7cc34e"], ["#93a137", "#c0bd55"]], "#a9d77c", 6, 0.16, 0.9, 0.42),
  "leaf-mint": leaf([["#1f5f33", "#3c8a4c"], ["#286b3b", "#4a9a59"], ["#36794a", "#63ad6e"], ["#7c8a3a", "#aeae58"]], "#a6d3a2", 7, 0.17, 1, 0.62),
  "leaf-pepper": leaf([["#1d5a22", "#33802f"], ["#276828", "#419139"], ["#337630", "#59a547"], ["#8b9536", "#bfb64f"]], "#b8d58c", 6, 0.2, 0.6, 0.36),
  "leaf-egg": leaf([["#3d6136", "#5f8a51"], ["#486e3f", "#6f9a5e"], ["#567d4b", "#84ab70"], ["#8d8f4a", "#b7b068"]], "#a98fae", 6, 0.18, 0.75, 0.72),
  "leaf-tomato": leaf([["#24592a", "#3f8238"], ["#2d6730", "#4d9242"], ["#3b763b", "#64a550"], ["#83893a", "#b9b053"]], "#a9cc86", 6, 0.18, 0.85, 0.66),
  "leaf-berry": leaf([["#1f5a26", "#3a8433"], ["#296a2c", "#49953d"], ["#377a35", "#5fa74a"], ["#8f7a34", "#bf9a4c"]], "#b9d893", 8, 0.2, 1, 0.55),
  "leaf-kale": leaf([["#2a5a4a", "#4b8568"], ["#33664f", "#579372"], ["#3f7458", "#6ba582"], ["#7e8a4e", "#a9ac70"]], "#cfe2c8", 9, 0.22, 0.9, 0.62),
  "leaf-lettuce": leaf([["#5d9f33", "#9ccb5a"], ["#6dad3c", "#aed769"], ["#82bd4b", "#c4e383"], ["#a8b551", "#d6da8a"]], "#e6f3bf", 7, 0.24, 0.9, 0.5),
  "leaf-lettuce-red": leaf([["#5b1230", "#86803f"], ["#6e1c39", "#9aa04c"], ["#7f2843", "#adbb5f"], ["#7a4a34", "#a89a58"]], "#dccf9f", 7, 0.24, 0.9, 0.5),
  "leaf-seed": leaf([["#3a8a2c", "#63b043"], ["#46962f", "#74bd4e"], ["#55a23a", "#8bcb60"], ["#9aa83f", "#c6c65e"]], "#c4e39b", 4, 0.12, 0.4, 0.5),
  "leaf-cucumber": leaf([["#2a6a27", "#4a9139"], ["#347729", "#58a043"], ["#418433", "#6db052"], ["#929a3b", "#c4bb57"]], "#c1dd97", 5, 0, 0.9, 0.7, { veins: "palm" }),
  "leaf-monstera": leaf([["#144421", "#23662c"], ["#1b5226", "#2e7634"], ["#29652d", "#458f40"], ["#7c8a33", "#adac4c"]], "#8fb96b", 8, 0.1, 0.55, 0.3),
  "leaf-orchid": leaf([["#28591f", "#417c2e"], ["#316624", "#4d8b36"], ["#3d7430", "#639c45"], ["#8a8b36", "#b7ae4f"]], "#8fb966", 5, 0, 0.35, 0.34, { veins: "along" }),
};

/** The husks of flowers (foot, middle, tip), in as many colours. */
export const HUSKS: Readonly<Record<string, readonly (readonly [string, string, string])[]>> = {
  husk: [["#39561f", "#729645", "#a9c274"], ["#446226", "#82a852", "#bcd188"], ["#52702c", "#93b361", "#d0df9f"], ["#365122", "#688b40", "#98b266"]],
  "husk-dark": [["#2c4a1e", "#58803c", "#90af64"], ["#365626", "#678f48", "#a3bf77"], ["#43632c", "#789f56", "#b8ce8d"], ["#2a4520", "#527739", "#84a35c"]],
  "husk-pale": [["#4d6d27", "#8db052", "#c2d784"], ["#5a7c2f", "#9ec061", "#d3e39a"], ["#698a37", "#afcd72", "#e2edb2"], ["#486726", "#80a54b", "#b1ca77"]],
  "husk-purple": [["#33203f", "#66427d", "#a585b8"], ["#42284f", "#7c528f", "#bd9fcb"], ["#2f3727", "#667352", "#a8ae8c"], ["#4c2d58", "#8a5f9d", "#cdb5d8"]],
  "husk-white": [["#5e7a4b", "#a4b991", "#dfe8d3"], ["#6a8656", "#b1c4a0", "#eaf0e1"], ["#789363", "#c0d0b1", "#f3f6ed"], ["#5a754a", "#98ae86", "#d3dfc6"]],
};

const line = (g: Pen, x0: number, y0: number, cx: number, cy: number, x1: number, y1: number): void => { g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo(cx, cy, x1, y1); g.stroke(); };

/** Four leaves of one kind, foot down, on a canvas of w x h; `relief`: in grey, veins sunk and the leaf raised between them. */
export function paintLeaves(g: Pen, w: number, h: number, green: Green, relief: boolean): void {
  const W = w / 4, r = seeded(11), veins = green.veins ?? "rib", grey = (v: number, a: number): string => `rgba(${v},${v},${v},${a})`;
  green.tints.forEach(([edge, mid], i) => {
    const x = i * W, cx = x + W / 2;
    g.save(); g.beginPath(); g.rect(x, 0, W, h); g.clip();
    if (relief) g.fillStyle = "#808080"; else {
      const l = g.createLinearGradient(x, 0, x + W, 0);
      l.addColorStop(0, edge); l.addColorStop(0.42, mid); l.addColorStop(0.58, mid); l.addColorStop(1, edge); g.fillStyle = l;
    }
    g.fillRect(x, 0, W, h);
    if (!relief) {
      // Older at the foot, fresher at the tip; fine grain.
      const l = g.createLinearGradient(0, h, 0, 0); l.addColorStop(0, "rgba(10,30,5,.22)"); l.addColorStop(0.35, "rgba(10,30,5,0)"); l.addColorStop(1, "rgba(235,250,170,.16)"); g.fillStyle = l; g.fillRect(x, 0, W, h);
    }
    for (let q = 0; q < W * h * 0.035; q++) { g.fillStyle = relief ? grey(r() < 0.5 ? 96 : 164, 0.16) : r() < 0.55 ? "rgba(12,40,6,.1)" : "rgba(250,255,214,.09)"; g.fillRect(x + r() * W, r() * h, 1 + r() * 2.4, 1 + r() * 2.4); }
    g.lineCap = "round";
    if (veins === "palm") {
      // From the stalk, in the middle of the picture, to the tips of the lobes.
      const y0 = h / 2, L = h * 0.5;
      for (const pass of [0, 1]) for (let k = -3; k <= 3; k++) {
        const a = k * 0.82, dx = Math.sin(a), dy = -Math.cos(a), len = L * (1 - Math.abs(k) * 0.07);
        if (!pass) {
          // The bulges between the main veins, then their shade.
          const b = a + 0.41; g.strokeStyle = relief ? grey(196, 0.4 * green.bulge) : `rgba(238,252,190,${0.1 * green.bulge})`; g.lineWidth = W * 0.13; line(g, cx + Math.sin(b) * L * 0.16 * (W / h), y0 - Math.cos(b) * L * 0.16, cx, y0, cx + Math.sin(b) * len * 0.7 * (W / h), y0 - Math.cos(b) * len * 0.7);
          continue;
        }
        for (let q = 1; q <= green.pairs; q++) for (const s of [-1, 1]) {
          const t = q / (green.pairs + 1), bx = cx + dx * len * t * (W / h), by = y0 + dy * len * t, c = a + s * 0.75, m = len * 0.3 * (1.1 - t);
          g.strokeStyle = relief ? grey(70, 0.5) : green.vein; g.globalAlpha = relief ? 1 : 0.4; g.lineWidth = 1.1; line(g, bx, by, bx + Math.sin(c) * m * 0.5 * (W / h), by - Math.cos(c) * m * 0.6, bx + Math.sin(c) * m * (W / h), by - Math.cos(c) * m); g.globalAlpha = 1;
        }
        g.strokeStyle = relief ? grey(48, 0.8) : green.vein; g.globalAlpha = relief ? 1 : 0.8; g.lineWidth = 2.4 - Math.abs(k) * 0.2; line(g, cx, y0, cx + dx * len * 0.5 * (W / h), y0 + dy * len * 0.5, cx + dx * len * (W / h), y0 + dy * len); g.globalAlpha = 1;
      }
    } else if (veins === "along") {
      for (let k = 1; k <= green.pairs; k++) for (const s of [-1, 1]) {
        const q = s * (k / (green.pairs + 0.6)) * W * 0.5; g.strokeStyle = relief ? grey(92, 0.55) : "rgba(14,44,8,.2)"; g.lineWidth = 2; line(g, cx + q * 0.6, h, cx + q * 1.25, h * 0.5, cx + q * 0.3, 0);
      }
      g.strokeStyle = relief ? grey(40, 0.9) : "rgba(16,50,10,.55)"; g.lineWidth = W * 0.05; line(g, cx, h, cx, h / 2, cx, 0); if (!relief) { g.strokeStyle = green.vein; g.globalAlpha = 0.5; g.lineWidth = 1.4; line(g, cx + W * 0.03, h, cx + W * 0.03, h / 2, cx + W * 0.02, 0); g.globalAlpha = 1; }
    } else {
      const step = h / green.pairs, rise = h * green.climb;
      for (let k = -1; k <= green.pairs + 1; k++) for (const s of [-1, 1]) {
        const y = h - (k + 0.35 + (s > 0 ? 0.18 : 0)) * step, to = (dy: number): [number, number, number, number, number, number] => [cx, y + dy, cx + s * W * 0.26, y + dy - rise * 0.42, cx + s * W * 0.53, y + dy - rise * 1.25];
        // The leaf rises between two veins and falls into shade next to each.
        g.strokeStyle = relief ? grey(205, 0.34 * green.bulge) : `rgba(240,253,196,${0.13 * green.bulge})`; g.lineWidth = step * 0.42; line(g, ...to(-step * 0.46));
        g.strokeStyle = relief ? grey(60, 0.3 * green.bulge) : `rgba(8,34,4,${0.2 * green.bulge})`; g.lineWidth = step * 0.2; line(g, ...to(step * 0.12));
        g.strokeStyle = relief ? grey(58, 0.62) : green.vein; g.globalAlpha = relief ? 1 : 0.5; g.lineWidth = 1.3; line(g, ...to(0)); g.globalAlpha = 1;
      }
      // The midrib runs out towards the tip.
      g.fillStyle = relief ? grey(44, 0.85) : green.vein; g.globalAlpha = relief ? 1 : 0.86; g.beginPath(); g.moveTo(cx - W * 0.03, h); g.lineTo(cx + W * 0.03, h); g.lineTo(cx + W * 0.006, 0); g.lineTo(cx - W * 0.006, 0); g.fill(); g.globalAlpha = 1;
    }
    g.restore();
  });
  for (let i = 0; i < (green.frost ?? 0); i++) { g.fillStyle = relief ? grey(225, 0.5) : `rgba(255,255,246,${0.15 + r() * 0.5})`; g.fillRect(r() * w, r() * h, 1.2 + r(), 1.2 + r()); }
}

/** Husks in four colours, dark at their foot, with grains of resin towards the tip. */
export function paintHusks(g: Pen, w: number, h: number, key: string, relief: boolean): void {
  const W = w / 4, r = seeded(11), white = key === "husk-white";
  HUSKS[key].forEach((c, i) => {
    const x = i * W;
    if (relief) { g.fillStyle = "#6c6c6c"; g.fillRect(x, 0, W, h); } else { const l = g.createLinearGradient(0, h, 0, 0); c.forEach((q, k) => l.addColorStop([0, 0.42, 0.85][k], q)); g.fillStyle = l; g.fillRect(x, 0, W, h); }
    // Fine ribs from foot to tip.
    for (let q = 0; q < 9; q++) { const a = x + ((q + 0.5) / 9) * W; g.strokeStyle = relief ? "rgba(215,215,215,.4)" : "rgba(26,52,12,.13)"; g.lineWidth = relief ? W * 0.05 : 1.2; line(g, a, h, a + (r() - 0.5) * 6, h / 2, x + W / 2 + (a - x - W / 2) * 0.5, 0); }
  });
  for (let i = 0, n = (white ? 2600 : 900) * (w / 256) * (h / 64) * 0.7; i < n; i++) { const a = 0.2 + r() * 0.55, s = 0.9 + r() * 1.1; g.fillStyle = relief ? `rgba(255,255,255,${a})` : `rgba(255,255,248,${a})`; g.fillRect(r() * w, h * r() ** (white ? 1 : 1.5), s, s); }
}

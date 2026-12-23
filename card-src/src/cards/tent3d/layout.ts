// Where everything stands: turns the settings and the equipment into a list of
// scene items with positions (cm). Works for any tent size and any number of
// devices; a position the user chose always wins over the computed one. Pure.
//
// Default rules: plants on a grid that fits the floor, lights on a grid above
// them, fans in the corners, exhaust at the top back. Floor devices go inside when
// a wall spot is really free, else in a row outside (watering on the left, climate
// on the right), so nothing overlaps whatever the setup.
import { lightOf, PPFD_LIGHTS, type PpfdLight } from "../ppfd/lights";
import { isHidden, type Device, type Equipment } from "./equipment";
import {
  clamp, MAX_PLANTS, type FanKind, type LoadKind, type Place, type PlantKind, type PotKind, type Settings, type TankKind,
} from "./settings";

export type ItemKind = "pot" | "light" | "fan" | "blower" | "device" | "air" | "ppfd" | "panel" | "strip" | "station" | "tank" | "camera";

export interface LightSpec { model: string; w: number; l: number; bars: number }
export interface PotSpec {
  n: number; pot: PotKind; r: number; h: number; plant: PlantKind; height: number; flat: boolean; ripe: number;
  spread: number; probes: number; soil: string;
}
/** How a device model looks (several devices share a model). */
export type LoadModel = Exclude<LoadKind, "camera" | "fan" | "exhaust">;

export interface Item {
  id: string;
  kind: ItemKind;
  place: Place;
  /** Rebuild key: same key = same geometry. */
  build: string;
  /** Live data (label, on/off, speed); several for a pot with more than one probe. */
  devices: Device[];
  /** Axes the user may move it along. */
  moves: { xz: boolean; y: boolean; turn: boolean };
  light?: LightSpec;
  pot?: PotSpec;
  fan?: FanKind;
  model?: LoadModel;
  tank?: { kind: TankKind; litres: number };
  outlets?: number;
  /** Exhaust fans: length of the carbon filter in front, 0 = none. */
  filter?: number;
}
/** A hose from a pump to a plant, or a cable from a strip to its load. */
export interface Link { from: string; to: string; kind: "hose" | "cable"; device: string }

export interface Spec {
  tent: Settings["tent"];
  /** Height the pots stand on. */
  baseY: number;
  base: Settings["plants"]["base"];
  net: number;
  items: Item[];
  links: Link[];
}

export const POT_TALL: Record<PotKind, number> = { fabric: 0.95, plastic: 1.05, square: 1.1, bucket: 1.15, block: 0.7 };
/** Radius of a pot holding `litres`; its height is `POT_TALL * 2r`. */
export function potRadius(kind: PotKind, litres: number): number {
  return Math.cbrt((litres * 1000) / (2 * Math.PI * POT_TALL[kind]));
}

/** Columns x rows for n things on a w x d floor, cells as square as possible. */
export function gridFor(n: number, w: number, d: number): [number, number] {
  let best: [number, number] = [1, n], score = Infinity;
  for (let c = 1; c <= n; c++) {
    const r = Math.ceil(n / c);
    const cell = Math.min(w / c, d / r);
    const s = -cell + (c * r - n) * 0.05 * cell;
    if (s < score - 1e-9) { score = s; best = [c, r]; }
  }
  return best;
}

/** n points on that grid, front row first, left to right; a short last row is centred. */
export function gridPoints(n: number, w: number, d: number): [number, number][] {
  if (n < 1) return [];
  const [c, r] = gridFor(n, w, d), out: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const row = Math.floor(i / c), inRow = Math.min(c, n - row * c);
    out.push([((i % c) + 0.5 - inRow / 2) * (w / c), d / 2 - (row + 0.5) * (d / r)]);
  }
  return out;
}

/** Number of plants: the user's, else one per probe, else by floor area. */
export function plantCount(settings: Settings, probes: number): number {
  if (settings.plants.count > 0) return settings.plants.count;
  if (probes > 0) return Math.min(MAX_PLANTS, probes);
  const m2 = (settings.tent.w * settings.tent.d) / 10000;
  return clamp(Math.round(m2 * 3), 1, 12);
}

/** Largest fixture that fits a w x d cell with some air around it. */
export function autoLight(w: number, d: number): string {
  const lo = Math.min(w, d) / 100, hi = Math.max(w, d) / 100;
  let best = "SF1000", area = 0;
  for (const k of Object.keys(PPFD_LIGHTS)) {
    const m = PPFD_LIGHTS[k], a = Math.min(m.lW, m.lL), b = Math.max(m.lW, m.lL);
    if (a <= lo * 0.86 && b <= hi * 0.86 && a * b > area) { area = a * b; best = k; }
  }
  return best;
}

function lightSpec(model: string, w: number, d: number): LightSpec {
  const m: PpfdLight = lightOf(model) ?? PPFD_LIGHTS[autoLight(w, d)];
  const long = Math.max(m.lW, m.lL) * 100, short = Math.min(m.lW, m.lL) * 100;
  // w / l are the extents along x / z with the long side along the cell's long side.
  return { model: m.name, w: w >= d ? long : short, l: w >= d ? short : long, bars: m.isBar ? m.barCount : 0 };
}

interface Box { x: number; z: number; w: number; d: number }
const overlaps = (a: Box, b: Box, gap: number): boolean =>
  Math.abs(a.x - b.x) < (a.w + b.w) / 2 + gap && Math.abs(a.z - b.z) < (a.d + b.d) / 2 + gap;

/** Footprint (w x d, cm) and what the item's front faces by default. */
export const FOOT: Record<LoadModel | "tank" | "strip" | "station" | "pedestal" | "tower", [number, number]> = {
  pump: [14, 18], heater: [24, 18], humidifier: [26, 26], dehumidifier: [36, 28], ac: [40, 36], light: [44, 8], co2: [18, 18],
  purifier: [28, 28], airpump: [16, 12], other: [16, 12], tank: [60, 56], strip: [36, 14], station: [12, 12], pedestal: [36, 36], tower: [28, 28],
};

/** Finds free floor: inside along the walls, else rows outside. */
class Floor {
  private readonly taken: Box[] = [];
  constructor(private readonly w: number, private readonly d: number) {}
  block(b: Box): void {
    this.taken.push(b);
  }
  private free(b: Box, gap: number): boolean {
    return !this.taken.some((t) => overlaps(t, b, gap));
  }
  /** A corner or wall spot inside the tent, facing its centre. */
  inside(size: [number, number]): Place | null {
    const s = Math.max(...size), hx = this.w / 2 - s / 2 - 3, hz = this.d / 2 - s / 2 - 3;
    if (hx < 0 || hz < 0) return null;
    for (const [x, z] of [[-hx, -hz], [hx, -hz], [0, -hz], [-hx, 0], [hx, 0], [-hx, hz], [hx, hz]]) {
      const b = { x, z, w: s, d: s };
      if (!this.free(b, 1)) continue;
      this.block(b);
      return { x, y: 0, z, ry: Math.atan2(-x, -z) || 0 };
    }
    return null;
  }
  /** Next free spot in the columns beside the tent (side -1 left, 1 right). */
  outside(side: -1 | 1, size: [number, number]): Place {
    const [w, d] = size;
    const lane = 70, top = Math.max(this.d / 2, 60);
    for (let col = 0; col < 12; col++) {
      const x = side * (this.w / 2 + 14 + w / 2 + col * lane);
      for (let q = -top + d / 2; q <= top - d / 2 + 0.01; q += 4) {
        // Seen from the front right: the left column fills from the front, the right one from the back.
        const z = side < 0 ? -q : q, b = { x, z, w, d };
        if (this.free(b, 8)) { this.block(b); return { x, y: 0, z, ry: 0 }; }
      }
    }
    const x = side * (this.w / 2 + 14 + 12 * lane);
    this.block({ x, z: 0, w, d });
    return { x, y: 0, z: 0, ry: 0 };
  }
}

const FLOOR_MODELS: readonly LoadKind[] = ["heater", "humidifier", "dehumidifier", "ac", "co2", "purifier"];

export function buildSpec(settings: Settings, eq: Equipment): Spec {
  const { w, d, h } = settings.tent, P = settings.plants;
  const hidden = new Set([...settings.hidden, ...eq.devices.filter((x) => isHidden(settings, x)).map((x) => x.id)]);
  const items: Item[] = [], links: Link[] = [];
  const floor = new Floor(w, d);
  const devices = eq.devices.filter((x) => !hidden.has(x.id));
  const of = (k: Device["kind"]) => devices.filter((x) => x.kind === k);
  const put = (it: Omit<Item, "place" | "build"> & { place: Place }): Item => {
    const saved = settings.pos[it.id], p = saved ? { ...saved } : it.place;
    if (!it.moves.y) p.y = it.place.y;
    p.y = clamp(p.y, 0, Math.max(h, it.place.y));
    const { id: _i, place: _p, devices: _d, moves: _m, ...shape } = it;
    const item: Item = { ...it, place: p, build: JSON.stringify(shape) };
    items.push(item);
    return item;
  };
  const ALL = { xz: true, y: true, turn: true }, FLOOR = { xz: true, y: false, turn: true };

  // ── plants ──────────────────────────────────────────────────────────────────
  const baseY = P.base === "table" ? Math.min(P.baseHeight, h - 60) : P.base === "tray" ? 3 : 0;
  const probes = eq.devices.filter((x) => x.kind === "soil");
  const count = plantCount(settings, probes.length);
  const pts = gridPoints(count, w - 6, d - 6), [gc, gr] = gridFor(count, w - 6, d - 6);
  const cell = Math.min((w - 6) / gc, (d - 6) / gr);
  const r = Math.min(potRadius(P.pot, P.litres), cell * 0.47), potH = r * 2 * POT_TALL[P.pot];
  const ripe = P.stage >= 0 ? P.stage / 100 : eq.plan ?? 0.5;
  pts.forEach(([x, z], i) => {
    const n = i + 1, mine = probes.filter((_, k) => k % count === i);
    // The plant never grows through the roof.
    const tall = clamp(P.heights[String(n)] ?? P.height, 5, Math.max(5, h - baseY - potH - 8));
    put({
      id: `pot:${n}`, kind: "pot", devices: mine.filter((q) => !hidden.has(q.id)), moves: { xz: true, y: false, turn: true },
      place: { x, y: baseY, z, ry: 0 },
      pot: {
        n, pot: P.pot, r, h: potH, plant: P.kind, height: tall, flat: P.flat, ripe: Math.round(ripe * 10) / 10,
        spread: Math.round(clamp(cell * 0.56, 8, 70)), probes: mine.length, soil: mine[0]?.substrate ?? "",
      },
    });
  });
  for (const it of items) floor.block({ x: it.place.x, z: it.place.z, w: r * 2, d: r * 2 });

  // ── lights ──────────────────────────────────────────────────────────────────
  const lights = of("light"), [lc, lr] = gridFor(Math.max(1, lights.length), w, d);
  const spots = gridPoints(lights.length, w, d);
  const canopy = baseY + potH + Math.max(0, ...items.map((i) => i.pot?.height ?? 0));
  const hang = settings.light.height > 0 ? settings.light.height : Math.max(canopy + 30, h - 45);
  lights.forEach((dev, i) => {
    const spec = lightSpec(settings.light.models[dev.id] || settings.light.model, w / lc, d / lr);
    put({
      id: dev.id, kind: "light", devices: [dev], moves: ALL, light: spec,
      place: { x: spots[i][0], y: clamp(hang, 20, h - 8), z: spots[i][1], ry: 0 },
    });
  });

  // ── air: fans, exhaust ──────────────────────────────────────────────────────
  const fans = devices.filter((x) => x.kind === "fan" || x.load === "fan");
  const corners: [number, number][] = [[-1, -1], [1, 1], [1, -1], [-1, 1]];
  fans.forEach((dev, i) => {
    const fan = settings.fans[dev.id] ?? "clip", [sx, sz] = corners[i % 4];
    let place: Place;
    if (fan === "pedestal" || fan === "tower") {
      place = floor.inside(FOOT[fan]) ?? { ...floor.outside(1, FOOT[fan]), ry: -Math.PI / 2 };
      if (fan === "pedestal") place.y = Math.min(110, h * 0.6);
    } else {
      const x = sx * (w / 2 - (fan === "wall" ? 14 : 9)), z = sz * (d / 2 - (fan === "wall" ? 14 : 9));
      place = { x, y: clamp(h * (0.72 - 0.16 * (Math.floor(i / 4) % 3)), 30, h - 15), z, ry: Math.atan2(-x, -z) };
    }
    put({ id: dev.id, kind: "fan", devices: [dev], moves: ALL, fan, place });
  });
  const blowers = devices.filter((x) => x.kind === "blower" || x.load === "exhaust");
  blowers.forEach((dev, i) => {
    const side = i % 2 ? -1 : 1, down = Math.floor(i / 2) * 30;
    // The fan body lies along x near the back wall; its duct leaves through the roof
    // on the outer side, the filter fills what room is left towards the middle.
    const off = Math.min(w / 2 - 27, w * 0.24), room = Math.min(30, w / 2 + off - 14);
    put({
      id: dev.id, kind: "blower", devices: [dev], moves: ALL, filter: settings.filter && room >= 12 ? Math.round(room) : 0,
      place: { x: side * off, y: Math.max(Math.min(40, h * 0.7), h - 18 - down), z: -d / 2 + Math.min(15, d / 4), ry: side > 0 ? 0 : Math.PI },
    });
  });

  // ── sensors ─────────────────────────────────────────────────────────────────
  of("air").forEach((dev, i) => put({
    id: dev.id, kind: "air", devices: [dev], moves: ALL,
    place: { x: w * (0.18 + 0.12 * (i % 3)) * (i % 2 ? -1 : 1), y: clamp(Math.min(canopy + 12, hang - 14), 25, h - 15), z: d * 0.12 * (i - 0.5), ry: 0 },
  }));
  of("ppfd").forEach((dev, i) => put({
    id: dev.id, kind: "ppfd", devices: [dev], moves: ALL,
    place: { x: -w * 0.08 * (i + 1), y: clamp(Math.min(canopy + 3, hang - 10), 10, h - 15), z: d * 0.05, ry: 0 },
  }));

  // ── watering: reservoir, pumps ──────────────────────────────────────────────
  const loads = devices.filter((x) => x.kind === "load" && x.load !== "fan" && x.load !== "exhaust" && x.load !== "camera");
  const pumps = loads.filter((x) => x.load === "pump");
  const T = settings.tank;
  let tankAt: Place | null = null;
  if (!hidden.has("tank") && (T.show === "yes" || (T.show === "auto" && pumps.length > 0))) {
    tankAt = floor.outside(-1, FOOT.tank);
    tankAt = put({ id: "tank", kind: "tank", devices: [], moves: FLOOR, place: tankAt, tank: { kind: T.kind, litres: T.litres } }).place;
  }
  pumps.forEach((dev) => {
    const at = floor.outside(-1, FOOT.pump);
    put({ id: dev.id, kind: "device", model: "pump", devices: [dev], moves: FLOOR, place: { ...at, ry: Math.PI / 2 } });
    if (tankAt) links.push({ from: "tank", to: dev.id, kind: "hose", device: dev.id });
    const pots = dev.pots?.length ? dev.pots.filter((n) => n <= count) : pts.map((_, i) => i + 1);
    for (const n of pots) links.push({ from: dev.id, to: `pot:${n}`, kind: "hose", device: dev.id });
  });

  // ── controllers ─────────────────────────────────────────────────────────────
  of("panel").forEach((dev, i) => put({
    id: dev.id, kind: "panel", devices: [dev], moves: ALL,
    place: { x: w / 2 + 3, y: Math.min(125, h * 0.68), z: d / 2 - 16 - i * 26, ry: Math.PI / 2 },
  }));
  for (const dev of devices.filter((x) => x.kind === "strip" || x.kind === "station")) {
    const kind = dev.kind as "strip" | "station", at = floor.outside(1, kind === "strip" ? [14, 50] : FOOT.station);
    put({ id: dev.id, kind, devices: [dev], moves: ALL, outlets: dev.outlets?.length ?? 1, place: { ...at, ry: Math.PI / 2 } });
  }

  // ── climate and everything else on the floor ────────────────────────────────
  const climate = [...devices.filter((x) => x.kind === "heater" || x.kind === "humidifier" || x.kind === "dehumidifier"), ...loads.filter((x) => x.load !== "pump")];
  let bar = 0;
  for (const dev of climate) {
    const model = (dev.kind === "load" ? dev.load : dev.kind) as LoadModel;
    if (model === "light") {
      // An extra light: a slim bar hung between the plants.
      put({ id: dev.id, kind: "device", model, devices: [dev], moves: ALL, place: { x: 0, y: baseY + potH + 14, z: (bar++ % 2 ? -1 : 1) * d * 0.22 * bar / 2, ry: 0 } });
      continue;
    }
    const foot = FOOT[model] ?? FOOT.other;
    const inside = FLOOR_MODELS.includes(model) && model !== "ac" && model !== "co2" ? floor.inside(foot) : null;
    const at = inside ?? { ...floor.outside(1, [foot[0] + 6, foot[1] + 6]), ry: 0.35 };
    put({ id: dev.id, kind: "device", model, devices: [dev], moves: ALL, place: at });
  }
  devices.filter((x) => x.kind === "camera" || x.load === "camera").forEach((dev, i) => {
    const sx = i % 2 ? -1 : 1, x = sx * (w / 2 - 6), z = d / 2 - 6;
    put({ id: dev.id, kind: "camera", devices: [dev], moves: ALL, place: { x, y: Math.max(30, h - 32 - Math.floor(i / 2) * 20), z, ry: Math.atan2(-x, -z) } });
  });
  for (const dev of devices) {
    if (dev.feed && !hidden.has(dev.feed) && items.some((i) => i.id === dev.feed)) links.push({ from: dev.feed, to: dev.id, kind: "cable", device: dev.id });
  }
  const net = P.net ? clamp(P.netHeight, baseY + potH + 2, h - 12) : 0;
  return { tent: { ...settings.tent }, baseY, base: P.base, net, items, links };
}

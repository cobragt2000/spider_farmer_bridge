// PPFD card fixtures: a fake three.js r128 surface (port of the audit harness
// audit-3.20.51/card-harness/fakethree.mjs) that counts GPU-ish allocations and
// records sprite label texts, a 2D canvas stub (happy-dom has no canvas
// backend), an optional manual animation-frame queue, and fake installations.
//
// Install BEFORE a PPFD card renders, so the card never
// injects a <script> for three.min.js.
import type { HassEntity } from "../../src/core/hass";
import { makeHass, st, type FakeHass } from "./fake-hass";
import { panelRegistry, panelStates } from "./fixtures";

export interface ThreeCounts {
  geo: number; geoDisp: number; mat: number; matDisp: number; tex: number; texDisp: number;
  renderers: number; rendDisp: number; renders: number; sizes: [number, number][];
}

export const cnt: ThreeCounts = {
  geo: 0, geoDisp: 0, mat: 0, matDisp: 0, tex: 0, texDisp: 0, renderers: 0, rendDisp: 0, renders: 0, sizes: [],
};

export function resetCounts(): void {
  Object.assign(cnt, { geo: 0, geoDisp: 0, mat: 0, matDisp: 0, tex: 0, texDisp: 0, renderers: 0, rendDisp: 0, renders: 0, sizes: [] });
  textures.length = 0;
}

/** Allocations not yet disposed. */
export function alive(): { geo: number; mat: number; tex: number; renderers: number } {
  return { geo: cnt.geo - cnt.geoDisp, mat: cnt.mat - cnt.matDisp, tex: cnt.tex - cnt.texDisp, renderers: cnt.renderers - cnt.rendDisp };
}

// ── fake 2D canvas: remembers what fillText drew per canvas ──────────────────
const drawn = new WeakMap<object, string[]>();
function fake2d(canvas: object): Record<string, unknown> {
  const texts: string[] = [];
  drawn.set(canvas, texts);
  const ctx: Record<string, unknown> = { fillText: (t: string) => texts.push(String(t)) };
  return new Proxy(ctx, {
    get: (o, k) => (k in o ? o[k as string] : () => undefined),
    set: (o, k, v) => { o[k as string] = v; return true; },
  });
}

// ── fake three.js ────────────────────────────────────────────────────────────
class V3 { x = 0; y = 0; z = 0; set(x: number, y: number, z: number) { this.x = x; this.y = y; this.z = z; return this; } }
class Vector3 extends V3 { constructor(x = 0, y = 0, z = 0) { super(); this.set(x, y, z); } }
class Obj {
  position = new V3(); scale = new V3(); rotation = { x: 0, y: 0, z: 0 }; children: Obj[] = [];
  geometry?: unknown; material?: unknown; isSprite?: boolean;
  add(...c: Obj[]) { this.children.push(...c); }
  traverse(f: (o: Obj) => void) { f(this); this.children.forEach((c) => c.traverse(f)); }
}
class Geo {
  disposed = false;
  constructor() { cnt.geo++; }
  setAttribute() {} setIndex() {} computeVertexNormals() {}
  setFromPoints() { return this; }
  dispose() { if (this.disposed) throw new Error("geometry disposed twice"); this.disposed = true; cnt.geoDisp++; }
}
class Mat {
  map?: Tex; disposed = false;
  constructor(o: { map?: Tex } = {}) { cnt.mat++; this.map = o.map; }
  dispose() { if (this.disposed) throw new Error("material disposed twice"); this.disposed = true; cnt.matDisp++; }
}
class Tex {
  disposed = false;
  needsUpdate = false;
  /** A canvas (CanvasTexture) or the pixel data (DataTexture). */
  constructor(readonly canvas: object) { cnt.tex++; textures.push(this); }
  dispose() { if (this.disposed) throw new Error("texture disposed twice"); this.disposed = true; cnt.texDisp++; }
}
const textures: Tex[] = [];
const spriteGeo = { dispose() { throw new Error("shared sprite geometry disposed"); } };
class Mesh extends Obj {
  constructor(g: unknown, m: unknown) { super(); this.geometry = g; this.material = m; }
  computeLineDistances() { return this; }
}

export const FAKE_THREE = {
  Scene: class extends Obj { background: unknown = null; remove(o: Obj) { this.children = this.children.filter((c) => c !== o); } },
  Color: class { constructor(readonly hex = 0) {} },
  PerspectiveCamera: class extends Obj {
    projections = 0;
    constructor(readonly fov = 0, public aspect = 1) { super(); }
    lookAt() {} updateProjectionMatrix() { this.projections++; }
  },
  WebGLRenderer: class {
    constructor() { cnt.renderers++; }
    setSize(w: number, h: number) { cnt.sizes.push([w, h]); }
    setPixelRatio() {} setClearColor() {} render() { cnt.renders++; } dispose() { cnt.rendDisp++; }
  },
  AmbientLight: Obj, HemisphereLight: Obj, DirectionalLight: Obj, PointLight: Obj, Group: Obj, Vector3,
  BufferGeometry: Geo, BoxGeometry: Geo, CircleGeometry: Geo, CylinderGeometry: Geo, SphereGeometry: Geo, ConeGeometry: Geo,
  Float32BufferAttribute: class { constructor(readonly a: number[] = [], readonly n = 0) {} },
  LineBasicMaterial: Mat, MeshStandardMaterial: Mat, MeshBasicMaterial: Mat, LineDashedMaterial: Mat, SpriteMaterial: Mat,
  Mesh, Line: Mesh, LineSegments: Mesh,
  Sprite: class extends Obj { constructor(m: unknown) { super(); this.isSprite = true; this.geometry = spriteGeo; this.material = m; } },
  CanvasTexture: Tex,
  DataTexture: class extends Tex { constructor(data: object = {}, readonly width = 0, readonly height = 0) { super(data); } },
  FrontSide: 0, BackSide: 1, DoubleSide: 2, NormalBlending: 1, AdditiveBlending: 2, LinearFilter: 1006, RGBAFormat: 1023,
};

/** Texts of the sprite labels that are still alive (= the current scene), in creation order. */
export function liveLabels(): string[] {
  return textures.filter((t) => !t.disposed).flatMap((t) => drawn.get(t.canvas) ?? []);
}

// ── install / restore ────────────────────────────────────────────────────────
type Win = Window & { THREE?: unknown };
interface Saved { getContext: HTMLCanvasElement["getContext"]; raf?: typeof requestAnimationFrame; caf?: typeof cancelAnimationFrame }
let saved: Saved | null = null;
const frameQ = new Map<number, FrameRequestCallback>();
let frameId = 0;
export let framesRequested = 0;

/**
 * Install window.THREE and the 2D canvas stub. With `manualFrames`,
 * requestAnimationFrame only queues; runFrames() runs what is queued.
 */
export function installFakeThree(opts: { manualFrames?: boolean } = {}): void {
  if (!saved) saved = { getContext: HTMLCanvasElement.prototype.getContext };
  (window as Win).THREE = FAKE_THREE;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string) {
    return type === "2d" ? fake2d(this) : null;
  } as HTMLCanvasElement["getContext"];
  if (opts.manualFrames && !saved.raf) {
    saved.raf = globalThis.requestAnimationFrame;
    saved.caf = globalThis.cancelAnimationFrame;
    const raf = (cb: FrameRequestCallback): number => { framesRequested++; frameQ.set(++frameId, cb); return frameId; };
    const caf = (h: number): void => { frameQ.delete(h); };
    globalThis.requestAnimationFrame = raf;
    globalThis.cancelAnimationFrame = caf;
    window.requestAnimationFrame = raf;
    window.cancelAnimationFrame = caf;
  }
  frameQ.clear();
  framesRequested = 0;
  resetCounts();
}

/** Run the animation frames queued so far; returns how many ran. */
export function runFrames(): number {
  const q = [...frameQ.values()];
  frameQ.clear();
  q.forEach((f) => f(0));
  return q.length;
}
export const pendingFrames = (): number => frameQ.size;

/** Undo installFakeThree (window.THREE, getContext, animation frames). */
export function restoreFakeThree(): void {
  if (!saved) return;
  delete (window as Win).THREE;
  HTMLCanvasElement.prototype.getContext = saved.getContext;
  if (saved.raf && saved.caf) {
    globalThis.requestAnimationFrame = saved.raf;
    globalThis.cancelAnimationFrame = saved.caf;
    window.requestAnimationFrame = saved.raf;
    window.cancelAnimationFrame = saved.caf;
  }
  saved = null;
  frameQ.clear();
}

/** Let real-time animation frames (happy-dom: setImmediate) run. */
export async function realFrames(n = 3): Promise<void> {
  for (let i = 0; i < n; i++) await new Promise<void>((r) => setImmediate(r));
}

// ── installations ────────────────────────────────────────────────────────────
/** The panel fixture (dp1, card_options on sensor.sf_dp1_alarm_settings) plus extra/changed states. */
export function ppfdHass(cardOptions: Record<string, string> = {}, extra: HassEntity[] = [], opts: { imperial?: boolean; drop?: string[] } = {}): FakeHass {
  const states = panelStates(cardOptions).filter((e) => !opts.drop?.includes(e.entity_id));
  const byId = new Map(states.map((e) => [e.entity_id, e]));
  for (const e of extra) byId.set(e.entity_id, e);
  const h = makeHass({ states: [...byId.values()], ...panelRegistry() });
  if (opts.imperial) h.config = { unit_system: { temperature: "°F", length: "mi" } };
  return h;
}

/** A second panel (dp2) with its own alarm_settings, sorting after dp1. */
export function dp2States(cardOptions: Record<string, string> = {}): HassEntity[] {
  return [
    st("sensor.sf_dp2_temperature", "23.0", { unit_of_measurement: "°C" }),
    st("sensor.sf_dp2_alarm_settings", "0 on", { settings: {}, card_options: cardOptions }),
    st("light.sf_dp2_light_1", "on", { brightness: 128, friendly_name: "Tent 2 Light" }),
  ];
}

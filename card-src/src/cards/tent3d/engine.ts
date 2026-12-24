// The running scene: owns the renderer, builds and updates the models from a Spec,
// draws only when something changed or moves, and handles picking and dragging.
//
// Costs are bounded on purpose: at most 30 frames a second (60 while the camera
// moves), nothing at all while hidden or when every device is idle, one shadow map
// refreshed a few times a second, and in quality "auto" the scene steps down by
// itself (resolution, shadows, detail) on a device that cannot keep up.
import type * as THREE from "three";
import {
  basisOf, clipPlanes, ease, eyeOf, hitPlaneY, lerpOrbit, project, screenRay, TOOLBAR_PX, type Orbit, type SceneBox, type Screen, type ViewMode,
  pixelWorld,
} from "../ppfd/camera";
import { PpfdControls, type HintKind } from "../ppfd/controls";
import { disposeTree, Kit, Materials, srgb, type Three } from "./kit";
import { LabelLayer, type LabelText } from "./labels";
import { ductHome, PUMPS, type Item, type Link, type Spec } from "./layout";
import { buildBlower, buildDuct } from "./models/air";
import { buildGas, buildRing } from "./models/co2";
import { buildCamera, buildPanel, buildSensor, buildStation, buildStrip } from "./models/control";
import { buildDecor, buildPiece, dress, wears, type DecorPart } from "./models/decor";
import { buildFan, type FanPart } from "./models/fans";
import { buildDevice } from "./models/devices";
import { buildBed } from "./models/hydro";
import { buildLight, type LightPart } from "./models/light";
import { buildPot, PlantCache, SHADE_LAYER } from "./models/plants";
import { buildTent, type TentPart } from "./models/tent";
import { buildLinks, buildTank, type Links } from "./models/water";
import { boxOf, presetView } from "./orbit";
import type { BuildCtx, Frame, Part } from "./part";
import type { Place, Quality } from "./settings";

export interface EngineHost {
  select(id: string | null): void;
  /** The user dragged an item to a new place. */
  placed(id: string, place: Place): void;
  hint(kind: HintKind | null): void;
  view(): void;
  label(item: Item): LabelText | null;
  /** The WebGL context was lost. */
  lost(): void;
}
export interface EngineOptions { labels: boolean; air: boolean; quality: Quality; dark: boolean; tankLevel: number | null }

interface Built { item: Item; part: Part; key: string; /** Its holiday ornaments. */ worn?: { key: string; group: THREE.Group | null } }
const MAX_SPOTS = 4;
/** Plants that carry holiday ornaments. */
const MAX_DRESSED = 16;
/** Pause between frames when only lamps blink (ms). */
const BLINK_MS = 125;
/** How far from the pointer (px) an item still counts as pressed. */
const MOUSE_REACH = 5, TOUCH_REACH = 12;
const PICK_AROUND: readonly (readonly [number, number])[] = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]];
/** A line of sight flatter than this does not say where on the floor something is. */
const MIN_SLOPE = 0.12;
/** From how many pixels a centimetre on a plant is drawn in full; where they are finer (phones), from half as many again. */
const CLOSE = 4.2;
/** Time a frame may spend on making the full drawings of plants (ms); the rest follow in the next ones. */
const MAKE_MS = 6;
/** Detail steps: 0 full, 1 no antialias pixels, 2 no shadows, 3 simple models at 15 fps. */
type Step = 0 | 1 | 2 | 3;

export class TentEngine {
  mode: ViewMode = "3d";
  spinning = false;
  editing = false;
  selected: string | null = null;
  private T: Three | null = null;
  private M!: Materials;
  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  /** Everything is modelled in cm; this group scales it to metres. */
  private root!: THREE.Group;
  private cam!: THREE.PerspectiveCamera;
  private canvas!: HTMLCanvasElement;
  private labels!: LabelLayer;
  private plants!: PlantCache;
  private env: THREE.WebGLRenderTarget | null = null;
  private hemi!: THREE.HemisphereLight;
  private key!: THREE.DirectionalLight;
  private ground!: THREE.Mesh;
  private pool: THREE.Texture | null = null;
  private frame!: THREE.LineSegments;
  private spots: THREE.SpotLight[] = [];
  private readonly built = new Map<string, Built>();
  private tent: { part: TentPart; key: string } | null = null;
  private links: { l: Links; key: string } | null = null;
  private decor: { part: DecorPart; key: string } | null = null;
  private pickables: THREE.Object3D[] = [];
  private spec: Spec | null = null;
  private opt: EngineOptions = { labels: true, air: true, quality: "auto", dark: true, tankLevel: null };
  private orbit: Orbit = { yaw: 0.5, pitch: 0.3, dist: 5, target: [0, 1, 0], fov: 34 };
  private screen: Screen = { w: 1, h: 1, top: TOOLBAR_PX };
  private move: { from: Orbit; to: Orbit; t0: number; ms: number } | null = null;
  private touched = false;
  private visible = true;
  private raf = 0;
  private dirty = true;
  private lastDraw = 0;
  private lastShadow = 0;
  private lastTick = 0;
  private fastUntil = 0;
  private clock = 0;
  private step: Step = 0;
  private slow = { n: 0, ms: 0 };
  private framedKey = "";
  /** The browser took the WebGL context back; it usually returns it. */
  lost = false;
  private drag: { id: string; pid: number; dx: number; dz: number; y: number; moved: boolean; start: Place; flat: boolean } | null = null;
  private linksDirty = false;
  /** Counts how often something was put somewhere, and what the labels were last laid out for. */
  private moves = 0;
  private laidOut = "";
  private readonly calm: boolean;
  private readonly controls: PpfdControls;

  constructor(private readonly host: EngineHost) {
    this.calm = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.controls = new PpfdControls({
      orbit: () => this.orbit, mode: () => this.mode, box: () => this.box(), screen: () => this.screen,
      setOrbit: (o) => { this.orbit = o; this.move = null; this.touched = true; this.fastUntil = now() + 500; this.invalidate(); },
      reset: () => this.reset(),
      probe: (x, y, sticky) => { if (sticky) this.tap(x, y); }, unprobe: () => undefined,
      hint: (k) => this.host.hint(k), activeChanged: () => this.host.view(),
    });
  }

  get attached(): boolean {
    return !!this.T;
  }
  get active(): boolean {
    return this.controls.active;
  }
  private box(): SceneBox {
    return this.spec ? boxOf(this.spec) : { tW: 1, tL: 1, tH: 2, lampY: 2, canopyY: 1 };
  }

  // ── life cycle ──────────────────────────────────────────────────────────────
  /** Throws when the browser gives no WebGL context. */
  attach(T: Three, holder: HTMLElement, stage: HTMLElement, overlay: HTMLElement, w: number, h: number): void {
    this.detach();
    // A new canvas each time: detach() gives the old one's WebGL context back for good.
    const canvas = document.createElement("canvas");
    canvas.tabIndex = 0;
    canvas.setAttribute("role", "img");
    holder.replaceChildren(canvas);
    let renderer: THREE.WebGLRenderer;
    try { renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true }); } catch (e) { canvas.remove(); throw e; }
    this.T = T; this.renderer = renderer; this.canvas = canvas;
    renderer.outputEncoding = T.sRGBEncoding;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false;
    // The sun also sees the simple drawing of plants that are shown in full: it casts their shadow.
    const shadows = renderer.shadowMap, cast = shadows.render;
    shadows.render = (lights, scene, camera) => { camera.layers.enable(SHADE_LAYER); cast.call(shadows, lights, scene, camera); camera.layers.disable(SHADE_LAYER); };
    this.M = new Materials(T);
    this.plants = new PlantCache(T, this.M);
    this.labels = new LabelLayer(overlay);
    this.scene = new T.Scene();
    this.root = new T.Group(); this.root.scale.setScalar(0.01); this.scene.add(this.root);
    this.cam = new T.PerspectiveCamera(34, 1, 0.05, 100);
    this.hemi = new T.HemisphereLight(0xdbe6f5, 0x2a3038, 0.5);
    this.key = new T.DirectionalLight(0xe6eeff, 0.75); this.key.position.set(3, 5, 6);
    this.scene.add(this.hemi, this.key);
    // A soft pool of shadow under everything instead of a floor with a horizon.
    const cv = document.createElement("canvas"); cv.width = cv.height = 128;
    const g = cv.getContext("2d");
    if (g) {
      const f = g.createRadialGradient(64, 64, 6, 64, 64, 64);
      f.addColorStop(0, "rgba(255,255,255,1)"); f.addColorStop(0.45, "rgba(255,255,255,.55)"); f.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = f; g.fillRect(0, 0, 128, 128);
    }
    this.pool = new T.CanvasTexture(cv);
    this.ground = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ map: this.pool, color: 0, transparent: true, opacity: 0.4, depthWrite: false }));
    this.ground.rotation.x = -Math.PI / 2; this.ground.position.y = -0.6; this.ground.userData.nopick = true;
    this.root.add(this.ground);
    this.frame = new T.LineSegments(new T.EdgesGeometry(new T.BoxGeometry(1, 1, 1)), new T.LineBasicMaterial({ color: 0xff9a3d, depthTest: false, transparent: true }));
    this.frame.renderOrder = 20; this.frame.visible = false; this.frame.userData.nopick = true;
    this.root.add(this.frame);
    this.environment();
    this.step = this.opt.quality === "low" ? 3 : 0;
    this.slow = { n: 0, ms: 0 };
    this.lost = false;
    canvas.addEventListener("webglcontextlost", this.onLost);
    canvas.addEventListener("webglcontextrestored", this.onRestored);
    // Capture phase: an item being dragged must not turn the camera.
    canvas.addEventListener("pointerdown", this.onDown, true);
    canvas.addEventListener("pointermove", this.onMove, true);
    canvas.addEventListener("pointerup", this.onUp, true);
    canvas.addEventListener("pointercancel", this.onUp, true);
    canvas.addEventListener("click", this.onClick);
    this.controls.attach(canvas, stage);
    this.resize(w, h);
    if (this.spec) this.update(this.spec, this.opt);
  }

  detach(): void {
    if (!this.T) return;
    cancelAnimationFrame(this.raf); this.raf = 0;
    const c = this.canvas;
    c.removeEventListener("webglcontextlost", this.onLost);
    c.removeEventListener("webglcontextrestored", this.onRestored);
    c.removeEventListener("pointerdown", this.onDown, true);
    c.removeEventListener("pointermove", this.onMove, true);
    c.removeEventListener("pointerup", this.onUp, true);
    c.removeEventListener("pointercancel", this.onUp, true);
    c.removeEventListener("click", this.onClick);
    this.controls.detach();
    for (const id of [...this.built.keys()]) this.drop(id);
    if (this.links) this.links.l.dispose();
    this.links = null; this.tent = null; this.decor = null; this.drag = null; this.move = null;
    this.labels.clear();
    disposeTree(this.scene, this.M);
    for (const o of [this.ground, this.frame]) (o.material as THREE.Material).dispose();
    for (const s of this.spots) (s.shadow?.map as THREE.WebGLRenderTarget | null)?.dispose();
    this.spots = [];
    this.env?.dispose(); this.env = null;
    this.pool?.dispose(); this.pool = null;
    this.M.dispose();
    this.renderer.dispose();
    // Browsers keep only a few WebGL contexts: give this one back at once.
    try { if (!this.gone()) this.renderer.forceContextLoss(); } catch { /* not supported */ }
    c.remove();
    this.pickables = [];
    this.framedKey = ""; this.laidOut = "";
    this.T = null;
  }

  /** Studio reflections for metal and plastic; the scene also works without them. */
  private environment(): void {
    const T = this.T!;
    try {
      this.env?.dispose();
      const s = new T.Scene(), box = new T.BoxGeometry(1, 1, 1), mats: THREE.Material[] = [];
      const add = (color: number, k: number, pos: [number, number, number], size: [number, number, number], side: THREE.Side): void => {
        const m = new T.MeshBasicMaterial({ color: new T.Color(color).multiplyScalar(k), side }), o = new T.Mesh(box, m);
        o.position.set(...pos); o.scale.set(...size); mats.push(m); s.add(o);
      };
      add(0x59626c, 0.4, [0, 0, 0], [20, 12, 20], T.BackSide);
      add(0xffffff, 2.4, [0, 5.8, 0], [7, 0.2, 7], T.FrontSide);
      add(0xffffff, 1.8, [-9.8, 1, 3], [0.2, 5, 5], T.FrontSide);
      add(0xffffff, 1.4, [5, 1, 9.8], [6, 5, 0.2], T.FrontSide);
      const gen = new T.PMREMGenerator(this.renderer);
      this.env = gen.fromScene(s, 0.04);
      this.scene.environment = this.env.texture;
      gen.dispose(); box.dispose(); mats.forEach((m) => m.dispose());
    } catch { this.env = null; }
  }

  private readonly onLost = (e: Event): void => {
    e.preventDefault(); // allow the browser to restore it
    this.lost = true; this.host.lost();
    cancelAnimationFrame(this.raf); this.raf = 0;
  };
  private readonly onRestored = (): void => {
    this.lost = false;
    this.environment();
    this.renderer.shadowMap.needsUpdate = true;
    this.invalidate();
  };

  setVisible(v: boolean): void {
    if (v === this.visible) return;
    this.visible = v;
    if (v) this.invalidate(); else { cancelAnimationFrame(this.raf); this.raf = 0; this.flowing = false; this.controls.setActive(false); }
  }
  /** Text alternative of the picture. */
  describe(text: string): void {
    if (this.T && this.canvas.getAttribute("aria-label") !== text) this.canvas.setAttribute("aria-label", text);
  }

  resize(w: number, h: number): void {
    if (!this.T || w < 2 || h < 2) return;
    const first = this.screen.w < 2;
    this.screen = { w, h, top: TOOLBAR_PX };
    this.renderer.setPixelRatio(this.ratio());
    this.renderer.setSize(w, h, false);
    this.cam.aspect = w / h;
    this.labels.recompact(w < 560 || h < 310);
    if ((!this.touched || first) && this.spec) { this.move = null; this.orbit = presetView(this.mode, this.spec, this.screen); }
    this.invalidate();
  }
  private ratio(): number {
    const d = typeof devicePixelRatio === "number" ? devicePixelRatio : 1;
    return this.step >= 1 ? Math.min(1, d) : Math.min(2, d);
  }

  // ── content ─────────────────────────────────────────────────────────────────
  update(spec: Spec, opt: EngineOptions): void {
    const before = this.opt;
    this.spec = spec; this.opt = opt;
    if (!this.T) return;
    if (before.quality !== opt.quality) { this.step = opt.quality === "low" ? 3 : 0; this.slow = { n: 0, ms: 0 }; this.applyStep(); }
    const low = this.low(), geo = JSON.stringify([spec.tent, spec.baseY, spec.base, spec.net, low]);
    if (!this.tent || this.tent.key !== geo) {
      if (this.tent) { this.root.remove(this.tent.part.group); disposeTree(this.tent.part.group, this.M); }
      this.tent = { key: geo, part: buildTent(this.T, this.M, spec, low) };
      this.root.add(this.tent.part.group);
    }
    const ids = new Set(spec.items.map((i) => i.id)), tentKey = JSON.stringify(spec.tent);
    for (const id of [...this.built.keys()]) if (!ids.has(id)) this.drop(id);
    let shape = false;
    for (const next of spec.items) {
      let b = this.built.get(next.id);
      // What is being dragged stays where the pointer has it, whatever arrives from Home Assistant meanwhile.
      const held = this.drag && (this.drag.id === next.id || (next.tied && this.drag.id === next.of));
      const item = b && held ? { ...next, place: b.item.place } : next;
      const key = `${item.build}|${tentKey}|${low}`;
      if (b && b.key !== key) { this.drop(item.id); b = undefined; }
      if (!b) {
        const part = this.tryMake(item, low);
        part.group.userData.item = item.id;
        this.root.add(part.group);
        b = { item, part, key };
        this.built.set(item.id, b);
        shape = true;
        this.position(b, item.place);
      } else {
        const p = b.item.place, q = item.place;
        b.item = item;
        if (p.x !== q.x || p.y !== q.y || p.z !== q.z || p.ry !== q.ry) { this.position(b, q); shape = true; }
      }
    }
    this.decorate(low);
    if (shape) this.collectPickables();
    this.relink();
    if (this.selected && !ids.has(this.selected)) this.selected = null;
    this.live();
    const fk = `${geo}|${spec.items.map((i) => [i.id, i.model, i.look, i.gas?.bottles, i.gas?.kg].join(":")).join()}`;
    if (this.framedKey !== fk) {
      this.framedKey = fk;
      if (!this.touched) { this.move = null; this.orbit = presetView(this.mode, spec, this.screen); }
    }
    this.renderer.shadowMap.needsUpdate = true;
    this.invalidate();
  }

  /** Holiday decorations: along the top of the tent, and what plants and tank wear. */
  private decorate(low: boolean): void {
    const spec = this.spec!, name = spec.decor, key = name && JSON.stringify([name, spec.tent, low]);
    if ((this.decor?.key ?? "") !== key) {
      if (this.decor) { this.root.remove(this.decor.part.group); disposeTree(this.decor.part.group, this.M); }
      this.decor = null;
      // Decorations are the last thing that may break the picture.
      if (name) try { this.decor = { key, part: buildDecor(this.T!, this.M, spec, low) }; this.root.add(this.decor.part.group); } catch (e) { console.warn("spider-tent-3d-card: decorations", e); }
    }
    let plants = 0;
    for (const b of this.built.values()) {
      const on = name && wears(b.item) && (!b.item.pot || plants++ < MAX_DRESSED) ? `${name}|${low}` : "";
      if ((b.worn?.key ?? "") === on) continue;
      if (b.worn?.group) { b.worn.group.parent?.remove(b.worn.group); disposeTree(b.worn.group, this.M); }
      b.worn = undefined;
      if (!on || !name) continue;
      let group: THREE.Group | null = null;
      try { group = dress(this.T!, this.M, b.item, name, low); } catch (e) { console.warn("spider-tent-3d-card: decorations", e); }
      if (group) (b.part.hang ?? b.part.group).add(group);
      b.worn = { key: on, group };
    }
  }

  private low(): boolean {
    return this.step >= 3 || (this.spec?.items.length ?? 0) > 45;
  }

  /** One model that cannot be built must not take the rest of the tent with it. */
  private tryMake(item: Item, low: boolean): Part {
    try { return this.make(item, low); } catch (e) {
      console.warn(`spider-tent-3d-card: ${item.id}`, e);
      return { group: new this.T!.Group(), top: 10 };
    }
  }
  private make(item: Item, low: boolean): Part {
    const T = this.T!, M = this.M;
    const c: BuildCtx = { T, M, kit: () => new Kit(T, M, low), item, tent: this.spec!.tent, low };
    switch (item.kind) {
      case "pot": return buildPot(c, this.plants);
      case "light": return buildLight(c);
      case "fan": return buildFan(c);
      case "blower": return buildBlower(c);
      case "duct": return buildDuct(c);
      case "air": case "ppfd": return buildSensor(c);
      case "panel": return buildPanel(c, (slot) => this.spec?.items.find((i) => i.kind === "air" && i.devices[0]?.slot === slot)?.devices[0]);
      case "strip": return buildStrip(c);
      case "station": return buildStation(c);
      case "camera": return buildCamera(c);
      case "tank": return buildTank(c);
      case "bed": return buildBed(c);
      case "ring": return buildRing(c);
      case "decor": return buildPiece(c);
      default: return item.gas ? buildGas(c) : buildDevice(c);
    }
  }
  private drop(id: string): void {
    const b = this.built.get(id);
    if (!b) return;
    this.built.delete(id);
    b.part.dispose?.();
    this.root.remove(b.part.group);
    disposeTree(b.part.group, this.M);
  }
  private position(b: Built, p: Place): void {
    this.moves++;
    b.part.group.position.set(p.x, p.y, p.z);
    b.part.group.rotation.y = p.ry;
    b.part.moved?.(p);
  }
  private collectPickables(): void {
    this.pickables = [];
    for (const { part } of this.built.values()) {
      part.group.traverse((o) => {
        for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p.userData.nopick) return;
        if ((o as THREE.Mesh).isMesh) this.pickables.push(o);
      });
    }
  }
  private relink(): void {
    const spec = this.spec!;
    for (const { item, part } of this.built.values()) { const of = item.of && this.built.get(item.of); if (of) part.follow?.(of.item.place); }
    const near = (id: string) => { const p = this.built.get(id)?.item.place; return p ? [p.x, p.y, p.z].map(Math.round) : 0; };
    const key = JSON.stringify([spec.links.map((l) => [l.from, l.to, l.kind, l.device, l.low, l.at, near(l.from), near(l.to), this.built.get(l.to)?.item.pot?.r, this.built.get(l.to)?.item.pot?.h]), spec.tent.w, spec.tent.d, this.low()]);
    if (this.links?.key === key) return;
    if (this.links) { this.root.remove(this.links.l.group); this.links.l.dispose(); }
    this.links = { key, l: buildLinks(this.T!, this.M, { ...spec, items: spec.items.map((i) => this.built.get(i.id)?.item ?? i) }, this.low()) };
    this.root.add(this.links.l.group);
  }

  /** Is water or air on its way in this hose or pipe? */
  private runs(l: Link): boolean {
    const on = (b: Built | undefined) => { const d = b?.item.devices[0]; return !!d?.on && !d.offline; };
    return l.device === PUMPS ? [...this.built.values()].some((b) => b.item.model === "pump" && on(b)) : on(this.built.get(l.device));
  }
  /** Live values: devices, hoses, wind, labels, lights. */
  private live(): void {
    const spec = this.spec!, drip = new Map<string, boolean>(), water = new Set<string>(), air = new Set<string>();
    for (const z of this.links!.l.hoses) {
      const run = this.runs(z.link);
      z.on(run);
      if (run) for (const id of z.to) (z.link.kind === "air" ? air : water).add(id);
      for (const id of z.over) drip.set(id, run || drip.get(id) === true);
    }
    const tank = this.built.has("tank");
    for (const { item, part } of this.built.values()) {
      const u = part.group.userData;
      if (item.kind === "pot") { u.hosed = drip.has(item.id); u.wet = drip.get(item.id) === true; u.wind = this.windAt(item.place); }
      u.air = air.has(item.id); u.run = water.has(item.id);
      part.set?.(item.devices);
      // The level sensor stands in the tank; without one, in the water the roots are in.
      if (item.kind === "tank" || !tank) part.level?.(this.opt.tankLevel); else part.level?.(null);
    }
    const ids = new Set<string>();
    if (this.opt.labels) for (const i of spec.items) { const t = this.host.label(i); if (t) { ids.add(i.id); this.labels.set(i.id, t); } }
    this.labels.keep(ids);
    this.setupSpots();
    this.shadeRoom();
  }

  /** Push on a plant: fans that point at it, nearby and fast, count most. */
  private windAt(p: Place): [number, number] {
    let x = 0, z = 0;
    for (const { item, part } of this.built.values()) {
      const d = item.devices[0];
      if (item.kind !== "fan" || !d?.on) continue;
      const [ax, az] = (part as FanPart).aim(), dx = p.x - item.place.x, dz = p.z - item.place.z, dist = Math.hypot(dx, dz) || 1;
      const front = Math.max(0, (dx * ax + dz * az) / dist), f = front * front * d.level * Math.max(0, 1.2 - dist / 190);
      x += ax * f; z += az * f;
    }
    return [x, z];
  }

  // ── light ───────────────────────────────────────────────────────────────────
  private fixtures(): { place: Place; part: LightPart }[] {
    return [...this.built.values()].filter((b) => b.item.kind === "light").map((b) => ({ place: b.item.place, part: b.part as LightPart }));
  }
  private setupSpots(): void {
    const T = this.T!, f = this.fixtures(), n = Math.min(MAX_SPOTS, f.length);
    while (this.spots.length > n) { const s = this.spots.pop()!; this.root.remove(s, s.target); (s.shadow?.map as THREE.WebGLRenderTarget | null)?.dispose(); }
    while (this.spots.length < n) {
      const s = new T.SpotLight(srgb(T, 0xffefd8), 0, 0, 1.12, 0.75, 1);
      if (!this.spots.length) { s.shadow.mapSize.set(1024, 1024); s.shadow.bias = -0.0006; s.shadow.normalBias = 0.02; s.shadow.radius = 3; }
      this.spots.push(s); this.root.add(s, s.target);
    }
    const shadows = this.step < 2;
    this.spots.forEach((s, i) => {
      // With more fixtures than real lights, each one stands for its share of them.
      const mine = f.filter((_, k) => k % n === i), p = mine[0].place;
      s.position.set(p.x, p.y - 3, p.z); s.target.position.set(p.x, 0, p.z);
      s.castShadow = shadows && i === 0;
      s.shadow.camera.near = 0.05; s.shadow.camera.far = Math.max(1, this.spec!.tent.h / 100 + 1);
    });
    this.paintSpots();
  }
  private paintSpots(): void {
    const f = this.fixtures(), n = this.spots.length;
    let sum = 0;
    this.spots.forEach((s, i) => {
      const mine = f.filter((_, k) => k % n === i), g = mine.reduce((a, b) => a + b.part.glow(), 0) / mine.length;
      sum += g;
      s.intensity = (g * 1.05) / Math.sqrt(n);
    });
    const lit = n ? sum / n : 0;
    this.M.glow(lit);
    this.hemi.intensity = (this.opt.dark ? 0.3 : 0.45) + lit * 0.16;
    this.key.intensity = 0.5 + lit * 0.05;
  }
  private shadeRoom(): void {
    const m = this.ground.material as THREE.MeshBasicMaterial;
    m.color.setHex(this.opt.dark ? 0x000000 : 0x1c2a38);
    m.opacity = this.opt.dark ? 0.5 : 0.3;
    let x0 = -this.spec!.tent.w / 2, x1 = -x0, z0 = -this.spec!.tent.d / 2, z1 = -z0;
    for (const { item: { place: p } } of this.built.values()) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
    this.ground.position.set((x0 + x1) / 2, -0.6, (z0 + z1) / 2);
    this.ground.scale.set((x1 - x0) * 1.7 + 60, (z1 - z0) * 1.7 + 60, 1);
  }

  // ── view ────────────────────────────────────────────────────────────────────
  setView(m: ViewMode): void {
    this.mode = m; this.spinning = false;
    this.glide();
  }
  reset(): void {
    this.spinning = false;
    this.glide();
  }
  private glide(): void {
    this.touched = false;
    if (this.spec) this.move = { from: this.orbit, to: presetView(this.mode, this.spec, this.screen), t0: now(), ms: this.calm ? 1 : 650 };
    this.host.view(); this.invalidate();
  }
  toggleSpin(): void {
    this.spinning = !this.spinning;
    if (this.spinning && this.mode !== "3d") { this.mode = "3d"; this.glide(); this.spinning = true; }
    this.host.view(); this.invalidate();
  }
  setEditing(on: boolean): void {
    this.editing = on; this.drag = null;
    if (on) this.spinning = false;
    if (this.T) this.canvas.style.touchAction = on ? "none" : "";
    this.invalidate();
  }
  select(id: string | null): void {
    this.selected = id && this.built.has(id) ? id : null;
    this.invalidate();
  }

  // ── picking and dragging ────────────────────────────────────────────────────
  private local(e: { clientX: number; clientY: number }): [number, number] {
    const r = this.canvas.getBoundingClientRect();
    return r.width && r.height ? [((e.clientX - r.left) * this.screen.w) / r.width, ((e.clientY - r.top) * this.screen.h) / r.height] : [0, 0];
  }
  /** The item under a pixel. Fan grilles, stems and hoses are thin: with nothing right there, look `reach` pixels around. */
  pick(x: number, y: number, reach = 0): { id: string; y: number } | null {
    if (!this.T) return null;
    const ray = new this.T.Raycaster();
    ray.layers.enable(SHADE_LAYER);
    this.syncCamera();
    this.cam.updateMatrixWorld(); this.root.updateMatrixWorld(true);
    for (const [i, k] of reach ? PICK_AROUND : [[0, 0]]) {
      ray.setFromCamera({ x: ((x + i * reach) / this.screen.w) * 2 - 1, y: 1 - ((y + k * reach) / this.screen.h) * 2 }, this.cam);
      for (const h of ray.intersectObjects(this.pickables, false)) {
        let o: THREE.Object3D | null = h.object, seen = true;
        while (o && !o.userData.item) { if (!o.visible) seen = false; o = o.parent; }
        if (o && seen) return { id: String(o.userData.item), y: h.point.y };
      }
    }
    return null;
  }
  private tap(x: number, y: number, reach = TOUCH_REACH): void {
    const id = this.pick(x, y, reach)?.id;
    // Only when arranging is a duct a thing of its own; else it stands for its fan.
    this.select((id && !this.editing && this.built.get(id)?.item.of) || id || null);
    this.host.select(this.selected);
  }
  private downAt: [number, number] | null = null;
  private dragged = false;

  private readonly onDown = (e: PointerEvent): void => {
    this.downAt = [e.clientX, e.clientY]; this.dragged = false;
    if (!this.editing || !e.isPrimary || (e.pointerType === "mouse" && e.button !== 0)) return;
    const [x, y] = this.local(e), hit = this.pick(x, y, e.pointerType === "mouse" ? MOUSE_REACH : TOUCH_REACH), b = hit && this.built.get(hit.id);
    if (!hit || !b || !b.item.moves.xz) return;
    const p = b.item.place, flat = screenRay(basisOf(this.orbit), this.screen, x, y).d[1] > -MIN_SLOPE, g = this.dragPoint(x, y, hit.y, p, flat);
    this.select(hit.id); this.host.select(hit.id);
    if (!g) return;
    e.stopImmediatePropagation(); e.preventDefault();
    try { this.canvas.setPointerCapture(e.pointerId); } catch { /* synthetic event */ }
    this.drag = { id: hit.id, pid: e.pointerId, dx: p.x - g[0], dz: p.z - g[1], y: hit.y, moved: false, start: { ...p }, flat };
  };
  /**
   * Floor position [x, z] in cm a pixel stands for while dragging: under the pointer when
   * the view looks down on the item. Seen (almost) from the side that point would jump by
   * metres per pixel, so there up and down move it away and nearer at a steady pace.
   */
  private dragPoint(x: number, y: number, height: number, from: Place, flat: boolean): [number, number] | null {
    const b = basisOf(this.orbit);
    if (!flat) { const g = hitPlaneY(screenRay(b, this.screen, x, y), height); return g && [g[0] * 100, g[2] * 100]; }
    const k = pixelWorld(b, this.screen, project(b, this.screen, [from.x / 100, height, from.z / 100]).depth) * 100, n = Math.hypot(b.f[0], b.f[2]) || 1, away = ((this.screen.h - y) * k * 1.5) / n;
    return [b.r[0] * x * k + b.f[0] * away, b.r[2] * x * k + b.f[2] * away];
  }
  private readonly onMove = (e: PointerEvent): void => {
    if (this.downAt && Math.hypot(e.clientX - this.downAt[0], e.clientY - this.downAt[1]) > 5) this.dragged = true;
    const d = this.drag;
    if (!d || d.pid !== e.pointerId) return;
    e.stopImmediatePropagation(); e.preventDefault();
    if (!this.dragged) return;
    const g = this.dragPoint(...this.local(e), d.y, d.start, d.flat), b = this.built.get(d.id);
    if (!g || !b || !this.spec) return;
    const lim = (v: number, half: number) => Math.round(Math.max(-half - 300, Math.min(half + 300, v)));
    d.moved = true;
    this.place(d.id, { ...b.item.place, x: lim(g[0] + d.dx, this.spec.tent.w / 2), z: lim(g[1] + d.dz, this.spec.tent.d / 2) });
  };
  private readonly onUp = (e: PointerEvent): void => {
    const d = this.drag;
    if (!d || d.pid !== e.pointerId) return;
    e.stopImmediatePropagation();
    this.drag = null;
    const b = this.built.get(d.id);
    if (!b) return;
    if (e.type === "pointercancel") this.place(d.id, d.start);
    else if (d.moved) this.host.placed(d.id, { ...b.item.place });
  };
  private readonly onClick = (e: MouseEvent): void => {
    // Mouse: a click (no drag) selects; touch taps come through the controls.
    if (this.dragged || (e as PointerEvent).pointerType === "touch") return;
    const at = this.local(e);
    // While arranging, what can be moved is picked on press; a click beside it lets go.
    const hit = this.editing ? this.pick(...at, MOUSE_REACH) : null;
    if (!hit || !this.built.get(hit.id)?.item.moves.xz) this.tap(...at, MOUSE_REACH);
  };
  /** Move an item now (drag, sliders); the caller saves it. */
  place(id: string, p: Place): void {
    const b = this.built.get(id);
    if (!b) return;
    b.item = { ...b.item, place: p };
    this.position(b, p);
    for (const q of this.built.values()) if (q.item.of === id && q.item.tied) { q.item = { ...q.item, place: ductHome(p, this.spec!.tent, q.item.mouth) }; this.position(q, q.item.place); }
    this.linksDirty = true;
    if (b.item.kind === "light") this.setupSpots();
    this.invalidate();
  }

  // ── drawing ─────────────────────────────────────────────────────────────────
  invalidate(): void {
    this.dirty = true;
    this.schedule();
  }
  private schedule(): void {
    if (this.raf || !this.T || !this.visible || this.lost) return;
    this.raf = requestAnimationFrame(this.loop);
  }
  private animated(): boolean {
    if (this.calm) return false;
    for (const b of this.built.values()) if (b.part.busy?.()) return true;
    return (!!this.decor?.part.falls && this.opt.air) || !!this.links?.l.hoses.some((z) => z.busy());
  }
  private readonly loop = (): void => {
    this.raf = 0;
    if (!this.T || !this.visible || this.lost || !this.spec) return;
    const t = now(), hurry = this.dirty || !!this.move || this.spinning || !!this.drag || t < this.fastUntil;
    const gap = this.move || this.drag || this.spinning || t < this.fastUntil ? 15 : this.step >= 3 ? 64 : 31;
    const run = this.animated(), blink = !run && !this.calm && !!this.decor;
    if (hurry || run || blink) {
      if (t - this.lastDraw >= (hurry || run ? gap : BLINK_MS)) {
        // A context can vanish in the middle of a frame, before its event arrives; three.js throws then.
        try { this.draw(t); } catch (e) {
          if (!this.gone()) console.error("spider-tent-3d-card:", e);
          return; // the next change or the restored context starts it again
        }
        // The pauses between blinking lamps are not a sign of a slow device.
        this.flowing = !blink;
      }
      this.schedule();
    } else this.flowing = false;
  };

  private gone(): boolean {
    return this.renderer.getContext().isContextLost();
  }

  /** Draw one frame now (also used by the tests). */
  draw(t = now()): void {
    if (!this.T || !this.spec || this.gone()) return;
    const dt = Math.min(0.1, Math.max(0, (t - this.lastTick) / 1000));
    this.lastTick = t; this.lastDraw = t; this.dirty = false;
    // With reduced motion, values jump to their end state and nothing loops.
    this.clock += this.calm ? 0 : dt;
    let draught = 0;
    for (const b of this.built.values()) if (b.item.kind === "blower") draught = Math.max(draught, b.item.devices[0]?.level ?? 0);
    const f: Frame = { t: this.clock, dt: this.calm ? 10 : dt, air: this.opt.air && !this.calm, draught };
    for (const b of this.built.values()) b.part.tick?.(f);
    for (const z of this.links?.l.hoses ?? []) z.tick(f.t, f.dt);
    this.decor?.part.tick(f);
    this.paintSpots();
    if (this.linksDirty) { this.linksDirty = false; this.relink(); for (const z of this.links!.l.hoses) z.on(this.runs(z.link)); }
    if (this.move) {
      const q = Math.min(1, (t - this.move.t0) / this.move.ms);
      this.orbit = lerpOrbit(this.move.from, this.move.to, ease(q));
      if (q >= 1) this.move = null;
    }
    if (this.spinning) this.orbit = { ...this.orbit, yaw: this.orbit.yaw + dt * 0.22 };
    this.syncCamera();
    const eye = eyeOf(this.orbit);
    this.tent?.part.view(eye[0] * 100, eye[1] * 100, eye[2] * 100);
    this.focus(eye);
    this.outline();
    if (t - this.lastShadow > 160 || this.drag) { this.lastShadow = t; this.renderer.shadowMap.needsUpdate = this.step < 2; }
    this.renderer.render(this.scene, this.cam);
    this.layoutLabels();
    this.measure(t);
  }
  /** Plants are drawn in full only from where the difference can be seen. */
  private focus([ex, ey, ez]: readonly number[]): void {
    const r = this.ratio(), px = (this.screen.h * r) / (2 * Math.tan((this.orbit.fov * Math.PI) / 360)) / Math.sqrt(Math.max(1, r)), t0 = now();
    let more = false;
    for (const { item: { place: p }, part: { close: c } } of this.built.values()) {
      if (!c) continue;
      const y = Math.max(p.y + c.from, Math.min(p.y + c.to, ey * 100)), d = Math.hypot(ex * 100 - p.x, ey * 100 - y, ez * 100 - p.z) - c.r;
      if (!c.show(px > CLOSE * Math.max(1, d), now() - t0 < MAKE_MS)) more = true;
    }
    if (more) this.invalidate();
  }
  private syncCamera(): void {
    const eye = eyeOf(this.orbit), [near, far] = clipPlanes(this.orbit, this.box());
    this.cam.position.set(...eye);
    this.cam.fov = this.orbit.fov; this.cam.near = near; this.cam.far = far + 12;
    this.cam.lookAt(...this.orbit.target);
    this.cam.updateProjectionMatrix();
  }
  private layoutLabels(): void {
    // Nothing to do while the view, the texts and what they belong to stay as they are.
    const o = this.orbit, key = [o.yaw, o.pitch, o.dist, o.fov, ...o.target, this.screen.w, this.screen.h, this.labels.version, this.moves].join();
    if (key === this.laidOut) return;
    this.laidOut = key;
    const b = basisOf(this.orbit);
    this.labels.layout((id) => {
      const x = this.built.get(id);
      if (!x) return null;
      const p = x.item.place, pot = x.item.pot;
      // The readings of a bucket stand beside it: over it they would hide the water.
      const [sx, sz] = x.part.side ?? (pot && x.item.devices[0]?.kind === "water" ? [-pot.r - 20, 0] : [0, 0]);
      return project(b, this.screen, [(p.x + sx) / 100, (p.y + x.part.top) / 100, (p.z + sz) / 100]);
    }, { w: this.screen.w, h: this.screen.h, top: TOOLBAR_PX });
  }
  private outline(): void {
    const b = this.selected ? this.built.get(this.selected) : undefined;
    this.frame.visible = !!b;
    if (!b || !this.T) return;
    const box = new this.T.Box3(), one = new this.T.Box3();
    b.part.group.updateMatrixWorld(true);
    b.part.group.traverse((o) => {
      const g = (o as THREE.Mesh).geometry;
      for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p.userData.nopick) return;
      if (!(o as THREE.Mesh).isMesh || !g) return;
      if (!g.boundingBox) g.computeBoundingBox();
      box.union(one.copy(g.boundingBox!).applyMatrix4(o.matrixWorld));
    });
    if (box.isEmpty()) { this.frame.visible = false; return; }
    const c = box.getCenter(new this.T.Vector3()).multiplyScalar(100), s = box.getSize(new this.T.Vector3()).multiplyScalar(100);
    this.frame.position.copy(c); this.frame.scale.set(s.x + 2, s.y + 2, s.z + 2);
  }

  // ── staying fluid ───────────────────────────────────────────────────────────
  private prev = 0;
  /** Frames follow each other without a pause (only then their spacing says anything). */
  private flowing = false;
  private measure(t: number): void {
    const ms = t - this.prev;
    this.prev = t;
    if (this.opt.quality !== "auto" || this.step >= 3 || !this.flowing || ms <= 0 || ms > 1000) return;
    this.slow.n++; this.slow.ms += ms;
    if (this.slow.n < 45) return;
    const avg = this.slow.ms / this.slow.n;
    this.slow = { n: 0, ms: 0 };
    if (avg > 60) { this.step = (this.step + 1) as Step; this.applyStep(); if (this.step >= 3) this.update(this.spec!, this.opt); }
  }
  private applyStep(): void {
    if (!this.T) return;
    this.renderer.setPixelRatio(this.ratio());
    this.renderer.setSize(this.screen.w, this.screen.h, false);
    if (this.spots[0]) this.spots[0].castShadow = this.step < 2;
    this.renderer.shadowMap.needsUpdate = true;
  }
  /** For the tests and the visual check. */
  stats(): { items: number; calls: number; triangles: number; geometries: number; step: number } {
    const i = this.renderer.info;
    return { items: this.built.size, calls: i.render.calls, triangles: i.render.triangles, geometries: i.memory.geometries, step: this.step };
  }
}

const now = (): number => performance.now();

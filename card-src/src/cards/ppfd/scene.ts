// The PPFD card's three.js view: renderer, camera (preset views, gestures,
// animated transitions), frame scheduling, HTML labels, the probe, GPU clean-up.
//
// Frames are drawn on demand only: when the content or the camera changed (or a
// view transition runs), only while the View tab is shown and the card is
// visible. Everything the GPU holds is freed on detach (test/component/ppfd).

import { loc } from "../../core/i18n";
import {
  basisOf, canopyHit, clipPlanes, EDGE_PITCH, ease, lerpOrbit, mul, pixelWorld, presetOrbit, project, sub, TOOLBAR_PX, TOPDOWN_PITCH,
  type Orbit, type SceneBox, type Screen, type Vec3, type ViewMode,
} from "./camera";
import { PpfdControls, type HintKind } from "./controls";
import { gridPoints, gridStep, probePpfd, type Field } from "./lightmap";
import { PinOverlay, pinRect, type Placed, type Rect } from "./overlay";
import {
  buildScene, disposeTree, GROUP_KEYS, sceneBox, type Built, type GroupKey, type PlacedSprite, type Pin, type SceneInput, type SpriteLabel,
  type SpriteStyle,
} from "./scene-build";
import { paletteOf } from "./scene-parts";
import type { CameraObject, Object3D, Renderer, SceneObject, ThreeLib } from "./three";

/** Size before the container was measured. */
export const DEFAULT_SIZE: Screen = { w: 400, h: 300 };
/** Preset view transitions (0 with prefers-reduced-motion). */
export const VIEW_MS = 420;
/** How long the click / touch hints stay. */
export const HINT_MS = 1800;
const UNIT = "μmol/m²/s";

export interface SceneUi {
  /** Toolbar / hint / activation state changed: re-render the card. */
  changed(): void;
}

interface Tween { from: Orbit; to: Orbit; t0: number; ms: number }

export class PpfdScene {
  private T: ThreeLib | null = null;
  private scene: SceneObject | null = null;
  private camera: CameraObject | null = null;
  private renderer: Renderer | null = null;
  private overlay: PinOverlay | null = null;
  private readonly controls = new PpfdControls({
    orbit: () => this.orbit(),
    mode: () => this.viewMode,
    box: () => this.box(),
    screen: () => this.size,
    setOrbit: (o) => this.setOrbit(o),
    reset: () => this.reset(),
    probe: (x, y) => this.probe(x, y),
    unprobe: () => this.unprobe(),
    hint: (k) => this.showHint(k),
    activeChanged: () => this.ui.changed(),
  });
  private raf = 0;
  private size: Screen = { ...DEFAULT_SIZE };
  private readonly groups: Partial<Record<GroupKey, Object3D | null>> = {};
  private sprites: PlacedSprite[] = [];
  private poles: Built["poles"] = [];
  private footprint: Object3D | null = null;
  private pins: Pin[] = [];
  private field: Field | null = null;
  private sbox: SceneBox | null = null;
  private dirty = true;
  private needRender = true;
  private active = true;
  private visible = true;
 /** The camera; kept across detach/attach. */
  private cam: Orbit | null = null;
  private viewMode: ViewMode = "3d";
  /** The user moved the camera: rebuilds no longer re-frame the preset. */
  private userMoved = false;
  /** Re-frame on the next rebuild (new config). */
  private fitDone = false;
  private tween: Tween | null = null;
  private grid = false;
  private probeAt: { x: number; z: number } | null = null;
  private hintKind: HintKind | null = null;
  private hintT: ReturnType<typeof setTimeout> | undefined;
  private font = "sans-serif";

  constructor(private readonly input: () => SceneInput, private readonly ui: SceneUi = { changed: () => {} }) {}

  get attached(): boolean {
    return !!this.renderer;
  }
  /** Frames requested so far but not yet run (tests). */
  get framePending(): boolean {
    return this.raf !== 0;
  }
  get mode(): ViewMode {
    return this.viewMode;
  }
  get gridOn(): boolean {
    return this.grid;
  }
  get interactive(): boolean {
    return this.controls.active;
  }
  get hint(): HintKind | null {
    return this.hintKind;
  }
  /** Current camera (tests). */
  get orbitNow(): Orbit | null {
    return this.cam;
  }
  /** Texts of the visible HTML labels (tests). */
  labelTexts(kind?: Pin["kind"]): string[] {
    return this.overlay?.visibleTexts(kind) ?? [];
  }

 /** Build the view on `canvas` and draw the first frame at once. */
  attach(T: ThreeLib, canvas: HTMLCanvasElement, stage: HTMLElement, overlayRoot: HTMLElement, w: number, h: number): void {
    if (this.renderer) return;
    this.T = T;
    this.size = { w: Math.round(w) || DEFAULT_SIZE.w, h: Math.round(h) || DEFAULT_SIZE.h };
    try { this.font = getComputedStyle(stage).fontFamily || "sans-serif"; } catch { /* no styles */ }
    const scene = this.scene = new T.Scene();
    this.camera = new T.PerspectiveCamera(34, this.size.w / this.size.h, 0.01, 40);
    const renderer = this.renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(this.size.w, this.size.h, false);
    renderer.setClearColor?.(0x000000, 0);
    scene.add(new T.HemisphereLight(0xffffff, 0x3a3f48, 0.85));
    scene.add(new T.AmbientLight(0xffffff, 0.2));
    const sun = new T.DirectionalLight(0xffffff, 0.55);
    sun.position.set(2.5, 5, 3.5);
    scene.add(sun);
    this.overlay = new PinOverlay(overlayRoot);
    this.controls.attach(canvas, stage);
    this.dirty = true;
    this.needRender = true;
    this.frame();
  }

  /** Full teardown: stop frames, drop listeners and labels, free geometries, materials, textures and the renderer. */
  detach(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.controls.detach();
    clearTimeout(this.hintT);
    this.hintT = undefined;
    this.hintKind = null;
    this.tween = null;
    for (const k of GROUP_KEYS) this.remove(k);
    this.sprites = [];
    this.poles = [];
    this.footprint = null;
    this.overlay?.clear();
    this.overlay = null;
    this.probeAt = null;
    if (this.renderer) {
      try { this.renderer.dispose(); } catch { /* ignore */ }
    }
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.ui.changed(); // no longer active, no hint
  }

  /** The scene content changed: rebuild on the next frame. */
  markDirty(): void {
    this.dirty = true;
    this.schedule();
  }
  /** Only the picture must be redrawn (camera moved, view shown again). */
  markRender(): void {
    this.needRender = true;
    this.schedule();
  }
  /** A new config: frame the tent again on the next rebuild. */
  resetFit(): void {
    this.fitDone = false;
    this.userMoved = false;
  }
  /** The View tab is shown (the canvas stays in the DOM, hidden, on the Settings tab). */
  setActive(on: boolean): void {
    if (on === this.active) return;
    this.active = on;
    if (on) this.markRender();
    else { this.cancel(); this.controls.setActive(false); }
  }
  /** The card is on screen. */
  setVisible(on: boolean): void {
    if (on === this.visible) return;
    this.visible = on;
    if (on) this.schedule();
    else { this.cancel(); this.controls.setActive(false); }
  }
  /** Container size changed. */
  resize(w: number, h: number): void {
    const W = Math.round(w), H = Math.round(h);
    if (!this.renderer || !this.camera || W < 1 || H < 1 || (W === this.size.w && H === this.size.h)) return;
    this.size = { w: W, h: H };
    this.renderer.setSize(W, H, false);
    if (!this.userMoved && this.sbox) { this.cam = presetOrbit(this.viewMode, this.sbox, this.frameScreen()); this.tween = null; }
    this.markRender();
  }

  /** The viewport for the preset framing: the toolbar band at the top stays clear of the scene. */
  private frameScreen(): { w: number; h: number; top: number } {
    return { ...this.size, top: TOOLBAR_PX };
  }

 // ── views ─────────────────────────────────────────────────────────────────
  /** Switch to a preset view (animated). */
  setView(mode: ViewMode): void {
    this.viewMode = mode;
    this.userMoved = false;
    this.animateTo(this.sbox ? presetOrbit(mode, this.sbox, this.frameScreen()) : null);
    this.ui.changed();
  }
  /** Back to the current preset (the 3D view after a free orbit). */
  reset(): void {
    this.setView(this.viewMode);
  }
  toggleGrid(): void {
    this.grid = !this.grid;
    this.markRender();
    this.ui.changed();
  }

  private animateTo(to: Orbit | null): void {
    if (!to) { this.markRender(); return; }
    const reduce = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!this.cam || reduce || !this.renderer) { this.cam = to; this.tween = null; }
    else this.tween = { from: this.cam, to, t0: performance.now(), ms: VIEW_MS };
    this.markRender();
  }

 // ── camera / probe (the controls' host) ─────────────────────────────────────
  orbit(): Orbit {
    return this.cam ?? presetOrbit(this.viewMode, this.box(), this.frameScreen());
  }
  box(): SceneBox {
    return this.sbox ?? sceneBox(this.input());
  }
  setOrbit(o: Orbit): void {
    this.tween = null;
    this.cam = o;
    this.userMoved = true;
    this.markRender();
  }
  probe(sx: number, sy: number): void {
    const hit = canopyHit(this.orbit(), this.size, sx, sy, this.box());
    if (!hit) { this.unprobe(); return; }
    this.probeAt = { x: hit[0], z: hit[1] };
    this.markRender();
  }
  unprobe(): void {
    if (!this.probeAt) return;
    this.probeAt = null;
    this.overlay?.hideProbe();
  }
  showHint(kind: HintKind | null): void {
    clearTimeout(this.hintT);
    this.hintT = undefined;
    if (kind === "click" || kind === "touch") {
      this.hintT = setTimeout(() => { this.hintT = undefined; this.showHint(null); }, HINT_MS);
    }
    if (kind === this.hintKind) return;
    this.hintKind = kind;
    this.ui.changed();
  }

 // ── frames ────────────────────────────────────────────────────────────────
  private cancel(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private schedule(): void {
    if (this.raf || !this.renderer || !this.active || !this.visible) return;
    if (!this.dirty && !this.needRender && !this.tween) return;
    this.raf = requestAnimationFrame(this.frame);
  }

  private readonly frame = (): void => {
    this.raf = 0;
    const { renderer, scene, camera } = this;
    if (!renderer || !scene || !camera || !this.active || !this.visible) return;
    if (this.dirty) { this.dirty = false; this.rebuild(); this.needRender = true; }
    if (this.tween) {
      const tw = this.tween;
      const t = Math.min(1, (performance.now() - tw.t0) / tw.ms);
      this.cam = t >= 1 ? tw.to : lerpOrbit(tw.from, tw.to, ease(t));
      if (t >= 1) this.tween = null;
      this.needRender = true;
    }
    if (this.needRender) {
      this.needRender = false;
      this.updCam();
      renderer.render(scene, camera);
      this.layoutLabels();
    }
    if (this.tween) this.schedule();
  };

  private updCam(): void {
    const camera = this.camera;
    if (!camera) return;
    const o = this.orbit();
    const b = basisOf(o);
    camera.position.set(b.eye[0], b.eye[1], b.eye[2]);
    camera.lookAt(o.target[0], o.target[1], o.target[2]);
    const [near, far] = clipPlanes(o, this.box());
    camera.fov = o.fov;
    camera.aspect = this.size.w / this.size.h;
    camera.near = near;
    camera.far = far;
    camera.updateProjectionMatrix();
 // Top-down: the map is the picture; fixture, cone and height line give way (the outline stays).
    const top = o.pitch > TOPDOWN_PITCH;
    for (const k of ["li", "bm", "hl"] as const) { const g = this.groups[k]; if (g) g.visible = !top; }
    if (this.footprint) this.footprint.visible = top;
 // The corner pole right in front of the camera would cut through the canopy: hide it.
    const ds = this.poles.map((p) => Math.hypot(p.x - b.eye[0], p.z - b.eye[2]));
    const order = ds.map((d, i) => [d, i]).sort((x, y) => x[0] - y[0]);
    const box = this.box(), gap = 0.12 * Math.max(box.tW, box.tL);
    this.poles.forEach((p, i) => { p.obj.visible = !(top ? false : order.length > 1 && i === order[0][1] && order[1][0] - order[0][0] > gap); });
 // Text sprites keep their pixel size; "bottom" ones stand on their point.
    for (const s of this.sprites) {
      const at = this.spriteAnchor(s, b);
      const k = pixelWorld(b, this.size, project(b, this.size, at).depth);
      s.obj.scale.set(s.w * k, s.h * k, 1);
 // A dimension label sits left of its line (its centre half a label width plus a gap to the left).
      const p = s.anchor === "dim" ? sub(at, mul(b.r, (s.w / 2 + 8) * k)) : at;
      s.obj.position.set(p[0], p[1] + (s.anchor === "bottom" ? (s.h * k) / 2 : 0), p[2]);
    }
  }

  /** Where a sprite is anchored this frame: a dimension label at its line's middle, or above it when short. */
  private spriteAnchor(s: PlacedSprite, b: ReturnType<typeof basisOf>): Vec3 {
    if (s.anchor !== "dim" || !s.to) return s.at;
    const a = project(b, this.size, s.at), e = project(b, this.size, s.to);
    if (Math.hypot(a.x - e.x, a.y - e.y) >= s.h * 3) return [(s.at[0] + s.to[0]) / 2, (s.at[1] + s.to[1]) / 2, (s.at[2] + s.to[2]) / 2];
    const k = pixelWorld(b, this.size, a.depth);
    return [s.at[0], s.at[1] + (s.h / 2 + 4) * k, s.at[2]];
  }

  /** The sprite's group is shown in the current view. */
  private spriteShown(s: PlacedSprite): boolean {
    const g = this.groups[s.group];
    return (!g || g.visible !== false) && s.obj.visible !== false;
  }

  /** Project the HTML labels, the value grid and the probe for the current camera. */
  private layoutLabels(): void {
    const ov = this.overlay, field = this.field;
    if (!ov || !field) return;
    const o = this.orbit(), b = basisOf(o), s = this.size, box = this.box();
    const blocked: Rect[] = [];
    for (const sp of this.sprites) {
      const p = project(b, s, this.spriteAnchor(sp, b));
      if (!p.inFront || !this.spriteShown(sp)) continue;
      blocked.push(sp.anchor === "bottom" ? { x: p.x - sp.w / 2, y: p.y - sp.h, w: sp.w, h: sp.h }
        : sp.anchor === "dim" ? { x: p.x - sp.w - 8, y: p.y - sp.h / 2, w: sp.w, h: sp.h }
          : { x: p.x - sp.w / 2, y: p.y - sp.h / 2, w: sp.w, h: sp.h });
    }
    const showGrid = this.grid && this.viewMode === "top";
    const edge = o.pitch < EDGE_PITCH;
    let pins = this.pins.filter((p) => !((showGrid || edge) && p.kind === "contour"));
    if (showGrid) {
      const c = project(b, s, [0, box.canopyY, 0]);
      const step = gridStep(1 / pixelWorld(b, s, c.depth));
      pins = pins.concat(gridPoints(field, step).map(([x, z], i): Pin => ({
        key: `g${i}`, at: [x, box.canopyY, z], text: String(probePpfd(field, x, z)), kind: "grid", prio: 0,
      })));
    }
    const placed: Placed[] = pins.map((pin) => {
      const p = project(b, s, pin.at);
      if (pin.kind !== "dim") return { pin, x: p.x, y: p.y, ok: p.inFront };
      if (pin.edge) {
        const a = project(b, s, pin.edge[0]), e = project(b, s, pin.edge[1]);
        if (Math.hypot(a.x - e.x, a.y - e.y) < 48) return { pin, x: p.x, y: p.y, ok: false };
      }
 // Tent size labels sit just outside the edge they measure, whatever the view.
      const c = project(b, s, [0, pin.at[1], 0]);
      const dx = p.x - c.x, dy = p.y - c.y, l = Math.hypot(dx, dy) || 1;
      const r = pinRect(pin, 0, 0);
      const shift = (Math.abs(dx / l) * r.w) / 2 + (Math.abs(dy / l) * r.h) / 2 + 4;
      return { pin, x: p.x + (dx / l) * shift, y: p.y + (dy / l) * shift, ok: p.inFront && c.inFront };
    });
    ov.place(placed, s.w, s.h, blocked);
    this.layoutProbe();
  }

  private layoutProbe(): void {
    const ov = this.overlay, field = this.field, pa = this.probeAt;
    if (!ov || !field) return;
    if (!pa) { ov.hideProbe(); return; }
    const box = this.box();
    const p = project(basisOf(this.orbit()), this.size, [pa.x, box.canopyY, pa.z]);
    if (!p.inFront) { ov.hideProbe(); return; }
    const inp = this.input();
 // Seen from the front of the tent (the default camera side, the bottom of the top view).
    const dirs: string[] = [];
    if (Math.abs(pa.x) >= 0.005) dirs.push(loc(pa.x > 0 ? "{d} right" : "{d} left", { d: inp.fmtLen(Math.abs(pa.x)) }));
    if (Math.abs(pa.z) >= 0.005) dirs.push(loc(pa.z > 0 ? "{d} front" : "{d} back", { d: inp.fmtLen(Math.abs(pa.z)) }));
    ov.showProbe(p.x, p.y, String(probePpfd(field, pa.x, pa.z)), UNIT, [
      loc("{d} from centre", { d: inp.fmtLen(Math.hypot(pa.x, pa.z)) }),
      ...(dirs.length ? [dirs.join(" · ")] : []),
    ], this.size.w, this.size.h);
  }

 // ── content ────────────────────────────────────────────────────────────────
  private rebuild(): void {
    const T = this.T, scene = this.scene;
    if (!T || !scene) return;
    const inp = this.input();
    for (const k of GROUP_KEYS) this.remove(k);
    const pal = paletteOf(inp.dark);
    const built = buildScene(T, inp, (text, style) => this.sprite(T, text, style, pal));
    for (const k of GROUP_KEYS) {
      const g = built.groups[k];
      if (g) { scene.add(g); this.groups[k] = g; }
    }
    this.sprites = built.sprites;
    this.poles = built.poles;
    this.footprint = built.footprint;
    this.pins = built.pins;
    this.field = built.field;
    this.sbox = built.box;
 // Frame the tent once per config load and follow edits while the user has not moved the camera.
    if (!this.fitDone || !this.userMoved) {
      const to = presetOrbit(this.viewMode, built.box, this.frameScreen());
      if (!this.fitDone || !this.cam) { this.cam = to; this.tween = null; }
      else if (!this.tween) this.cam = to;
      else this.tween.to = to;
      this.fitDone = true;
    }
  }

  private remove(k: GroupKey): void {
    const g = this.groups[k];
    if (g && this.scene) this.scene.remove(g);
    if (g) disposeTree(g);
    this.groups[k] = null;
  }

  /**
 * A text label: a pill (optional colour dot, optional pointer under it) drawn
 * at 3x into its own canvas texture, freed with its group. One fillText per label.
 */
  private sprite(T: ThreeLib, text: string, style: SpriteStyle, pal: ReturnType<typeof paletteOf>): SpriteLabel {
    const R = 3, fs = 12, padX = 7, h = 20, ptr = style.pointer ? 6 : 0, dot = style.dot ? 12 : 0;
    const c = document.createElement("canvas");
    const ctx = c.getContext("2d");
    const font = `600 ${fs * R}px ${this.font}`;
    let tw = text.length * fs * 0.6;
    if (ctx) {
      ctx.font = font;
      const m = ctx.measureText?.(text) as TextMetrics | undefined;
      if (m && Number.isFinite(m.width)) tw = m.width / R;
    }
    const w = Math.ceil(padX * 2 + dot + tw);
    c.width = w * R; c.height = (h + ptr) * R;
    if (ctx) {
      const r = (h / 2) * R, W = w * R, H = h * R;
      ctx.beginPath();
      ctx.moveTo(r, 0); ctx.lineTo(W - r, 0); ctx.arc?.(W - r, r, r - 1, -Math.PI / 2, Math.PI / 2);
      if (ptr) { ctx.lineTo(W / 2 + ptr * R * 0.8, H); ctx.lineTo(W / 2, H + ptr * R - 2); ctx.lineTo(W / 2 - ptr * R * 0.8, H); }
      ctx.lineTo(r, H); ctx.arc?.(r, r, r - 1, Math.PI / 2, (3 * Math.PI) / 2);
      ctx.closePath();
      ctx.fillStyle = pal.pill;
      ctx.fill();
      ctx.lineWidth = 1.5 * R / 2;
      ctx.strokeStyle = pal.pillBorder;
      ctx.stroke();
      if (style.dot) {
        ctx.beginPath();
        ctx.arc?.((padX + 4) * R, r, 4 * R, 0, Math.PI * 2);
        ctx.fillStyle = style.dot;
        ctx.fill();
      }
      ctx.font = font;
      ctx.fillStyle = pal.text;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(text, (padX + dot) * R, r + R * 0.5);
    }
    const tex = new T.CanvasTexture(c);
    tex.minFilter = T.LinearFilter;
    tex.generateMipmaps = false;
    const obj = new T.Sprite(new T.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false }));
    obj.renderOrder = 10;
    return { obj, w, h: h + ptr };
  }
}

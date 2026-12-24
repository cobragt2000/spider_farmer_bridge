// What the engine knows about a built model.
import type * as THREE from "three";
import { srgb, type Kit, type Materials, type Three, type Vec } from "./kit";
import type { Device } from "./equipment";
import type { Item, Spec } from "./layout";

/** Moving air, mist or heat, drawn as short fading strokes. */
export interface Puff { pos: Vec; dir: Vec }

export interface Frame {
  /** Seconds since start, seconds since the last frame. */
  t: number; dt: number;
  /** Draw air strokes. */
  air: boolean;
  /** Strongest running exhaust, 0…1. */
  draught: number;
}

export interface Part {
  group: THREE.Group;
  /** Ornaments hang here instead of on `group` (they sway with the plant). */
  hang?: THREE.Group;
  /** Where the label points, cm above the origin. */
  top: number;
  /** The label points here (x, z in cm) instead of at the middle. */
  side?: [number, number];
  /** New live data. */
  set?(devices: Device[]): void;
  /** One animation step. */
  tick?(f: Frame): void;
  /** True while it needs frames. */
  busy?(): boolean;
  /** Water level 0…1 (null = not known). */
  level?(share: number | null): void;
  /**
   * It has a full drawing for when the camera is close. What it covers: from and to a height, `r` about
   * its middle (cm). `show` is false when the full one has yet to be made and `make` is false.
   */
  close?: { from: number; to: number; r: number; show(on: boolean, make: boolean): boolean };
  /** After the item moved (y in cm). */
  moved?(place: Item["place"]): void;
  /** After it or the item it belongs to moved: where that one is. */
  follow?(of: Item["place"]): void;
  /** Extra clean-up besides geometries and own materials. */
  dispose?(): void;
}

export interface BuildCtx {
  T: Three;
  M: Materials;
  kit: () => Kit;
  item: Item;
  tent: Spec["tent"];
  low: boolean;
}

/** Air strokes: one line object for all, colours faded by vertex alpha. */
export class Puffs {
  readonly lines: THREE.LineSegments;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private shown = true;
  constructor(T: Three, private readonly n: number, color: number, private readonly at: (phase: number, i: number) => Puff, private readonly speed = 0.6) {
    this.pos = new Float32Array(n * 6);
    this.col = new Float32Array(n * 8);
    const c = srgb(T, color);
    for (let i = 0; i < n * 2; i++) { this.col[i * 4] = c.r; this.col[i * 4 + 1] = c.g; this.col[i * 4 + 2] = c.b; }
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.BufferAttribute(this.pos, 3));
    g.setAttribute("color", new T.BufferAttribute(this.col, 4));
    const m = new T.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false });
    this.lines = new T.LineSegments(g, m);
    this.lines.frustumCulled = false;
    this.lines.userData.nopick = true;
  }
  /** `power` 0…1: strength (and visibility). */
  tick(t: number, power: number): void {
    if (power <= 0.01) { if (this.shown) { this.shown = false; this.lines.visible = false; } return; }
    this.shown = true; this.lines.visible = true;
    for (let i = 0; i < this.n; i++) {
      const ph = (i * 0.6180339 + t * this.speed * (0.4 + 0.8 * power)) % 1, { pos, dir } = this.at(ph, i);
      for (let k = 0; k < 3; k++) { this.pos[i * 6 + k] = pos[k]; this.pos[i * 6 + 3 + k] = pos[k] + dir[k]; }
      const a = Math.sin(Math.PI * ph) * Math.min(1, 0.25 + power * 0.6);
      this.col[i * 8 + 3] = a; this.col[i * 8 + 7] = a * 0.2;
    }
    this.lines.geometry.attributes.position.needsUpdate = true;
    this.lines.geometry.attributes.color.needsUpdate = true;
  }
  dispose(): void {
    (this.lines.material as THREE.Material).dispose();
  }
}

/** Bubbles or droplets: one point cloud; the stronger, the more of them. */
export class Cloud {
  readonly points: THREE.Points;
  private readonly pos: Float32Array;
  /** `at`: where point i is at a phase 0…1 of its way (cm). */
  constructor(T: Three, M: Materials, mat: "bubble" | "mist", private readonly n: number, private readonly at: (phase: number, i: number, t: number) => Vec, private readonly speed: number) {
    this.pos = new Float32Array(n * 3);
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.BufferAttribute(this.pos, 3));
    this.points = new T.Points(g, M.get(mat));
    this.points.frustumCulled = false; this.points.visible = false;
    this.points.renderOrder = 3; // after the lamp's beam, which would paint over them
    this.points.userData.nopick = true; this.points.userData.air = true;
  }
  tick(t: number, power: number): void {
    const on = power > 0.02;
    if (this.points.visible !== on) this.points.visible = on;
    if (!on) return;
    for (let i = 0; i < this.n; i++) {
      const p = this.at((i * 0.6180339 + t * this.speed * (1 + (i % 5) * 0.14)) % 1, i, t);
      for (let k = 0; k < 3; k++) this.pos[i * 3 + k] = p[k];
    }
    this.points.geometry.setDrawRange(0, Math.ceil(this.n * Math.min(1, power)));
    this.points.geometry.attributes.position.needsUpdate = true;
  }
}
/** Air bubbles that rise from the stones to the surface; `span` sets both heights. */
export class Bubbles extends Cloud {
  private lo = 0;
  private hi = 10;
  constructor(T: Three, M: Materials, n: number, from: (i: number, n: number) => readonly [number, number]) {
    super(T, M, "bubble", n, (ph, i, t) => {
      const [x, z] = from(i, n), wide = 0.5 + ph;
      return [x + Math.sin(t * 3 + i * 1.7) * wide, this.lo + (this.hi - this.lo) * ph, z + Math.cos(t * 2.6 + i * 2.3) * wide];
    }, 0.34);
  }
  span(lo: number, hi: number): void {
    this.lo = lo; this.hi = Math.max(lo + 0.1, hi);
  }
}

/** A value that follows its target smoothly. */
export class Eased {
  v = 0;
  constructor(public to = 0, private readonly rate = 3) {}
  step(dt: number): number {
    this.v += (this.to - this.v) * Math.min(1, dt * this.rate);
    if (Math.abs(this.to - this.v) < 0.002) this.v = this.to;
    return this.v;
  }
  get moving(): boolean {
    return this.v !== this.to;
  }
}

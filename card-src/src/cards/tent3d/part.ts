// What the engine knows about a built model.
import type * as THREE from "three";
import { srgb, type Kit, type Materials, type Three, type Vec } from "./kit";
import type { Device } from "./equipment";
import type { Item } from "./layout";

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
  /** Where the label points, cm above the origin. */
  top: number;
  /** New live data. */
  set?(devices: Device[]): void;
  /** One animation step. */
  tick?(f: Frame): void;
  /** True while it needs frames. */
  busy?(): boolean;
  /** After the item moved (y in cm). */
  moved?(place: Item["place"]): void;
  /** Extra clean-up besides geometries and own materials. */
  dispose?(): void;
}

export interface BuildCtx {
  T: Three;
  M: Materials;
  kit: () => Kit;
  item: Item;
  tent: { w: number; d: number; h: number };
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

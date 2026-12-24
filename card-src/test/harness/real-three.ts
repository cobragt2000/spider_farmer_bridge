// The shipped three.min.js (r128) with a renderer that draws nothing: the 3D tent's
// geometry, materials and scene graph are the real ones. What a frame would upload
// to the GPU is tracked until it is disposed, so leaks show.
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type * as THREE from "three";

type Lib = typeof THREE;
const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(resolve(here, "../../../custom_components/sf/cards/three.min.js"), "utf8");

export interface Gpu {
  renderers: number; live: number; renders: number; frames: FrameRequestCallback[]; failContext: boolean;
  geometries: Set<unknown>; materials: Set<unknown>; textures: Set<unknown>;
  /** Run requested frames, `ms` apart. */
  run(n?: number, ms?: number): number;
  now: number;
}

let restore: (() => void) | null = null;

export function installThree(): Gpu {
  const mod = { exports: {} as Record<string, unknown> };
  delete (window as unknown as { __THREE__?: unknown }).__THREE__;
  // UMD: with module/exports present it fills them.
  new Function("module", "exports", "define", source)(mod, mod.exports, undefined);
  const T = mod.exports as unknown as Lib & Record<string, unknown>;
  const gpu: Gpu = {
    renderers: 0, live: 0, renders: 0, frames: [], failContext: false, geometries: new Set(), materials: new Set(), textures: new Set(), now: 1000,
    run(n = 1, ms = 33) {
      let ran = 0;
      for (let i = 0; i < n && gpu.frames.length; i++) { gpu.now += ms; for (const f of gpu.frames.splice(0)) { f(gpu.now); ran++; } }
      return ran;
    },
  };
  const track = (set: Set<unknown>, x: THREE.EventDispatcher | null | undefined): void => {
    if (!x || set.has(x)) return;
    set.add(x);
    const gone = () => { set.delete(x); x.removeEventListener("dispose", gone); };
    x.addEventListener("dispose", gone);
  };
  class Renderer {
    domElement: HTMLCanvasElement; shadowMap = { enabled: false, type: 0, autoUpdate: true, needsUpdate: false, render(): void {} };
    outputEncoding = 0; toneMapping = 0; toneMappingExposure = 1; private gone = false;
    info = { render: { calls: 0, triangles: 0 }, memory: { geometries: 0, textures: 0 } };
    constructor(p: { canvas: HTMLCanvasElement }) {
      if (gpu.failContext) throw new Error("Error creating WebGL context.");
      this.domElement = p.canvas; gpu.renderers++; gpu.live++;
    }
    setPixelRatio(): void {}
    setSize(w: number, h: number): void { if (!(w > 0 && h > 0)) throw new Error(`bad size ${w}x${h}`); }
    render(scene: THREE.Scene, cam: THREE.PerspectiveCamera): void {
      if (this.gone) throw new Error("render after dispose");
      gpu.renders++;
      cam.updateMatrixWorld(); scene.updateMatrixWorld();
      for (const v of cam.projectionMatrix.elements) if (!Number.isFinite(v)) throw new Error("camera is NaN");
      scene.traverseVisible((o) => {
        for (const v of o.matrixWorld.elements) if (!Number.isFinite(v)) throw new Error(`NaN transform on ${o.type}`);
        const m = o as THREE.Mesh;
        if (!m.geometry) return;
        track(gpu.geometries, m.geometry as never);
        const p = m.geometry.attributes.position?.array as ArrayLike<number> | undefined;
        if (p) for (let i = 0; i < p.length; i += 7) if (!Number.isFinite(p[i])) throw new Error(`NaN vertex in ${o.type}`);
        for (const x of Array.isArray(m.material) ? m.material : [m.material]) { track(gpu.materials, x as never); track(gpu.textures, (x as THREE.MeshStandardMaterial).map as never); }
      });
    }
    dispose(): void { if (!this.gone) { this.gone = true; gpu.live--; } }
    getContext(): { isContextLost(): boolean } { return { isContextLost: () => false }; }
    forceContextLoss(): void {}
  }
  class Pmrem {
    fromScene(): { texture: THREE.Texture; dispose(): void } { return { texture: new T.Texture(), dispose() {} }; }
    dispose(): void {}
  }
  const lib = new Proxy(T, { get: (t, k) => (k === "WebGLRenderer" ? Renderer : k === "PMREMGenerator" ? Pmrem : (t as Record<string | symbol, unknown>)[k]) });
  const w = window as unknown as { THREE?: unknown }, old = w.THREE;
  const raf = globalThis.requestAnimationFrame, caf = globalThis.cancelAnimationFrame, perf = performance.now;
  w.THREE = lib;
  globalThis.requestAnimationFrame = (f) => { gpu.frames.push(f); return gpu.frames.length; };
  globalThis.cancelAnimationFrame = () => { gpu.frames.length = 0; };
  performance.now = () => gpu.now;
  restore = () => { w.THREE = old; globalThis.requestAnimationFrame = raf; globalThis.cancelAnimationFrame = caf; performance.now = perf; };
  // happy-dom lays nothing out: give the stage a size.
  const size = (k: "offsetWidth" | "offsetHeight", v: number) => {
    const d = Object.getOwnPropertyDescriptor(HTMLElement.prototype, k);
    Object.defineProperty(HTMLElement.prototype, k, { configurable: true, get(this: HTMLElement) { return this.classList.contains("stage") ? v : this.classList.contains("lb") ? 60 : 0; } });
    const prev = restore!;
    restore = () => { prev(); if (d) Object.defineProperty(HTMLElement.prototype, k, d); };
  };
  size("offsetWidth", 640); size("offsetHeight", 420);
  return gpu;
}
export function restoreThree(): void {
  restore?.();
  restore = null;
}

// Pure camera maths of the PPFD view: orbit state, the three preset views,
// framing, projection / picking (the same conventions as three.js'
// PerspectiveCamera + lookAt with world up +Y), and the gesture steps.
// No three.js and no DOM: test/unit/ppfd/camera.test.ts drives it directly.
//
// World: tent centred at the origin on the floor (y = 0), x = width, z = length,
// +z is the front (the default camera side).

export type Vec3 = [number, number, number];
export type ViewMode = "3d" | "top" | "side";
export const VIEW_MODES: readonly ViewMode[] = ["3d", "top", "side"];

export interface Orbit {
  /** Around +Y; 0 = camera in front (+z), positive turns the camera towards +x. */
  yaw: number;
  /** Elevation: 0 = level, PITCH_MAX = looking straight down. */
  pitch: number;
  /** Eye-to-target distance, metres. */
  dist: number;
  target: Vec3;
  /** Vertical field of view, degrees. */
  fov: number;
}

/**
 * What the camera frames: tent (metres), the heights of lamp and canopy and the
 * fixture's extent along x / z (default: 60 % of the tent).
 */
export interface SceneBox { tW: number; tL: number; tH: number; lampY: number; canopyY: number; lampW?: number; lampL?: number }
/** Viewport in CSS px; `top` is a band at the top the preset framing keeps clear (the toolbar). */
export interface Screen { w: number; h: number; top?: number }
/** The toolbar band: 8 px offset + 32 px buttons + 4 px air. */
export const TOOLBAR_PX = 44;
/** The reserved top band in NDC units (clamped so a very short view still frames something). */
const topNdc = (s: Screen): number => (s.top && s.h > 0 ? Math.min((2 * s.top) / s.h, 0.8) : 0);

export const PITCH_MIN = 0;
export const PITCH_MAX = Math.PI / 2 - 1e-3;
/** Above this elevation the view counts as top-down: fixture, cone and height line give way to the map. */
export const TOPDOWN_PITCH = 1.3;
/** Below this elevation the canopy is seen edge-on: its own labels would fall onto one line. */
export const EDGE_PITCH = 0.2;
/** Field of view per preset: the top view is near-orthographic (a 2D light map). */
export const PRESET_FOV: Readonly<Record<ViewMode, number>> = { "3d": 34, top: 12, side: 30 };
const PRESET_YAW: Readonly<Record<ViewMode, number>> = { "3d": 0.62, top: 0, side: 0 };
const PRESET_PITCH: Readonly<Record<ViewMode, number>> = { "3d": 0.6, top: PITCH_MAX, side: 0.07 };
/** Share of the half-viewport the framed points may use (room for labels and the toolbar). */
const FIT_MARGIN: Readonly<Record<ViewMode, number>> = { "3d": 0.8, top: 0.8, side: 0.8 };

/** Drag / key / wheel steps. */
export const YAW_PER_PX = 0.008;
export const PITCH_PER_PX = 0.006;
export const KEY_YAW = 0.13;
export const KEY_PITCH = 0.09;
export const KEY_ZOOM = 1.18;

// ── vectors ─────────────────────────────────────────────────────────────────
export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const length = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
export const unit = (a: Vec3): Vec3 => { const l = length(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

// ── camera frame ────────────────────────────────────────────────────────────
export function eyeOf(o: Orbit): Vec3 {
  const c = Math.cos(o.pitch);
  return [o.target[0] + o.dist * c * Math.sin(o.yaw), o.target[1] + o.dist * Math.sin(o.pitch), o.target[2] + o.dist * c * Math.cos(o.yaw)];
}

/** Eye, forward / right / up unit vectors and tan(fov/2): three's lookAt with up = +Y. */
export interface Basis { eye: Vec3; f: Vec3; r: Vec3; u: Vec3; tan: number }

export function basisOf(o: Orbit): Basis {
  const eye = eyeOf(o);
  const f = unit(sub(o.target, eye));
  let r = cross(f, [0, 1, 0]);
  r = length(r) < 1e-9 ? [1, 0, 0] : unit(r);
  return { eye, f, r, u: cross(r, f), tan: Math.tan((o.fov * Math.PI) / 360) };
}

export interface Projected { x: number; y: number; depth: number; inFront: boolean }

/** World point → CSS pixels of a w x h viewport (origin top-left) and its view depth. */
export function project(b: Basis, s: Screen, p: Vec3): Projected {
  const d = sub(p, b.eye);
  const z = dot(d, b.f);
  const aspect = s.w / s.h;
  const zz = Math.abs(z) < 1e-9 ? 1e-9 : z;
  const nx = dot(d, b.r) / (zz * b.tan * aspect);
  const ny = dot(d, b.u) / (zz * b.tan);
  return { x: ((nx + 1) / 2) * s.w, y: ((1 - ny) / 2) * s.h, depth: z, inFront: z > 1e-6 };
}

export interface Ray { o: Vec3; d: Vec3 }

/** The ray from the eye through a viewport pixel. */
export function screenRay(b: Basis, s: Screen, sx: number, sy: number): Ray {
  const aspect = s.w / s.h;
  const nx = (sx / s.w) * 2 - 1, ny = 1 - (sy / s.h) * 2;
  return { o: b.eye, d: unit(add(b.f, add(mul(b.r, nx * b.tan * aspect), mul(b.u, ny * b.tan)))) };
}

/** Where a ray meets the horizontal plane at height y (null when parallel or behind). */
export function hitPlaneY(ray: Ray, y: number): Vec3 | null {
  if (Math.abs(ray.d[1]) < 1e-9) return null;
  const t = (y - ray.o[1]) / ray.d[1];
  return t > 0 ? add(ray.o, mul(ray.d, t)) : null;
}

/** The canopy point [x, z] (metres from the tent centre) under a pixel, null outside the tent. */
export function canopyHit(o: Orbit, s: Screen, sx: number, sy: number, box: SceneBox): [number, number] | null {
  const p = hitPlaneY(screenRay(basisOf(o), s, sx, sy), box.canopyY);
  if (!p) return null;
  const eps = 1e-9;
  if (Math.abs(p[0]) > box.tW / 2 + eps || Math.abs(p[2]) > box.tL / 2 + eps) return null;
  return [p[0], p[2]];
}

/** World length of one CSS pixel at a view depth. */
export function pixelWorld(b: Basis, s: Screen, depth: number): number {
  return (2 * Math.max(depth, 1e-6) * b.tan) / s.h;
}

// ── framing ──────────────────────────────────────────────────────────────────
/** Top of the framed volume: the lamp with some room above, never above the tent. */
export function frameTop(box: SceneBox): number {
  return Math.min(box.tH, Math.max(box.lampY + Math.max(0.16, 0.25 * box.tW), box.canopyY + 0.3));
}

/**
 * The points a preset keeps in view: the canopy (top view); floor, canopy, the
 * fixture with its driver and the height indicator (3D and side). The tent's
 * upper part may leave the picture: the light map is what matters.
 */
export function framePoints(mode: ViewMode, box: SceneBox): Vec3[] {
  const hw = box.tW / 2, hl = box.tL / 2;
  if (mode === "top") return [[-hw, box.canopyY, -hl], [hw, box.canopyY, -hl], [hw, box.canopyY, hl], [-hw, box.canopyY, hl]];
  const pts: Vec3[] = [];
  for (const x of [-hw, hw]) for (const y of [0, box.canopyY]) for (const z of [-hl, hl]) pts.push([x, y, z]);
  const lx = Math.min(hw, (box.lampW ?? box.tW * 0.6) / 2), lz = Math.min(hl, (box.lampL ?? box.tL * 0.6) / 2);
  const ly = Math.min(box.tH, box.lampY + 0.09);
  for (const x of [-lx, lx]) for (const z of [-lz, lz]) pts.push([x, ly, z]);
 // The height indicator stands outside the back-left corner (its label to the left of it).
  const [ix, iz] = indicatorXZ(box);
  pts.push([ix - 0.1, box.lampY, iz], [ix - 0.1, box.canopyY, iz]);
  return pts;
}

/** Where the light-to-canopy indicator stands: just outside the back-left corner. */
export function indicatorXZ(box: Pick<SceneBox, "tW" | "tL">): [number, number] {
  return [-box.tW / 2 - 0.04, -box.tL / 2 - 0.04];
}

/** Centre of the bounding box of `pts`. */
export function centreOf(pts: Vec3[]): Vec3 {
  const lo: Vec3 = [Infinity, Infinity, Infinity], hi: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const p of pts) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p[i]); hi[i] = Math.max(hi[i], p[i]); }
  return [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
}

/** Largest |NDC| of the points, the top band counted as used (Infinity when one is behind the eye). */
export function ndcExtent(o: Orbit, s: Screen, pts: Vec3[]): number {
  const b = basisOf(o);
  const t = topNdc(s);
  let m = 0;
  for (const p of pts) {
    const q = project(b, s, p);
    if (!q.inFront) return Infinity;
 // y grows downwards; with a top band the usable range is [-1 + t, 1], measured from its centre t/2.
    m = Math.max(m, Math.abs((q.x / s.w) * 2 - 1), Math.abs((q.y / s.h) * 2 - 1 - t / 2) + t / 2);
  }
  return m;
}

/** Smallest distance at which every point lies within `margin` of the viewport (bisection). */
export function fitDist(o: Orbit, s: Screen, pts: Vec3[], margin: number): number {
  let lo = 0.05, hi = 200;
  for (let i = 0; i < 48; i++) {
    const mid = (lo + hi) / 2;
    if (ndcExtent({ ...o, dist: mid }, s, pts) <= margin) hi = mid; else lo = mid;
  }
  return hi;
}

/** NDC bounds [minX, maxX, minY, maxY] of the points. */
export function ndcBounds(o: Orbit, s: Screen, pts: Vec3[]): [number, number, number, number] {
  const b = basisOf(o);
  const out: [number, number, number, number] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const p of pts) {
    const q = project(b, s, p);
    const x = (q.x / s.w) * 2 - 1, y = 1 - (q.y / s.h) * 2;
    out[0] = Math.min(out[0], x); out[1] = Math.max(out[1], x); out[2] = Math.min(out[2], y); out[3] = Math.max(out[3], y);
  }
  return out;
}

/**
 * Frame `pts`: the smallest distance at which they fit within `margin`, with the
 * target moved so their picture is centred (perspective shifts it off the box
 * centre). With `bottom`, spare height goes above the picture (the tent's upper part).
 * A `top` band on the screen (the toolbar) stays clear: the picture is fitted below it.
 */
export function fitOrbit(o: Orbit, s: Screen, pts: Vec3[], margin: number, bottom = false): Orbit {
  let cur: Orbit = { ...o, target: centreOf(pts) };
  const t = topNdc(s);
  for (let i = 0; i < 5; i++) {
    cur = { ...cur, dist: fitDist(cur, s, pts, margin) };
    const [x0, x1, y0, y1] = ndcBounds(cur, s, pts);
 // centred in the part below the top band (its centre is t/2 below the viewport's)
    const cx = (x0 + x1) / 2, cy = bottom ? y0 + margin : (y0 + y1) / 2 + t / 2;
    if (Math.abs(cx) < 0.005 && Math.abs(cy) < 0.005) break;
    const b = basisOf(cur);
    const k = cur.dist * b.tan;
    cur = { ...cur, target: add(cur.target, add(mul(b.r, cx * k * (s.w / s.h)), mul(b.u, cy * k))) };
  }
  return { ...cur, dist: fitDist(cur, s, pts, margin) };
}

/**
 * The preset's turn: the top and side views of a tent clearly deeper than wide
 * look at its long side (the front then on the left), so the long axis runs across the picture.
 */
export function presetYaw(mode: ViewMode, box: SceneBox): number {
  return mode !== "3d" && box.tL > box.tW * 1.15 ? Math.PI / 2 : PRESET_YAW[mode];
}

/** A preset view, framed for this tent and viewport. */
export function presetOrbit(mode: ViewMode, box: SceneBox, s: Screen): Orbit {
  const pts = framePoints(mode, box);
  const o: Orbit = { yaw: presetYaw(mode, box), pitch: PRESET_PITCH[mode], fov: PRESET_FOV[mode], target: centreOf(pts), dist: 1 };
  return fitOrbit(o, s, pts, FIT_MARGIN[mode], mode === "side");
}

/** Zoom limits for a tent: from close-up to well outside. */
export function distLimits(box: SceneBox, fov: number): [number, number] {
  const size = Math.max(box.tW, box.tL, Math.min(box.tH, frameTop(box)));
  const k = Math.tan((PRESET_FOV["3d"] * Math.PI) / 360) / Math.tan((fov * Math.PI) / 360);
  return [0.25 * size * k, 7 * size * k + 1];
}

// ── gestures ────────────────────────────────────────────────────────────────
/** Rotate. Top and side views keep their elevation (only the 3D view tilts). */
export function orbitBy(o: Orbit, mode: ViewMode, dYaw: number, dPitch: number): Orbit {
  const pitch = mode === "3d" ? clamp(o.pitch + dPitch, PITCH_MIN, PITCH_MAX) : o.pitch;
  return { ...o, yaw: o.yaw + dYaw, pitch };
}

/** Mouse / two-finger drag of (dx, dy) CSS pixels: dragging down looks more from above. */
export function dragOrbit(o: Orbit, mode: ViewMode, dx: number, dy: number): Orbit {
  return orbitBy(o, mode, -dx * YAW_PER_PX, dy * PITCH_PER_PX);
}

/** Zoom by a factor (> 1 = closer), within the tent's limits. */
export function zoomBy(o: Orbit, factor: number, box: SceneBox): Orbit {
  const [lo, hi] = distLimits(box, o.fov);
  return { ...o, dist: clamp(o.dist / Math.max(1e-6, factor), lo, hi) };
}

/** Wheel delta → zoom factor (exponential, so trackpads and wheels feel alike). */
export function wheelFactor(deltaY: number, deltaMode = 0): number {
  const px = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 400 : deltaY;
  return Math.exp(-clamp(px, -240, 240) * 0.0016);
}

/** Pinch: the fingers moved from `d0` to `d1` pixels apart. */
export function pinchFactor(d0: number, d1: number): number {
  return d0 > 0 && d1 > 0 ? d1 / d0 : 1;
}

/** Move the target with the picture (pan), kept inside the tent's box. */
export function panBy(o: Orbit, s: Screen, dx: number, dy: number, box: SceneBox): Orbit {
  const b = basisOf(o);
  const k = pixelWorld(b, s, o.dist);
  const t = add(o.target, add(mul(b.r, -dx * k), mul(b.u, dy * k)));
  const hw = box.tW / 2, hl = box.tL / 2;
  return { ...o, target: [clamp(t[0], -hw, hw), clamp(t[1], 0, box.tH), clamp(t[2], -hl, hl)] };
}

/** Wrap an angle to (-π, π]. */
export function wrapAngle(a: number): number {
  const t = ((a + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
  return t === -Math.PI ? Math.PI : t;
}

/** Interpolate two orbits (yaw the short way round). */
export function lerpOrbit(a: Orbit, b: Orbit, t: number): Orbit {
  const l = (x: number, y: number) => x + (y - x) * t;
  const dy = wrapAngle(b.yaw - a.yaw);
  return {
    yaw: a.yaw + dy * t, pitch: l(a.pitch, b.pitch), dist: l(a.dist, b.dist), fov: l(a.fov, b.fov),
    target: [l(a.target[0], b.target[0]), l(a.target[1], b.target[1]), l(a.target[2], b.target[2])],
  };
}

/** Ease in-out (cubic). */
export const ease = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** Near / far planes for an orbit. */
export function clipPlanes(o: Orbit, box: SceneBox): [number, number] {
  const size = Math.max(box.tW, box.tL, box.tH);
  return [clamp(o.dist * 0.04, 0.005, 0.5), o.dist + 3 * size + 2];
}

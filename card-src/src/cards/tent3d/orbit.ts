// Camera framing for the tent scene. The maths (orbit, projection, fitting) is the
// PPFD card's camera module; here the framed volume is the tent plus what stands
// around it. Metres.
import { centreOf, fitOrbit, PITCH_MAX, PRESET_FOV, type Orbit, type SceneBox, type Screen, type Vec3, type ViewMode } from "../ppfd/camera";
import { sizeOf, type Item, type Spec } from "./layout";
import { gasSize } from "./models/co2";

/** How far things reach to the sides and up (cm). */
const REACH: Partial<Record<Item["kind"], [number, number]>> = { tank: [34, 60], bed: [10, 20], strip: [30, 12], station: [10, 20], device: [22, 62], panel: [10, 8], fan: [12, 12] };

function reach(it: Item): [number, number] | undefined {
  if (it.decor) return [Math.max(it.decor.w, it.decor.d) / 2, it.decor.h];
  if (it.gas) { const { foot, top } = gasSize(it.gas); return [Math.max(...foot) / 2, top]; }
  const usual = REACH[it.kind];
  return usual && it.kind === "device" && it.model ? [Math.max(usual[0], ...sizeOf(it.model, it.look).map((v) => v / 2)), usual[1]] : usual;
}

export function boxOf(spec: Spec): SceneBox {
  const { w, d, h } = spec.tent;
  // canopyY / lampY only steer the shared zoom limits: use the whole tent.
  return { tW: w / 100, tL: d / 100, tH: h / 100, lampY: h / 100, canopyY: h / 200 };
}

/** Corners of everything that should be in the picture. */
export function framed(spec: Spec, mode: ViewMode): Vec3[] {
  const { w, d, h } = spec.tent, pts: Vec3[] = [];
  const top = spec.tent.style === "room" ? Math.max(120, ...spec.items.map((i) => i.place.y + 20)) : h + (spec.decor ? 15 : 6);
  const duct = spec.items.some((i) => i.kind === "blower") ? 14 : 0;
  for (const x of [-w / 2, w / 2]) for (const z of [-d / 2, d / 2]) for (const y of [0, mode === "top" ? 0 : top + duct]) pts.push([x / 100, y / 100, z / 100]);
  for (const it of spec.items) {
    // The end of a duct, unless it is where it always is: just above the roof.
    if (it.kind === "duct" && !it.tied) {
      const { x, y, z } = it.place, near = (v: number, half: number): number => Math.max(-half - 120, Math.min(half + 120, v));
      pts.push([near(x, w / 2) / 100, mode === "top" ? 0 : y / 100, near(z, d / 2) / 100]);
    }
    const r = reach(it);
    if (!r) continue;
    const { x, y, z } = it.place;
    // Something parked far away must not shrink the tent to a dot.
    const cx = Math.max(-w / 2 - 220, Math.min(w / 2 + 220, x)), cz = Math.max(-d / 2 - 220, Math.min(d / 2 + 220, z));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const q of mode === "top" ? [0] : [0, r[1]]) pts.push([(cx + sx * r[0]) / 100, (y + q) / 100, (cz + sz * r[0]) / 100]);
  }
  return pts;
}

const VIEW: Record<ViewMode, [number, number]> = { "3d": [0.52, 0.24], top: [0, PITCH_MAX], side: [0, 0.04] };

export function presetView(mode: ViewMode, spec: Spec, s: Screen): Orbit {
  const pts = framed(spec, mode), [yaw, pitch] = VIEW[mode];
  return fitOrbit({ yaw, pitch, fov: PRESET_FOV[mode], target: centreOf(pts), dist: 1 }, s, pts, 0.9);
}

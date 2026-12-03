// The 3D content of the PPFD scene: floor, tent, canopy light map with its value
// pins, fixture, light cone, plants and the light-to-canopy indicator, plus the
// HTML label specs (plant values, contour levels, tent size) the overlay places.
//
// The light map is sampled from the same field as the stat tiles and the
// per-plant values (lightmap.ts). The scene's own text labels are
// four: centre value, the fixture-average value twice and the light-to-canopy
// distance (snapshot tests compare them); every other label is HTML (overlay.ts).

import { indicatorXZ, type SceneBox, type Vec3 } from "./camera";
import {
  bakeLightMap, contourLabelPoints, contourLevels, fieldOf, fieldRange, scaleCss, type Field,
} from "./lightmap";
import { lightOrDefault } from "./lights";
import { box, MeshData, rgb } from "./mesh-kit";
import type { PlantPos } from "./model";
import {
  canopyPlane, fadeTexture, fixture, floorGrid, glowTexture, lightCone, paletteOf, plantCrown, plants, tentFloor, tentFrame, tentPole,
  tentWalls,
} from "./scene-parts";
import type { Geometry, Material, Object3D, Texture, ThreeLib } from "./three";

/** Everything a rebuild depends on. */
export interface SceneInput {
  /** Tent in metres. */
  tW: number; tL: number; tH: number;
  model: string;
  /** Light / plant height in inches. */
  hin: number; plantIn: number;
  dim: number; cal: number;
  /** Plant positions in metres (tent centred at the origin). */
  positions: PlantPos[];
  /** Calibrated PPFD per plant (the stat tiles' values). */
  plantValues: number[];
  /** Light-to-canopy distance in the display unit. */
  heightLabel: string;
  metric: boolean;
  /** Metres → "100 cm" / "39\"". */
  fmtLen: (m: number) => string;
  /** HA theme. */
  dark: boolean;
}

/** A text sprite and its size in CSS pixels (kept constant on screen by the scene). */
export interface SpriteLabel { obj: Object3D; w: number; h: number }
export interface SpriteStyle { dot?: string; pointer?: boolean }
export type SpriteFn = (text: string, style: SpriteStyle) => SpriteLabel;

export interface PlacedSprite extends SpriteLabel {
  at: Vec3;
  /**
 * "bottom": the pointer tip sits on `at`; "center": centred on it; "dim": left
 * of the line from `at` down to `to`, at its middle, or above its top when the line is short on screen.
 */
  anchor: "bottom" | "center" | "dim";
  to?: Vec3;
  group: GroupKey;
}

/** An HTML label the overlay projects. Lower prio is dropped first on overlap. */
export interface Pin {
  key: string; at: Vec3; text: string;
  kind: "plant" | "contour" | "dim" | "grid";
  color?: string; prio: number;
  /** A size label: the edge it measures (hidden when that edge is seen end-on). */
  edge?: [Vec3, Vec3];
}

/** Scene groups in build order (the text sprites are created in this order: ht, hl). */
export const GROUP_KEYS = ["fl", "fr", "ht", "li", "bm", "pl", "hl"] as const;
export type GroupKey = (typeof GROUP_KEYS)[number];

export interface Built {
  groups: Partial<Record<GroupKey, Object3D>>;
  /** The four corner poles (the one in front of the camera is hidden). */
  poles: { obj: Object3D; x: number; z: number }[];
  /** The fixture's outline on the canopy, shown instead of the fixture in the top view. */
  footprint: Object3D | null;
  sprites: PlacedSprite[];
  pins: Pin[];
  field: Field;
  levels: number[];
  box: SceneBox;
}

export const IN = 0.0254;

export function sceneBox(inp: Pick<SceneInput, "tW" | "tL" | "tH" | "hin" | "plantIn" | "model">): SceneBox {
  const l = lightOrDefault(inp.model), rot = inp.tW > inp.tL;
  return {
    tW: inp.tW, tL: inp.tL, tH: inp.tH, lampY: inp.hin * IN, canopyY: inp.plantIn * IN,
    lampW: rot ? l.lW : l.lL, lampL: rot ? l.lL : l.lW,
  };
}

/** The input's field (same height / brightness / calibration rules as the stat tiles). */
export function fieldFor(inp: SceneInput): Field {
  return fieldOf(inp.model, Math.max(1, inp.hin - inp.plantIn), inp.dim, inp.cal, inp.tW, inp.tL);
}

function geometry(T: ThreeLib, md: MeshData, color = true): Geometry {
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(md.pos, 3));
  g.setAttribute("normal", new T.Float32BufferAttribute(md.nor, 3));
  if (color) g.setAttribute("color", new T.Float32BufferAttribute(md.col, 3));
  if (md.uv.length) g.setAttribute("uv", new T.Float32BufferAttribute(md.uv, 2));
  g.setIndex(md.idx);
  return g;
}

function lines(T: ThreeLib, pos: number[], color: number, opacity: number): Object3D {
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  return new T.LineSegments(g, new T.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
}

export function dataTexture(T: ThreeLib, data: Uint8Array, w: number, h: number): Texture {
  const t = new T.DataTexture(data, w, h, T.RGBAFormat);
  t.magFilter = T.LinearFilter;
  t.minFilter = T.LinearFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

export function buildScene(T: ThreeLib, inp: SceneInput, sprite: SpriteFn): Built {
  const { tW, tL, tH } = inp;
  const light = lightOrDefault(inp.model);
  const pal = paletteOf(inp.dark);
  const field = fieldFor(inp);
  const sbox = sceneBox(inp);
  const pY = sbox.canopyY, y = sbox.lampY;
  const hw = tW / 2, hl = tL / 2;
 // A fixture's long axis runs along the tent's longer horizontal side.
  const rot = tW > tL;
  const groups: Partial<Record<GroupKey, Object3D>> = {};
  const poles: Built["poles"] = [];
  const sprites: PlacedSprite[] = [];
  const pins: Pin[] = [];
  const range = fieldRange(field);
  const levels = contourLevels(range.min, range.max, 5);

 // floor + its centimetre grid
  const fl = new T.Group();
  fl.add(new T.Mesh(geometry(T, tentFloor(tW, tL, pal)), new T.MeshBasicMaterial({ vertexColors: true })));
  const fg = floorGrid(tW, tL, inp.metric ? 0.1 : 6 * IN);
  if (fg.minor.length) fl.add(lines(T, fg.minor, pal.floorGrid, pal.floorGridOpacity));
  if (fg.major.length) fl.add(lines(T, fg.major, pal.floorGrid, pal.floorGridOpacity * 2));
  groups.fl = fl;

 // tent: Mylar walls (inside faces) and the frame
  const fr = new T.Group();
  const walls = new T.Mesh(geometry(T, tentWalls(tW, tL, tH, y, pal)),
    new T.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: pal.wallOpacity, depthWrite: false, side: T.FrontSide }));
  walls.renderOrder = -1;
  fr.add(walls);
  const poleMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.3 });
  fr.add(new T.Mesh(geometry(T, tentFrame(tW, tL, tH, pal)), poleMat));
  for (const x of [-hw, hw]) for (const z of [-hl, hl]) {
    const obj = new T.Mesh(geometry(T, tentPole(tW, tL, tH, x, z, pal)), poleMat);
    fr.add(obj);
    poles.push({ obj, x, z });
  }
  groups.fr = fr;

 // canopy light map, its outline and the value pins
  const ht = new T.Group();
  const img = bakeLightMap(field, { levels, grid: inp.metric ? 0.1 : 6 * IN, maxPx: 256 });
  const map = new T.Mesh(geometry(T, canopyPlane(tW, tL, pY + 0.002), false),
    new T.MeshBasicMaterial({ map: dataTexture(T, img.data, img.w, img.h), side: T.DoubleSide }));
  ht.add(map);
  const oy = pY + 0.003;
  ht.add(lines(T, [-hw, oy, -hl, hw, oy, -hl, hw, oy, -hl, hw, oy, hl, hw, oy, hl, -hw, oy, hl, -hw, oy, hl, -hw, oy, -hl],
    pal.outline, pal.outlineOpacity));
  const cal = field.cal;
  const center = Math.round(field.center * cal);
  const crown = plantCrown(Math.max(0.02, pY));
  const centreY = inp.positions.some(([x, z]) => Math.hypot(x, z) < 0.015) ? Math.max(0.02, pY) + crown : pY;
 // The centre value. (The fixture's average could be pinned twice on the canopy;
 // it reads as a spot value there, so the legend states it once as the area average.)
  const cs = sprite(String(center), { dot: scaleCss(center), pointer: true });
  ht.add(cs.obj);
  sprites.push({ ...cs, at: [0, centreY, 0], anchor: "bottom", group: "ht" });
 // The fixture's outline on the canopy (top view, where the fixture itself is hidden).
  const fw = (rot ? light.lW : light.lL) / 2, fd = (rot ? light.lL : light.lW) / 2, fy = pY + 0.004;
  const footprint = new T.Line(new T.BufferGeometry().setFromPoints(
    [[-fw, -fd], [fw, -fd], [fw, fd], [-fw, fd], [-fw, -fd]].map(([a, b]) => new T.Vector3(a, fy, b))),
  new T.LineDashedMaterial({ color: pal.guide, transparent: true, opacity: pal.guideOpacity * 0.9, dashSize: 0.03, gapSize: 0.02 }));
  footprint.computeLineDistances();
  footprint.visible = false;
  ht.add(footprint);
  groups.ht = ht;

 // fixture
  const li = new T.Group();
  const fx = fixture(light, y, tH);
  li.add(new T.Mesh(geometry(T, fx.metal), new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.35 })));
  li.add(new T.Mesh(geometry(T, fx.led), new T.MeshBasicMaterial({ vertexColors: true })));
  if (fx.ropes.length) li.add(lines(T, fx.ropes, inp.dark ? 0xb8bec8 : 0x59626e, 0.55));
  const glow = new T.Sprite(new T.SpriteMaterial({
    map: dataTexture(T, glowTexture(), 64, 64), transparent: true, depthWrite: false,
    blending: inp.dark ? T.AdditiveBlending : T.NormalBlending, opacity: inp.dark ? 0.55 : 0.35,
  }));
  glow.position.set(0, y - 0.01, 0);
  glow.scale.set(Math.max(light.lL, light.lW) * 1.5, Math.max(light.lL, light.lW) * 0.75, 1);
  li.add(glow);
  const bulb = new T.PointLight(0xfff1d6, 0.9, Math.max(1.5, tH * 1.6), 1.6);
  bulb.position.set(0, y - 0.02, 0);
  li.add(bulb);
  li.rotation.y = rot ? Math.PI / 2 : 0;
  groups.li = li;

 // light cone towards the canopy
  if (y > pY + 0.01) {
    const bm = new T.Group();
    const strength = Math.max(0, Math.min(1, (field.center * cal) / 1400));
    const cone = new T.Mesh(geometry(T, lightCone(light, y, pY, rot ? tL : tW, rot ? tW : tL), false),
      new T.MeshBasicMaterial({
        map: dataTexture(T, fadeTexture(), 1, 64), color: 0xffe3a0, transparent: true, depthWrite: false, side: T.DoubleSide,
        opacity: (inp.dark ? 0.1 : 0.12) + strength * 0.18, blending: inp.dark ? T.AdditiveBlending : T.NormalBlending,
      }));
    cone.renderOrder = 2;
    bm.add(cone);
    bm.rotation.y = rot ? Math.PI / 2 : 0;
    groups.bm = bm;
  }

 // plants
  const pl = new T.Group();
  const plantH = Math.max(0.02, pY);
  if (inp.positions.length) {
    pl.add(new T.Mesh(geometry(T, plants(inp.positions, plantH)),
      new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0, side: T.DoubleSide })));
  }
  groups.pl = pl;
  inp.positions.forEach(([x, z], i) => {
    const v = inp.plantValues[i];
    if (v === undefined || Math.hypot(x, z) < 0.015) return; // the centre pin already shows it
    pins.push({ key: `p${i}`, at: [x, plantH + plantCrown(plantH), z], text: String(v), kind: "plant", color: scaleCss(v), prio: 3 });
  });

 // contour labels (on the canopy) and the tent size
  const avoid: PlantPos[] = [...inp.positions, [0, 0]];
  contourLabelPoints(field, levels, avoid, Math.PI / 4).forEach((c, i) => {
    pins.push({ key: `c${i}`, at: [c.x, pY, c.z], text: String(c.level), kind: "contour", prio: 2 });
  });
  pins.push({ key: "dw", at: [0, 0, hl + 0.01], text: inp.fmtLen(tW), kind: "dim", prio: 1, edge: [[-hw, 0, hl], [hw, 0, hl]] });
  pins.push({ key: "dl", at: [hw + 0.01, 0, 0], text: inp.fmtLen(tL), kind: "dim", prio: 1, edge: [[hw, 0, -hl], [hw, 0, hl]] });

 // light-to-canopy indicator
  if (y > pY + 0.01) {
    const hg = new T.Group();
 // Outside the back-left corner (clear of the canopy pins in every preset).
    const [lx, lz] = indicatorXZ(sbox);
 // A dimension line: shaft, end ticks and arrow heads.
 // Drawn over the fixture: an annotation, not an object of the tent.
    const md = new MeshData(), w = 0.0045, gc = rgb(pal.dark ? "#e6e9ee" : "#3a4350");
    box(md, [w, Math.max(0.001, y - pY - 0.06), w], [lx, (y + pY) / 2, lz], gc);
    for (const yy of [y, pY]) box(md, [0.05, w, w], [lx, yy, lz], gc);
    const shaft = new T.Mesh(geometry(T, md), new T.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: pal.guideOpacity + 0.15, depthTest: false }));
    shaft.renderOrder = 8;
    hg.add(shaft);
    const arrMat = new T.MeshBasicMaterial({ color: pal.guide, transparent: true, opacity: pal.guideOpacity + 0.15, depthTest: false });
    const au = new T.Mesh(new T.ConeGeometry(0.012, 0.032, 10), arrMat);
    au.position.set(lx, y - 0.016, lz);
    au.rotation.z = Math.PI;
    au.renderOrder = 8;
    hg.add(au);
    const ad = new T.Mesh(new T.ConeGeometry(0.012, 0.032, 10), arrMat);
    ad.position.set(lx, pY + 0.016, lz);
    ad.renderOrder = 8;
    hg.add(ad);
    const s = sprite(inp.heightLabel, {});
    hg.add(s.obj);
    sprites.push({ ...s, at: [lx, y, lz], to: [lx, pY, lz], anchor: "dim", group: "hl" });
    groups.hl = hg;
  }
  return { groups, poles, footprint, sprites, pins, field, levels, box: sbox };
}

/**
 * Free what a removed group holds on the GPU: geometries, materials and their
 * textures, each once (the plant and fixture buffers may share). Sprites share
 * three's one built-in geometry, which stays.
 */
export function disposeTree(root: Object3D): void {
  const geos = new Set<Geometry>();
  const mats = new Set<Material>();
  root.traverse((o) => {
    if (o.geometry && !o.isSprite) geos.add(o.geometry);
    const m = o.material;
    if (m) (Array.isArray(m) ? m : [m]).forEach((x) => mats.add(x));
  });
  geos.forEach((g) => g.dispose());
  mats.forEach((m) => { if (m.map) m.map.dispose(); m.dispose(); });
}

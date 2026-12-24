// Controllers and sensors: the display panel (its screen shows the live climate),
// AC5 / AC10 strips with one lamp per real outlet, the single-outlet station, the
// air and light sensors and the time-lapse camera.
import type * as THREE from "three";
import type { Device } from "../equipment";
import { Local, type Kit, type Vec } from "../kit";
import type { BuildCtx, Part } from "../part";
import { outletSpot } from "../routes";
import { round, seam, stand } from "./shapes";

const HALF = Math.PI / 2;

/** A small canvas screen; stays blank where 2D canvas is not available. */
function screen(c: BuildCtx, w: number, h: number): { mesh: THREE.Mesh; draw: (lines: string[], on: boolean) => void; dispose: () => void } {
  const { T } = c, cv = document.createElement("canvas");
  cv.width = 192; cv.height = Math.round((192 * h) / w);
  const g = cv.getContext("2d"), tex = new T.CanvasTexture(cv);
  tex.encoding = T.sRGBEncoding; tex.minFilter = T.LinearFilter; tex.generateMipmaps = false;
  const mat = new T.MeshBasicMaterial({ map: tex }), mesh = new T.Mesh(new T.PlaneGeometry(w, h), mat);
  let last = "";
  return {
    mesh,
    draw(lines, on) {
      const key = `${on}|${lines.join("|")}`;
      if (!g || key === last) return;
      last = key;
      g.fillStyle = on ? "#0b1a22" : "#0b0c0e"; g.fillRect(0, 0, cv.width, cv.height);
      if (on) {
        const n = Math.max(1, Math.min(3, lines.length)), step = cv.height / (n + 0.4);
        g.textAlign = "center"; g.textBaseline = "middle";
        lines.slice(0, 3).forEach((t, i) => {
          let px = Math.min(step * 0.78, 44);
          g.font = `600 ${px}px system-ui, sans-serif`;
          const wide = g.measureText(t).width;
          if (wide > cv.width - 14) { px *= (cv.width - 14) / wide; g.font = `600 ${px}px system-ui, sans-serif`; }
          g.fillStyle = ["#ffc46b", "#7fd4ff", "#8ee6a8"][i]; g.fillText(t, cv.width / 2, step * (i + 0.7));
        });
      }
      tex.needsUpdate = true;
    },
    dispose() { tex.dispose(); mat.dispose(); },
  };
}

export function buildPanel(c: BuildCtx, climate: (slot: string) => Device | undefined): Part {
  const k = c.kit();
  k.soft("black", [19, 13, 2.4], [0, 0, 0], [0, 0, 0], 1, 3).soft("lens", [17.2, 9.6, 0.3], [0, 0.8, 1.1], [0, 0, 0], 0.15);
  for (const x of [-4, 0, 4]) k.soft("grey", [2.4, 0.8, 0.5], [x, -5.3, 1.2], [0, 0, 0], 0.25);
  // Sockets along the lower edge, one with the cable to the outlets; the holder behind.
  for (let i = 0; i < 5; i++) k.box("rubber", [1.5, 0.5, 1.2], [-6 + i * 3, -6.4, -0.1]);
  k.soft("clear", [1.2, 1.6, 0.9], [0, -7, -0.1], [0, 0, 0], 0.2).rod("cable", [0, -7.6, -0.1], [0, -Math.max(12, c.item.place.y - 0.5), -0.1], 0.32, 0.32, 8);
  k.soft("grey", [7, 7, 0.8], [0, 0.5, -1.5], [0, 0, 0], 0.3).box("steel", [3, 2, 1], [0, 1.5, -2]);
  const group = k.build(), s = screen(c, 16, 8.6);
  s.mesh.position.set(0, 0.8, 1.27); group.add(s.mesh);
  return {
    group, top: 10,
    set([d]) {
      const air = d ? climate(d.slot) : undefined;
      s.draw((air?.rows ?? []).slice(0, 3).map((r) => r.value), !!d && !d.offline);
    },
    dispose: s.dispose,
  };
}

/** A socket in a face that looks along y (`up`) or z: the well, its two holes and the earth clips. */
function socket(k: Kit, at: Vec, up: boolean): void {
  const q = new Local(k, k.matrix(at, up ? [0, 0, 0] : [HALF, 0, 0]));
  stand(q, "white", [[-0.1, 2.75], [0.22, 2.7], [0.3, 2.5], [0.22, 2.32], [0.04, 2.28]], 28); q.cyl("foil", 2.3, 2.3, 0.08, [0, 0.02, 0], [0, 0, 0], 28);
  for (const s of [-1, 1]) q.cyl("black", 0.36, 0.36, 0.1, [s * 0.95, 0.06, 0], [0, 0, 0], 12).box("wire", [0.7, 0.2, 0.3], [0, 0.12, s * 2.1]);
}

export function buildStrip(c: BuildCtx): Part {
  const n = Math.max(1, Math.min(10, c.item.outlets ?? 5)), k = c.kit(), { len, wide } = outletSpot(1, n);
  k.soft("white", [len, 4.6, wide], [0, 2.4, 0], [0, 0, 0], 1.2, 3).soft("lens", [6.4, 0.5, wide - 3.4], [-len / 2 + 5, 4.6, 0], [0, 0, 0], 0.2); seam(k, len, wide, 1.2, [0, 1.5, 0]);
  for (const s of [-1, 1]) k.soft("white", [3, 0.7, Math.min(6, wide * 0.5)], [s * (len / 2 + 0.9), 0.5, s < 0 ? wide * 0.24 : 0], [0, 0, 0], 0.3).cyl("steel", 0.55, 0.55, 0.1, [s * (len / 2 + 1.4), 0.88, s < 0 ? wide * 0.24 : 0], [0, 0, 0], 12);
  const lamps: THREE.MeshStandardMaterial[] = [];
  for (let i = 0; i < n; i++) {
    const { x, z } = outletSpot(i + 1, n);
    const m = c.M.own({ color: 0x23282e, emissive: 0x35c8ff, emissiveIntensity: 0, roughness: 0.4 });
    lamps.push(m);
    socket(k, [x, 4.7, z], true);
    k.cyl("grey", 0.62, 0.7, 0.24, [x + 3.2, 4.72, z + 2.8], [0, 0, 0], 14).ball(m, 0.46, [x + 3.2, 4.86, z + 2.8], [1, 0.6, 1], 10, 6);
  }
  k.tube("cable", [[-len / 2, 2, 0], [-len / 2 - 2.5, 1.2, 0], [-len / 2 - 5, 0.5, 0], [-len / 2 - 16, 0.5, 0]], 0.5, 18, 8).cyl("rubber", 0.6, 1, 2.4, [-len / 2 - 0.9, 1.9, 0], [0, 0, HALF - 0.25], 12);
  const group = k.build();
  return {
    group, top: 12,
    set([d]) { (d?.outlets ?? []).forEach((o, i) => { if (lamps[i]) lamps[i].emissiveIntensity = o.on && !o.offline ? 1.5 : 0; }); },
  };
}

export function buildStation(c: BuildCtx): Part {
  const lamp = c.M.own({ color: 0x23282e, emissive: 0x35c8ff, emissiveIntensity: 0, roughness: 0.4 });
  const k = c.kit().soft("white", [9, 14, 6], [0, 7, 0], [0, 0, 0], 1.6, 3).soft("lens", [7.4, 4.8, 0.3], [0, 11, 2.95], [0, 0, 0], 0.15).ring(lamp, 3.1, 0.18, [0, 4.6, 3.05], [0, 0, 0], 32);
  socket(k, [0, 4.6, 3], false);
  k.tube("cable", [[0, 3, -3], [0, 1.4, -4.6], [0, 0.5, -7], [0, 0.5, -11]], 0.45, 16, 8).cyl("rubber", 0.9, 0.6, 1.8, [0, 2.7, -3.4], [-HALF - 0.5, 0, 0], 12);
  const group = k.build(), s = screen(c, 6.4, 4);
  s.mesh.position.set(0, 11, 3.12); group.add(s.mesh);
  return {
    group, top: 19,
    set([d]) {
      const on = !!d?.on && !d.offline;
      lamp.emissiveIntensity = on ? 1.4 : 0;
      s.draw(d && !d.offline ? [d.value] : [], !!d && !d.offline);
    },
    dispose: s.dispose,
  };
}

export function buildSensor(c: BuildCtx): Part {
  const ppfd = c.item.kind === "ppfd", k = c.kit(), T = c.T;
  const lamp = c.M.own({ color: 0x1c2126, emissive: 0x39d98a, emissiveIntensity: 0, roughness: 0.4 });
  if (ppfd) {
    stand(k, "black", [[-1.2, 0], [-1.2, 3], [-0.8, 3.4], [0.6, 3.4], [1, 3.1], [1.1, 2.5], [1.1, 0]], 32); stand(k, "wire", [[1, 2.5], [1.35, 2.5], [1.35, 2.15], [1, 2.15]], 28);
    k.ball("white", 2.15, [0, 1.1, 0], [1, 0.6, 1], 24, 12).ball(lamp, 0.35, [0, 0.1, 3.35], 1, 10, 6).cyl("rubber", 0.5, 0.35, 1.6, [3.3, 0.9, 0], [0, 0, 0], 10);
  } else {
    k.soft("white", [6.4, 9.4, 3], [0, 0, 0], [0, 0, 0], 1.1, 3).ball(lamp, 0.42, [0, 3.5, 1.42], 1, 10, 6); seam(new Local(k, k.matrix([0, 0, -0.3], [HALF, 0, 0])), 6.4, 9.4, 1.1, [0, 0, 0], "grey");
    for (let i = 0; i < 7; i++) k.soft("rubber", [4.4, 0.34, 0.3], [0, -3.5 + i * 0.86, 1.45], [0, 0, 0], 0.14);
    k.ring("grey", 0.7, 0.18, [0, 5, 0], [0, 0, 0], 16);
  }
  const group = k.build(), cable = new T.Mesh(new T.CylinderGeometry(0.22, 0.22, 1, 6), c.M.get("cable"));
  group.add(cable);
  return {
    group, top: 8,
    set([d]) { lamp.emissiveIntensity = d && !d.offline ? 1.2 : 0; },
    moved(p) {
      const y0 = ppfd ? 1.7 : 5.6, len = Math.max(1, c.tent.h - 3 - p.y - y0);
      cable.scale.y = len; cable.position.set(ppfd ? 3.3 : 0, y0 + len / 2, 0);
    },
  };
}

export function buildCamera(c: BuildCtx): Part {
  const rec = c.M.own({ color: 0x2a1c1c, emissive: 0xff3b30, emissiveIntensity: 0, roughness: 0.4 });
  const tilt = new c.T.Group(), group = new c.T.Group(), k = c.kit(), b = c.kit();
  round(k, "white", [[-4.6, 0], [-4.6, 1.9], [-4.2, 2.6], [-3, 2.95], [3.6, 3.05], [4.4, 3.05], [4.6, 2.9]], 32); round(k, "black", [[4.2, 0], [4.2, 2.85], [4.7, 2.85], [4.8, 2.7], [4.5, 2.2], [4.5, 0]], 32);
  round(k, "steel", [[4.4, 1.75], [5.1, 1.75], [5.1, 1.5], [4.7, 1.35]], 28); k.ball("lens", 1.5, [0, 0, 4.5], [1, 1, 0.5], 20, 12).ball(rec, 0.3, [0, 2.3, 4.7], 1, 8, 6);
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + 0.52; if (i !== 1) k.cyl("#5a1f1f", 0.24, 0.24, 0.1, [Math.cos(a) * 2.25, Math.sin(a) * 2.25, 4.62], [HALF, 0, 0], 8); }
  // Visor over the lens.
  k.add("white", new c.T.CylinderGeometry(3.25, 3.25, 8.4, 28, 1, true, Math.PI - 1.15, 2.3), k.matrix([0, 0, 1.6], [HALF, 0, 0])); k.build(tilt);
  tilt.rotation.x = 0.55; group.add(tilt);
  b.rod("white", [0, 1.6, -2.6], [0, 5, -4], 0.75, 0.75, 12).ball("grey", 1.15, [0, 1.8, -2.7], 1, 14, 10); stand(b, "white", [[4.6, 0], [4.6, 2.2], [5, 2.7], [5.9, 2.7], [5.9, 0]], 26, [0, 0, -4]);
  b.tube("cable", [[0, 0, -4.4], [0, 1, -6.4], [0, 4, -7.2], [0, 5.8, -6.4]], 0.25, 14, 6).build(group);
  let on = false;
  return {
    group, top: 9,
    set([d]) { on = !!d?.on && !d.offline; rec.emissiveIntensity = on ? 1.6 : 0; },
  };
}

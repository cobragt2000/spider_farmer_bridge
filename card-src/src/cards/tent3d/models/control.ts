// Controllers and sensors: the display panel (its screen shows the live climate),
// AC5 / AC10 strips with one lamp per real outlet, the single-outlet station, the
// air and light sensors and the time-lapse camera.
import type * as THREE from "three";
import type { Device } from "../equipment";
import type { BuildCtx, Part } from "../part";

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
  k.box("black", [19, 13, 2.2], [0, 0, 0]).box("grey", [2.4, 1, 0.4], [-4, -5.4, 1.2]).box("grey", [2.4, 1, 0.4], [0, -5.4, 1.2]).box("grey", [2.4, 1, 0.4], [4, -5.4, 1.2]);
  k.tube("cable", [[0, -6, -0.4], [0.5, -20, -0.8], [-0.4, -48, -0.8], [0, -Math.max(52, c.item.place.y - 3), -0.6]], 0.35, 20, 6);
  const group = k.build(), s = screen(c, 16, 8.6);
  s.mesh.position.set(0, 0.8, 1.15); group.add(s.mesh);
  return {
    group, top: 10,
    set([d]) {
      const air = d ? climate(d.slot) : undefined;
      s.draw((air?.rows ?? []).slice(0, 3).map((r) => r.value), !!d && !d.offline);
    },
    dispose: s.dispose,
  };
}

export function buildStrip(c: BuildCtx): Part {
  const n = Math.max(1, Math.min(10, c.item.outlets ?? 5)), k = c.kit(), rows = n > 5 ? 2 : 1, per = Math.ceil(n / rows);
  const len = per * 7.4 + 10, wide = rows * 8 + 2.5;
  k.box("white", [len, 4.6, wide], [0, 2.3, 0]).box("black", [6.4, 0.5, wide - 2], [-len / 2 + 4.4, 4.7, 0]);
  const lamps: THREE.MeshStandardMaterial[] = [];
  for (let i = 0; i < n; i++) {
    const row = Math.floor(i / per), x = -len / 2 + 12.5 + (i % per) * 7.4, z = rows === 1 ? 0 : (row - 0.5) * 8;
    const m = c.M.own({ color: 0x23282e, emissive: 0x35c8ff, emissiveIntensity: 0, roughness: 0.4 });
    lamps.push(m);
    k.cyl("foil", 2.7, 2.7, 0.5, [x, 4.8, z], [0, 0, 0], 20);
    for (const q of [-0.9, 0.9]) k.cyl("black", 0.4, 0.4, 0.1, [x + q, 5.12, z], [0, 0, 0], 8);
    k.ball(m, 0.6, [x + 3.2, 5, z + 2.8], 1, 8, 6);
  }
  k.tube("cable", [[-len / 2, 2, 0], [-len / 2 - 7, 1, 1.4], [-len / 2 - 16, 0.6, -2]], 0.5, 12, 6);
  const group = k.build();
  return {
    group, top: 12,
    set([d]) { (d?.outlets ?? []).forEach((o, i) => { if (lamps[i]) lamps[i].emissiveIntensity = o.on && !o.offline ? 1.5 : 0; }); },
  };
}

export function buildStation(c: BuildCtx): Part {
  const lamp = c.M.own({ color: 0x23282e, emissive: 0x35c8ff, emissiveIntensity: 0, roughness: 0.4 });
  const k = c.kit().box("white", [9, 14, 6], [0, 7, 0]).cyl("foil", 3, 3, 0.4, [0, 4.6, 3.1], [HALF, 0, 0], 20).ring(lamp, 3.2, 0.25, [0, 4.6, 3.2], [0, 0, 0], 24);
  k.tube("cable", [[0, 3, -3], [0, 1, -9], [3, 0.6, -18]], 0.45, 12, 6);
  const group = k.build(), s = screen(c, 6.4, 4);
  s.mesh.position.set(0, 11, 3.06); group.add(s.mesh);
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
  if (ppfd) k.cyl("black", 3.4, 3.2, 2.2, [0, 0, 0], [0, 0, 0], 24).ball("white", 2.2, [0, 1, 0], [1, 0.55, 1], 18, 10).ball(lamp, 0.4, [0, 0.2, 3.3], 1, 8, 6);
  else {
    k.box("white", [6.4, 9.4, 3], [0, 0, 0]).ball(lamp, 0.5, [0, 3.6, 1.5], 1, 8, 6);
    for (let i = 0; i < 6; i++) k.box("grey", [4.6, 0.35, 0.3], [0, -3.4 + i * 0.95, 1.5]);
  }
  const group = k.build(), cable = new T.Mesh(new T.CylinderGeometry(0.22, 0.22, 1, 6), c.M.get("cable"));
  group.add(cable);
  return {
    group, top: 8,
    set([d]) { lamp.emissiveIntensity = d && !d.offline ? 1.2 : 0; },
    moved(p) {
      const y0 = ppfd ? 1.8 : 4.7, len = Math.max(1, c.tent.h - 3 - p.y - y0);
      cable.scale.y = len; cable.position.set(ppfd ? 3 : 0, y0 + len / 2, 0);
    },
  };
}

export function buildCamera(c: BuildCtx): Part {
  const rec = c.M.own({ color: 0x2a1c1c, emissive: 0xff3b30, emissiveIntensity: 0, roughness: 0.4 });
  const tilt = new c.T.Group(), group = new c.T.Group();
  c.kit().cyl("white", 3, 2.7, 9, [0, 0, 0], [HALF, 0, 0], 22).cyl("black", 2.7, 2.7, 0.5, [0, 0, 4.6], [HALF, 0, 0], 22).ball("lens", 1.7, [0, 0, 4.6], [1, 1, 0.5], 16, 10).ball(rec, 0.45, [0, 2, 4.7], 1, 8, 6).build(tilt);
  tilt.rotation.x = 0.55; group.add(tilt);
  c.kit().rod("grey", [0, 0, -2], [0, 5, -4], 0.8, 0.8, 8).box("grey", [5, 1, 5], [0, 5.4, -4]).build(group);
  let on = false;
  return {
    group, top: 9,
    set([d]) { on = !!d?.on && !d.offline; rec.emissiveIntensity = on ? 1.6 : 0; },
  };
}

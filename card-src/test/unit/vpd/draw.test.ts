// The VPD canvas drawing calls, recorded with a fake 2D context and pinned to
// the painter's own output.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VpdPainter } from "../../../src/cards/tent/tabs/vpd/draw";
import { computeReadings, type Band, type VpdView } from "../../../src/cards/tent/tabs/vpd/model";
import type { Sample } from "../../../src/core/history";

type Log = unknown[][];

const round = (v: unknown): unknown =>
  typeof v === "number" ? Math.round(v * 1e9) / 1e9
  : Array.isArray(v) ? v.map(round)
  : v && typeof v === "object" ? `<${(v as object).constructor?.name ?? "object"}>`
  : v;

function checksum(d: Uint8ClampedArray): string {
  let a = 0, b = 0;
  for (let i = 0; i < d.length; i++) { a = (a + d[i]) % 65521; b = (b + a) % 65521; }
  return `${d.length}:${a}:${b}`;
}

/** A 2D context that records every call and property write. */
function recorder(log: Log): CanvasRenderingContext2D {
  const props: Record<string | symbol, unknown> = {};
  return new Proxy(props, {
    get(_t, prop) {
      if (prop === "createImageData") {
        return (w: number, h: number) => {
          log.push(["createImageData", w, h]);
          return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
        };
      }
      if (prop === "putImageData") {
        return (img: { data: Uint8ClampedArray }, x: number, y: number) => log.push(["putImageData", checksum(img.data), x, y]);
      }
      if (prop in props) return props[prop];
      return (...args: unknown[]) => { log.push([String(prop), ...args.map(round)]); };
    },
    set(_t, prop, v) {
      log.push(["set", String(prop), round(v)]);
      props[prop] = v;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

function fakeCanvas(log: Log): HTMLCanvasElement {
  const ctx = recorder(log);
  return { clientWidth: 0, width: 0, height: 0, style: {} as CSSStyleDeclaration, getContext: () => ctx } as unknown as HTMLCanvasElement;
}

let offLog: Log;
beforeEach(() => {
  offLog = [];
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => recorder(offLog) as never);
});
afterEach(() => vi.restoreAllMocks());

interface Case {
  name: string;
  view: VpdView;
  temp: string;
  unit: string;
  rh: string;
  leafVpd?: string;
  band: Band;
  highlight: boolean;
  leaf: boolean;
  points?: Sample[];
}

const pts = (n: number): Sample[] =>
  Array.from({ length: n }, (_, i) => ({ t: 1_763_600_000_000 + i * 2_880_000, v: 0.1 + (i % 9) * 0.27 }));

const CASES: Case[] = [
  { name: "grid °C", view: "grid", temp: "24.6", unit: "°C", rh: "58.2", leafVpd: "1.05", band: [0.8, 1.2], highlight: false, leaf: false },
  { name: "grid °C highlight + leaf", view: "grid", temp: "24.6", unit: "°C", rh: "58.2", leafVpd: "1.05", band: [1.2, 1.6], highlight: true, leaf: true },
  { name: "grid °F highlight + leaf, no leaf sensor", view: "grid", temp: "77", unit: "°F", rh: "62", band: [0.4, 0.8], highlight: true, leaf: true },
  { name: "grid off-scale reading", view: "grid", temp: "40", unit: "°C", rh: "15", leafVpd: "4", band: [0.8, 1.2], highlight: false, leaf: true },
  { name: "trend loading", view: "trend", temp: "24.6", unit: "°C", rh: "58.2", band: [0.8, 1.2], highlight: false, leaf: false },
  { name: "trend loading highlight", view: "trend", temp: "24.6", unit: "°C", rh: "58.2", band: [0.1, 2.4], highlight: true, leaf: false },
  { name: "trend one point", view: "trend", temp: "24.6", unit: "°C", rh: "58.2", band: [0.8, 1.2], highlight: false, leaf: false, points: pts(1) },
  { name: "trend series highlight", view: "trend", temp: "24.6", unit: "°C", rh: "58.2", band: [0.8, 1.2], highlight: true, leaf: true, points: pts(40) },
];

describe("VPD canvas drawing", () => {
  for (const c of CASES) {
    it(c.name, () => {
      const newLog: Log = [];
      const r = computeReadings(
        { state: c.temp, unit: c.unit }, { state: c.rh }, c.leafVpd,
      );
      expect(r).not.toBeNull();
      new VpdPainter().draw(fakeCanvas(newLog), {
        view: c.view, band: c.band, highlight: c.highlight, leaf: c.leaf, accent: "#ff7a1a", r: r!, points: c.points,
      });
      expect(newLog).toMatchSnapshot();
      expect(offLog).toMatchSnapshot();
      expect(newLog.length).toBeGreaterThan(5);
    });
  }

  it("reuses the phase-grid bitmap while size, unit and band stay the same", () => {
    const painter = new VpdPainter();
    const r = computeReadings({ state: "24", unit: "°C" }, { state: "60" }, "1")!;
    const inp = { view: "grid" as const, band: [0.8, 1.2] as Band, highlight: true, leaf: false, accent: "#fff", r };
    painter.draw(fakeCanvas([]), inp);
    expect(offLog.filter((l) => l[0] === "putImageData")).toHaveLength(1);
    painter.draw(fakeCanvas([]), { ...inp, r: computeReadings({ state: "26", unit: "°C" }, { state: "50" }, "1.2")! });
    expect(offLog.filter((l) => l[0] === "putImageData")).toHaveLength(1);
    painter.draw(fakeCanvas([]), { ...inp, band: [1.2, 1.6] });
    expect(offLog.filter((l) => l[0] === "putImageData")).toHaveLength(2);
  });

  it("draws nothing (and does not throw) without a 2D context", () => {
    const cv = { clientWidth: 0, style: {}, getContext: () => { throw new Error("no canvas"); } } as unknown as HTMLCanvasElement;
    const r = computeReadings({ state: "24", unit: "°C" }, { state: "60" }, undefined)!;
    expect(() => new VpdPainter().draw(cv, { view: "grid", band: [0.8, 1.2], highlight: false, leaf: false, accent: "#fff", r })).not.toThrow();
  });

  it("shows an error message instead of an empty trend when the history fetch failed", () => {
    const log: Log = [];
    const r = computeReadings({ state: "24", unit: "°C" }, { state: "60" }, undefined)!;
    new VpdPainter().draw(fakeCanvas(log), {
      view: "trend", band: [0.8, 1.2], highlight: false, leaf: false, accent: "#fff", r, points: [], error: "boom",
    });
    expect(log).toContainEqual(["fillText", "Could not load the VPD history.", 230, 105]);
  });
});

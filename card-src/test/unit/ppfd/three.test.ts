// The lazy three.js loader: URL beside the bundle, one shared load for all cards,
// an existing window.THREE used as is, retry after a failed load.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type W = Window & { THREE?: unknown };
type Mod = typeof import("../../../src/cards/ppfd/three");

async function fresh(): Promise<Mod> {
  vi.resetModules();
  return import("../../../src/cards/ppfd/three");
}
let injected: HTMLScriptElement[] = [];
const scripts = () => injected;

beforeEach(() => {
  delete (window as W).THREE;
  injected = [];
  // Record the injected <script> instead of connecting it (happy-dom does not load scripts).
  vi.spyOn(document.head, "appendChild").mockImplementation((n) => {
    injected.push(n as HTMLScriptElement);
    return n;
  });
});
afterEach(() => vi.restoreAllMocks());

describe("threeSrc", () => {
  it("prefers the bundle's own URL", async () => {
    const m = await fresh();
    expect(m.threeSrc("http://ha.local:8123/sf_bridge_frontend/spider-farmer-card.js?v=4.0.0"))
      .toBe("http://ha.local:8123/sf_bridge_frontend/three.min.js");
  });
  it("falls back to the bundle's <script src>, then to the integration path", async () => {
    const m = await fresh();
    expect(m.threeSrc("file:///x.js")).toBe("/sf_bridge_frontend/three.min.js");
    const s = document.createElement("script");
    s.setAttribute("src", "http://ha.local/local/spider-card-dev/spider-farmer-card-dev.js");
    vi.spyOn(document, "querySelectorAll").mockReturnValue([s] as unknown as NodeListOf<Element>);
    expect(m.threeSrc(undefined)).toBe("http://ha.local/local/spider-card-dev/three.min.js");
  });
});

describe("loadThree", () => {
  it("uses an existing window.THREE without loading anything", async () => {
    const m = await fresh();
    const T = { marker: 1 };
    (window as W).THREE = T;
    await expect(m.loadThree()).resolves.toBe(T);
    expect(scripts()).toHaveLength(0);
  });
  it("injects one script for any number of cards and resolves them all", async () => {
    const m = await fresh();
    const a = m.loadThree();
    const b = m.loadThree();
    expect(scripts()).toHaveLength(1);
    const T = { marker: 2 };
    (window as W).THREE = T;
    scripts()[0].onload?.(new Event("load"));
    await expect(a).resolves.toBe(T);
    await expect(b).resolves.toBe(T);
  });
  it("rejects on a failed load and lets a later card retry", async () => {
    const m = await fresh();
    const a = m.loadThree();
    scripts()[0].onerror?.(new Event("error"));
    await expect(a).rejects.toThrow(/three\.min\.js/);
    void m.loadThree().catch(() => undefined);
    expect(scripts()).toHaveLength(2);
  });
});

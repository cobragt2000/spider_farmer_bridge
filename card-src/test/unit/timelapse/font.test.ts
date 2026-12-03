// The overlay font is registered lazily (first time-lapse render), once per page,
// at the document level.
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  SF_OVERLAY_FAMILY, SF_OVERLAY_WOFF2_B64, ensureOverlayFont, resetOverlayFontForTests,
} from "../../../src/cards/timelapse/font";

interface FakeFace { family: string; src: string; desc: unknown }

function stubFonts(present: string[] = []) {
  const added: FakeFace[] = [];
  const created: FakeFace[] = [];
  class FontFaceStub {
    family: string;
    constructor(family: string, public src: string, public desc: unknown) {
      this.family = family;
      created.push(this);
    }
    load() { return Promise.resolve(this); }
  }
  vi.stubGlobal("FontFace", FontFaceStub);
  const fonts = {
    forEach: (cb: (f: { family: string }) => void) => present.forEach((family) => cb({ family })),
    add: (f: FakeFace) => { added.push(f); },
  };
  Object.defineProperty(document, "fonts", { value: fonts, configurable: true });
  return { added, created };
}

afterEach(() => {
  vi.unstubAllGlobals();
  resetOverlayFontForTests();
});

describe("time-lapse overlay font", () => {
  it("ships a real SF Overlay WOFF2", () => {
    expect(SF_OVERLAY_FAMILY).toBe("SF Overlay");
    // The base64 decodes to the WOFF2 magic ("wOF2" -> "d09G..."), i.e. a real font payload.
    expect(SF_OVERLAY_WOFF2_B64).toMatch(/^d09G/);
    expect(SF_OVERLAY_WOFF2_B64.length).toBeGreaterThan(1000);
  });

  it("registers once, on first use", async () => {
    const { added, created } = stubFonts();
    expect(created).toHaveLength(0); // importing the module registered nothing
    ensureOverlayFont();
    ensureOverlayFont();
    await Promise.resolve();
    await Promise.resolve();
    expect(created).toHaveLength(1);
    expect(created[0].family).toBe("SF Overlay");
    expect(created[0].src).toBe(`url(data:font/woff2;base64,${SF_OVERLAY_WOFF2_B64}) format("woff2")`);
    expect(created[0].desc).toEqual({ style: "normal", weight: "400" });
    expect(added).toHaveLength(1);
  });

  it("does not add a second copy when the page already has it", () => {
    const { created } = stubFonts(["SF Overlay"]);
    ensureOverlayFont();
    expect(created).toHaveLength(0);
  });
});

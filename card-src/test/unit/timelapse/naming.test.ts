// Time-lapse identity: the slug must stay stable for every input
// (existing instances, folders and the backend's slug depend on it).
import { describe, expect, it } from "vitest";
import { tlBaseName, tlDefaultDir, tlIdFor, tlIntervalTag } from "../../../src/cards/timelapse/naming";

const INTERVALS: unknown[] = [
  0, 1, 45, 59, 60, 120, 300, 600, 900, 1200, 1800, 2700, 3600, 5400, 7200, 43200, 86400, 172800, 90000,
  -300, 300.5, NaN, Infinity, "300", "86400", "", "abc", undefined, null,
];

const TITLES: unknown[] = [
  "", "   ", "Grow", "Grow Bench", "  Grow   Bench  ", "Grow\tTent\nNight", "Grow-Time-lapse", "Grow Time-lapse",
  "Größe Zelt", "Ünïcödé ✓ 🌱 Kamera", "日本語のタイトル", "__lead__", "trail___", "a" + "_".repeat(5000) + "b",
  "_".repeat(10000), "-".repeat(300), "MiXeD CaSe 42", "Tent #1 (main)", "a.b.c", "x/y\\z", "..", undefined, null,
];

const CAMERAS: unknown[] = [
  "", "camera.tent_cam", "camera.grow_bench_profile_000", "tent_cam", "camera.", "camera.camera.x",
  "camera.Ünï_cam", "camera._x_", "camera.a__b", "sensor.camera.x", "CAMERA.Upper", undefined, null,
];

describe("time-lapse naming", () => {
  it("tlIntervalTag", () => {
    for (const s of INTERVALS) expect(tlIntervalTag(s as number), String(s)).toMatchSnapshot();
  });

  it("tlBaseName over titles × cameras × intervals", () => {
    for (const t of TITLES) for (const c of CAMERAS) for (const i of [0, 300, 86400, 7200, 45, "600", NaN]) {
      expect(tlBaseName(t as string, c as string, i as number)).toMatchSnapshot();
    }
  });

  it("tlIdFor over titles × cameras × intervals (unicode, long underscore runs, empty)", () => {
    for (const t of TITLES) for (const c of CAMERAS) for (const i of INTERVALS) {
      expect(tlIdFor(t as string, c as string, i as number)).toMatchSnapshot();
    }
  });

  it("known slugs", () => {
    expect(tlIdFor("Grow", "camera.tent_cam", 300)).toBe("grow_tent_cam_5m");
    expect(tlIdFor("Grow Time-lapse", "camera.tent_cam", 86400)).toBe("grow_time_lapse_tent_cam_1d");
    expect(tlIdFor("", "", 0)).toBe("timelapse");
    expect(tlIdFor("___", "camera.___", 0)).toBe("timelapse");
    expect(tlIdFor("🌱", "", 0)).toBe("timelapse");
    expect(tlBaseName("Grow Bench", "camera.grow_bench_profile_000", 300)).toBe("Grow-Bench_grow_bench_profile_000_5m");
  });

  it("random inputs", () => {
    const alphabet = "aZ09 _-.ÄöüßéΩж日🌱\t";
    let seed = 7;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let n = 0; n < 2000; n++) {
      const word = (len: number) => Array.from({ length: len }, () => alphabet[Math.floor(rnd() * alphabet.length)]).join("");
      const t = word(Math.floor(rnd() * 20));
      const c = (rnd() < 0.7 ? "camera." : "") + word(Math.floor(rnd() * 15));
      const i = [0, 300, 600, 3600, 86400, Math.floor(rnd() * 200000)][Math.floor(rnd() * 6)];
      expect(tlIdFor(t, c, i), JSON.stringify([t, c, i])).toMatchSnapshot();
    }
  });

  it("default folder equals the editor's", () => {
    for (const t of TITLES.slice(0, 12)) for (const c of CAMERAS) for (const i of [undefined, 0, 300, "600", 86400]) {
      const cfg = { title: t, camera: c, interval: i };
      expect(tlDefaultDir(t as string, c as string, i)).toMatchSnapshot();
    }
  });
});

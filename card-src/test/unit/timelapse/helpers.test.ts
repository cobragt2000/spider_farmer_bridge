// Display, overlay, drag and colour helpers of the time-lapse card: each is a
// standalone function, pinned here against its own captured output.
import { afterEach, describe, expect, it, vi } from "vitest";
import { dayNumber, fmtInterval, fmtSize, fmtStamp, nowStamp, waitMsg, ymdDate } from "../../../src/cards/timelapse/format";
import { dragMove, hsv2rgb, overlayItems, wheelColor, type Box, type DragGrab } from "../../../src/cards/timelapse/overlay";
import { draftFromStatus } from "../../../src/cards/timelapse/settings";
import type { TlFrame } from "../../../src/cards/timelapse/types";

afterEach(() => { vi.useRealTimers(); });

describe("format helpers", () => {
  it("fmtStamp / fmtSize / fmtInterval", () => {
    for (const s of ["20261120-081500", "20261120-0815", "x", "", undefined, "2026-11-20 08:15:00"]) {
      expect(fmtStamp(s)).toMatchSnapshot();
    }
    for (const n of [0, 1, 512, 1023, 1024, 1536, 10240, 1048576, 3145728, 5e9, 1.5e12, 9e15, NaN]) {
      expect(fmtSize(n)).toMatchSnapshot();
    }
    for (const s of [0, 30, 59, 60, 300, 600, 900, 1200, 1800, 2700, 3600, 5400, 7200, 86400, 172800, "600", undefined, "x"]) {
      expect(fmtInterval(s)).toMatchSnapshot();
    }
  });

  it("ymdDate / dayNumber / nowStamp", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-20T12:00:00Z"));
    for (const s of ["20261118-060000", "20260101-000000", "", undefined, "garbage"]) {
      expect(ymdDate(s)).toMatchSnapshot();
    }
    const sessions = ["20261118-060000", "20261031-235959", "", undefined];
    const frames: (TlFrame | undefined)[] = [
      undefined, { name: "a", url: "u", stamp: "20261118-070000" }, { name: "b", url: "u", stamp: "20261201-000000" },
      { name: "c", url: "u", stamp: "" },
    ];
    for (const session of sessions) for (const cur of frames) {
      expect(dayNumber(session, cur?.stamp)).toMatchSnapshot();
    }
    expect(nowStamp()).toMatchSnapshot();
  });

  it("waitMsg", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-20T12:00:00Z"));
    for (const nc of [undefined, "", "2026-11-20T11:59:00Z", "2026-11-20T12:00:00Z", "2026-11-20T12:00:30Z",
      "2026-11-20T12:05:00Z", "2026-11-20T13:41:07Z", "2026-11-21T00:10:00Z", "2026-11-20T23:59:59.5Z"]) {
      expect(waitMsg(nc, true)).toMatchSnapshot();
    }
    // The default is 24-hour (no AM/PM); passing hour12 adds AM/PM.
    expect(waitMsg("2026-11-20T13:41:07Z")).not.toMatch(/AM|PM/);
    expect(waitMsg("2026-11-20T13:41:07Z", true)).toMatch(/AM|PM/);
  });
});

describe("overlay items", () => {
  const frame: TlFrame = {
    name: "f", url: "u", stamp: "20261120-080000",
    data: { temp: "24.1°C", humidity: "57%", vpd: "1.2kPa", ppfd: "600 µmol/m²/s", co2: 0 },
  };
  const live = { temp: "25°C", ppfd: "640µmol/m2/s" };
  const sources: Record<string, unknown>[] = [
    {},
    { overlay_fields: ["temp", "humidity", "vpd", "timestamp"] },
    { overlay_fields: ["timestamp", "day", "temp", "ppfd", "co2", "unknown"], overlay_grouped: false },
    { overlay_fields: ["temp", "ppfd"], overlay_orient: "h", overlay_labels: false, overlay_pos: { group: [60, 20] } },
    { overlay_fields: ["temp", "humidity", "day"], overlay_grouped: false, overlay_pos: { temp: [80, 5], humidity: ["7", "9"], day: [1] } },
    { overlay_fields: Array.from({ length: 10 }, () => "temp"), overlay_grouped: false },
    { overlay_fields: ["temp"], overlay_pos: "nope" },
    { overlay_fields: ["temp", "timestamp"], overlay_panel: "dp1" },
  ];
  for (const [i, src] of sources.entries()) {
    for (const editing of [false, true]) for (const cur of [frame, undefined]) for (const lv of [live, {}]) {
      it(`source ${i} editing=${editing} frame=${!!cur} live=${Object.keys(lv).length}`, () => {
        const got = overlayItems(src, cur, { editing, live: editing ? lv : null, day: () => 4, now: () => "NOW" });
        expect(got).toMatchSnapshot();
      });
    }
  }
});

describe("drag placement", () => {
  const stage: Box = { left: 10, top: 20, right: 650, bottom: 380, width: 640, height: 360 };
  const sib = (l: number, t: number, w: number, h: number): Box => ({ left: l, top: t, right: l + w, bottom: t + h, width: w, height: h });
  const grabs: DragGrab[] = [
    { key: "group", grabX: 5, grabY: 5, w: 120, h: 60, lastX: 20, lastY: 30, sibs: [] },
    { key: "temp", grabX: 10, grabY: 4, w: 80, h: 18, lastX: 100, lastY: 100, sibs: [sib(200, 100, 80, 18), sib(100, 140, 90, 18)] },
    { key: "day", grabX: 0, grabY: 0, w: 0, h: 0, lastX: 0, lastY: 0, sibs: [sib(300, 200, 50, 20)] },
  ];
  const moves: [number, number][] = [[0, 0], [15, 25], [150, 110], [230, 105], [120, 150], [600, 300], [900, 900], [340, 190], [-50, 500]];
  it("dragMove", () => {
    for (const g0 of grabs) {
      const g = { ...g0, sibs: [...g0.sibs] };
      for (const [x, y] of moves) {
        expect(dragMove(g, x, y, stage), `${g.key} ${x},${y}`).toMatchSnapshot();
      }
    }
  });
});

describe("colour wheel and settings draft", () => {
  it("hsv2rgb / wheelColor", () => {
    for (const h of [0, 30, 59.9, 60, 119, 120, 180, 239, 240, 299, 300, 359.9]) for (const s of [0, 0.3, 1]) for (const v of [0, 0.5, 1]) {
      expect(hsv2rgb(h, s, v)).toMatchSnapshot();
    }
    const box: Box = { left: 5, top: 7, right: 109, bottom: 111, width: 104, height: 104 };
    for (const [x, y] of [[57, 59], [5, 59], [109, 59], [57, 7], [57, 111], [80, 30], [20, 100], [200, 200]]) {
      expect(wheelColor(x, y, box), `${x},${y}`).toMatchSnapshot();
    }
  });

  it("draftFromStatus", () => {
    const attrSets: Record<string, unknown>[] = [
      {},
      { interval_s: 600, retention_days: 14, capturing: true, overlay: 1, overlay_burn: 0, overlay_panel: "dp2",
        overlay_fields: ["day"], overlay_color: "#ff0000", overlay_font: 16, overlay_grouped: false,
        overlay_pos: { group: [1, 2] }, overlay_orient: "h", overlay_labels: false, align: false, daily_at: "06:30" },
      { interval_s: "x", overlay_fields: "temp", overlay_pos: null, overlay_orient: "x", overlay_grouped: null },
    ];
    for (const a of attrSets) for (const panels of [[], ["dp1", "dp2"]]) {
      expect(draftFromStatus(a, panels)).toMatchSnapshot();
    }
  });
});

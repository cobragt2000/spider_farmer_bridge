// Log timeline helpers: segments, events, axis marks / ticks and the time texts.
// English output only: loc() passes the text through when no language is set.
import { describe, expect, it } from "vitest";
import {
  ago, axisMarks, duration, eventTime, events, segments, tickStyle,
} from "../../../src/cards/tent/tabs/logs/timeline";
import type { Transition } from "../../../src/core/history";

const H = 3600 * 1000;
const E = Date.parse("2026-11-20T12:00:00Z");

const series: Record<string, Transition[]> = {
  empty: [],
  offOnly: [{ t: E - 30 * H, on: false }],
  onSinceBefore: [{ t: E - 30 * H, on: true }],
  mixed: [
    { t: E - 24 * H, on: false }, { t: E - 18 * H, on: true }, { t: E - 12 * H, on: false },
    { t: E - 2 * H, on: true }, { t: E - H, on: false }, { t: E - 10 * 60000, on: true },
  ],
  repeated: [{ t: E - 5 * H, on: true }, { t: E - 4 * H, on: true }, { t: E - 3 * H, on: false }, { t: E - 3 * H, on: true }],
  many: Array.from({ length: 25 }, (_, i) => ({ t: E - (25 - i) * 600000, on: i % 2 === 0 })),
  future: [{ t: E - H, on: true }, { t: E + H, on: false }],
};

describe("segments / events", () => {
  for (const [name, tr] of Object.entries(series)) {
    for (const range of [1, 6, 24, 168]) {
      it(`${name} ${range}h`, () => {
        const s = E - range * H;
        expect(segments(tr, s, E)).toMatchSnapshot();
        expect(events(tr, E)).toMatchSnapshot();
      });
    }
  }
});

describe("axis and ticks", () => {
  for (const range of [1, 3, 6, 12, 24, 36, 48, 100, 168, 200, 2.5, 0.5]) {
    it(`${range}h`, () => {
      expect(axisMarks(range)).toMatchSnapshot();
      expect(tickStyle(range)).toMatchSnapshot();
    });
  }
});

describe("time texts", () => {
  it("durations and ages", () => {
    for (const ms of [0, 20000, 30000, 59000, 60000, 89000, 90000, 45 * 60000, 59.6 * 60000, H, 61 * 60000,
      2 * H + 24 * 60000, 23 * H + 59 * 60000, 24 * H, 47 * H, 49 * H, 7 * 24 * H, 30 * 24 * H]) {
      expect(duration(ms), `dur ${ms}`).toMatchSnapshot();
      expect(ago(ms), `ago ${ms}`).toMatchSnapshot();
    }
  });
  it("event clock time", () => {
    for (const h12 of [false, true]) {
      for (const t of [E, E - 9 * H - 36 * 60000, E - 12 * H, E + 5 * 60000]) {
        expect(eventTime(t, h12)).toMatchSnapshot();
      }
    }
  });
});

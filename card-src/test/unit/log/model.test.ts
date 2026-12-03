// Log tab filtering: rows kept, their order, and the type options offered.
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  filterLog, formatEpoch, localDate, msUntilMidnight, type AlarmEvent, type LogFilter, type LogSource,
} from "../../../src/cards/tent/tabs/log/model";

/** Deterministic pseudo-random events around 19–21 Nov 2026 (duplicates included). */
function events(seed: number, n: number): AlarmEvent[] {
  let s = seed;
  const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  const devices: [number, string | null][] = [[1, "Air Temp"], [2, "Humidity"], [3, "VPD"], [17, "4-in-1 Sensor"], [18, "4-in-1 Sensor"], [42, null]];
  const base = Date.parse("2026-11-19T00:00:00Z") / 1000;
  const out: AlarmEvent[] = [];
  for (let i = 0; i < n; i++) {
    const [devType, device] = devices[Math.floor(rnd() * devices.length)];
    const alarmType = rnd() < 0.4 ? null : 1 + Math.floor(rnd() * 3);
    const epoch = base + Math.floor(rnd() * 3 * 86400);
    out.push({ id: i, epoch, devType, device, alarmType, alarm: alarmType == null ? "Restoring normal" : `Alarm ${alarmType}` });
    if (rnd() < 0.15) out.push({ ...out[out.length - 1], id: i + 1000, devType: devType === 17 ? 18 : devType });
  }
  if (out.length > 3) out.push({ id: 9999, time: "2026-11-20T00:00:00+00:00", device: "VPD", alarm: "no epoch" });
  return out;
}

/** The rows (raise flag + time text) and type options the filter yields. */
function logView(sources: LogSource[], f: LogFilter) {
  const { rows, types } = filterLog(sources, f);
  return { rows: rows.map((e) => [!!e.alarmType, e.epoch ? formatEpoch(e.epoch) : e.time || ""]), types };
}

describe("log filtering", () => {
  const sources: LogSource[] = [
    { slot: "dp1", name: "SF Display Panel 4E01", events: events(7, 80) },
    { slot: "ac5", name: "SF Power Strip AC5 9A3C", events: events(11, 25) },
    { slot: "ac10", name: "Broken", events: "not a list" },
  ];
  const filters: LogFilter[] = [];
  for (const date of ["2026-11-19", "2026-11-20", "2026-11-21", "2026-11-22"]) {
    for (const dev of ["all", "dp1", "ac5", "ac10"]) {
      for (const type of ["all", "VPD", "4-in-1 Sensor", "Nope"]) filters.push({ date, dev, type });
    }
  }
  for (const f of filters) {
    it(`${f.date} ${f.dev} ${f.type}`, () => {
      expect(logView(sources, f)).toMatchSnapshot();
    });
  }
  it("the generated events exercise the filters", () => {
    const all = filterLog(sources, { date: "2026-11-20", dev: "all", type: "all" });
    expect(all.rows.length).toBeGreaterThan(20);
    expect(all.types).toEqual(["4-in-1 Sensor", "Air Temp", "Humidity", "VPD"]);
    expect(filterLog(sources, { date: "2026-11-20", dev: "ac5", type: "VPD" }).rows.length).toBeGreaterThan(0);
  });
  it("caps the list at 50 rows and drops same-second duplicates", () => {
    const many: AlarmEvent[] = Array.from({ length: 70 }, (_, i) => ({
      epoch: Date.parse("2026-11-20T00:00:00Z") / 1000 + i * 60, devType: 3, device: "VPD", alarmType: 1, alarm: "Above threshold",
    }));
    const dup = [...many, { ...many[69], devType: 4 }];
    const { rows } = filterLog([{ slot: "dp1", name: "P", events: dup }], { date: "2026-11-20", dev: "all", type: "all" });
    expect(rows).toHaveLength(50);
    expect(rows[0].epoch).toBe(many[69].epoch);
    expect(rows[1].epoch).toBe(many[68].epoch);
  });
});

describe("today", () => {
  afterEach(() => vi.useRealTimers());
  for (const iso of ["2026-11-20T12:00:00Z", "2026-11-20T23:59:59Z", "2026-12-31T23:59:59Z", "2027-01-01T00:00:00Z"]) {
    it(iso, () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date(iso));
      expect(localDate()).toMatchSnapshot();
    });
  }
  it("next midnight", () => {
    expect(msUntilMidnight(new Date(2026, 10, 20, 23, 59, 30))).toBe(30_000);
    expect(msUntilMidnight(new Date(2026, 10, 20, 0, 0, 0))).toBe(86_400_000);
  });
});

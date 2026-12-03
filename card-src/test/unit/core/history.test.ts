import { describe, expect, it } from "vitest";
import { HistoryClient } from "../../../src/core/history";
import { makeHass } from "../../harness/fake-hass";

const H = 3600_000;

function setup() {
  let now = Date.parse("2026-11-20T12:00:00Z");
  const rows: { s: string; lu: number }[] = [];
  for (let t = now - 30 * H; t <= now; t += H) rows.push({ s: String((t / H) % 10), lu: t / 1000 });
  const hass = makeHass({
    states: [],
    wsReply: (m) => {
      const from = Date.parse(String(m.start_time)), to = Date.parse(String(m.end_time));
      const inWin = rows.filter((r) => r.lu * 1000 >= from && r.lu * 1000 <= to);
      const before = rows.filter((r) => r.lu * 1000 < from).at(-1);
      return { "sensor.x": [...(before ? [{ s: before.s, lu: from / 1000 }] : []), ...inWin] };
    },
  });
  let loads = 0;
  const c = new HistoryClient(() => hass, () => { loads++; }, () => now);
  return { c, hass, tick: (ms: number) => { now += ms; }, loads: () => loads, rows, now: () => now };
}

describe("HistoryClient", () => {
  it("fetches once, serves narrower windows from cache, refreshes only the tail", async () => {
    const t = setup();
    t.c.ensure("sensor.x", 24);
    expect(t.c.numeric("sensor.x", 24).loading).toBe(true);
    await Promise.resolve(); await Promise.resolve();
    expect(t.hass.ws).toHaveLength(1);
    expect(t.hass.ws[0]).toMatchObject({ type: "history/history_during_period", entity_ids: ["sensor.x"], minimal_response: true, no_attributes: true });
    const day = t.c.numeric("sensor.x", 24).data!;
    expect(day.length).toBeGreaterThanOrEqual(25);
    const six = t.c.numeric("sensor.x", 6).data!;
    expect(six[0].t).toBe(t.now() - 6 * H);
    t.c.ensure("sensor.x", 6);            // fresh: no request
    expect(t.hass.ws).toHaveLength(1);
    t.tick(20_000);
    t.c.ensure("sensor.x", 6);            // stale: incremental
    await Promise.resolve(); await Promise.resolve();
    expect(t.hass.ws).toHaveLength(2);
    expect(Date.parse(String(t.hass.ws[1].start_time))).toBeGreaterThan(t.now() - 60_000);
    t.c.ensure("sensor.x", 48);           // wider window: full fetch
    await Promise.resolve(); await Promise.resolve();
    expect(t.hass.ws).toHaveLength(3);
  });
  it("keeps errors instead of an empty success", async () => {
    const hass = makeHass({ states: [] });
    hass.callWS = () => Promise.reject({ message: "recorder unavailable" });
    const c = new HistoryClient(() => hass, () => {});
    c.ensure("sensor.y", 6);
    await Promise.resolve(); await Promise.resolve();
    const s = c.numeric("sensor.y", 6);
    expect(s.data).toEqual([]);
    expect(s.error).toBe("recorder unavailable");
    c.ensure("sensor.y", 6);              // no immediate retry
    expect(hass.ws).toHaveLength(0);
  });
  it("maps on/off rows", async () => {
    const hass = makeHass({ states: [], wsReply: () => ({ "switch.o": [{ s: "on", lu: 1 }, { s: "off", lu: 2 }] }) });
    const c = new HistoryClient(() => hass, () => {}, () => 3000);
    c.ensure("switch.o", 1);
    await Promise.resolve(); await Promise.resolve();
    expect(c.onoff("switch.o", 1).data).toEqual([{ t: 1000, on: true }, { t: 2000, on: false }]);
  });
});

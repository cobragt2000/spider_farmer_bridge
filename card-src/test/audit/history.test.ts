// Audit: core/history.ts (HistoryClient) incremental refresh.
//
// The fake recorder below answers history/history_during_period like HA does with
// include_start_time_state (the default): the first row is the state AT start_time
// stamped with lu = start_time, followed by the real changes inside the window.
// The repo's own fixture (fixtures-outlets.ts historyReply) answers the same way.
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { HistoryClient } from "../../src/core/history";
import type { HomeAssistant } from "../../src/core/hass";
import { mount, unmountAll } from "../harness/driver";
import { makeHass } from "../harness/fake-hass";
import { panelRegistry, panelStates } from "../harness/fixtures";

const T0 = new Date("2026-11-20T12:00:00Z").getTime();

/** A recorder holding real state changes [t(ms), state] per entity. */
function recorder(changes: Record<string, [number, string][]>) {
  return (msg: Record<string, unknown>): unknown => {
    if (msg.type !== "history/history_during_period") return {};
    const start = Date.parse(String(msg.start_time));
    const end = Date.parse(String(msg.end_time));
    const out: Record<string, { s: string; lu: number }[]> = {};
    for (const eid of msg.entity_ids as string[]) {
      const ch = (changes[eid] ?? []).filter(([t]) => t <= end);
      const before = ch.filter(([t]) => t <= start);
      const rows: { s: string; lu: number }[] = [];
      if (before.length) rows.push({ s: before[before.length - 1][1], lu: start / 1000 }); // state at start_time
      for (const [t, s] of ch) if (t > start) rows.push({ s, lu: t / 1000 });
      out[eid] = rows;
    }
    return out;
  };
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  vi.setSystemTime(T0);
  await import("../../src/index");
});
afterEach(() => {
  unmountAll();
  localStorage.clear();
  vi.setSystemTime(T0);
});

describe("HistoryClient incremental refresh", () => {
  // AUDIT-K3: every tail fetch (from = last fetch - 1 s) gets HA's start-time row
  // (lu = start_time) and appends it as if it were a real state change. The
  // Outlets/Device Log list every row as a switch event and take "last change"
  // from the newest row, so an outlet that has been off for 3 h shows
  // "Off · just now" and the event list fills with fake "Off" events every minute.
  it("does not invent switch events while the Outlets Log stays open (AUDIT-K3)", async () => {
    const eid = "switch.sf_ac5_outlet_2"; // "off" in the fixture
    const reply = recorder({
      [eid]: [[T0 - 5 * 3600e3, "on"], [T0 - 3 * 3600e3, "off"]],
      "switch.sf_ac5_outlet_1": [[T0 - 2 * 3600e3, "on"]],
    });
    const h = makeHass({ states: panelStates({ outlets_log: "1" }), ...panelRegistry(), wsReply: reply });
    const d = await mount("spider-farmer-card",
      { type: "custom:spider-farmer-card", panel: "dp1", outlets: ["ac5"], default_tab: "outlets_log" }, h);
    await d.settle(100);
    const row = d.all(".olog-row")[1] as HTMLElement;
    await d.click(row);
    const before = { cur: d.texts(".olog-cur")[1], events: d.texts(".olog-exp .olog-ev") };
    expect(before.cur).toBe("Off · 3h ago");
    // Leave the tab open 5 minutes; nothing switches.
    await d.settle(5 * 60_000);
    const after = { cur: d.texts(".olog-cur")[1], events: d.texts(".olog-exp .olog-ev") };
    expect(after.cur).toMatch(/^Off · 3h ago$/);
    expect(after.events.length).toBe(before.events.length);
  });

  // AUDIT-K6: the cache never drops rows that fell out of every window: the
  // incremental refresh only appends. A graph / VPD trend / log left open on a
  // wall tablet grows its row array (and the per-render scan over it) without
  // bound — here 2 days of a 6 h graph keep ~12 000 rows instead of ~720
  // (half of them the fake start-time rows of AUDIT-K3).
  it("keeps the cache bounded to the widest window while refreshing for days (AUDIT-K6)", async () => {
    const eid = "sensor.sf_dp1_temperature";
    // A sensor that reports every 30 s.
    const changes: [number, string][] = [];
    for (let t = T0 - 7 * 3600e3; t < T0 + 2 * 86400e3; t += 30_000) changes.push([t, (20 + (t / 30_000) % 5).toFixed(1)]);
    const reply = recorder({ [eid]: changes });
    let now = T0;
    const hass = { callWS: (m: Record<string, unknown>) => Promise.resolve(reply(m)) } as unknown as HomeAssistant;
    const hc = new HistoryClient(() => hass, () => {}, () => now);
    for (; now < T0 + 2 * 86400e3; now += 15_000) {
      hc.ensure(eid, 6); // what the open Overview graph does on every 10-15 s render
      await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    }
    const cached = hc.numeric(eid, 24 * 365).data ?? [];
    // 6 h of a 30 s sensor = ~720 rows; allow 2x for slack.
    expect(cached.length).toBeLessThan(1500);
  });
});


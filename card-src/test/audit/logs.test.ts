// Audit: Outlets Log / Device Log refresh lifecycle on the card.
// (The duplicated window-start rows of the tail refresh are pinned by the lead in
// test/audit/history.test.ts; not repeated here.)
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mount, unmountAll } from "../harness/driver";
import { panelHass } from "../harness/fixtures";

const T0 = "2026-11-20T12:00:00.000Z";
const olog = { type: "custom:spider-farmer-card", panel: "dp1", outlets: ["ac5"], default_tab: "outlets_log" };
const history = (ws: Record<string, unknown>[]) => ws.filter((m) => m.type === "history/history_during_period");

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  await import("../../src/index");
});
beforeEach(() => vi.setSystemTime(new Date(T0)));
afterEach(() => { unmountAll(); localStorage.clear(); });
afterAll(() => vi.useRealTimers());

describe("Outlets Log refresh after a re-attach", () => {
  it("refreshes every minute while attached (control)", async () => {
    const h = panelHass({ outlets_log: "1" });
    const d = await mount("spider-farmer-card", olog, h);
    expect(history(h.ws)).toHaveLength(2);
    await d.settle(3 * 60_000);
    expect(history(h.ws).length).toBeGreaterThanOrEqual(6);
  });

  // AUDIT-K12: disconnected() stops the LogRefresher; only render() re-arms it, and a
  // re-attach (HA view switch and back, masonry re-layout) requests no render.
  // The VisibilityController resets inView to true on disconnect, so its observer
  // sees no change and does not call back either. Result: the log stays frozen
  // (no tail fetch, "x m ago" texts stale) until some tracked entity changes —
  // contrary to CHANGES.md ("re-renders every 60 s while the tab is open and the
  // card visible"). Same pattern for the dehumidifier cooldown ticker.
  it("keeps refreshing after the card is detached and attached again", async () => {
    const h = panelHass({ outlets_log: "1" });
    const d = await mount("spider-farmer-card", olog, h);
    const el = d.el;
    el.remove();
    document.body.appendChild(el);
    await d.settle(3 * 60_000);
    expect(history(h.ws).length).toBeGreaterThanOrEqual(6);
  });
});

import { describe, expect, it, vi } from "vitest";
import { ServiceClient, errorText } from "../../../src/core/services";
import { Optimistic } from "../../../src/core/optimistic";
import { collectToasts, makeHass } from "../../harness/fake-hass";

describe("ServiceClient", () => {
  it("calls synchronously in order and resolves true", async () => {
    const h = makeHass({ states: [] });
    const notes: string[] = [];
    const s = new ServiceClient(() => h, (m) => notes.push(m));
    const p1 = s.call("light", "turn_on", { entity_id: "light.a" });
    const p2 = s.call("light", "turn_off", { entity_id: "light.b" });
    expect(h.calls.map((c) => c[1])).toEqual(["turn_on", "turn_off"]);
    expect(await s.all([p1, p2])).toBe(true);
    expect(notes).toEqual([]);
  });
  it("runs the rollback and leaves the error toast to HA (one toast per failure)", async () => {
    const h = makeHass({ states: [] });
    h.failNext.set("sf.set_plan", "Device control is disabled in the integration options");
    const notes: string[] = [];
    const ha = collectToasts();
    const rollback = vi.fn();
    const s = new ServiceClient(() => h, (m) => notes.push(m));
    expect(await s.call("sf", "set_plan", {}, { rollback })).toBe(false);
    ha.stop();
    expect(rollback).toHaveBeenCalledOnce();
    expect(notes).toEqual([]);
    expect(ha.messages).toEqual(["Failed to call service sf/set_plan. Device control is disabled in the integration options"]);
  });
  it("a silent call asks HA not to notify either", async () => {
    const h = makeHass({ states: [] });
    h.failNext.set("sf.ai_reseed", "not admin");
    const notes: string[] = [];
    const ha = collectToasts();
    const onError = vi.fn();
    const s = new ServiceClient(() => h, (m) => notes.push(m));
    expect(await s.call("sf", "ai_reseed", {}, { silent: true, onError })).toBe(false);
    ha.stop();
    expect(onError).toHaveBeenCalledOnce();
    expect([...notes, ...ha.messages]).toEqual([]);
    expect(h.calls).toEqual([["sf", "ai_reseed", {}]]);
  });
  it("handles a throwing callService (own toast: HA never saw it) and a missing hass", async () => {
    const notes: string[] = [];
    const s = new ServiceClient(() => ({ states: {}, callService: () => { throw new Error("boom"); } }), (m) => notes.push(m));
    expect(await s.call("x", "y")).toBe(false);
    expect(notes).toEqual(["x.y failed: boom"]);
    expect(await new ServiceClient(() => undefined, () => {}).call("x", "y")).toBe(false);
    expect(errorText({ error: { message: "m" } })).toBe("m");
    expect(errorText("plain")).toBe("plain");
  });
});

describe("Optimistic", () => {
  it("expires, confirms and rolls back", () => {
    vi.useFakeTimers();
    const changes = vi.fn();
    const o = new Optimistic<boolean>(changes, 8000);
    o.set("fan", true);
    expect(o.get("fan")).toBe(true);
    vi.advanceTimersByTime(8001);
    expect(o.get("fan")).toBeUndefined();
    o.set("a", true); o.set("b", false);
    expect(o.confirm((k) => k === "a")).toBe(true);
    expect(o.keys()).toEqual(["b"]);
    o.delete("b");
    expect(o.size).toBe(0);
    const inf = new Optimistic<string>(changes, Infinity);
    inf.set("m", "Cycle");
    vi.advanceTimersByTime(60_000);
    expect(inf.get("m")).toBe("Cycle");
    vi.useRealTimers();
  });
  it("resume() re-arms the expiry that dispose() stopped (card re-attached)", () => {
    vi.useFakeTimers();
    const changes = vi.fn();
    const o = new Optimistic<boolean>(changes, 8000);
    o.set("fan", true);
    vi.advanceTimersByTime(3000);
    o.dispose();
    o.resume();
    changes.mockClear();
    vi.advanceTimersByTime(5001);
    expect(o.get("fan")).toBeUndefined();
    expect(o.size).toBe(0);
    expect(changes).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });
});

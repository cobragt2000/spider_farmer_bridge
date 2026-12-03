// Runs every scenario against the card and snapshots its service calls (or the scenario's chosen
// result), so any change in the card's output is caught. Snapshots live in snapshot/__snapshots__;
// regenerate them deliberately with UPDATE_SNAPSHOTS=1.
import { afterEach, beforeAll, describe, it, vi } from "vitest";
import { mount, unmountAll } from "../harness/driver";
import { snapshot } from "../harness/snapshot";
import { SCENARIOS } from "./scenarios/index";

const T0 = new Date("2026-11-20T12:00:00Z");

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  vi.setSystemTime(T0);
  await import("../../src/index");
});
afterEach(() => unmountAll());

describe("card output snapshots", () => {
  for (const s of SCENARIOS) {
    const t = s.pending ? it.skip : it;
    t(s.name, async () => {
      // Every scenario starts at the same instant, whatever ran before it.
      vi.setSystemTime(T0);
      localStorage.clear();
      window.confirm = () => true;
      const d = await mount(s.tag, s.config, s.hass());
      await s.run(d);
      await d.settle(1000);
      snapshot(s.name, s.result ? s.result(d) : d.hass.calls);
    });
  }
});

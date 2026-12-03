// Audit helper: mount a card in a happy-dom window, run DOM steps on it, and
// capture what it did (service calls / websocket messages by default). Each run
// starts from a clean body, cleared localStorage and the fixed clock T0.
import { vi } from "vitest";
import { Driver, type CardEl } from "../harness/driver";
import type { Call, FakeHass } from "../harness/fake-hass";

export const T0 = new Date("2026-11-20T12:00:00Z");
let loaded = false;

export async function load(): Promise<void> {
  if (loaded) return;
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  vi.setSystemTime(T0);
  await import("../../src/index");
  loaded = true;
}

export async function mount(tag: string, config: Record<string, unknown>, hass: FakeHass): Promise<Driver> {
  const el = document.createElement(tag) as CardEl;
  el.setConfig(config);
  el.hass = hass;
  document.body.appendChild(el);
  const d = new Driver(el, hass);
  await d.settle();
  return d;
}

/** Mount <tag>, run the steps, and return the captured result (service calls by default). */
export async function only<R = Call[]>(
  tag: string, config: Record<string, unknown>, hass: () => FakeHass,
  run: (d: Driver) => Promise<void>, result: (d: Driver) => R = (d) => d.hass.calls as unknown as R,
): Promise<R> {
  vi.setSystemTime(T0);
  localStorage.clear();
  window.confirm = () => true;
  const d = await mount(tag, config, hass());
  await run(d);
  await d.settle(1000);
  const out = JSON.parse(JSON.stringify(result(d))) as R;
  d.el.remove();
  await vi.advanceTimersByTimeAsync(20000);
  document.body.innerHTML = "";
  return out;
}

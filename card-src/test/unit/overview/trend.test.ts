// Trend arrows: feed timed readings and pin the trend each step reports.
import { describe, expect, it } from "vitest";
import { PARAMS } from "../../../src/core/constants";
import { TrendRecorder } from "../../../src/cards/tent/tabs/overview/trend";

/** Feed readings (time ms, temperature, humidity) and snapshot every trend. */
function feed(steps: [number, string, string][]): void {
  const states: Record<string, { state: string }> = {};
  const rec = new TrendRecorder();
  const realNow = Date.now;
  try {
    for (const [t, temp, humi] of steps) {
      states["sensor.sf_dp1_temperature"] = { state: temp };
      states["sensor.sf_dp1_humidity"] = { state: humi };
      Date.now = () => t;
      for (const [suffix] of PARAMS) {
        const eid = `sensor.sf_dp1_${suffix}`;
        if (states[eid]) rec.record(eid, parseFloat(states[eid].state), t);
      }
      for (const [suffix] of PARAMS) {
        expect(rec.trend(`sensor.sf_dp1_${suffix}`), `${suffix} @${t}`).toMatchSnapshot();
      }
    }
  } finally {
    Date.now = realNow;
  }
}

describe("TrendRecorder", () => {
  it("rising, falling and flat readings", () => {
    feed([
      [0, "24.0", "60"], [1000, "24.2", "59"], [2000, "24.5", "58"], [3000, "24.5", "58.01"],
      [70000, "24.5", "58.01"], [80000, "24.4", "61"],
    ]);
  });
  it("drops samples older than 20 min and caps at 60", () => {
    const steps: [number, string, string][] = [];
    for (let i = 0; i < 80; i++) steps.push([i * 30000, (20 + (i % 7) * 0.3).toFixed(1), String(50 - (i % 3))]);
    feed(steps);
  });
  it("ignores non-numeric states", () => {
    feed([[0, "unavailable", "55"], [1000, "21", "unknown"], [2000, "22", "56"], [3000, "23", "57"]]);
  });
});

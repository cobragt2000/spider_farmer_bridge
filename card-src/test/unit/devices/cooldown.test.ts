// Dehumidifier cooldown: targets, day window, witnessed transitions, the
// last_changed fallback, device and outlet countdowns.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DehumCooldown } from "../../../src/cards/tent/devices/cooldown";
import type { HassEntity } from "../../../src/core/hass";
import { st } from "../../harness/fake-hass";
import { devicesHass } from "../../harness/fixtures-devices";
import { pair } from "./helpers";

const T0 = Date.parse("2026-11-20T12:00:00Z");
beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterAll(() => {
  vi.useRealTimers();
});

const OPTS = { cooldown_show: "1", cooldown_outlet: "1", cooldown_secs: "120" };

/** ac5 outlet 1 running as a dehumidifier, with the strip's own humidity targets. */
function stripPatch(extra: Record<string, HassEntity | null> = {}): Record<string, HassEntity | null> {
  return {
    "select.sf_ac5_outlet_1_mode": st("select.sf_ac5_outlet_1_mode", "Humidity"),
    "select.sf_ac5_outlet_1_humidity_device": st("select.sf_ac5_outlet_1_humidity_device", "Dehumidifying"),
    "sensor.sf_ac5_humidity": st("sensor.sf_ac5_humidity", "72"),
    "number.sf_ac5_env_humi_day": st("number.sf_ac5_env_humi_day", "60"),
    "number.sf_ac5_env_humi_night": st("number.sf_ac5_env_humi_night", "65"),
    "number.sf_ac5_env_humi_deadband": st("number.sf_ac5_env_humi_deadband", "4"),
    "text.sf_ac5_env_day_start": st("text.sf_ac5_env_day_start", "08:00"),
    "text.sf_ac5_env_day_end": st("text.sf_ac5_env_day_end", "11:30"),
    ...extra,
  };
}

const sw = (id: string, state: string, changed = "2026-11-20T11:59:00+00:00"): HassEntity =>
  ({ ...st(id, state), last_changed: changed });

describe("cooldown", () => {
  it("humidity target and day window", () => {
    const isDay: Record<string, HassEntity | null>[] = [
      {}, { "sensor.sf_dp1_is_day_env_target": st("sensor.sf_dp1_is_day_env_target", "0") },
      { "sensor.sf_dp1_is_day_env_target": null, "binary_sensor.sf_dp1_is_day": st("binary_sensor.sf_dp1_is_day", "off") },
      { "sensor.sf_dp1_is_day_env_target": null },
      { "sensor.sf_dp1_is_day_env_target": null, "number.sf_dp1_env_humi_night": null },
    ];
    for (const hhmm of ["03:00", "07:59", "08:00", "12:00", "21:59", "22:00"]) {
      vi.setSystemTime(new Date(`2026-11-20T${hhmm}:00Z`));
      for (const patch of isDay) {
        const p = pair({ patch: stripPatch(patch) });
        const cd = new DehumCooldown(p.ctx);
        for (const prefix of ["dp1", "ac5", "st9"]) {
          expect(cd.humiTarget(prefix), `${hhmm} ${prefix}`).toMatchSnapshot();
          expect(cd.envIsDay(prefix), `${hhmm} ${prefix}`).toMatchSnapshot();
          expect(cd.humiDeadband(prefix)).toMatchSnapshot();
        }
      }
    }
  });

  it("follows a sequence of switch states", () => {
    vi.setSystemTime(T0);
    const p = pair({ cardOptions: OPTS, patch: stripPatch() });
    const cd = new DehumCooldown(p.ctx);
    const D = "switch.sf_dp1_dehumidifier", O = "switch.sf_ac5_outlet_1";
    // [ms after T0, dehumidifier, outlet, panel RH]
    const steps: [number, string, string, string][] = [
      [0, "on", "on", "58"], [1000, "off", "on", "58"], [30_000, "off", "off", "70"], [60_000, "on", "off", "70"],
      [100_000, "on", "off", "70"], [125_000, "off", "on", "70"], [200_000, "off", "on", "70"], [400_000, "unavailable", "off", "70"],
    ];
    const seen = new Set<string>();
    for (const [t, ds, os, rh] of steps) {
      vi.setSystemTime(T0 + t);
      const h = devicesHass(OPTS, stripPatch({
        [D]: sw(D, ds), [O]: sw(O, os), "sensor.sf_dp1_humidity": st("sensor.sf_dp1_humidity", rh),
      }));
      p.setHass(h);
      cd.track();
      const mine = { dev: cd.device("dehumidifier"), out: cd.outlet("ac5", 1), any: cd.anyActive(), ids: cd.switchIds() };
      expect(mine, `t=${t}`).toMatchSnapshot();
      seen.add(`${!!mine.dev}${!!mine.out}`);
    }
    // Both countdowns were active at some step, and both ended.
    expect([...seen]).toEqual(expect.arrayContaining(["truetrue", "falsefalse"]));
  });

  it("uses last_changed only while off and demanded", () => {
    for (const [state, rh, changed] of [
      ["off", "70", "2026-11-20T11:59:00+00:00"], ["off", "58", "2026-11-20T11:59:00+00:00"],
      ["on", "70", "2026-11-20T11:59:00+00:00"], ["off", "70", "2026-11-20T11:00:00+00:00"],
    ] as const) {
      vi.setSystemTime(T0);
      const p = pair({
        cardOptions: OPTS,
        patch: { "switch.sf_dp1_dehumidifier": sw("switch.sf_dp1_dehumidifier", state, changed), "sensor.sf_dp1_humidity": st("sensor.sf_dp1_humidity", rh) },
      });
      const cd = new DehumCooldown(p.ctx);
      expect(cd.device("dehumidifier"), `${state} ${rh} ${changed}`).toMatchSnapshot();
    }
  });

  it("is off unless the settings enable it", () => {
    vi.setSystemTime(T0);
    for (const opts of [{}, { cooldown_show: "1", cooldown_device: "0" }] as const) {
      const p = pair({
        cardOptions: opts,
        patch: { "switch.sf_dp1_dehumidifier": sw("switch.sf_dp1_dehumidifier", "off"), "sensor.sf_dp1_humidity": st("sensor.sf_dp1_humidity", "80") },
      });
      const cd = new DehumCooldown(p.ctx);
      expect(cd.device("dehumidifier")).toBeNull();
    }
  });
});

// <spider-light-card> helpers: SE light discovery and naming, the entity ids of a slot.
import { describe, expect, it } from "vitest";
import { NEW_PERIOD, seIds } from "../../../src/cards/light/schedule";
import { EntityIndex } from "../../../src/core/discovery";
import { makeHass, st } from "../../harness/fake-hass";
import { seRegistry, seStates } from "../../harness/fixtures-light";

describe("SE light discovery", () => {
  it("seLightSlots / slotDeviceName", () => {
    const states = [
      ...seStates({ second: true, legacy: true }), st("light.sf_se10_light", "on"), st("light.sf_se3_lightx", "on"),
      st("switch.sf_se4_light", "on"), st("light.sf_dp1_light_1", "on"), st("light.sf_se7_light", "off", { friendly_name: "SF SE7000 A1B2 Light" }),
    ];
    for (const reg of [seRegistry(), { entities: {}, devices: {} }]) {
      const h = makeHass({ states, ...reg });
      expect(EntityIndex.for(h).seLightSlots()).toMatchSnapshot();
      for (const s of ["se1", "se2", "se7", "se10", "se99"]) expect(EntityIndex.for(h).slotDeviceName(s)).toMatchSnapshot();
    }
    expect(EntityIndex.for(makeHass({ states: [] })).seLightSlots()).toMatchSnapshot();
  });

  it("entity ids of a slot follow the integration's patterns", () => {
    expect(seIds("se2")).toEqual({
      light: "light.sf_se2_light",
      modeSelect: "select.sf_se2_mode",
      modeSensor: "sensor.sf_se2_mode",
      schedule: "sensor.sf_se2_schedule",
      start: "text.sf_se2_schedule_start",
      stop: "text.sf_se2_schedule_stop",
      brightness: "number.sf_se2_schedule_brightness",
      fade: "number.sf_se2_sunrise_sunset_fade",
    });
    expect(NEW_PERIOD).toEqual({ enabled: 1, days: [0, 1, 2, 3, 4, 5, 6], start: "08:00", end: "20:00", brightness: 50, fade: 0 });
  });
});

// Realistic fake installations (entity ids from analyse/entity_contract.tsv).
// Add to them in area-specific fixture files rather than changing these, so
// existing snapshot files stay valid.
import type { HassEntity, HomeAssistant } from "../../src/core/hass";
import { makeHass, st, type FakeHass } from "./fake-hass";

const num = (id: string, state: string, min: number, max: number, step: number, unit = "", extra: Record<string, unknown> = {}) =>
  st(id, state, { min, max, step, unit_of_measurement: unit, ...extra });
const sel = (id: string, state: string, options: string[]) => st(id, state, { options });

/** A Display Panel dp1 with air sensors, lights, fan, blower, climate devices, env targets,
 * plan, 2 soil probes, calibration, and a nested AC5 strip (ac5) with 2 outlets. */
export function panelStates(cardOptions: Record<string, string> = {}): HassEntity[] {
  const p = "sf_dp1_";
  const modes = ["Manual", "Time Slot", "Cycle", "Environment"];
  return [
    st(`sensor.${p}temperature`, "24.6", { unit_of_measurement: "°C", device_class: "temperature", friendly_name: "SF Display Panel 4E01 Temperature" }),
    st(`sensor.${p}humidity`, "58.2", { unit_of_measurement: "%", device_class: "humidity", friendly_name: "SF Display Panel 4E01 Humidity" }),
    st(`sensor.${p}vpd`, "1.28", { unit_of_measurement: "kPa" }),
    st(`sensor.${p}leaf_vpd`, "1.05", { unit_of_measurement: "kPa" }),
    st(`sensor.${p}co2`, "820", { unit_of_measurement: "ppm" }),
    st(`sensor.${p}ppfd`, "640", { unit_of_measurement: "µmol/m²/s" }),
    st(`sensor.${p}soil_avg_temperature`, "21.4", { unit_of_measurement: "°C" }),
    st(`sensor.${p}soil_avg_moisture`, "41", { unit_of_measurement: "%" }),
    st(`sensor.${p}soil_avg_ec`, "1.6", { unit_of_measurement: "mS/cm" }),
    st(`sensor.${p}soil1_temperature`, "21.2", { unit_of_measurement: "°C", friendly_name: "SF Display Panel 4E01 Front Left Temperature" }),
    st(`sensor.${p}soil1_moisture`, "40", { unit_of_measurement: "%", friendly_name: "SF Display Panel 4E01 Front Left Moisture" }),
    st(`sensor.${p}soil1_ec`, "1.5", { unit_of_measurement: "mS/cm", friendly_name: "SF Display Panel 4E01 Front Left EC" }),
    st(`sensor.${p}soil2_temperature`, "21.6", { unit_of_measurement: "°C", friendly_name: "SF Display Panel 4E01 Soil 2 Temperature" }),
    st(`sensor.${p}soil2_moisture`, "42", { unit_of_measurement: "%", friendly_name: "SF Display Panel 4E01 Soil 2 Moisture" }),
    st(`sensor.${p}soil2_ec`, "1.7", { unit_of_measurement: "mS/cm", friendly_name: "SF Display Panel 4E01 Soil 2 EC" }),
    num(`number.${p}soil1_cal_temp`, "0", -5, 5, 0.1, "°C", { friendly_name: "SF Display Panel 4E01 Front Left Temp Calibration" }),
    num(`number.${p}soil1_cal_moisture`, "0", -20, 20, 1, "%"),
    num(`number.${p}soil1_cal_ec`, "0", -2, 2, 0.1, "mS/cm"),
    sel(`select.${p}soil1_substrate`, "Soil", ["Soil", "Coco", "Rockwool"]),
    num(`number.${p}cal_air_temp`, "0", -5, 5, 0.1, "°C"),
    num(`number.${p}cal_air_humidity`, "0", -10, 10, 1, "%"),
    num(`number.${p}cal_ppfd`, "0", -100, 100, 1, ""),
    num(`number.${p}cal_co2`, "0", -200, 200, 10, "ppm"),
    num(`number.${p}leaf_offset`, "-2", -10, 10, 0.1, "°C"),
    num(`number.${p}leaf_offset_night`, "-0.5", -10, 10, 0.1, "°C"),
    num(`number.${p}leaf_vpd_min`, "0.8", 0, 3, 0.1, "kPa"),
    num(`number.${p}leaf_vpd_max`, "1.2", 0, 3, 0.1, "kPa"),
    // Environment targets
    st(`text.${p}env_day_start`, "06:00"),
    st(`text.${p}env_day_end`, "22:00"),
    num(`number.${p}env_temp_day`, "26", 10, 40, 1, "°C"),
    num(`number.${p}env_temp_night`, "21", 10, 40, 1, "°C"),
    num(`number.${p}env_temp_deadband`, "1", 0, 5, 0.5, "°C"),
    num(`number.${p}env_humi_day`, "60", 20, 95, 1, "%"),
    num(`number.${p}env_humi_night`, "55", 20, 95, 1, "%"),
    num(`number.${p}env_humi_deadband`, "5", 0, 20, 1, "%"),
    num(`number.${p}env_co2_day`, "900", 400, 2000, 50, "ppm"),
    num(`number.${p}env_co2_night`, "500", 400, 2000, 50, "ppm"),
    num(`number.${p}env_co2_deadband`, "100", 0, 500, 50, "ppm"),
    st(`sensor.${p}is_day_env_target`, "1"),
    // Lights
    st(`light.${p}light_1`, "on", { brightness: 191, friendly_name: "SF Display Panel 4E01 Light 1" }),
    sel(`select.${p}light_1_mode`, "Manual", ["Manual", "Time Slot", "PPFD", "PPFD - Plan"]),
    st(`text.${p}light_1_schedule_start`, "06:00"),
    st(`text.${p}light_1_schedule_stop`, "00:00"),
    num(`number.${p}light_1_schedule_brightness`, "75", 0, 100, 1, "%"),
    num(`number.${p}light_1_fade`, "10", 0, 60, 1, "min"),
    num(`number.${p}light_1_ppfd_target`, "600", 0, 1500, 10, "µmol"),
    st(`light.${p}light_2`, "off", { brightness: null }),
    sel(`select.${p}light_2_mode`, "Manual", ["Manual", "Time Slot", "PPFD", "PPFD - Plan"]),
    // Fan / blower
    st(`fan.${p}fan`, "on", { percentage: 40, oscillating: false }),
    sel(`select.${p}fan_mode_set`, "Manual", modes),
    st(`fan.${p}blower`, "on", { percentage: 60 }),
    sel(`select.${p}blower_mode_set`, "Environment", modes),
    num(`number.${p}blower_running_speed`, "60", 0, 100, 10, "%"),
    num(`number.${p}blower_standby_speed`, "20", 0, 100, 10, "%"),
    // Climate devices
    st(`switch.${p}heater`, "off"),
    sel(`select.${p}heater_mode_set`, "Manual", modes),
    st(`sensor.${p}heater_level`, "0"),
    st(`switch.${p}humidifier`, "off"),
    sel(`select.${p}humidifier_mode_set`, "Manual", modes),
    st(`sensor.${p}humidifier_tank`, "OK"),
    st(`switch.${p}dehumidifier`, "on"),
    sel(`select.${p}dehumidifier_mode_set`, "Environment", modes),
    st(`sensor.${p}dehumidifier_level`, "High"),
    // Plan, alarms, settings
    st(`sensor.${p}plan`, "inactive", { active: false, stages: [], progress: {} }),
    st(`switch.${p}plan_enabled`, "off"),
    st(`sensor.${p}alarms`, "none", { events: [], count: 0 }),
    st(`sensor.${p}alarm_settings`, "3 on", {
      settings: {
        temp: { on: 1, min: 18, max: 30 }, humi: { on: 1, min: 40, max: 70 }, vpd: { on: 0, min: 0.4, max: 1.6 },
      },
      card_options: cardOptions, wifi_rssi: -58, wifi_online: true, eth_online: false,
    }),
    st(`switch.${p}indicator_light`, "on"),
    st(`binary_sensor.${p}sensor_cleaning`, "off"),
    // Nested AC5 strip with two outlets
    st("switch.sf_ac5_outlet_1", "on", { friendly_name: "SF Power Strip AC5 9A3C Outlet 1" }),
    sel("select.sf_ac5_outlet_1_mode", "Manual", ["Manual", "Time Slot", "Cycle", "Temperature", "Humidity", "CO2"]),
    st("switch.sf_ac5_outlet_2", "off"),
    sel("select.sf_ac5_outlet_2_mode", "Time Slot", ["Manual", "Time Slot", "Cycle", "Temperature", "Humidity", "CO2"]),
    st("sensor.sf_ac5_outlet_2_ts_schedule", "1 period(s)", { periods: [{ days: [1, 2, 3, 4, 5], start: "08:00", end: "20:00" }] }),
    st("switch.sf_ac5_indicator_light", "on"),
    // Unrelated entities
    st("sensor.room_temperature", "21.0", { device_class: "temperature", friendly_name: "Room Temperature", unit_of_measurement: "°C" }),
    st("sensor.room_humidity", "45", { device_class: "humidity", friendly_name: "Room Humidity", unit_of_measurement: "%" }),
    st("sensor.router_signal", "-61", { device_class: "signal_strength", friendly_name: "Router Signal", unit_of_measurement: "dBm" }),
    st("camera.tent_cam", "idle", { friendly_name: "Tent Cam" }),
  ];
}

/** Registry: dp1 main device, ac5 nested under it (via_device). */
export function panelRegistry(): { entities: HomeAssistant["entities"]; devices: HomeAssistant["devices"] } {
  const entities: NonNullable<HomeAssistant["entities"]> = {};
  for (const e of panelStates()) {
    const o = e.entity_id.split(".")[1];
    if (o.startsWith("sf_dp1_env_")) entities[e.entity_id] = { entity_id: e.entity_id, device_id: "dev_dp1_env", platform: "sf" };
    else if (o.startsWith("sf_dp1_")) entities[e.entity_id] = { entity_id: e.entity_id, device_id: "dev_dp1", platform: "sf" };
    else if (o.startsWith("sf_ac5_")) entities[e.entity_id] = { entity_id: e.entity_id, device_id: "dev_ac5", platform: "sf" };
  }
  return {
    entities,
    devices: {
      dev_dp1: { id: "dev_dp1", name: "SF Display Panel 4E01", name_by_user: null, via_device_id: null },
      dev_dp1_env: { id: "dev_dp1_env", name: "Environment", via_device_id: "dev_dp1" },
      dev_ac5: { id: "dev_ac5", name: "SF Power Strip AC5 9A3C", via_device_id: "dev_dp1" },
    },
  };
}

export function panelHass(cardOptions: Record<string, string> = {}, language = "en"): FakeHass {
  return makeHass({ states: panelStates(cardOptions), ...panelRegistry(), language });
}

/** A standalone S-Station st1 (outlet-only strip, one outlet + power metering). */
export function stationStates(cardOptions: Record<string, string> = {}): HassEntity[] {
  return [
    st("switch.sf_st1_outlet_1", "on", { friendly_name: "SF S-Station 77AA Outlet 1" }),
    sel("select.sf_st1_outlet_1_mode", "Manual", ["Manual", "Time Slot", "Cycle", "Temperature", "Humidity", "CO2", "Light Env"]),
    st("sensor.sf_st1_power", "35.2", { unit_of_measurement: "W" }),
    st("sensor.sf_st1_voltage", "230", { unit_of_measurement: "V" }),
    st("sensor.sf_st1_current", "0.15", { unit_of_measurement: "A" }),
    st("sensor.sf_st1_energy", "12.4", { unit_of_measurement: "kWh" }),
    st("switch.sf_st1_indicator_light", "on"),
    st("sensor.sf_st1_alarm_settings", "0 on", { settings: {}, card_options: cardOptions, wifi_rssi: -70, wifi_online: true }),
    st("sensor.room_temperature", "21.0", { device_class: "temperature", friendly_name: "Room Temperature" }),
    st("sensor.room_humidity", "45", { device_class: "humidity", friendly_name: "Room Humidity" }),
  ];
}
export function stationHass(cardOptions: Record<string, string> = {}): FakeHass {
  return makeHass({ states: stationStates(cardOptions) });
}

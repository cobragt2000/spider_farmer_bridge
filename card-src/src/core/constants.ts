// Constants shared by the cards.

export const ACCENT_DEFAULT = "#ff7a1a";

/** Per-probe line colours for the multi-line soil history graph. */
export const SOIL_LINE_COLORS = ["#5dcaa5", "#85b7eb", "#ef9f27", "#ed93b1", "#b39ddb", "#4dd0e1", "#f06292", "#9ccc65"];

/** Display labels for the Environment run-mode dropdown, keyed lower-case. */
export const RUN_MODE_LABELS: Record<string, string> = {
  "prioritize temperature": "Prioritize Temperature",
  "prioritize humidity": "Prioritize Humidity",
  "temperature only": "Temperature Only",
  "humidity only": "Humidity Only",
  "temperature & humidity": "Temperature & Humidity",
};

/** Overview parameter tiles: [suffix, label, icon]. */
export const PARAMS: [string, string, string][] = [
  ["temperature", "Air Temp", "mdi:thermometer"],
  ["humidity", "Air Humi", "mdi:water-percent"],
  ["vpd", "Air VPD", "mdi:water-opacity"],
  ["leaf_vpd", "Leaf VPD", "mdi:leaf"],
  ["co2", "CO2", "mdi:molecule-co2"],
  ["ppfd", "PPFD", "mdi:white-balance-sunny"],
  ["soil_avg_temperature", "Soil Temp", "mdi:thermometer"],
  ["soil_avg_moisture", "Moisture", "mdi:water"],
  ["soil_avg_ec", "Soil EC", "mdi:flash"],
];

/** Overview tile suffix -> alarm-threshold key in the alarm_settings block. */
export const PARAM_ALARM: Record<string, string> = {
  temperature: "temp",
  humidity: "humi",
  vpd: "vpd",
  co2: "co2",
  ppfd: "ppfd",
  soil_avg_temperature: "tempSoil",
  soil_avg_moisture: "humiSoil",
  soil_avg_ec: "ECSoil",
};
/** Overview tile suffix -> environment-target metric prefix. */
export const PARAM_ENV_TARGET: Record<string, string> = {
  temperature: "temp",
  humidity: "humi",
  co2: "co2",
};

export const ALARM_HI = "#ff6b6b";
export const ALARM_LO = "#45b6ff";
export const ALARM_IN = "#4caf7d";
export const ALARM_WARN = "#ffb300";
export const ALARM_HI_BG = "rgba(255,107,107,0.16)";

/** Translucent fill from a #rrggbb colour. */
export const tint = (hex: string, a = 0.16): string => {
  const m = /^#?([0-9a-fA-F]{6})$/.exec((hex || "").trim());
  if (!m) return `rgba(255,107,107,${a})`;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};

export type ColorMode = "off" | "tile" | "text";
export type ColorSource = "alarms" | "targets" | "both";
export const COLOR_MODES = ["off", "tile", "text"] as const;
export const COLOR_SOURCES = ["alarms", "targets", "both"] as const;

export const OC_MANUAL = ACCENT_DEFAULT;
export const OC_SCHED = "#45b6ff";
export const OC_ENV = "#4caf7d";
export const OC_DRIP = "#3cc8d0";

/** Per-outlet-mode config field suffixes (mirrors entity_defs.build_outlet_mode_config). */
export const OUTLET_MODE_FIELDS: Record<string, string[]> = {
  "Time Slot": ["ts_type", "ts_start", "ts_stop"],
  "Cycle": ["cycle_start", "cycle_run", "cycle_off", "cycle_times"],
  "Temperature": ["temp_device"],
  "Humidity": ["humidity_device"],
  "CO2": ["co2_device"],
  "Drip Irrigation": ["drip_soil", "drip_avg"],
  "Substrate Heating": ["heat_target", "heat_trigger"],
  "Auto Refill": ["refill_max"],
  "Manual": [],
};

/** S-Station single-socket "Device Type" options (label is English data, never loc'ed). */
export const ST_DEVICE_TYPES: { label: string; mode: string; cfg: Record<string, string> }[] = [
  { label: "General device", mode: "Manual", cfg: { dev_type: "0" } },
  { label: "Timer period", mode: "Time Slot", cfg: { dev_type: "1" } },
  { label: "Timer loop", mode: "Cycle", cfg: { dev_type: "2" } },
  { label: "Blower", mode: "Blower (Temperature Priority)", cfg: { dev_type: "3" } },
  { label: "Humidification", mode: "Humidity", cfg: { dev_type: "4", humidity_device: "Humidifying" } },
  { label: "Dehumidification", mode: "Humidity", cfg: { dev_type: "5", humidity_device: "Dehumidifying" } },
  { label: "Heater", mode: "Temperature", cfg: { dev_type: "6", temp_device: "Heating" } },
  { label: "Cooler", mode: "Temperature", cfg: { dev_type: "7", temp_device: "Cooling" } },
  { label: "CO2 Injection", mode: "CO2", cfg: { dev_type: "8", co2_device: "Aeration" } },
  { label: "Exhaust fan", mode: "CO2", cfg: { dev_type: "9", co2_device: "Exhaust" } },
  { label: "Fan", mode: "Fan (Temperature Priority)", cfg: { dev_type: "12" } },
  { label: "Heating Pad", mode: "Substrate Heating", cfg: { dev_type: "14" } },
  { label: "Light Env", mode: "Light Env", cfg: {} },
];
/** Device types set up in the Spider Farmer app (they need a sensor chosen there): shown, never offered. */
export const ST_APP_TYPES: Record<string, string> = { "Drip Irrigation": "Drip Irrigation", "Auto Refill": "Auto Refill" };
/** Types only some firmware has: offered when the mode select lists their mode. */
export const ST_NEW_TYPES = new Set(["Fan", "Heating Pad"]);
export const ST_FAN_MODE: Record<string, string> = {
  "Temperature Priority": "Fan (Temperature Priority)",
  "Humidity Priority": "Fan (Humidity Priority)",
  "Temperature Only": "Fan (Temperature Only)",
  "Humidity Only": "Fan (Humidity Only)",
  "Temperature & Humidity": "Fan (Temperature & Humidity)",
};
export const ST_BLOWER_MODE: Record<string, string> = {
  "Temperature Priority": "Blower (Temperature Priority)",
  "Humidity Priority": "Blower (Humidity Priority)",
};
export const ST_APPLIANCE_NOTE = new Set([
  "Blower", "Humidification", "Dehumidification", "Heater", "Cooler", "CO2 Injection", "Exhaust fan", "Fan",
]);

/** Outlet mode -> colour group. */
export const outletGroup = (mode: string): "manual" | "sched" | "env" | "drip" =>
  mode === "Time Slot" || mode === "Cycle" ? "sched"
  : mode === "Temperature" || mode === "Humidity" || mode === "CO2" || mode === "Light Env"
    || mode === "Substrate Heating" || mode.startsWith("Fan (") ? "env"
  : mode === "Drip Irrigation" || mode === "Auto Refill" ? "drip"
  : "manual";

export const DC_MANUAL = ACCENT_DEFAULT;
export const DC_SCHED = "#45b6ff";
export const DC_AUTO = "#4caf7d";

/** Device mode -> colour group. */
export const deviceModeGroup = (mode: string): "manual" | "sched" | "auto" =>
  mode === "Time Slot" || mode === "Cycle" ? "sched"
  : mode === "Environment" || mode === "Temperature" || mode === "Humidity" || mode === "PPFD" || mode === "PPFD - Plan" ? "auto"
  : "manual";

/** PPFD above this (µmol) in the night cycle counts as a light leak. */
export const LEAK_PPFD = 1;
/** Lowest valid PPFD target (µmol). */
export const PPFD_TARGET_MIN = 20;
export const CYCLE_DAY = "#e0a83a";
export const CYCLE_NIGHT = "#8f9bd4";

export const LIGHTS: [string, string, string][] = [
  ["light_1", "Light 1", "mdi:lightbulb"],
  ["light_2", "Light 2", "mdi:lightbulb"],
];
export const FANS: [string, string, string][] = [
  ["fan", "Fan", "mdi:fan"],
  ["blower", "Blower", "mdi:weather-windy"],
];
export const CLIMATE: [string, string, string][] = [
  ["heater", "Heater", "mdi:radiator"],
  ["humidifier", "Humidifier", "mdi:air-humidifier"],
  ["dehumidifier", "Dehumidifier", "mdi:air-humidifier-off"],
];

export const ENV_ROWS: [string, string, string, string, string][] = [
  ["Temperature", "env_temp_day", "env_temp_night", "env_temp_deadband", "mdi:thermometer"],
  ["Humidity", "env_humi_day", "env_humi_night", "env_humi_deadband", "mdi:water-percent"],
  ["CO2", "env_co2_day", "env_co2_night", "env_co2_deadband", "mdi:molecule-co2"],
];
export const MAX_OUTLETS = 10;

/** Time-lapse snapshot intervals offered everywhere. */
export const TL_INTERVALS: [number, string][] = [
  [300, "5 min"], [600, "10 min"], [900, "15 min"], [1200, "20 min"], [1800, "30 min"],
  [3600, "1 hour"], [86400, "1 day"],
];

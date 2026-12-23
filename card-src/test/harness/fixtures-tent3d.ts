// Installations of every size for the 3D tent card: from a lone SE light to two
// panels with strips. Invented names and values only.
import type { HassEntity, HomeAssistant } from "../../src/core/hass";
import { makeHass, st, type FakeHass } from "./fake-hass";

const U: Record<string, string> = { temperature: "°C", humidity: "%", vpd: "kPa", co2: "ppm", ppfd: "µmol/m²/s", moisture: "%", ec: "mS/cm", power: "W" };
const val = (id: string, state: string | number, a: Record<string, unknown> = {}): HassEntity => {
  const u = U[id.split("_").pop()!];
  return st(id, String(state), u ? { unit_of_measurement: u, ...a } : a);
};

export interface SlotOptions {
  air?: boolean; co2?: number; ppfd?: number; light1?: number; light2?: number; fan?: number; swing?: number; blower?: number;
  heater?: boolean | "idle"; humidifier?: boolean | "empty"; dehumidifier?: boolean | "full"; probes?: number; probeNames?: string[];
  outlets?: (string | [string, boolean])[]; modes?: Record<number, string>; power?: number; options?: Record<string, string>; plan?: [number, number]; substrate?: string;
}
const DEVICE = (s: string): string => (s.startsWith("dp") ? `SF Display Panel 00${s.slice(2).padStart(2, "0")}` : s.startsWith("st") ? "SF S-Station 0C01" : s.startsWith("se") ? `SF SE Light 0E${s.slice(2).padStart(2, "0")}` : `SF Power Strip ${s.toUpperCase().split("_")[0]} 0A${(s.split("_")[1] ?? "1").padStart(2, "0")}`);

/** Entities of one controller slot. */
export function slot(s: string, o: SlotOptions = {}): HassEntity[] {
  const p = `sf_${s}_`, dev = DEVICE(s), out: HassEntity[] = [];
  const name = (n: string) => ({ friendly_name: `${dev} ${n}` });
  if (o.air !== false && (o.air || s.startsWith("dp"))) out.push(val(`sensor.${p}temperature`, 24.6, name("Temperature")), val(`sensor.${p}humidity`, 58, name("Humidity")), val(`sensor.${p}vpd`, 1.28, name("VPD")));
  if (o.co2) out.push(val(`sensor.${p}co2`, o.co2, name("CO2")));
  if (o.ppfd) out.push(val(`sensor.${p}ppfd`, o.ppfd, name("PPFD")));
  for (const n of [1, 2] as const) {
    const b = n === 1 ? o.light1 : o.light2;
    if (b !== undefined) out.push(st(`light.${p}light_${n}`, b > 0 ? "on" : "off", { brightness: b > 0 ? Math.round(b * 2.55) : null, ...name(`Light ${n}`) }));
  }
  if (o.fan !== undefined) out.push(st(`fan.${p}fan`, o.fan > 0 ? "on" : "off", { percentage: o.fan, oscillating: !!o.swing, ...name("Fan") }), val(`sensor.${p}fan_oscillation`, o.swing ?? 0));
  if (o.blower !== undefined) out.push(st(`fan.${p}blower`, o.blower > 0 ? "on" : "off", { percentage: o.blower, ...name("Blower") }));
  if (o.heater !== undefined) out.push(st(`switch.${p}heater`, o.heater ? "on" : "off", name("Heater")), st(`binary_sensor.${p}heater_active`, o.heater === true ? "on" : "off"), val(`sensor.${p}heater_level`, 6), st(`sensor.${p}heater_status`, "OK"));
  if (o.humidifier !== undefined) out.push(st(`switch.${p}humidifier`, o.humidifier ? "on" : "off", name("Humidifier")), st(`binary_sensor.${p}humidifier_active`, o.humidifier ? "on" : "off"), val(`sensor.${p}humidifier_level`, 3), st(`sensor.${p}humidifier_tank`, o.humidifier === "empty" ? "Empty" : "Full"));
  if (o.dehumidifier !== undefined) out.push(st(`switch.${p}dehumidifier`, o.dehumidifier ? "on" : "off", name("Dehumidifier")), st(`sensor.${p}dehumidifier_level`, "High"), st(`sensor.${p}dehumidifier_tank`, o.dehumidifier === "full" ? "Full" : "Empty"));
  for (let i = 1; i <= (o.probes ?? 0); i++) {
    const nm = o.probeNames?.[i - 1] ?? `Soil ${i}`;
    out.push(val(`sensor.${p}soil${i}_moisture`, 38 + ((i * 7) % 20), name(`${nm} Moisture`)), val(`sensor.${p}soil${i}_temperature`, 21, name(`${nm} Temperature`)), val(`sensor.${p}soil${i}_ec`, 1.2, name(`${nm} EC`)));
    if (o.substrate) out.push(st(`select.${p}soil${i}_substrate`, o.substrate));
  }
  (o.outlets ?? []).forEach((x, i) => {
    const [n, on] = Array.isArray(x) ? x : [x, false];
    out.push(st(`switch.${p}outlet_${i + 1}`, on ? "on" : "off", { friendly_name: `${dev} ${n || `Outlet ${i + 1}`}` }), st(`select.${p}outlet_${i + 1}_mode`, o.modes?.[i + 1] ?? "Manual"));
  });
  if (o.power !== undefined) out.push(val(`sensor.${p}power`, o.power));
  if (o.plan) out.push(st(`sensor.${p}plan`, "active", { active: true, stages: [], progress: { planted: o.plan[0], totalDays: o.plan[1] } }));
  if (!s.startsWith("se")) out.push(st(`sensor.${p}alarm_settings`, "0 on", { settings: {}, card_options: o.options ?? {} }));
  return out;
}
export const seLight = (s: string, b: number): HassEntity[] => [
  st(`light.sf_${s}_light`, b > 0 ? "on" : "off", { brightness: b > 0 ? Math.round(b * 2.55) : null, friendly_name: `${DEVICE(s)} Light` }), st(`select.sf_${s}_mode`, "Manual"),
];

/**
 * The ports a controller reports although nothing is plugged into them: a second light in
 * Manual at 0, lights and an exhaust that never reported anything.
 */
export function emptyPorts(s: string, which: ("light1" | "light2" | "idle2" | "blower")[]): HassEntity[] {
  const p = `sf_${s}_`, out: HassEntity[] = [], never = (id: string) => st(id, "unknown", { friendly_name: `${DEVICE(s)} ${id}` });
  for (const w of which) {
    if (w === "blower") out.push(st(`fan.${p}blower`, "off", { percentage: 0 }), never(`sensor.${p}blower_mode`));
    else if (w === "idle2") out.push(st(`light.${p}light_2`, "off", { brightness: null }), st(`select.${p}light_2_mode`, "Manual"));
    else out.push(st(`light.${p}light_${w.slice(-1)}`, "unknown", { brightness: null }));
  }
  return out;
}

/** hass with a device per slot; strips of `via` hang under that panel. */
export function hassOf(states: HassEntity[], via: Record<string, string> = {}, language = "en"): FakeHass {
  const entities: NonNullable<HomeAssistant["entities"]> = {}, devices: NonNullable<HomeAssistant["devices"]> = {};
  for (const e of states) {
    const m = /^[a-z_]+\.sf_(dp\d+|ac5(?:_\d+)?|ac10(?:_\d+)?|st\d+|lc\d+|se\d+)_[a-z]/.exec(e.entity_id);
    if (!m) continue;
    entities[e.entity_id] = { entity_id: e.entity_id, device_id: `dev_${m[1]}`, platform: "sf" };
    devices[`dev_${m[1]}`] = { id: `dev_${m[1]}`, name: DEVICE(m[1]), via_device_id: via[m[1]] ? `dev_${via[m[1]]}` : null };
  }
  return makeHass({ states, entities, devices, language });
}

export interface Setup { hass: FakeHass; config: Record<string, unknown>; title: string }
const card = (title: string, hass: FakeHass, defaults?: unknown, extra: Record<string, unknown> = {}): Setup =>
  ({ title, hass, config: { type: "custom:spider-tent-3d-card", card_id: "t", title, ...(defaults ? { defaults } : {}), ...extra } });

/** Sensors of the water, of another brand. */
const WATER = { ph: "sensor.tank_ph", ec: "sensor.tank_ec", temp: "sensor.tank_temperature", level: "sensor.tank_level" };
const hydro = (outlets: SlotOptions["outlets"], l?: string, probes = 0): FakeHass => hassOf([
  ...slot("dp1", { co2: 780, light1: 75, fan: 60, swing: 4, blower: 55, probes, plan: [40, 70] }), ...slot("ac5", { outlets }),
  st("sensor.tank_ph", "5.9", { device_class: "ph", friendly_name: "Tank pH" }), st("sensor.tank_ec", "1.8", { device_class: "conductivity", unit_of_measurement: "mS/cm", friendly_name: "Tank EC" }),
  st("sensor.tank_temperature", "19.5", { device_class: "temperature", unit_of_measurement: "°C", friendly_name: "Tank temperature" }), st("sensor.tank_level", "76", { unit_of_measurement: "%", friendly_name: "Tank level" }),
], { ac5: "dp1" }, l);

export const SETUPS: Record<string, (lang?: string) => Setup> = {
  // What a real controller reports: every port it has, used or not; the strip on its own, not under the panel.
  ports: (l) => card("One light, one exhaust", hassOf([
    ...slot("dp1", { co2: 715, light1: 0, fan: 90, swing: 10, blower: 32, probes: 4, probeNames: ["Pot A", "Pot B", "Pot C", "Pot D"], substrate: "Peat soil" }),
    st("select.sf_dp1_light_1_mode", "Time Slot"), st("sensor.sf_dp1_blower_mode", "Manual"), ...emptyPorts("dp1", ["idle2"]),
    ...slot("ac5", { air: true, fan: 90, swing: 10, outlets: ["", "", "", "", ""] }), ...emptyPorts("ac5", ["light1", "light2", "blower"]),
  ], {}, l)),
  watering: (l) => card("Panel, AC5, four pots", hassOf([
    ...slot("dp1", { co2: 820, light1: 80, fan: 70, swing: 8, blower: 65, probes: 4, probeNames: ["Front left", "Front right", "Back left", "Back right"], plan: [45, 60] }),
    ...slot("ac5", { air: true, fan: 50, outlets: [["Recirculation", false], ["Pump 1", true], "Pump 2", "Pump 3", "Pump 4"] }),
  ], { ac5: "dp1" }, l), {
    tent: { w: 90, d: 90, h: 180 }, light: { model: "SE3000", height: 145 }, plants: { height: 62, flat: true, net: true, netHeight: 72 },
    outlets: { "ac5:1": { kind: "none", pots: [] }, "ac5:2": { kind: "pump", pots: [1] }, "ac5:3": { kind: "pump", pots: [2] }, "ac5:4": { kind: "pump", pots: [3] }, "ac5:5": { kind: "pump", pots: [4] } },
  }),
  full: (l) => card("Everything", hassOf([
    ...slot("dp1", { co2: 950, ppfd: 710, light1: 90, light2: 60, fan: 60, swing: 5, blower: 80, heater: true, humidifier: true, dehumidifier: "full", probes: 8, substrate: "Coco coir", plan: [50, 70] }),
    ...slot("ac10", { outlets: [["Drip pump", true], "CO2 valve", ["Portable AC", true], ["Air pump", true], "UV light", ["Clip fan", true], "", "", ["Air purifier", true], ""], power: 412 }),
    ...slot("st1", { outlets: [["Extractor fan 2", true]], power: 38 }),
    st("sensor.sf_timelapse_tent", "capturing", { camera: "camera.tent", label: "Tent cam" }), st("camera.tent", "idle", { friendly_name: "Tent cam" }),
  ], { ac10: "dp1", st1: "dp1" }, l), { tent: { w: 240, d: 120, h: 200 }, plants: { height: 70 } }),
  light: (l) => card("Only an SE light", hassOf(seLight("se1", 70), {}, l), { plants: { kind: "lettuce", height: 18, pot: "square", litres: 3 }, tent: { w: 60, d: 60, h: 160 } }),
  panel: (l) => card("Only a panel", hassOf(slot("dp1"), {}, l)),
  station: (l) => card("Only an S-Station", hassOf(slot("st1", { outlets: [["Heater", true]], power: 640 }), {}, l), { tent: { w: 80, d: 80, h: 160 }, plants: { kind: "seedling" } }),
  tomato: (l) => card("Tomatoes in an open room", hassOf([...slot("dp1", { light1: 100, fan: 40, probes: 6, plan: [70, 80] }), ...slot("ac5", { outlets: [["Irrigation", true], "", "", "", ""] })], { ac5: "dp1" }, l),
    { tent: { w: 300, d: 150, h: 220, style: "room" }, plants: { kind: "tomato", height: 130, pot: "bucket", litres: 15, base: "tray" }, tank: { kind: "ibc", litres: 250 } }),
  big: (l) => card("Large room, 36 plants", hassOf([
    ...slot("dp1", { co2: 1100, light1: 75, light2: 75, fan: 80, swing: 10, blower: 100, probes: 4 }), ...slot("dp2", { air: false, light1: 75, light2: 75, fan: 80, blower: 90 }),
    ...slot("ac5", { outlets: [["Pump", true], "", "", "", ""] }), ...slot("ac5_2", { outlets: ["Heater", ["Dehumidifier", true], "", "", ""] }),
  ], {}, l), { tent: { w: 300, d: 300, h: 220, style: "light" }, light: { model: "G7000" }, plants: { count: 36, height: 55, pot: "square", litres: 8, base: "table", baseHeight: 45 }, fans: { "fan:dp1": "wall", "fan:dp2": "pedestal" } }, { slots: ["dp1", "dp2", "ac5", "ac5_2"] }),
  tiny: (l) => card("Tiny tent with everything", hassOf([
    ...slot("dp1", { co2: 700, ppfd: 300, light1: 40, light2: 40, fan: 30, blower: 30, heater: "idle", humidifier: "empty", dehumidifier: true, probes: 3 }),
    ...slot("ac5", { outlets: [["Pump", true], ["Fan", true], ["Lamp", true], "", ""] }),
  ], { ac5: "dp1" }, l), { tent: { w: 40, d: 40, h: 60 }, plants: { height: 80, litres: 20 } }),
  // Growing in water: one installation per system, with the sensors, pumps and helpers it usually has.
  dwc: (l) => card("Bubble buckets (DWC)", hydro([["Air pump", true], "", "", "", ""], l), { tent: { w: 120, d: 120, h: 200 }, plants: { system: "dwc", litres: 19, height: 65 }, tank: WATER }),
  rdwc: (l) => card("Connected buckets (RDWC)", hydro([["RDWC pump", true], ["Air pump", true], ["Water chiller", true], "", ""], l), { tent: { w: 150, d: 150, h: 200 }, plants: { system: "rdwc", count: 4, litres: 24, height: 70 }, tank: { ...WATER, litres: 80 } }),
  nft: (l) => card("Lettuce in channels (NFT)", hydro([["Pump", true], ["Dosing pump", false], ["Air stone", true], "", ""], l), { tent: { w: 150, d: 90, h: 180 }, plants: { system: "nft", kind: "lettuce", height: 20, baseHeight: 45 }, tank: WATER }),
  flood: (l) => card("Flood table (ebb and flow)", hydro([["Flood pump", true], ["Air pump", true], "", "", ""], l), { tent: { w: 120, d: 120, h: 200 }, plants: { system: "flood", count: 9, pot: "block", litres: 4, height: 45, baseHeight: 45 }, tank: { ...WATER, kind: "drum", litres: 100 } }),
  raft: (l) => card("Basil on a floating raft", hydro([["Air pump", true], "", "", "", ""], l), { tent: { w: 120, d: 80, h: 160 }, plants: { system: "raft", kind: "lettuce", height: 18 }, tank: WATER }),
  aero: (l) => card("Mist box (aeroponics)", hydro([["Mist pump", true], ["Chiller", false], "", "", ""], l), { tent: { w: 100, d: 100, h: 180 }, plants: { system: "aero", kind: "veg", height: 40 }, tank: WATER }),
  valve: (l) => card("Self-filling pots", hydro(["", "", "", "", ""], l, 4), { tent: { w: 120, d: 120, h: 200 }, plants: { system: "valve", pot: "square", litres: 15, height: 70 }, tank: { kind: "drum", litres: 50 } }),
  drain: (l) => card("Drain back to the tank", hydro([["Pump", true], "", "", "", ""], l, 4), { tent: { w: 120, d: 120, h: 200 }, plants: { base: "table", baseHeight: 35, height: 55 }, tank: { ...WATER, back: true } }),
  offline: (l) => card("Controller offline", hassOf([
    ...slot("dp1", { co2: 700, light1: 80, fan: 50, blower: 50, heater: true, probes: 2 }), ...slot("ac5", { outlets: [["Pump", true], "", "", "", ""] }),
  ].map((e) => ({ ...e, state: "unavailable", attributes: { friendly_name: e.attributes.friendly_name } })), { ac5: "dp1" }, l), { tent: { w: 100, d: 100, h: 200 } }),
  empty: (l) => card("Nothing connected", makeHass({ states: [st("light.kitchen", "on")], language: l })),
  second: (l) => card("Second of two tents", hassOf([
    ...slot("dp1", { light1: 80, fan: 50, probes: 2 }), ...slot("dp2", { light1: 60, blower: 45, humidifier: true, probes: 1 }), ...slot("ac5", { outlets: ["", "", "", "", ""] }), ...slot("ac10", { outlets: ["Heater", ""] }),
  ], { ac5: "dp1", ac10: "dp2" }, l), { tent: { w: 60, d: 120, h: 180 }, plants: { count: 3, kind: "veg", height: 40 } }, { panel: "dp2" }),
};

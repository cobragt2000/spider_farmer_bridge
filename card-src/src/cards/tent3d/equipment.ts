// What is in this tent: every light, fan, blower, climate device, sensor, soil
// probe, strip and outlet load of the chosen controllers, read from hass.
//
// Nothing here is tied to one installation: a device exists when one of its
// entities exists (the integration only creates entities for hardware that
// reported), so a lone SE light, a panel without strips or three panels with
// six strips all give a valid list. Pure: no DOM, no three.js.
import { EntityIndex } from "../../core/discovery";
import { attrNum, attrObj, isUnavailable, toNum, type HassEntity, type HomeAssistant } from "../../core/hass";
import { loc } from "../../core/i18n";
import { ids, OBJECT_PREFIX as P, objectId, sfId, type Domain } from "../../core/ids";
import { cardOptView } from "../../core/variant";
import { READS, RUNS_ALONE } from "./catalog";
import { guessLoad } from "./guess";
import { deviceName } from "./names";
import type { Tent3dConfig } from "./config";
import type { LoadKind, Settings } from "./settings";

export type DeviceKind =
  | "light" | "fan" | "blower" | "heater" | "humidifier" | "dehumidifier" | "air" | "ppfd"
  | "soil" | "panel" | "strip" | "station" | "load" | "camera" | "water";

export interface Row { label: string; value: string }
export interface OutletState { n: number; name: string; on: boolean; offline: boolean; entity: string }

export interface Device {
  /** Stable key: positions, hidden flags and per-device choices hang on it. */
  id: string;
  kind: DeviceKind;
  slot: string;
  name: string;
  /** Entity the "more info" dialog opens. */
  entity: string;
  offline: boolean;
  on: boolean;
  /** Switched on but idle (a climate device waiting for its target). */
  standby: boolean;
  /** 0…1: brightness, speed or level. */
  level: number;
  /** Fans: swing 0…1. */
  swing: number;
  /** Short text for the label. */
  value: string;
  rows: Row[];
  alert: string;
  /** kind "load" / "camera". */
  load?: LoadKind;
  /** Loads: the outlet that feeds it ("ac5:3"); empty for devices added by hand. */
  feed?: string;
  outlet?: number;
  /** Pumps: plants it waters (empty = all). */
  pots?: number[];
  /** Soil probes: number in display order (1…). */
  index?: number;
  /** Soil probes: "Clay soil" … when the probe reports it. */
  substrate?: string;
  outlets?: OutletState[];
  /** The controller has the port, but nothing seems to be plugged into it. */
  absent?: boolean;
}

/** Left out of the picture: hidden by the user, or absent and not asked for. */
export const isHidden = (s: Settings, d: Pick<Device, "id" | "absent">): boolean =>
  s.hidden.includes(d.id) || (d.absent === true && !s.shown.includes(d.id));

export interface Equipment {
  slots: string[];
  devices: Device[];
  /** Ripeness 0…1 of the running planting plan, null without one. */
  plan: number | null;
}

type Get = (id: string) => HassEntity | undefined;

/** A reading at which nobody should go in (ppm; the usual limit at work is 5000). */
const DANGER_PPM = 5000;
/** Weight of a litre of CO₂ at 20 °C. */
const GRAMS_PER_LITRE = 1.84;

/** dp1, ac5, ac5_2, ac10, st1, lc1, se1 — a second strip of a type gets a "_2" slot. */
const ANY_SLOT = new RegExp(`^${P}(dp\\d+|ac5(?:_\\d+)?|ac10(?:_\\d+)?|st\\d+|lc\\d+|se\\d+)_[a-z]`);
const TIMELAPSE = new RegExp(`^sensor\\.${P}timelapse(?:_|$)`);

const slotOrder = (s: string): string =>
  `${["dp", "lc", "se", "ac5", "ac10", "st"].findIndex((p) => s.startsWith(p) && !(p === "ac5" && s.startsWith("ac10")))}:${s.replace(/\d+/g, (n) => n.padStart(3, "0"))}`;

/** The integration's own entities, sorted out in ONE pass per hass (installations have thousands of others). */
interface Own { slots: string[]; first: Map<string, string>; device: Map<string, string>; settings: string[]; timelapse: string[] }
const owned = new WeakMap<object, { entities: unknown; own: Own }>();

function ownOf(hass: HomeAssistant): Own {
  const hit = owned.get(hass.states);
  if (hit && hit.entities === hass.entities) return hit.own;
  const own: Own = { slots: [], first: new Map(), device: new Map(), settings: [], timelapse: [] }, env = new Map<string, string>(), mark = `.${P}`;
  for (const id in hass.states) {
    if (!id.includes(mark)) continue;
    if (TIMELAPSE.test(id)) { own.timelapse.push(id); continue; }
    const o = objectId(id), s = ANY_SLOT.exec(o)?.[1];
    if (!s) continue;
    if (!own.first.has(s)) own.first.set(s, id);
    if (id.startsWith("sensor.") && o.endsWith("_alarm_settings")) own.settings.push(id);
    const dev = hass.entities?.[id]?.device_id;
    if (!dev) continue;
    // The Environment entities sit on a sub-device; the controller itself is what counts.
    const map = o.startsWith(`${P}${s}_env_`) ? env : own.device;
    if (!map.has(s)) map.set(s, dev);
  }
  for (const [s, dev] of env) if (!own.device.has(s)) own.device.set(s, dev);
  own.slots = [...own.first.keys()].sort((a, b) => (slotOrder(a) < slotOrder(b) ? -1 : 1));
  owned.set(hass.states, { entities: hass.entities, own });
  return own;
}

/** Kinds that are named after what they are, not by the user. */
const NAMED_BY_KIND: readonly DeviceKind[] = ["light", "fan", "blower", "heater", "humidifier", "dehumidifier", "air", "ppfd"];
/** The integration's default names of a probe and an outlet, in its six languages. */
const PROBE_DEFAULT = /^(?:(?:soil|boden|sonda|sol|terreno|gleby|suelo|sustrato)\s*)?\d*$/i;
const OUTLET_DEFAULT = /^(?:outlet|steckdose|enchufe|prise|presa|gniazdo)\s*\d+$/i;
/** "Back left Moisture" … "Humidité Back left" … "Wilgotność gleby (Back left)": the quantity comes first, last or around. */
const QUANTITY = /^(?:moisture|humidity|feuchte|humedad|humidité|umidità|wilgotność gleby|ec|temperature|temperatura|température|temperatur)\s+|\s+(?:moisture|humidity|feuchte|humedad|ec|temperature|temperatura|temperatur)$/i;

/** What the names of one probe's readings share, word by word from either end. */
export function commonName(names: string[]): string {
  const w = names.map((n) => n.split(/\s+/).filter(Boolean)), n = Math.min(...w.map((x) => x.length));
  let best = "";
  if (w.length > 1) {
    let a = 0, z = 0;
    while (a < n && w.every((x) => x[a] === w[0][a])) a++;
    while (z < n && w.every((x) => x[x.length - 1 - z] === w[0][w[0].length - 1 - z])) z++;
    const head = w[0].slice(0, a).join(" "), tail = w[0].slice(w[0].length - z).join(" ");
    best = head.length >= tail.length ? head : tail;
  }
  if (!best) best = (names[0] ?? "").replace(QUANTITY, "").trim();
  return (/\(([^()]+)\)$/.exec(best)?.[1] ?? best).trim();
}

/** Every controller slot present in hass. */
export const allSlots = (hass: HomeAssistant): string[] => ownOf(hass).slots;
const deviceIdOf = (hass: HomeAssistant, slot: string): string | undefined => ownOf(hass).device.get(slot);

/**
 * The controllers of this card's tent: the configured list, else the panel with the
 * strips nested under it (and those named in `outlets`), or everything when there is
 * only one panel.
 */
export function tentSlots(hass: HomeAssistant, config: Tent3dConfig): string[] {
  const all = allSlots(hass);
  if (Array.isArray(config.slots) && config.slots.length) return all.filter((s) => config.slots!.includes(s));
  const panels = all.filter((s) => s.startsWith("dp"));
  const main = config.panel && all.includes(config.panel) ? config.panel : panels[0] ?? all[0];
  if (!main) return [];
  if (config.panel && config.panel !== main) return [];
  if (panels.length <= 1 && (!panels.length || main === panels[0])) return all;
  const via = deviceIdOf(hass, main), more = Array.isArray(config.outlets) ? config.outlets : [];
  return all.filter((s) => {
    if (s === main || more.includes(s)) return true;
    const dev = deviceIdOf(hass, s);
    return !!via && !!dev && hass.devices?.[dev]?.via_device_id === via;
  });
}

/**
 * Verdict per entity, for the time it is unavailable: a controller going offline must not
 * bring up the lights it never had. Shared by all cards of the page.
 */
const verdicts = new Map<string, boolean>();
export const forgetVerdicts = (): void => verdicts.clear();

const share = (v: number | null, full: number): number | null => (v === null ? null : Math.max(0, Math.min(1, v / full)));

export class EquipmentReader {
  constructor(private readonly hass: HomeAssistant, private readonly get: Get) {}

  read(config: Tent3dConfig, settings: Settings): Equipment {
    const slots = tentSlots(this.hass, config);
    const out: Device[] = [];
    for (const s of slots) this.slotDevices(s, slots, out, settings);
    this.extras(settings, out);
    this.water(settings, out);
    this.cameras(slots, out);
    this.gas(settings, slots, out);
    this.tellApart(settings, out);
    return { slots, devices: out, plan: this.plan(slots) };
  }

  // ── reading ─────────────────────────────────────────────────────────────────
  private e(domain: Domain, slot: string, suffix: string): HassEntity | undefined {
    return this.get(sfId(domain, slot, suffix));
  }
  private n(domain: Domain, slot: string, suffix: string): number | null {
    return toNum(this.e(domain, slot, suffix)?.state);
  }
  /** State with its unit, as Home Assistant shows it (the user's units and precision). */
  private show(e: HassEntity | undefined): string {
    if (!e || isUnavailable(e)) return "";
    try {
      const f = this.hass.formatEntityState?.(e);
      if (typeof f === "string" && f) return f;
    } catch { /* older frontends */ }
    const u = e.attributes.unit_of_measurement;
    return u ? `${e.state} ${u}` : e.state;
  }
  private slotLabel(slot: string): string {
    const dev = deviceIdOf(this.hass, slot);
    const d = dev ? this.hass.devices?.[dev] : undefined;
    return d?.name_by_user || d?.name || slot.toUpperCase().replace("_", " ");
  }

  /** The slot is added only where two devices in the picture share a name. */
  private tellApart(settings: Settings, out: Device[]): void {
    const own = out.filter((d) => d.slot && NAMED_BY_KIND.includes(d.kind)), seen = own.filter((d) => !isHidden(settings, d));
    const twice = new Set<Device>();
    for (const d of own) if ((seen.includes(d) ? seen : own).filter((x) => x.name === d.name).length > 1) twice.add(d);
    for (const d of twice) d.name = `${d.name} · ${d.slot.toUpperCase().replace("_", " ")}`;
  }

  /**
   * Controllers report every port they have, used or not. A port counts as empty when
   * nothing was ever reported for it, or when it is switched off without any mode set up.
   */
  private emptyPort(e: HassEntity, judge: () => boolean): boolean {
    if (e.state === "unavailable") return verdicts.get(e.entity_id) ?? false;
    const v = e.state === "unknown" || judge();
    verdicts.set(e.entity_id, v);
    return v;
  }
  /** A light that is off in Manual while the panel's other light runs by itself; or one hidden in the tent card. */
  private emptyLight(s: string, n: number, e: HassEntity): boolean {
    if (n === 2 && String(cardOptView(attrObj(this.get(ids.alarmSettings(s)), "card_options"))?.hide_light2) === "1") return true;
    return this.emptyPort(e, () => {
      const other = this.e("select", s, `light_${3 - n}_mode`)?.state;
      return e.state === "off" && this.e("select", s, `light_${n}_mode`)?.state === "Manual" && !!other && other !== "Manual" && !["unknown", "unavailable"].includes(other);
    });
  }
  /** A fan port that is off and whose mode was never reported. */
  private emptyFan(s: string, kind: "fan" | "blower", e: HassEntity): boolean {
    return this.emptyPort(e, () => e.state === "off" && !attrNum(e, "percentage") && this.e("sensor", s, `${kind}_mode`)?.state === "unknown");
  }

  private slotDevices(s: string, slots: string[], out: Device[], settings: Settings): void {
    const make = (d: Partial<Device> & Pick<Device, "id" | "kind" | "name" | "entity">): Device => ({
      slot: s, offline: false, on: false, standby: false, level: 0, swing: 0, value: "", rows: [], alert: "", ...d,
    });
    const state = (d: Device): Device => {
      if (d.offline) { d.on = false; d.standby = false; d.level = 0; d.value = loc("Offline"); return d; }
      if (!d.value) d.value = d.standby ? loc("Standby") : d.on ? loc("On") : loc("Off");
      return d;
    };
    const pct = (v: number) => `${Math.round(v * 100)} %`;

    // Lights: panel / light controller channels and SE lights.
    for (const n of [1, 2]) {
      const e = this.e("light", s, `light_${n}`);
      if (!e) continue;
      const lv = share(attrNum(e, "brightness"), 255) ?? share(this.n("sensor", s, `light_${n}_brightness`), 100);
      const on = e.state === "on";
      out.push(state(make({
        id: `light:${s}:${n}`, kind: "light", name: loc("Light {n}", { n }), entity: e.entity_id, absent: this.emptyLight(s, n, e),
        offline: isUnavailable(e), on, level: on ? lv ?? 1 : 0, value: on ? pct(lv ?? 1) : "",
      })));
    }
    const se = this.get(ids.seLight(s));
    if (se && s.startsWith("se")) {
      const lv = share(attrNum(se, "brightness"), 255) ?? share(this.n("sensor", s, "brightness"), 100);
      const on = se.state === "on";
      out.push(state(make({
        id: `light:${s}:1`, kind: "light", name: loc("Light"), entity: se.entity_id,
        offline: isUnavailable(se), on, level: on ? lv ?? 1 : 0, value: on ? pct(lv ?? 1) : "",
      })));
    }

    // Circulation fan (10 gears) and exhaust blower (%).
    const fan = this.e("fan", s, "fan");
    if (fan) {
      const on = fan.state === "on";
      const lv = on ? share(attrNum(fan, "percentage"), 100) ?? share(this.n("sensor", s, "fan_speed"), 10) ?? 0.5 : 0;
      const osc = share(this.n("sensor", s, "fan_oscillation"), 10);
      const swings = fan.attributes.oscillating === undefined ? (osc ?? 0) > 0 : fan.attributes.oscillating === true;
      out.push(state(make({
        id: `fan:${s}`, kind: "fan", name: loc("Fan"), entity: fan.entity_id, absent: this.emptyFan(s, "fan", fan), offline: isUnavailable(fan),
        on: on && lv > 0, level: lv, swing: on && swings ? Math.max(0.1, osc ?? 1) : 0, value: on ? pct(lv) : "",
      })));
    }
    const blower = this.e("fan", s, "blower");
    if (blower) {
      const on = blower.state === "on";
      const lv = on ? share(attrNum(blower, "percentage"), 100) ?? share(this.n("sensor", s, "blower_speed"), 100) ?? 0.5 : 0;
      out.push(state(make({
        id: `blower:${s}`, kind: "blower", name: loc("Exhaust fan"), entity: blower.entity_id, absent: this.emptyFan(s, "blower", blower),
        offline: isUnavailable(blower), on: on && lv > 0, level: lv, value: on ? pct(lv) : "",
      })));
    }

    // Climate accessories: the switch says "enabled", *_active says "running".
    for (const kind of ["heater", "humidifier", "dehumidifier"] as const) {
      const sw = this.e("switch", s, kind);
      if (!sw) continue;
      const act = this.e("binary_sensor", s, `${kind}_active`);
      const enabled = sw.state === "on";
      const running = act && !isUnavailable(act) ? act.state === "on" : enabled;
      const gear = this.e("sensor", s, `${kind}_level`);
      const gn = toNum(gear?.state);
      const level = kind === "dehumidifier"
        ? (gear?.state === "Low" ? 0.5 : 1) : share(gn, kind === "heater" ? 10 : 4) || 0.6;
      const name = kind === "heater" ? loc("Heater") : kind === "humidifier" ? loc("Humidifier") : loc("Dehumidifier");
      const tank = this.e("sensor", s, `${kind}_tank`)?.state, fault = this.e("sensor", s, `${kind}_status`)?.state;
      const alert = kind === "humidifier" && tank === "Empty" ? loc("Tank empty")
        : kind === "dehumidifier" && tank === "Full" ? loc("Tank full") : kind === "heater" && fault === "Alarm" ? loc("Fault") : "";
      out.push(state(make({
        id: `${kind}:${s}`, kind, name, entity: sw.entity_id, absent: this.emptyPort(sw, () => false), offline: isUnavailable(sw),
        on: running, standby: enabled && !running, level: running ? level : 0, alert: isUnavailable(sw) ? "" : alert,
      })));
    }

    this.sensors(s, out, make);
    this.controller(s, out, make, settings, state);
  }

  private sensors(
    s: string, out: Device[], make: (d: Partial<Device> & Pick<Device, "id" | "kind" | "name" | "entity">) => Device,
  ): void {
    const rowsOf = (list: [string, HassEntity | undefined][]): Row[] =>
      list.map(([label, e]) => ({ label, value: this.show(e) })).filter((r) => r.value);
    const t = this.e("sensor", s, "temperature"), h = this.e("sensor", s, "humidity");
    const vpd = this.e("sensor", s, "vpd"), co2 = this.e("sensor", s, "co2");
    const first = t ?? h ?? co2 ?? vpd;
    if (first) {
      const rows = rowsOf([[loc("Temperature"), t], [loc("Humidity"), h], [loc("VPD"), vpd], [loc("CO₂"), co2]]);
      const main = [this.show(t), this.show(h)].filter(Boolean).join(" · ") || rows[0]?.value;
      out.push(make({
        id: `air:${s}`, kind: "air", name: loc("Air sensor"), entity: first.entity_id,
        offline: !rows.length, on: rows.length > 0, rows, value: main || loc("Offline"),
      }));
    }
    const ppfd = this.e("sensor", s, "ppfd");
    if (ppfd) {
      const v = this.show(ppfd);
      out.push(make({
        id: `ppfd:${s}`, kind: "ppfd", name: loc("Light sensor"), entity: ppfd.entity_id,
        offline: !v, on: !!v, rows: v ? [{ label: "PPFD", value: v }] : [], value: v || loc("Offline"),
      }));
    }
    for (const probe of EntityIndex.for(this.hass).soilProbeSlots(s)) {
      const m = this.get(ids.soil(s, probe, "moisture")), ec = this.get(ids.soil(s, probe, "ec")), st = this.get(ids.soil(s, probe, "temperature"));
      const any = m ?? ec ?? st;
      if (!any) continue;
      const rows = rowsOf([[loc("Moisture"), m], [loc("EC"), ec], [loc("Temperature"), st]]);
      const mv = toNum(m?.state);
      out.push(make({
        id: `soil:${s}:${probe}`, kind: "soil", name: this.probeName([m, ec, st], s, probe), entity: any.entity_id,
        offline: !rows.length, on: rows.length > 0, level: share(mv, 100) ?? 0, rows, value: rows[0]?.value || loc("Offline"),
        index: out.filter((d) => d.kind === "soil").length + 1, substrate: this.get(ids.soilSubstrate(s, probe))?.state,
      }));
    }
  }

  /** The probe's own name: what its readings' names have in common, else "Soil N". */
  private probeName(list: (HassEntity | undefined)[], slot: string, probe: string): string {
    const dev = deviceIdOf(this.hass, slot), d = dev ? this.hass.devices?.[dev] : undefined;
    const name = commonName(list.filter((e): e is HassEntity => !!e).map((e) => {
      let n = String(e.attributes.friendly_name || "").trim();
      for (const pre of [d?.name_by_user, d?.name]) if (pre && n.startsWith(pre)) { n = n.slice(pre.length).trim(); break; }
      return n.replace(/^SF .+? [0-9A-F]{4}\s+/i, "");
    }));
    return name && name.length <= 32 && !PROBE_DEFAULT.test(name) ? name : loc("Soil {n}", { n: probe.replace(/\D/g, "") });
  }

  private controller(
    s: string, out: Device[], make: (d: Partial<Device> & Pick<Device, "id" | "kind" | "name" | "entity">) => Device,
    settings: Settings, state: (d: Device) => Device,
  ): void {
    const label = this.slotLabel(s);
    if (s.startsWith("dp") || s.startsWith("lc")) {
      const any = ownOf(this.hass).first.get(s) ?? "";
      const t = this.e("sensor", s, "temperature");
      const e = t ?? this.get(any);
      const off = !!e && isUnavailable(e);
      out.push(make({
        id: `panel:${s}`, kind: "panel", name: label, entity: e?.entity_id ?? any, offline: off, on: !off,
        value: off ? loc("Offline") : "", rows: [],
      }));
      return;
    }
    if (s.startsWith("se")) return;
    const names = this.outletNames(s), outlets: OutletState[] = [];
    for (let n = 1; n <= 10; n++) {
      const sw = this.get(ids.outletSwitch(s, n));
      if (!sw) continue;
      outlets.push({ n, name: names(sw, n), on: sw.state === "on", offline: isUnavailable(sw), entity: sw.entity_id });
    }
    if (!outlets.length) return;
    const w = this.show(this.get(ids.power(s)) ?? this.e("sensor", s, "pm_power"));
    const off = outlets.every((o) => o.offline), on = outlets.filter((o) => o.on).length;
    out.push(make({
      id: `strip:${s}`, kind: s.startsWith("st") ? "station" : "strip", name: label, entity: outlets[0].entity, offline: off, on: on > 0,
      value: off ? loc("Offline") : w || loc("{n} of {total} on", { n: on, total: outlets.length }), outlets,
      rows: [...(w ? [{ label: loc("Power"), value: w }] : []),
        ...outlets.map((o) => ({ label: o.name, value: o.offline ? loc("Offline") : o.on ? loc("On") : loc("Off") }))],
    }));
    for (const o of outlets) {
      const key = `${s}:${o.n}`, set = settings.outlets[key];
      const auto = !set || set.kind === "auto";
      const kind = auto ? this.loadOf(s, o.n, o.name) : set.kind;
      if (kind === "none" || kind === null) continue;
      out.push(state(make({
        id: `load:${key}`, kind: "load", load: kind as LoadKind, name: o.name, entity: o.entity, offline: o.offline, on: o.on,
        level: o.on ? 1 : 0, feed: `strip:${s}`, outlet: o.n,
        pots: set?.pots.length ? set.pots : auto || kind === "pump" ? this.dripPots(s, o.n, out) : [],
      })));
    }
  }

  /** Display name of an outlet: the tent card's custom name, a renamed entity, else "Outlet N". */
  private outletNames(slot: string): (e: HassEntity, n: number) => string {
    const custom: Record<string, string> = {};
    for (const id of ownOf(this.hass).settings) {
      const co = cardOptView(attrObj(this.get(id), "card_options")) ?? {};
      if (String(co.custom_outlet_names) !== "1") continue;
      for (const k in co) if (k.startsWith(`outlet_name_${slot}_`)) custom[k.slice(12)] = String(co[k] ?? "").trim();
    }
    const dev = deviceIdOf(this.hass, slot), d = dev ? this.hass.devices?.[dev] : undefined;
    return (e, n) => {
      const c = custom[`${slot}_${n}`];
      if (c) return c.slice(0, 40);
      let name = String(e.attributes.friendly_name || "").trim();
      for (const pre of [d?.name_by_user, d?.name]) if (pre && name.startsWith(pre)) { name = name.slice(pre.length).trim(); break; }
      name = name.replace(/^SF .+? [0-9A-F]{4}\s+/i, "");
      // The integration's own "Outlet 3" (in any language) reads better in the card's language.
      return !name || OUTLET_DEFAULT.test(name) ? loc("Outlet {n}", { n }) : name.slice(0, 40);
    };
  }

  /** What an outlet feeds: the AI card's role, its mode's device type, then its name. */
  private loadOf(slot: string, n: number, name: string): LoadKind | null {
    const role = this.aiRole(slot, n);
    if (role) return role;
    const mode = this.get(ids.outletMode(slot, n))?.state;
    if (mode === "Drip Irrigation" || mode === "Auto Refill") return "pump";
    const by = guessLoad(name);
    if (by) return by;
    const dev = (f: string) => this.get(ids.outletField("select", slot, n, f))?.state;
    if (mode === "Temperature") return dev("temp_device") === "Heating" ? "heater" : dev("temp_device") === "Cooling" ? "ac" : null;
    if (mode === "Humidity") return dev("humidity_device") === "Dehumidifying" ? "dehumidifier" : dev("humidity_device") === "Humidifying" ? "humidifier" : null;
    if (mode?.startsWith("Fan (")) return "fan";
    if (mode === "CO2") return dev("co2_device") === "Aeration" ? "co2" : dev("co2_device") === "Exhaust" ? "exhaust" : null;
    return null;
  }

  private aiRole(slot: string, n: number): LoadKind | null {
    const map: Record<string, LoadKind> = { heater: "heater", humidifier: "humidifier", dehumidifier: "dehumidifier", cooler: "ac", fan: "fan", light: "light" };
    for (const id of ownOf(this.hass).settings) {
      const raw = (cardOptView(attrObj(this.get(id), "card_options")) ?? {}).ai_outlet_roles;
      if (typeof raw !== "string" || !raw) continue;
      try {
        const role = (JSON.parse(raw) as Record<string, unknown> | null)?.[`${slot}:outlet_${n}`];
        if (typeof role === "string" && map[role]) return map[role];
      } catch { /* not JSON */ }
    }
    return null;
  }

  /** Drip mode with one probe chosen waters that probe's plant. */
  private dripPots(slot: string, n: number, out: Device[]): number[] {
    const v = this.get(ids.outletField("select", slot, n, "drip_soil"))?.state;
    if (!v || isUnavailable({ state: v } as HassEntity)) return [];
    const probes = out.filter((d) => d.kind === "soil");
    const hit = probes.find((d) => d.name === v) ?? probes.find((d) => new RegExp(`(^|\\D)${d.id.replace(/^.*soil/, "")}$`).test(v));
    return hit?.index ? [hit.index] : [];
  }

  /** Devices added by hand: any entity of Home Assistant. */
  private extras(settings: Settings, out: Device[]): void {
    for (const x of settings.extras) {
      const e = x.entity ? this.get(x.entity) : undefined;
      const s = e?.state ?? "";
      const n = toNum(s), off = !!x.entity && (!e || isUnavailable(e));
      // A sensor linked to a device shows its reading; one that gives an answer is at work.
      const reads = !!e && !off && READS.includes(x.kind) && /^(sensor|number|input_number)\./.test(x.entity);
      const on = !off && (reads || (!x.entity && RUNS_ALONE.includes(x.kind))
        || /^(on|heat|heating|cool|cooling|dry|drying|humidifying|fan_only|auto|heat_cool|open|opening|playing|recording|streaming|idle_on)$/.test(s) || (n !== null && n > 0));
      const action = String(e?.attributes.hvac_action ?? e?.attributes.action ?? "");
      const idle = on && /^(idle|off)$/.test(action);
      const lv = share(e ? attrNum(e, "percentage") : null, 100) ?? share(e ? attrNum(e, "brightness") : null, 255) ?? 1;
      const camera = x.kind === "camera", alarm = x.kind === "safety" && on && !!x.entity && !reads;
      out.push({
        id: `extra:${x.id}`, kind: camera ? "camera" : "load", load: x.kind, slot: "", feed: "", entity: x.entity,
        name: x.name || String(e?.attributes.friendly_name || "") || deviceName(x.kind, settings.looks[`extra:${x.id}`]),
        offline: off, on: camera ? !off : on && !idle, standby: idle && !camera, level: on && !idle ? lv : 0, swing: 0, rows: [], alert: alarm ? loc("Alarm") : "", pots: [],
        value: !x.entity ? "" : off ? loc("Offline") : reads ? this.show(e) : x.kind === "safety" ? (on ? loc("Alarm") : loc("No alarm")) : camera ? "" : idle ? loc("Standby") : on ? loc("On") : loc("Off"),
      });
    }
  }

  /** Readings of the water: one device per sensor the user linked. */
  private water(settings: Settings, out: Device[]): void {
    const T = settings.tank, list = [["ph", "pH"], ["ec", loc("EC")], ["temp", loc("Water temperature")], ["level", loc("Level")]] as const;
    for (const [key, name] of list) {
      if (!T[key]) continue;
      const v = this.show(this.get(T[key]));
      out.push({
        id: `water:${key}`, kind: "water", slot: "", name, entity: T[key], offline: !v, on: !!v, standby: false, level: 0, swing: 0, alert: "",
        // A bare number would say nothing: "5.9" becomes "pH 5.9".
        value: !v ? loc("Offline") : /\p{L}/u.test(v) ? v : `${name} ${v}`, rows: [{ label: name, value: v || loc("Offline") }],
      });
    }
  }

  /** The CO₂ supply: is its valve open, what the tent's sensor reads, how long the gas lasts. */
  private gas(settings: Settings, slots: string[], out: Device[]): void {
    const { bottles, kg, flow, limit } = settings.co2;
    const reading = slots.map((s) => this.e("sensor", s, "co2")).find((e) => toNum(e?.state) !== null), ppm = toNum(reading?.state);
    const alert = ppm === null ? "" : ppm >= DANGER_PPM ? loc("CO₂ dangerous: air the room before going in") : ppm > limit ? loc("CO₂ too high") : "";
    if (alert) for (const d of out) if (d.kind === "air" && toNum(this.e("sensor", d.slot, "co2")?.state) === ppm) d.alert = alert;
    for (const d of out) {
      if (d.load !== "co2") continue;
      if (alert && !d.offline) d.alert = alert;
      if (d.entity && !d.offline) d.value = d.on ? loc("Valve open") : loc("Valve closed");
      const hours = flow ? (bottles * kg * 1000) / GRAMS_PER_LITRE / flow / 60 : 0;
      d.rows = [
        ...(d.entity ? [{ label: loc("Valve"), value: d.offline ? loc("Offline") : d.on ? loc("Open") : loc("Closed") }] : []),
        ...(ppm === null ? [] : [{ label: loc("CO₂ in the tent"), value: this.show(reading) }]),
        { label: loc("Cylinders"), value: `${bottles} × ${kg} kg` },
        ...(flow ? [{ label: loc("Flow with the valve open"), value: `${flow} L/min` }, { label: loc("Full cylinders last"), value: loc("{n} h with the valve open", { n: hours < 10 ? hours.toFixed(1) : Math.round(hours) }) }] : []),
      ];
    }
  }

  /** Time-lapse cameras of this tent (its overlay panel, or the only panel). */
  private cameras(slots: string[], out: Device[]): void {
    const single = ownOf(this.hass).slots.filter((s) => s.startsWith("dp")).length <= 1;
    for (const id of ownOf(this.hass).timelapse) {
      const e = this.get(id), cam = String(e?.attributes.camera || "");
      if (!e || !cam) continue;
      const panel = String(e.attributes.overlay_panel || "");
      if (!(panel ? slots.includes(panel) : single)) continue;
      const c = this.get(cam), off = !c || isUnavailable(c), rec = e.state === "capturing";
      out.push({
        id: `camera:${objectId(id)}`, kind: "camera", load: "camera", slot: "", name: String(e.attributes.label || c?.attributes.friendly_name || loc("Camera")),
        entity: cam, offline: off, on: rec, standby: false, level: rec ? 1 : 0, swing: 0, rows: [], alert: "",
        value: off ? loc("Offline") : rec ? loc("Recording") : "",
      });
    }
  }

  private plan(slots: string[]): number | null {
    for (const s of slots) {
      const e = this.get(ids.plan(s));
      if (!e || e.attributes.active !== true) continue;
      const p = attrObj(e, "progress"), day = toNum(p.planted), total = toNum(p.totalDays);
      if (day !== null && total) return Math.max(0, Math.min(1, day / total));
    }
    return null;
  }
}

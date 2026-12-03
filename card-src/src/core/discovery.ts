// Panel / device / entity discovery, computed once per `hass.states` object.
//
// A naive scan re-reads every entity id up to 21 times per render. Here one
// EntityIndex is built per states object (HA replaces the object on every state
// change) and shared by all cards and tabs. test/unit/discovery.test.ts snapshots
// the slot lists (discoverSlots, panelSlots, outletSlots, nestedOutletSlots,
// slotDeviceName, seLightSlots …) over representative fixtures.

import type { HomeAssistant } from "./hass";
import { ids, OBJECT_PREFIX as P, objectId, SE_LIGHT_RE, SLOT_RE, slotPrefix } from "./ids";

const byNumber = (a: string, b: string): number =>
  Number(a.replace(/\D/g, "")) - Number(b.replace(/\D/g, ""));
// sensor.sf_<panel>_alarm_settings / _temperature / _ai_confidence (P = "sf_", ids.ts).
const ALARM_SETTINGS_RE = new RegExp(`^sensor\\.${P}[a-z0-9]+_alarm_settings$`);
const TEMPERATURE_RE = new RegExp(`^sensor\\.${P}([a-z0-9]+)_temperature$`);
const AI_CONFIDENCE_RE = new RegExp(`^sensor\\.${P}(.+)_ai_confidence$`);

const cache = new WeakMap<object, EntityIndex>();

export class EntityIndex {
  /** All entity ids, in hass.states order. */
  readonly entityIds: string[];
  /** All object ids, same order. */
  readonly objectIds: string[];
  private readonly objSet: Set<string>;
  private memo = new Map<string, unknown>();

  private constructor(private readonly hass: HomeAssistant) {
    this.entityIds = Object.keys(hass.states);
    this.objectIds = this.entityIds.map(objectId);
    this.objSet = new Set(this.objectIds);
  }

  /** The shared index for this hass (rebuilt when states/entities/devices change). */
  static for(hass: HomeAssistant): EntityIndex {
    const hit = cache.get(hass.states);
    if (hit && hit.hass.entities === hass.entities && hit.hass.devices === hass.devices) return hit;
    const idx = new EntityIndex(hass);
    cache.set(hass.states, idx);
    return idx;
  }

  private once<T>(key: string, f: () => T): T {
    if (this.memo.has(key)) return this.memo.get(key) as T;
    const v = f();
    this.memo.set(key, v);
    return v;
  }

  has(entityId: string): boolean {
    return entityId in this.hass.states;
  }
  hasObject(objId: string): boolean {
    return this.objSet.has(objId);
  }

  /** Entity ids whose OBJECT id matches `re`, with the match. */
  matchObjects(re: RegExp): { eid: string; m: RegExpMatchArray }[] {
    const out: { eid: string; m: RegExpMatchArray }[] = [];
    this.objectIds.forEach((o, i) => {
      const m = o.match(re);
      if (m) out.push({ eid: this.entityIds[i], m });
    });
    return out;
  }
  /** Entity ids (full id) matching `re`. */
  matchIds(re: RegExp): { eid: string; m: RegExpMatchArray }[] {
    const out: { eid: string; m: RegExpMatchArray }[] = [];
    for (const eid of this.entityIds) {
      const m = eid.match(re);
      if (m) out.push({ eid, m });
    }
    return out;
  }

  /** Every device slot with at least one entity (dp1, ac5, st1 …), sorted. */
  slots(): string[] {
    return this.once("slots", () => {
      const s = new Set<string>();
      for (const o of this.objectIds) {
        const m = o.match(SLOT_RE);
        if (m) s.add(m[1]);
      }
      return [...s].sort();
    });
  }

 /** Slots that can back a tent card. */
  panelSlots(): string[] {
    return this.once("panelSlots", () =>
      this.slots().filter((s) =>
        (/^(ac|st)\d/.test(s) && this.has(ids.outletSwitch(s, 1)))
        || ["temperature", "soil_avg_temperature", "light_1", "fan", "blower"]
          .some((suf) => this.objSet.has(`${slotPrefix(s)}${suf}`))));
  }

 /** Slots with outlet 1. */
  outletSlots(): string[] {
    return this.once("outletSlots", () => this.slots().filter((s) => this.has(ids.outletSwitch(s, 1))));
  }

  /** An entity on the slot's MAIN device (not the Environment sub-device). */
  coreEntityForSlot(slot: string): string | undefined {
    return this.once(`core:${slot}`, () => {
      const pre = slotPrefix(slot);
      const t = this.entityIds.findIndex((_, i) => this.objectIds[i] === `${pre}temperature`);
      if (t >= 0) return this.entityIds[t];
      const i = this.objectIds.findIndex((o) => o.startsWith(pre) && !o.startsWith(`${pre}env_`));
      return i >= 0 ? this.entityIds[i] : undefined;
    });
  }

  deviceIdForSlot(slot: string): string | undefined {
    const eid = this.coreEntityForSlot(slot);
    return eid ? this.hass.entities?.[eid]?.device_id ?? undefined : undefined;
  }

 /** Outlet strips nested under a panel via the device registry. */
  nestedOutletSlots(panel?: string): string[] {
    if (!panel) return [];
    return this.once(`nested:${panel}`, () => {
      const panelDev = this.deviceIdForSlot(panel);
      if (!panelDev) return [];
      return this.outletSlots().filter((s) => {
        if (s === panel) return false;
        const devId = this.deviceIdForSlot(s);
        const dev = devId ? this.hass.devices?.[devId] : undefined;
        return dev?.via_device_id === panelDev;
      });
    });
  }

 /** "SF Display Panel 4E01" — the device name behind a slot. */
  slotDeviceName(slot?: string): string {
    if (!slot) return "";
    const eid = this.coreEntityForSlot(slot);
    if (!eid) return "";
    const devId = this.hass.entities?.[eid]?.device_id;
    const dev = devId ? this.hass.devices?.[devId] : undefined;
    if (dev) return dev.name_by_user || dev.name || "";
    const fn = String(this.hass.states[eid]?.attributes.friendly_name || "");
    const m = fn.match(/^(SF .+? [0-9A-Fa-f]{4})\b/);
    return m ? m[1] : "";
  }

  /** Outlet numbers 1…10 present on a strip slot (by their mode select). */
  outletNums(slot: string, max = 10): number[] {
    return this.once(`onums:${slot}`, () => {
      const out: number[] = [];
      for (let n = 1; n <= max; n++) if (this.has(ids.outletMode(slot, n))) out.push(n);
      return out;
    });
  }

  /** Soil probe slots ("soil1" …) of a panel, union over temperature/moisture/ec, sorted. */
  soilProbeSlots(panel: string): string[] {
    return this.once(`soil:${panel}`, () => {
      const re = new RegExp(`^${P}${panel}_(soil\\d+)_(temperature|moisture|ec)$`);
      const s = new Set<string>();
      for (const o of this.objectIds) {
        const m = o.match(re);
        if (m) s.add(m[1]);
      }
      return [...s].sort(byNumber);
    });
  }

 /** Soil probes with a calibration number. */
  caliSoilSlots(panel: string): string[] {
    return this.once(`calsoil:${panel}`, () => {
      const re = new RegExp(`^${P}${panel}_(soil\\d+)_cal_temp$`);
      const s = new Set<string>();
      for (const o of this.objectIds) {
        const m = o.match(re);
        if (m) s.add(m[1]);
      }
      return [...s].sort(byNumber);
    });
  }

  /** Soil sensors of one metric, sorted by probe number: {slot, eid}. */
  soilProbeRows(panel: string, metric: string): { slot: string; eid: string }[] {
    return this.once(`soilrows:${panel}:${metric}`, () => {
      const re = new RegExp(`^${P}${panel}_(soil\\d+)_${metric}$`);
      const rows: { slot: string; eid: string }[] = [];
      this.objectIds.forEach((o, i) => {
        const m = o.match(re);
        if (m) rows.push({ slot: m[1], eid: this.entityIds[i] });
      });
      return rows.sort((a, b) => byNumber(a.slot, b.slot));
    });
  }

  /** True when a panel has any soil calibration number (Calibration tab gate). */
  hasSoilCalibration(panel: string): boolean {
    return this.once(`hascal:${panel}`, () => {
      const pref = slotPrefix(panel);
      return this.entityIds.some((k) => k.includes(pref) && /_cal_(temp|moisture|ec)$/.test(k));
    });
  }

 /** SE light slots (se1, se2 …), sorted by number. */
  seLightSlots(): string[] {
    return this.once("se", () => {
      const s = new Set<string>();
      this.entityIds.forEach((eid, i) => {
        if (!eid.startsWith("light.")) return;
        const m = this.objectIds[i].match(SE_LIGHT_RE);
        if (m) s.add(m[1]);
      });
      return [...s].sort(byNumber);
    });
  }

  /** Panels with an alarm_settings sensor, sorted (PPFD card's storage panel). */
  alarmPanels(): string[] {
    return this.once("alarmPanels", () =>
      this.entityIds.filter((x) => ALARM_SETTINGS_RE.test(x)).sort()
        .map((x) => x.slice(`sensor.${P}`.length).replace(/_alarm_settings$/, "")));
  }

  /** Panels with an air temperature sensor, sorted (time-lapse overlay panel list). */
  temperaturePanels(): string[] {
    return this.once("tempPanels", () => {
      const out = new Set<string>();
      for (const k of this.entityIds) {
        const m = TEMPERATURE_RE.exec(k);
        if (m) out.add(m[1]);
      }
      return [...out].sort();
    });
  }

  /** AI confidence sensors {panel, eid}, in states order (AI card). */
  aiSensors(): { panel: string; eid: string }[] {
    return this.once("ai", () => {
      const out: { panel: string; eid: string }[] = [];
      for (const eid of this.entityIds) {
        const m = eid.match(AI_CONFIDENCE_RE);
        if (m) out.push({ panel: m[1], eid });
      }
      return out;
    });
  }

  /** Entity ids of a domain ("camera.") sorted. */
  domainIds(domain: string): string[] {
    return this.once(`dom:${domain}`, () => this.entityIds.filter((id) => id.startsWith(`${domain}.`)).sort());
  }

  /** Sensors with a given device_class, excluding the integration's own (picker lists). */
  sensorsOfClass(deviceClass: string, excludeSf = true): { id: string; name: string }[] {
    return this.once(`dc:${deviceClass}:${excludeSf}`, () =>
      this.entityIds
        .filter((id) => id.startsWith("sensor.") && (!excludeSf || !id.includes(P))
          && this.hass.states[id].attributes.device_class === deviceClass)
        .map((id) => ({ id, name: String(this.hass.states[id].attributes.friendly_name || id) })));
  }
}

// What a tent card's panel has: outlets, devices, environment, plan, soil probes …
// (
// 7777-7803). Pure reads through the context's HassReader, so the render's
// dependency tracking sees them.

import { CLIMATE, FANS, LIGHTS, MAX_OUTLETS } from "../../core/constants";
import type { HassEntity } from "../../core/hass";
import { attrArr, isUnavailable } from "../../core/hass";
import { ids, objectId, sfId, type Domain } from "../../core/ids";
import type { TentContext } from "./context";

export interface Device {
  domain: string;
  suffix: string;
  id: string;
  label: string;
  icon: string;
}

export type SoilMetric = "temperature" | "moisture" | "ec";

/** Trailing metric words of soil sensor names, English and German (de.json). */
const SOIL_NAME_WORDS: Record<SoilMetric, string> = {
  temperature: "Temperature|Temperatur",
  moisture: "Moisture|Feuchte",
  ec: "EC",
};

export class PanelModel {
  constructor(private readonly ctx: TentContext) {}

  private get p(): string {
    return this.ctx.panel;
  }
 /** `<domain>.sf_<panel>_<suffix>`. */
  eid(domain: Domain, suffix: string): string {
    return sfId(domain, this.p, suffix);
  }
  get(id: string): HassEntity | undefined {
    return this.ctx.r.get(id);
  }

  /** AC/S-Station strip panel. */
  isStrip(): boolean {
    return /^(ac|st)\d/.test(this.p || "");
  }

  /** The panel's own outlets (strip) plus configured strips nested under it. */
  outletSlots(): string[] {
    const panel = this.p ?? "";
    const configured = this.ctx.config.outlets ?? [];
    const hass = this.ctx.hass;
    if (!hass) return configured;
    const out: string[] = [];
    if (panel && this.get(ids.outletSwitch(panel, 1))) out.push(panel);
    const nested = new Set(this.ctx.index.nestedOutletSlots(panel));
    for (const s of configured) if (s !== panel && nested.has(s)) out.push(s);
    return out;
  }

  outletNums(slot: string): number[] {
    const nums: number[] = [];
    for (let n = 1; n <= MAX_OUTLETS; n++) if (this.get(ids.outletMode(slot, n))) nums.push(n);
    return nums;
  }

  hasOutlets(): boolean {
    return this.outletSlots().some((slot) => {
      for (let n = 1; n <= MAX_OUTLETS; n++) if (this.get(ids.outletMode(slot, n))) return true;
      return false;
    });
  }

  /** Overview devices (lights, fan/blower, climate), minus a hidden Light 2. */
  overviewDevices(): Device[] {
    const out: Device[] = [];
    const add = (domain: Domain, list: [string, string, string][]) => {
      for (const [suffix, label, icon] of list) {
        const id = this.eid(domain, suffix);
        if (this.get(id)) out.push({ domain, suffix, id, label, icon });
      }
    };
    add("light", LIGHTS);
    add("fan", FANS);
    add("switch", CLIMATE);
    return this.ctx.options.get("hideLight2") ? out.filter((d) => d.suffix !== "light_2") : out;
  }

  /** A strip with outlets but no air/soil sensor, devices or environment targets. */
  outletOnly(): boolean {
    if (!this.hasOutlets()) return false;
    const hasAir = !!(this.get(this.eid("sensor", "temperature")) || this.get(this.eid("sensor", "humidity")));
    const hasSoil = !!this.get(this.eid("sensor", "soil_avg_temperature"));
    const hasDevices = this.overviewDevices().length > 0;
    const hasEnv = !!this.get(this.eid("number", "env_temp_day"));
    return !hasAir && !hasSoil && !hasDevices && !hasEnv;
  }

  hasEnv(): boolean {
    return !!this.get(ids.envTempDay(this.p));
  }
  /** Calibration tab gate: air calibration or any soil calibration number. */
  hasCalibration(): boolean {
    return !!this.get(ids.calAirTemp(this.p)) || this.ctx.index.hasSoilCalibration(this.p);
  }

  planEntity(): HassEntity | undefined {
    return this.get(ids.plan(this.p));
  }
  hasPlan(): boolean {
    return !!this.planEntity();
  }
  planInfo(): { active: boolean; stages: Record<string, unknown>[]; progress: Record<string, unknown> } {
    const a = this.planEntity()?.attributes ?? {};
    return {
      active: !!a.active,
      stages: Array.isArray(a.stages) ? (a.stages as Record<string, unknown>[]) : [],
      progress: a.progress && typeof a.progress === "object" ? (a.progress as Record<string, unknown>) : {},
    };
  }

  /** A dehumidifier on the panel, or an outlet in Humidity/Dehumidifying mode. */
  hasDehumidifier(): boolean {
    if (this.get(ids.dehumidifier(this.p))) return true;
    for (const sl of this.outletSlots()) {
      if (this.get(ids.dehumidifier(sl))) return true;
      for (const n of this.outletNums(sl)) {
        const mode = this.get(ids.outletMode(sl, n))?.state;
        const dir = this.get(ids.outletField("select", sl, n, "humidity_device"))?.state
          || this.ctx.pend.dir.get(`${sl}_${n}`);
        if (mode === "Humidity" && dir === "Dehumidifying") return true;
      }
    }
    return false;
  }

  /** Mode select of a device: light -> _mode, others -> _mode_set. */
  deviceModeSelectId(d: { domain: string; suffix: string }): string {
    return d.domain === "light" ? this.eid("select", `${d.suffix}_mode`) : this.eid("select", `${d.suffix}_mode_set`);
  }

  /** Live on/off of a device suffix (switch, light or fan entity), null when absent. */
  deviceLiveOn(suffix: string): boolean | null {
    for (const dom of ["switch", "light", "fan"] as const) {
      const e = this.get(this.eid(dom, suffix));
      if (e) return e.state === "on";
    }
    return null;
  }

  /** Live level in % (fan percentage / light brightness), -1 when unknown. */
  liveLevelPct(id: string): number {
    const st = this.ctx.hass?.states[id];
    if (!st) return -1;
    if (id.startsWith("fan.")) return Math.round(Number(st.attributes.percentage ?? 0));
    if (id.startsWith("light.")) {
      const b = st.attributes.brightness;
      return b != null ? Math.round((Number(b) / 255) * 100) : st.state === "on" ? 100 : 0;
    }
    return -1;
  }

 // ── soil ──
  soilProbeSlots(): string[] {
    return this.ctx.index.soilProbeSlots(this.p);
  }
  caliSoilSlots(): string[] {
    return this.ctx.index.caliSoilSlots(this.p);
  }
  /** Soil sensors of one metric, sorted by probe number. */
  soilProbeRows(metric: SoilMetric): { slot: string; name: string; eid: string; e: HassEntity }[] {
    const states = this.ctx.hass?.states ?? {};
    return this.ctx.index.soilProbeRows(this.p, metric)
      .filter(({ eid }) => states[eid])
      .map(({ slot, eid }) => ({ slot, eid, name: this.soilSensorName(eid, metric), e: states[eid] }));
  }

  /**
 * Probe display name from a soil sensor: strip the device-name prefix and the
 * trailing metric word -> "Front Left" / "Soil 1". German names ("Boden 1
 * Feuchte") are handled too.
 */
  soilSensorName(eid: string, metric: string): string {
    let fn = String(this.ctx.hass?.states[eid]?.attributes.friendly_name ?? "");
    const dev = this.ctx.index.slotDeviceName(this.p);
    if (dev && fn.startsWith(dev)) fn = fn.slice(dev.length).trim();
    const words = SOIL_NAME_WORDS[metric as SoilMetric] ?? metric;
    fn = fn.replace(new RegExp(`\\s*(?:${words})\\s*$`, "i"), "").trim();
    return fn || objectId(eid);
  }

  probeNameForSlot(slot: string): string {
    for (const metric of ["temperature", "moisture", "ec"]) {
      const eid = ids.soil(this.p, slot, metric);
      if (this.ctx.hass?.states[eid]) return this.soilSensorName(eid, metric);
    }
    return slot.replace(/^soil(\d+)$/, "Soil $1");
  }

  /** Probe name from its calibration number (English "… Temp Calibration", German "… Kalibrierung Temperatur"). */
  probeName(slot: string): string {
    const e = this.get(ids.soilCal(this.p, slot, "cal_temp"));
    let fn = String(e?.attributes.friendly_name ?? "");
    const dev = this.ctx.index.slotDeviceName(this.p);
    if (dev && fn.startsWith(dev)) fn = fn.slice(dev.length).trim();
    fn = fn.replace(/\s*(?:Temp Calibration|Kalibrierung Temperatur)\s*$/i, "").trim();
    return fn || slot.replace(/^soil(\d+)$/, "Soil $1");
  }

  probeOffline(slot: string): boolean {
    const e = this.get(ids.soil(this.p, slot, "temperature"))
      ?? this.get(ids.soil(this.p, slot, "moisture"))
      ?? this.get(ids.soil(this.p, slot, "ec"));
    return isUnavailable(e);
  }

  /** Signal-strength sensors for the header's custom signal source. */
  signalEntityOptions(): { id: string; name: string }[] {
    const h = this.ctx.hass;
    if (!h) return [];
    return this.ctx.index.entityIds
      .filter((id) => id.startsWith("sensor.") && h.states[id].attributes.device_class === "signal_strength")
      .sort()
      .map((id) => ({ id, name: String(h.states[id].attributes.friendly_name || id) }));
  }

  /** Non-SF sensors of a device class for the external pickers, sorted by name. */
  sensorOptions(deviceClass: string): { id: string; name: string }[] {
    return [...this.ctx.index.sensorsOfClass(deviceClass)].sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Time-slot periods attribute of an outlet's schedule sensor. */
  outletPeriodsLive<T>(slot: string, n: number): T[] {
    return attrArr<T>(this.get(ids.outletField("sensor", slot, n, "ts_schedule")), "periods");
  }
}

// S-Station single socket: the app's two-level "Device Type" picker instead of
// the raw mode select. The labels of ST_DEVICE_TYPES are
// data (option values, compared on Apply); only their display goes through loc.

import { html, nothing } from "lit";
import { live } from "lit/directives/live.js";
import {
  ST_APP_TYPES, ST_APPLIANCE_NOTE, ST_BLOWER_MODE, ST_DEVICE_TYPES, ST_FAN_MODE, ST_NEW_TYPES,
} from "../../../../core/constants";
import { ids } from "../../../../core/ids";
import { loc } from "../../../../core/i18n";
import type { TentContext } from "../../context";
import { saveBar, stagedCtl } from "../../controls";
import { heatingValues, renderModeConfig, renderSchedule } from "./config";
import { outletKey, stationBlowerMode, stationDeviceType, stationFanMode } from "./detail";
import type { OutletState, StationDraft } from "./state";

/** Current device type from the outlet's mode + direction selects. */
function currentType(ctx: TentContext, slot: string, n: number): string {
  const mode = ctx.r.get(ids.outletMode(slot, n))?.state || "";
  return stationDeviceType(mode, (f) => ctx.r.get(ids.outletField("select", slot, n, f))?.state || "");
}

export function renderStationDeviceType(st: OutletState, slot: string, n: number): unknown {
  const ctx = st.ctx;
  const staging = ctx.staging;
  const key = outletKey(slot, n);
  const draft = st.station[key] ?? {};
  const curType = currentType(ctx, slot, n);
  const type = draft.type ?? curType;
  const curBlower = stationBlowerMode(ctx.r.get(ids.outletMode(slot, n))?.state || "");
  const blower = draft.blower ?? curBlower;
  const curFan = stationFanMode(ctx.r.get(ids.outletMode(slot, n))?.state || "");
  const fan = draft.fan ?? curFan;
  const curLight = st.lightDir(key) ?? "Day";
  const light = draft.light ?? curLight;
  const modeId = ids.outletMode(slot, n);
 // The mode select lists only what this firmware has.
  const offered = (ctx.r.get(modeId)?.attributes.options as string[] | undefined) ?? [];
  const types = [
    ...ST_DEVICE_TYPES.filter((t) => t.label === curType || !ST_NEW_TYPES.has(t.label) || offered.includes(t.mode)).map((t) => t.label),
    ...(curType in ST_APP_TYPES ? [curType] : []),
  ];
  const refillId = ids.outletField("number", slot, n, "refill_max");
  const heatOk = type !== "Heating Pad" || heatingValues(st, slot, n).ok;
  const base = ids.outletSwitch(slot, n);
  const set = (patch: StationDraft) => {
    st.station = { ...st.station, [key]: { ...draft, ...patch } };
    ctx.requestUpdate();
  };
 // General device = Manual: a staged Power toggle that differs from the switch arms Apply.
  const powerDirty = type === "General device" && staging.has(base) && staging.draft[base] !== ctx.r.get(base)?.state;
  const dirty = (draft.type !== undefined && draft.type !== curType)
    || (type === "Blower" && draft.blower !== undefined && draft.blower !== curBlower)
    || (type === "Fan" && draft.fan !== undefined && draft.fan !== curFan)
    || (type === "Heating Pad" && key in st.cfg)
    || (type === "Auto Refill" && staging.has(refillId))
    || (type === "Light Env" && draft.light !== undefined && draft.light !== curLight)
    || (type === "Timer loop" && key in st.cfg)
    || (type === "Timer period" && key in st.sched)
    || powerDirty
    || st.nameDirty(slot, n);

  const apply = () => {
 // Resolve the type first: an unknown type must not leave the socket half-changed.
    if (type in ST_APP_TYPES) {
 // Set up in the app: only its name and time limit change here.
      st.commitName(slot, n);
      if (type === "Auto Refill") void staging.applyIds([refillId]);
      st.clearStation(key);
      return;
    }
    const spec = ST_DEVICE_TYPES.find((t) => t.label === type);
    if (!spec) return;
    st.commitName(slot, n);
    if (curType === "Light Env" && type !== "Light Env") {
 // Leaving Light Env: hand the socket back to the device.
      void ctx.services.call("sf", "set_outlet_env", { entity_id: modeId, enabled: false });
      st.setLightDir(key, "");
    }
    if (type === "Light Env") {
 // Already Light Env and the direction neither chosen nor known (card settings not loaded yet):
 // do not re-send the "Day" fallback over the stored direction (same as the strip pop).
      if (curType === "Light Env" && draft.light === undefined && !st.lightDir(key) && !ctx.options.known()) {
        st.clearCfg(key);
        st.clearStation(key);
        return;
      }
 // Integration-driven: Manual on the device, the day/night driver on, the choice remembered.
      const rollback = () => { ctx.pend.dir.delete(key); ctx.staging.modePick.delete(modeId); };
      void ctx.services.call("sf", "set_outlet_config", { entity_id: modeId, mode: "Manual", config: {} }, { rollback });
      st.applyEnv(slot, n, "Light Env", light, rollback);
      ctx.pend.dir.set(key, light);
      st.setLightDir(key, light);
      st.clearCfg(key);
      st.clearStation(key);
      ctx.staging.modePick.set(modeId, "Light Env");
      return;
    }
 // Re-send the type only when it (or its config) changed; a power-only toggle
 // on an unchanged General device must not write Manual again.
    const typeChanged = draft.type !== undefined && draft.type !== curType;
    const cfgChanged = key in st.cfg || key in st.sched;
    if (typeChanged || cfgChanged || type !== "General device") {
      let mode = spec.mode;
      let cfg: Record<string, string> = { ...spec.cfg };
      if (type === "Blower") mode = ST_BLOWER_MODE[blower] || spec.mode;
      if (type === "Fan") mode = ST_FAN_MODE[fan] || spec.mode;
      if (type === "Heating Pad") {
        const v = heatingValues(st, slot, n);
        cfg = { ...cfg, heat_target: v.target, heat_trigger: v.trigger };
      }
      if (type === "Timer loop") cfg = { ...cfg, ...(st.cfg[key] ?? {}) };
      void ctx.services.call("sf", "set_outlet_config", { entity_id: modeId, mode, config: cfg }, {
        rollback: () => ctx.staging.modePick.delete(modeId),
      });
      if (type === "Timer period") st.savePeriods(slot, n);
      ctx.staging.modePick.set(modeId, mode);
    }
 // A staged Manual power toggle goes LAST, so it wins over any mode write.
    if (type === "General device" && staging.has(base)) void staging.applyIds([base]);
    st.clearCfg(key);
    st.clearStation(key);
  };
  const discard = () => {
    st.clearStation(key);
    st.clearCfg(key);
    st.clearPeriods(slot, n);
    st.clearName(slot, n);
    staging.discardIds([base, refillId]);
  };
  return html`
      <div class="toggle-row" style="margin-top:4px">
        <span id="sf-st-type-${key}">${loc("Device Type")}</span>
        <select style="max-width:60%" aria-labelledby="sf-st-type-${key}" .value=${live(type)}
          @change=${(e: Event) => set({ type: (e.target as HTMLSelectElement).value })}>
          ${types.map((t) => html`
            <option value=${t} ?selected=${t === type}>${loc(t)}</option>`)}
        </select>
      </div>
      ${type === "Blower" ? html`
        <div class="toggle-row" style="margin-top:8px">
          <span id="sf-st-blower-${key}">${loc("Mode")}</span>
          <select style="max-width:60%" aria-labelledby="sf-st-blower-${key}" .value=${live(blower)}
            @change=${(e: Event) => set({ blower: (e.target as HTMLSelectElement).value })}>
            ${Object.keys(ST_BLOWER_MODE).map((m) => html`
              <option value=${m} ?selected=${m === blower}>${loc(m)}</option>`)}
          </select>
        </div>` : nothing}
      ${type === "Fan" ? html`
        <div class="toggle-row" style="margin-top:8px">
          <span id="sf-st-fan-${key}">${loc("Mode")}</span>
          <select style="max-width:60%" aria-labelledby="sf-st-fan-${key}" .value=${live(fan)}
            @change=${(e: Event) => set({ fan: (e.target as HTMLSelectElement).value })}>
            ${Object.keys(ST_FAN_MODE).map((m) => html`
              <option value=${m} ?selected=${m === fan}>${loc(m)}</option>`)}
          </select>
        </div>` : nothing}
      ${type === "Heating Pad" ? renderModeConfig(st, slot, n, "Substrate Heating") : nothing}
      ${type === "Auto Refill" ? stagedCtl(ctx, refillId, "Longest refill") : nothing}
      ${type in ST_APP_TYPES ? html`
        <div class="set-note" style="margin-top:8px">
          ${loc("Set up in the Spider Farmer app, where its sensor is chosen.")}
        </div>` : nothing}
      ${type === "Light Env" ? html`
        <div class="toggle-row" style="margin-top:8px">
          <span id="sf-st-light-${key}">${loc("Follows")}</span>
          <select style="max-width:60%" aria-labelledby="sf-st-light-${key}" .value=${live(light)}
            @change=${(e: Event) => set({ light: (e.target as HTMLSelectElement).value })}>
            ${["Day", "Night"].map((m) => html`
              <option value=${m} ?selected=${m === light}>${loc(m)}</option>`)}
          </select>
        </div>
        <div class="set-note" style="margin-top:8px">
          ${loc("Follows the environment day/night cycle (from Environment/Planting Plan): on during the selected phase, off in the other. The integration drives it.")}
        </div>` : nothing}
      ${type === "General device" ? stagedCtl(ctx, base, "Power") : nothing}
      ${type === "Timer period" ? renderSchedule(st, slot, n) : nothing}
      ${type === "Timer loop" ? renderModeConfig(st, slot, n, "Cycle") : nothing}
      ${ST_APPLIANCE_NOTE.has(type) ? html`
        <div class="set-note" style="margin-top:8px">
          ${loc("Runs from your Environment day/night targets (set on the Environment tab). There are no separate on/off thresholds here.")}
        </div>` : nothing}
      ${saveBar(ctx, dirty && heatOk, apply, discard, "apply-bar")}`;
}

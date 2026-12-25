// The open outlet's controls: header with Copy to… /
// Copy from… / close, the custom-name row, then either the S-Station device-type
// picker or the AC-strip editor. Everything is staged: a mode change drives the
// pop without writing to the device; Apply commits mode, power, mode config,
// schedule, name and Light Env / env routing in a fixed order.

import { html, nothing } from "lit";
import { OUTLET_MODE_FIELDS } from "../../../../core/constants";
import { ids } from "../../../../core/ids";
import { loc } from "../../../../core/i18n";
import { onKeyActivate } from "../../../../ui/a11y";
import { saveBar, stagedCtl } from "../../controls";
import { heatingValues, renderLightEnvConfig, renderModeConfig, renderSchedule } from "./config";
import { renderCopyFromPanel, renderCopyToPanel } from "./copy";
import { isEnvOutletMode, outletKey, splitOutletKey } from "./detail";
import type { OutletState } from "./state";
import { renderStationDeviceType } from "./station";

const TS_SINGLE = new Set(["ts_type", "ts_start", "ts_stop"]);

export function renderOutletPop(st: OutletState): unknown {
  const key = st.open;
  const sk = key ? splitOutletKey(key) : null;
  if (!sk) return nothing;
  const { slot, n } = sk;
  const ctx = st.ctx;
  if (!ctx.r.get(ids.outletMode(slot, n))) return nothing;
  const toggleCopy = () => {
    st.copyOpen = !st.copyOpen;
    st.copyFromOpen = false;
    st.copySel = {};
    ctx.requestUpdate();
  };
  const toggleCopyFrom = () => {
    st.copyFromOpen = !st.copyFromOpen;
    st.copyOpen = false;
    ctx.requestUpdate();
  };
  const close = () => st.setOpen(null);
  return html`
      <div class="soil-pop" style="--sf-accent:${ctx.accent()}">
        <div class="soil-pop-head">
          <span>${st.name(slot, n)}</span>
          <span style="display:inline-flex;align-items:center;gap:8px">
            <button class="oc-copybtn" title=${loc("Copy this outlet's settings to others")}
              aria-expanded=${st.copyOpen ? "true" : "false"} @click=${toggleCopy}>
              <ha-icon icon="mdi:content-copy"></ha-icon>${loc("Copy to…")}
            </button>
            <button class="oc-copybtn" title=${loc("Copy another outlet's settings into this one")}
              aria-expanded=${st.copyFromOpen ? "true" : "false"} @click=${toggleCopyFrom}>
              <ha-icon icon="mdi:content-duplicate"></ha-icon>${loc("Copy from…")}
            </button>
            <ha-icon icon="mdi:close" role="button" tabindex="0" aria-label=${loc("Close")}
              @click=${close} @keydown=${onKeyActivate(close)}></ha-icon>
          </span>
        </div>
        ${st.copyOpen ? renderCopyToPanel(st, slot, n) : nothing}
        ${st.copyFromOpen ? renderCopyFromPanel(st, slot, n) : nothing}
        ${ctx.options.get("customOutletNames") ? nameRow(st, slot, n) : nothing}
        ${slot.startsWith("st") ? renderStationDeviceType(st, slot, n) : stripOutletEditor(st, slot, n)}
      </div>`;
}

function nameRow(st: OutletState, slot: string, n: number): unknown {
  const k = outletKey(slot, n);
  const value = k in st.nameDraft ? st.nameDraft[k] : (st.names()[k] ?? "");
  return html`
      <div class="toggle-row ${st.nameDirty(slot, n) ? "staged" : ""}">
        <span>${loc("Name")}</span>
        <span class="num-box">
          <input type="text" style="width:140px;text-align:left" aria-label=${loc("Name")}
            .value=${value} placeholder=${loc("Outlet {n}", { n })}
            @input=${(e: Event) => st.stageName(slot, n, (e.target as HTMLInputElement).value)} />
        </span>
      </div>`;
}

/** AC-strip outlet: Mode, Power, mode config / Light Env / schedule, Apply bar. */
function stripOutletEditor(st: OutletState, slot: string, n: number): unknown {
  const ctx = st.ctx;
  const staging = ctx.staging;
  const key = outletKey(slot, n);
  const modeId = ids.outletMode(slot, n);
  const base = ids.outletSwitch(slot, n);
  const baseE = ctx.r.get(base);
  const deviceMode = ctx.r.get(modeId)?.state || "";
  const mode = staging.val(modeId) || deviceMode;
  const useTs = mode === "Time Slot";
  const modeFields = OUTLET_MODE_FIELDS[mode] ?? [];
 // The staged mode's config entities that exist (only after the device is in
 // that mode); the multi-slot editor replaces the single-slot ts_* controls.
  const heating = mode === "Substrate Heating";
  const extras = st.fieldEntities(slot, n, heating ? [] : modeFields.filter((f) => !(useTs && TS_SINGLE.has(f))));
 // A mode picked but not on the device yet: local config rows, committed with
 // the mode by sf.set_outlet_config (so the mode never lands with defaults).
 // Heating always goes that way: both temperatures in one write, target above trigger.
  const stagedNewMode = heating ? mode !== deviceMode || key in st.cfg : mode !== deviceMode && mode !== "Manual" && !useTs
    && modeFields.length > 0 && extras.length === 0;
  const applyIds = [
    ...(stagedNewMode ? [] : [modeId]),
    ...(baseE ? [base] : []),
    ...extras.filter((eid) => /^(switch|number|select|text)\./.test(eid)),
  ];
  const savedLight = st.lightDir(key) ?? "Day";
  const cfg = st.cfg[key] ?? {};
  const lightDirty = mode === "Light Env" && "light_device" in cfg && cfg.light_device !== savedLight;
  const dirty = !!st.sched[key] || st.nameDirty(slot, n) || stagedNewMode || lightDirty
    || applyIds.some((id) => staging.has(id));

  const heatOk = !heating || heatingValues(st, slot, n).ok;
  const apply = () => {
 // The direction is read before the staged selects are committed (and cleared).
    const heat = heating ? heatingValues(st, slot, n) : null;
    const c = heat ? { heat_target: heat.target, heat_trigger: heat.trigger } as Record<string, string> : st.cfg[key] ?? {};
    const dir = mode === "Light Env" ? (c.light_device || st.lightDir(key) || "Day")
      : mode === "Humidity" ? (c.humidity_device || staging.val(ids.outletField("select", slot, n, "humidity_device")) || "Humidifying")
      : (c.temp_device || staging.val(ids.outletField("select", slot, n, "temp_device")) || "Cooling");
    void staging.applyIds(applyIds);
 // An outlet already in Light Env whose direction is neither staged nor known
 // (card settings not loaded yet, controller offline): do not re-send the
 // "Day" fallback over the stored direction.
    const dirUnknown = mode === "Light Env" && deviceMode === "Light Env" && !c.light_device
      && !st.lightDir(key) && !ctx.options.known();
    if (mode === "Light Env" && !dirUnknown) {
 // The Mode select writes Manual to the device (Light Env -> modeType 0);
 // the integration's day/night driver takes over.
      st.applyEnv(slot, n, "Light Env", dir, () => ctx.pend.dir.delete(key));
      ctx.pend.dir.set(key, dir);
      st.setLightDir(key, dir);
      st.clearCfg(key);
      staging.modePick.set(modeId, "Light Env");
    } else if (mode === "Light Env") {
      st.clearCfg(key);
    } else {
      if (deviceMode === "Light Env") {
 // Leaving Light Env: hand the socket back to the device.
        void ctx.services.call("sf", "set_outlet_env", { entity_id: modeId, enabled: false });
        st.setLightDir(key, "");
      } else if (st.isExternal(slot) && !isEnvOutletMode(mode)) {
 // Sensorless strip: release integration control for a non-env mode.
        st.applyEnv(slot, n, mode, dir);
      }
 // Show the chosen direction on the tile before the device echoes it.
      if (isEnvOutletMode(mode)) ctx.pend.dir.set(key, dir);
      if (stagedNewMode) {
        void ctx.services.call("sf", "set_outlet_config", { entity_id: modeId, mode, config: c }, {
          rollback: () => staging.modePick.delete(modeId),
        });
        st.clearCfg(key);
        staging.discardIds([modeId]);
        staging.modePick.set(modeId, mode);
      }
    }
    st.savePeriods(slot, n);
    st.commitName(slot, n);
 // A manual change supersedes a remembered quick-toggle profile.
    st.forgetQuick(slot, n);
  };
  const discard = () => {
    staging.discardIds([...applyIds, modeId]);
    st.clearPeriods(slot, n);
    st.clearName(slot, n);
    st.clearCfg(key);
  };
  return html`
      ${stagedCtl(ctx, modeId, "Mode")}
      ${baseE && !stagedNewMode && mode !== "Light Env" ? stagedCtl(ctx, base, "Power") : nothing}
      ${stagedNewMode || heating ? renderModeConfig(st, slot, n, mode) : nothing}
      ${mode === "Light Env" ? renderLightEnvConfig(st, slot, n) : nothing}
      ${mode === "Light Env" ? nothing : extras.map((eid) => stagedCtl(ctx, eid))}
      ${mode === "Auto Refill" || mode === "Drip Irrigation" ? html`<div class="set-note" style="margin-top:8px">
          ${loc("Set up in the Spider Farmer app, where its sensor is chosen.")}</div>` : nothing}
      ${useTs ? renderSchedule(st, slot, n) : nothing}
      ${saveBar(ctx, dirty && heatOk, apply, discard, "apply-bar")}`;
}

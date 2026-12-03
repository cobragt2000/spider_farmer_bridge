// The Overview device tile: state, mode colour, fault /
// offline highlight, cooldown pill, PPFD/DLI and fan badges, quick-toggle marker.

import { html, nothing } from "lit";
import { ALARM_HI, ALARM_HI_BG, deviceModeGroup, tint } from "../../../core/constants";
import { isUnavailable } from "../../../core/hass";
import { loc } from "../../../core/i18n";
import { onKeyActivate } from "../../../ui/a11y";
import type { TentContext } from "../context";
import { deviceFault, deviceStateText, faultText } from "./format";
import { lightDli } from "./light-info";
import { type DevHost, type Dev, devKey, deviceLevelSensor, deviceMode } from "./shared";
import { deviceSummaryRow } from "./summary";

/** Colour of a device mode group (Settings → device colours). */
export function deviceColorFor(ctx: TentContext, mode: string): string {
  const o = ctx.options;
  switch (deviceModeGroup(mode)) {
    case "sched": return o.get("dcSched");
    case "auto": return o.get("dcAuto");
    default: return o.get("dcManual");
  }
}

function lightDliBadge(ctx: TentContext, d: Dev): unknown {
  const v = lightDli(ctx, d);
  if (!v) return nothing;
  return html`<div class="tile-dli">
      <div>${Math.round(v.ppfd)} µmol</div>
      <div class="tile-dli-v">DLI ${v.dli.toFixed(1)}</div>
    </div>`;
}

/** Fan badge lines: oscillation, natural wind (when on), standby speed in the auto modes. */
export function fanBadgeItems(ctx: TentContext, d: { suffix: string }): string[] {
  if (d.suffix !== "fan") return [];
  const s = d.suffix;
  const eid = ctx.model.eid.bind(ctx.model);
  const g = (id: string) => ctx.r.liveState(id);
  const items: string[] = [];
  const osc = g(eid("number", `${s}_oscillation`)) || g(eid("sensor", `${s}_oscillation`));
  if (osc && osc !== "0") items.push(loc("Osc {n}", { n: osc }));
  const nw = g(eid("switch", `${s}_natural_wind`)) || g(eid("binary_sensor", `${s}_natural_wind`));
  if (nw === "on") items.push(loc("Nat Wind"));
  if (ctx.staging.modeOf(eid("select", `${s}_mode_set`)) !== "Manual") {
    const sb = g(eid("number", `${s}_standby_speed`));
 // Standby is a gear (1-10), shown as a percentage like the main value (gear 4 -> 40%).
    if (sb) items.push(loc("Stby {speed}", { speed: sb === "0" ? loc("Off") : Number(sb) * 10 + "%" }));
  }
  return items;
}

function fanBadge(ctx: TentContext, d: Dev): unknown {
  const items = fanBadgeItems(ctx, d);
  if (!items.length) return nothing;
  return html`<div class="tile-dli">${items.map((t) => html`<div>${t}</div>`)}</div>`;
}

export function deviceTile(h: DevHost, d: Dev): unknown {
  const ctx = h.ctx;
  const e = ctx.r.get(d.id);
  if (!e) return nothing;
  const o = ctx.options;
 // Optimistic on/off while a toggle / Apply is in flight, so the tile never bounces.
  const pend = ctx.pend.dev.get(d.suffix);
 // During the compressor lockout the switch may already read "on": the unit is still off.
  const coolDown = h.cooldown.device(d.suffix);
  const on = (pend !== undefined ? pend : e.state === "on") && !coolDown;
  const optimisticOn = pend === true && e.state !== "on";
  const key = devKey(d);
  const open = h.openKey === key;
  const dgOpen = h.graphKey === key;
  const levelS = deviceLevelSensor(ctx, d.suffix);
  const accent = ctx.accent();
 // Offline: the controller dropped, or this accessory reported offline (guarded by the on-state).
  const offline = isUnavailable(e) || (e.attributes.offline === true && !on);
  const fault = offline ? null : deviceFault(ctx, d.suffix);
  const attn = offline || !!fault;
  const dmode = o.get("deviceColorMode");
  const mc = !attn && on && dmode !== "off" ? deviceColorFor(ctx, deviceMode(ctx, d)) : "";
  const fg = attn ? ALARM_HI : (mc || (on ? accent : "var(--secondary-text-color)"));
  let tileStyle = "";
  if (attn) tileStyle = `background:${ALARM_HI_BG};box-shadow:inset 0 0 0 1px ${ALARM_HI}`;
  else if (mc && dmode === "tile") tileStyle = `background:${tint(mc)};box-shadow:inset 0 0 0 1px ${mc}`;
  if ((open || dgOpen) && !attn) {
    tileStyle = `box-shadow:inset 0 0 0 1px ${accent}` + (mc && dmode === "tile" ? `;background:${tint(mc)}` : "");
  }
  const toggle = () => h.toggleDevice(open ? null : key);
  const graph = (ev: Event) => { ev.stopPropagation(); h.toggleGraph(key); };
  const value = offline ? loc("Offline")
    : fault ? faultText(fault)
    : on ? (optimisticOn ? loc("On") : deviceStateText(ctx, d, e))
    : loc("Off");
  return html`
      <div class="tile tile-device clickable ${open || dgOpen ? "active" : ""}"
        style=${tileStyle || nothing}
        role="button" tabindex="0" aria-expanded=${open ? "true" : "false"}
        @click=${toggle} @keydown=${onKeyActivate(toggle)}>
        <div class="tile-label"><span class="tl-name">${loc(d.label)}</span>
          <span class="tl-right">
            ${levelS ? html`<ha-icon class="tile-more device-graph-btn"
                icon="mdi:chart-line" title=${loc("Level history")}
                role="button" tabindex="0" aria-label=${loc("Level history")}
                aria-expanded=${dgOpen ? "true" : "false"}
                style=${dgOpen ? `color:${accent}` : nothing}
                @click=${graph} @keydown=${onKeyActivate(graph)}></ha-icon>` : nothing}
            <ha-icon class="tile-more"
              icon=${open ? "mdi:chevron-up" : "mdi:chevron-down"}></ha-icon>
          </span>
        </div>
        ${o.get("tileSummary") && !attn ? deviceSummaryRow(ctx, d) : nothing}
        <ha-icon icon=${d.icon} style="color:${on || attn ? fg : "var(--secondary-text-color)"}"></ha-icon>
        <div class="tile-val" style=${attn ? `color:${ALARM_HI}` : (on ? `color:${fg}` : "")}>
          ${value}
        </div>
        ${!on && !attn ? h.cooldown.pill(coolDown, "cd-device") : nothing}
        ${lightDliBadge(ctx, d)}
        ${fanBadge(ctx, d)}
        ${!on && !attn && h.quick.has(d.suffix) ? html`<div class="tile-qta" style="color:${accent}"
          title=${loc("Quick-toggle profile saved — quick-on restores this device's mode")}>
          <div class="l1">${loc("Quick Toggle")}</div><div class="l2">${loc("Active")}</div></div>` : nothing}
      </div>`;
}

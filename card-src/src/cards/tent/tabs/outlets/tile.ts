// Outlet tile and the strip heading's pills
//.

import { html, nothing } from "lit";
import { outletGroup, tint } from "../../../../core/constants";
import { sfId, ids } from "../../../../core/ids";
import { loc } from "../../../../core/i18n";
import { onKeyActivate } from "../../../../ui/a11y";
import type { TentContext } from "../../context";
import { outletKey } from "./detail";
import type { OutletState } from "./state";

/** Active colour of an outlet by its mode group (Settings → Outlet active color). */
export function outletColorFor(ctx: TentContext, mode: string): string {
  const o = ctx.options;
  switch (outletGroup(mode)) {
    case "sched": return o.get("ocSched");
    case "env": return o.get("ocEnv");
    case "drip": return o.get("ocDrip");
    default: return o.get("ocManual");
  }
}

/**
 * Compact tile: name, plug, On/Off, mode (+ detail line). On/Off follows the
 * device (or the post-Apply optimistic state), never a staged Power toggle; a
 * staged mode previews in the sub-label.
 */
export function renderTile(st: OutletState, slot: string, n: number): unknown {
  const ctx = st.ctx;
  const base = ids.outletSwitch(slot, n);
  const on = ctx.pend.out.get(base) ?? ctx.r.get(base)?.state === "on";
  const mode = ctx.staging.val(ids.outletMode(slot, n)) || "";
  const key = outletKey(slot, n);
  const open = st.open === key;
  const accent = ctx.accent();
  const colorMode = ctx.options.get("outletColorMode");
  const oc = on && colorMode !== "off" ? outletColorFor(ctx, mode) : "";
  const fg = oc || accent;
  let tileStyle = "";
  if (oc && colorMode === "tile") tileStyle = `background:${tint(oc)};box-shadow:inset 0 0 0 1px ${oc}`;
  if (open) tileStyle = `box-shadow:inset 0 0 0 1px ${accent}` + (oc && colorMode === "tile" ? `;background:${tint(oc)}` : "");
  const name = st.name(slot, n);
  const det = st.modeDetail(slot, n, mode);
  const click = () => st.setOpen(open ? null : key);
  return html`
      <div class="tile tile-outlet clickable ${open ? "active" : ""}"
        style=${tileStyle || nothing}
        role="button" tabindex="0" aria-expanded=${open ? "true" : "false"}
        @click=${click} @keydown=${onKeyActivate(click)}>
        <div class="tile-label" title=${name}>${name}
          <ha-icon class="tile-more"
            icon=${open ? "mdi:chevron-up" : "mdi:chevron-down"}></ha-icon>
        </div>
        <ha-icon icon="mdi:power-socket-us"
          style="color:${on ? fg : "var(--secondary-text-color)"}"></ha-icon>
        <div class="tile-val" style=${on ? `color:${fg}` : nothing}>${on ? loc("On") : loc("Off")}</div>
        ${!on ? ctx.devices.outletCooldownPill(slot, n) : nothing}
        <div class="tile-sub">${loc(mode)}</div>
        ${det ? html`<div class="tile-sub2 ${det.cls}">${det.text}</div>` : nothing}
        ${!on && st.quickActive(slot, n) ? html`<div class="tile-qta" style="color:${accent}"
          title=${loc("Quick-toggle profile saved — quick-on restores this outlet's mode")}>
          <div class="l1">${loc("Quick Toggle")}</div><div class="l2">${loc("Active")}</div></div>` : nothing}
      </div>`;
}

/** Operating Mode pill (Standalone/Smart, ps5/ps10 strips only) and Status LED pill. */
export function stripPills(ctx: TentContext, slot: string): unknown {
  const pills: unknown[] = [];
  const modeId = sfId("select", slot, "operating_mode");
  const modeE = ctx.r.get(modeId);
  if (modeE) {
    const mode = modeE.state;
    const smart = mode === "Smart";
    const other = smart ? "Standalone" : "Smart";
    pills.push(html`<button class="oq-btn ${smart ? "live" : ""}"
        title=${loc("Operating Mode — tap to switch to {mode}", { mode: loc(other) })}
        aria-label=${loc("Operating Mode: {mode}", { mode: loc(mode) })}
        @click=${() => void ctx.services.call("select", "select_option", { entity_id: modeId, option: other })}>
        <span class="oq-dot"></span>${loc(mode)}</button>`);
  }
  const ledId = ids.indicatorLight(slot);
  const ledE = ctx.r.get(ledId);
  if (ledE) {
    const on = ledE.state === "on";
    pills.push(html`<button class="oq-btn ${on ? "live" : ""}"
        title=${loc("Status LED (tap to toggle)")} aria-label=${loc("Status LED")}
        aria-pressed=${on ? "true" : "false"}
        @click=${() => void ctx.services.call("switch", "toggle", { entity_id: ledId })}>
        <span class="oq-dot"></span>${loc("Status LED")}</button>`);
  }
  return html`<span style="display:inline-flex;gap:6px">${pills}</span>`;
}

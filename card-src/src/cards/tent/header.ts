// Card header: title (tap = show/hide tabs), device name, connection info
//.

import { html, nothing, svg } from "lit";
import { ids } from "../../core/ids";
import { loc } from "../../core/i18n";
import { onKeyActivate } from "../../ui/a11y";
import type { TentContext } from "./context";

export interface ConnInfo { online: boolean; rssi: number | null; bars: number; color: string; wired: boolean }

/** Online + signal from the panel's alarm_settings attributes or a custom signal entity. */
export function connInfo(ctx: TentContext): ConnInfo {
  let rssi: number | null = null;
  let online = false;
  let wired = false;
  const o = ctx.options;
  const custom = o.get("connSignal");
  if (o.get("connCustom") && custom) {
    const e = ctx.r.get(custom);
    if (e) {
      const v = Number(e.state);
      if (Number.isFinite(v)) rssi = v;
      online = e.state !== "unavailable" && e.state !== "unknown" && e.state !== "off";
    }
  } else {
    const a = ctx.r.get(ids.alarmSettings(ctx.panel));
    if (a) {
      wired = a.attributes.eth_online === true;
      const r = a.attributes.wifi_rssi;
      if (typeof r === "number") rssi = r;
      const w = a.attributes.wifi_online;
      online = wired || (typeof w === "boolean" ? w : a.state !== "unavailable" && a.state !== "unknown");
    }
  }
  let bars = 0;
  let color = "var(--secondary-text-color)";
  if (rssi != null) {
    if (rssi >= -60) { bars = 4; color = "#54c06a"; }
    else if (rssi >= -67) { bars = 3; color = "#54c06a"; }
    else if (rssi >= -75) { bars = 2; color = "#e0b23a"; }
    else { bars = 1; color = "#e2544f"; }
  }
  return { online, rssi, bars, color, wired };
}

export function renderConn(ctx: TentContext): unknown {
  if (!ctx.options.get("showConn")) return nothing;
  const c = connInfo(ctx);
  const stColor = c.online ? "#54c06a" : "#e2544f";
  const st = html`<span class="conn-st" style="color:${stColor}">
        <span class="conn-dot" style="background:${stColor}"></span>${c.online ? loc("Online") : loc("Offline")}
      </span>`;
  if (c.wired) {
    return html`<span class="conn">${st}
        <ha-icon class="conn-eth" icon="mdi:ethernet"
          style="color:${stColor}" title=${loc("Wired (Ethernet)")}></ha-icon>
      </span>`;
  }
  const off = "var(--divider-color, #3a3e44)";
  const bars = [1, 2, 3, 4].map((i) => {
    const h = 3 + i * 2;
    return svg`<rect x=${(i - 1) * 4} y=${12 - h} width="3" height=${h} rx="1"
        fill=${i <= c.bars ? c.color : off}></rect>`;
  });
  return html`<span class="conn">${st}
      <svg width="15" height="12" viewBox="0 0 15 12" role="img" aria-label=${loc("signal")}>${bars}</svg>
    </span>`;
}

export function renderHeader(ctx: TentContext, hasTabs: boolean, onToggleTabs: () => void): unknown {
  const devName = ctx.index.slotDeviceName(ctx.panel);
  return html`
        <div class="header">
          <span class="title" style="cursor:pointer" role="button" tabindex="0"
            aria-expanded=${hasTabs ? "true" : "false"}
            title=${hasTabs ? loc("Hide the tabs") : loc("Show the tabs")}
            @click=${onToggleTabs} @keydown=${onKeyActivate(onToggleTabs)}>${ctx.config.title || loc("Spider Farmer")}</span>
          ${devName ? html`<span class="device">${devName}</span>` : nothing}
          ${renderConn(ctx)}
        </div>`;
}

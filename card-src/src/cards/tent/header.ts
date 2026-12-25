// Card header: title (tap = show/hide tabs), device name, connection info
//.

import { html, nothing, svg } from "lit";
import { ids } from "../../core/ids";
import { loc } from "../../core/i18n";
import { onKeyActivate } from "../../ui/a11y";
import { BLUETOOTH_BLUE, bluetoothMark, overBluetooth } from "../../ui/bluetooth";
import type { TentContext } from "./context";

export interface ConnInfo { online: boolean; rssi: number | null; bars: number; color: string; wired: boolean; bluetooth: boolean; btRssi: number | null }

/** Online + signal from the panel's alarm_settings attributes or a custom signal entity. */
export function connInfo(ctx: TentContext): ConnInfo {
  let rssi: number | null = null;
  let online = false;
  let wired = false;
  const link = ctx.r.get(ids.alarmSettings(ctx.panel));
  const bluetooth = overBluetooth(link);
  const heard = bluetooth ? link?.attributes.bluetooth_rssi : undefined;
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
  online ||= bluetooth;   // the device itself then reports its Wi-Fi as off
  let bars = 0;
  let color = "var(--secondary-text-color)";
  if (rssi != null) {
    if (rssi >= -60) { bars = 4; color = "#54c06a"; }
    else if (rssi >= -67) { bars = 3; color = "#54c06a"; }
    else if (rssi >= -75) { bars = 2; color = "#e0b23a"; }
    else { bars = 1; color = "#e2544f"; }
  }
  return { online, rssi, bars, color, wired, bluetooth, btRssi: typeof heard === "number" ? heard : null };
}

export function renderConn(ctx: TentContext): unknown {
  const link = ctx.r.get(ids.alarmSettings(ctx.panel)), mark = bluetoothMark(link);
  if (!ctx.options.get("showConn")) return mark === nothing ? nothing : html`<span class="conn">${mark}</span>`;
  const c = connInfo(ctx);
  const stColor = c.online ? "#54c06a" : "#e2544f";
  const st = html`<span class="conn-st" style="color:${stColor}">
        <span class="conn-dot" style="background:${stColor}"></span>${c.online ? loc("Online") : loc("Offline")}
      </span>`;
  if (c.bluetooth) return html`<span class="conn">${st}${
    c.btRssi == null ? mark : [bluetoothMark(link, 16), bluetoothBars(c.btRssi)]}</span>`;
  if (c.wired) {
    return html`<span class="conn">${st}
        <ha-icon class="conn-eth" icon="mdi:ethernet"
          style="color:${stColor}" title=${loc("Wired (Ethernet)")}></ha-icon>
      </span>`;
  }
  return html`<span class="conn">${st}
      <svg width="15" height="12" viewBox="0 0 15 12" role="img" aria-label=${loc("signal")}>${signalBars(c.bars, c.color)}</svg>
    </span>`;
}

const signalBars = (n: number, color: string) => [1, 2, 3, 4].map((i) => {
  const h = 3 + i * 2;
  return svg`<rect x=${(i - 1) * 4} y=${12 - h} width="3" height=${h} rx="1"
        fill=${i <= n ? color : "var(--divider-color, #3a3e44)"}></rect>`;
});

/** Blue bars: how well the device was heard when it connected, there is no live value. */
function bluetoothBars(rssi: number): unknown {
  const text = loc("Connected over Bluetooth, no Wi-Fi (signal when it connected: {rssi} dBm)", { rssi });
  return html`<svg class="bt-bars" width="15" height="12" viewBox="0 0 15 12" role="img" aria-label=${text}><title>${text}</title>${
    signalBars(rssi >= -65 ? 4 : rssi >= -75 ? 3 : rssi >= -82 ? 2 : 1, BLUETOOTH_BLUE)}</svg>`;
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

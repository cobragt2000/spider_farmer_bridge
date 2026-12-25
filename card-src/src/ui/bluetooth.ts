// Mark in a card's header while its device is connected over Bluetooth instead of Wi-Fi.
import { html, nothing } from "lit";
import type { HassEntity } from "../core/hass";
import { loc } from "../core/i18n";

export const BLUETOOTH_BLUE = "#4a9eff";

/** The integration's `bluetooth_online`; an unavailable entity has no attributes. */
export function overBluetooth(e: HassEntity | undefined): boolean {
  return e?.attributes.bluetooth_online === true;
}

export function bluetoothMark(e: HassEntity | undefined, size = 18): unknown {
  if (!overBluetooth(e)) return nothing;
  const text = loc("Connected over Bluetooth, no Wi-Fi");
  return html`<ha-icon class="bt-mark" icon="mdi:bluetooth" role="img" title=${text} aria-label=${text}
    style="--mdc-icon-size:${size}px;width:${size}px;height:${size}px;flex:none;color:${BLUETOOTH_BLUE}"></ha-icon>`;
}

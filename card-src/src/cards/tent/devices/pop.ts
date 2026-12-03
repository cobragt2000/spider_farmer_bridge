// The controls that drop down under a device tile: the
// pop frame with the body of the device's kind.

import { html, nothing } from "lit";
import { loc } from "../../../core/i18n";
import { onKeyActivate } from "../../../ui/a11y";
import { blowerBody, fanBody } from "./bodies-fan";
import { dehumidifierBody, heaterBody, humidifierBody } from "./bodies-climate";
import { lightBody } from "./bodies-light";
import type { DevHost, Dev } from "./shared";

export function renderDevicePop(h: DevHost, dev: Dev): unknown {
  const ctx = h.ctx;
  const e = ctx.r.get(dev.id);
  if (!e) return nothing;
  const body = dev.domain === "light" ? lightBody(h, dev, e)
    : dev.suffix === "fan" ? fanBody(h, dev, e)
    : dev.suffix === "blower" ? blowerBody(h, dev, e)
    : dev.suffix === "heater" ? heaterBody(h, dev, e)
    : dev.suffix === "dehumidifier" ? dehumidifierBody(h, dev, e)
    : dev.suffix === "humidifier" ? humidifierBody(h, dev, e)
    : nothing;
  const close = () => h.toggleDevice(null);
  return html`
      <div class="soil-pop" style="--sf-accent:${ctx.accent()}">
        <div class="soil-pop-head">
          <span>${loc(dev.label)}</span>
          <ha-icon icon="mdi:close" role="button" tabindex="0" aria-label=${loc("Close")}
            @click=${close} @keydown=${onKeyActivate(close)}></ha-icon>
        </div>
        ${body}
      </div>`;
}

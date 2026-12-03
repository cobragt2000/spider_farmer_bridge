// A minimal Overview for the device module: the real tent card shell (context,
// optimistic confirms, render skipping, module lifecycle) whose body is only the
// Devices section — quick row + device tiles with their pops — as the
// Overview renders it in sections mode.
// Used until the Overview module is integrated.
import { html, nothing } from "lit";
import type { OverviewApi } from "../../../src/cards/tent/api";
import { SpiderFarmerCard } from "../../../src/cards/tent/card";
import { setLanguage } from "../../../src/core/i18n";

export const HOST_TAG = "sf-devices-host";

/** renderSensorGraph calls seen by the host (eid + label), newest last. */
export const graphCalls: { eid: string; label: string }[] = [];

class DevicesHost extends SpiderFarmerCard {
  constructor() {
    super();
    const overview: OverviewApi = {
      reorderMode: false,
      enterReorder: () => {},
      renderEnergySection: () => nothing,
      renderSensorGraph: (src) => {
        graphCalls.push({ eid: src.eid, label: src.label });
        return html`<div class="test-graph" data-eid=${src.eid}>${src.label}
          <button class="test-graph-close" @click=${src.onClose}>x</button></div>`;
      },
    };
    this.ctx.overview = overview;
  }

  protected override render(): unknown {
    setLanguage(this.hass);
    if (!this.hass) return nothing;
    const ctx = this.ctx;
    ctx.r.begin();
    const items = ctx.devices.tileItems();
    return html`<ha-card>
      ${items.length ? html`<div class="section-label">Devices</div>${ctx.devices.renderQuickRow()}` : nothing}
      <div class="grid">${items.map((t) => html`
        ${t.tpl}
        ${t.pop ? html`<div class="rspan tile-exp">${t.pop}</div>` : nothing}`)}</div>
      ${ctx.confirm.render()}
    </ha-card>`;
  }
}

if (!customElements.get(HOST_TAG)) customElements.define(HOST_TAG, DevicesHost);

// Settings sections: cooldown, Overview, Tile extras, Header, VPD, Devices,
// Outlets, Layout, Soil.
import { html, nothing } from "lit";
import { live } from "lit/directives/live.js";
import { loc } from "../../../../core/i18n";
import { locHtml } from "../../../../ui/i18n-html";
import { sectionHeader } from "../../../../ui/section";
import { boolRow, note, seg, type SettingsView } from "./shared";

const M16 = "margin-top:16px";

export function cooldownSection(sv: SettingsView, open: boolean, onToggle: () => void): unknown {
  const { ctx, accent } = sv;
  if (!ctx.model.hasDehumidifier()) return nothing;
  const cdShow = sv.v("cooldownShow");
  const cdSecs = sv.v("cooldownSecs");
  return html`
      ${sectionHeader(open, "Dehumidifier cooldown timer", onToggle, M16)}
      ${open ? html`
      ${note("Many dehumidifiers enforce a compressor lockout after switching off — they can't restart until it elapses, even when SF or the integration calls for them. Show a live countdown so you always know when it can come back on.")}
      ${boolRow(sv, "Show cooldown timer", "cooldownShow", "")}
      ${cdShow ? html`
      ${boolRow(sv, "On device tile", "cooldownDevice")}
      ${boolRow(sv, "On outlet tiles", "cooldownOutlet")}
      <div class="set-note" style="margin-top:8px;display:flex;justify-content:space-between">
        <span id="sf-cd-l">${loc("Cooldown length")}</span>
        <span style="color:${accent};font-weight:500">${loc("{n} min", { n: (cdSecs / 60).toFixed(1).replace(/\.0$/, "") })}</span>
      </div>
      <input type="range" min="30" max="900" step="30" .value=${String(cdSecs)} style="width:100%"
        aria-labelledby="sf-cd-l"
        @input=${(e: Event) => sv.stage({ cooldownSecs: Number((e.target as HTMLInputElement).value) })} />
      ` : nothing}
      ` : nothing}`;
}

export function overviewSection(sv: SettingsView, open: boolean, onToggle: () => void): unknown {
  const { ctx } = sv;
  if (!ctx.model.hasOutlets()) return nothing;
  return html`
      ${sectionHeader(open, "Overview", onToggle, M16)}
      ${open ? html`
      ${note("Show everything in one view: append the outlet tiles to the Overview tab, at the bottom under Devices.")}
      ${boolRow(sv, "Show outlets on Overview", "outletsOnOverview", "")}
      ${boolRow(sv, "Show quick-toggle row on Overview", "outletQuickOverview")}
      ${ctx.r.get(ctx.model.eid("sensor", "power")) ? boolRow(sv, "Hide Energy Usage tile", "hideEnergyTile") : nothing}
      ` : nothing}`;
}

export function extrasSection(sv: SettingsView, open: boolean, onToggle: () => void): unknown {
  const outletOnly = sv.ctx.model.outletOnly();
  return html`
      ${sectionHeader(open, "Tile extras", onToggle, M16)}
      ${open ? html`
      ${note("Shown on every Overview tile, independent of the colour mode. Tap any tile to open its history graph (6h–7d, selectable).")}
      ${outletOnly ? nothing : html`
      ${boolRow(sv, "Target / range line", "showTargets", "")}
      ${boolRow(sv, "Trend arrows", "showTrend")}
      ${boolRow(sv, "Dead-zone band", "showBand")}
      ${boolRow(sv, "Device mode summary", "tileSummary")}
      ${note("On each device tile (Blower, Fan, Heater, Humidifier, Dehumidifier, Lights), show a small line with its mode and key settings — so you can read it without opening the tile.")}`}
      ${boolRow(sv, "12-hour time (AM/PM)", "hour12")}
      ${note("Show tile schedule times as 5:00am–11:00pm instead of 05:00–23:00.")}
      ${boolRow(sv, "Hide the tab bar", "hideTabs")}
      ${note("Collapse the row of tabs for a compact card. Tap the card title (its name in the header) to show or hide the tabs again at any time.")}
      ` : nothing}`;
}

export function headerSection(sv: SettingsView, open: boolean, onToggle: () => void): unknown {
  const showConn = sv.v("showConn");
  const connCustom = sv.v("connCustom");
  const connSignal = sv.v("connSignal");
  return html`
      ${sectionHeader(open, "Header connection info", onToggle, M16)}
      ${open ? html`
      ${note("Show the controller's online status + Wi-Fi signal bars in the top-right of the header. Signal comes from the controller's own Wi-Fi — no extra entities are created.")}
      ${boolRow(sv, "Show connection info", "showConn")}
      ${showConn ? html`
        ${boolRow(sv, "Use a custom signal source", "connCustom")}
        ${note("Point the signal bars at a different entity — e.g. the controller is on another AP or hard-wired, and its dBm is reported by your router/AP integration instead of the bundled Wi-Fi AP.")}
        ${connCustom ? html`
          <div class="toggle-row" style="margin-top:6px">
            <span id="sf-sig-l">${loc("Signal entity")}</span>
            <select style="max-width:60%" aria-labelledby="sf-sig-l" .value=${live(String(connSignal || ""))}
              @change=${(e: Event) => sv.stage({ connSignal: (e.target as HTMLSelectElement).value })}>
              <option value="" ?selected=${!connSignal}>${loc("— none —")}</option>
              ${sv.ctx.model.signalEntityOptions().map((o) => html`
                <option value=${o.id} ?selected=${connSignal === o.id}>${o.name}</option>`)}
            </select>
          </div>` : nothing}
      ` : nothing}` : nothing}`;
}

export function vpdSection(sv: SettingsView, open: boolean, onToggle: () => void): unknown {
  if (sv.ctx.model.outletOnly()) return nothing;
  const showVpd = sv.v("showVpd");
  return html`
      ${sectionHeader(open, "VPD graph", onToggle, M16)}
      ${open ? html`
      ${note("Adds a \"VPD\" tab with a vibrant temperature × humidity phase chart (grid or trend) plus growth-stage targets. Uses this panel's air temp + humidity — no extra entities.")}
      ${boolRow(sv, "Show Leaf VPD tile", "showLeafVpd")}
      ${note("Off hides the Leaf VPD tile and its target settings.")}
      ${boolRow(sv, "Enable VPD graph", "showVpd")}
      ${showVpd ? html`
        ${boolRow(sv, "Enable Leaf VPD", "vpdLeaf")}
        ${note("Also plots leaf VPD (from the leaf-VPD sensor) alongside air VPD on the tab.")}` : nothing}
      ` : nothing}`;
}

export function devicesSection(sv: SettingsView, open: boolean, onToggle: () => void): unknown {
  if (!sv.ctx.model.overviewDevices().length) return nothing;
  return html`
      ${sectionHeader(open, "Devices", onToggle, M16)}
      ${open ? html`
      ${boolRow(sv, "Show Device Log tab", "showDeviceLog")}
      ${note("Adds a \"Device Log\" tab with a 24h/7d on-off timeline per device (lights, fan, blower, heater, humidifier, dehumidifier) from Home Assistant's recorder history. Tap a row for its recent events.")}
      ${boolRow(sv, "Show Time-lapse tab", "showTimelapseTab")}
      ${note("Adds a \"Time-lapse\" tab to this panel's card for a grow time-lapse. Pick its camera in the tab; it reuses the Spider Time-lapse card (frames, scrub/play, MP4 export, env overlay).")}
      ${boolRow(sv, "Show PPFD tab", "showPpfdTab")}
      ${note("Adds a \"PPFD\" tab with the 3D PPFD visualizer, bound to this panel. Pick the light model and options in the tab.")}
      ${boolRow(sv, "Show 3D tab", "showTent3dTab")}
      ${note("Adds a \"3D\" tab with your whole tent in 3D, live: lights, fans, climate devices, watering, probes and strips. Set the tent's size, plants and what each outlet feeds in the tab.")}
      ${boolRow(sv, "Show Climate AI tab", "showAiTab")}
      ${note("Adds a \"Climate AI\" tab with the adaptive-climate learning view for this panel (opt-in; observe-only).")}
      ${boolRow(sv, "Show Climate AI tile", "showAiTile")}
      ${note("Adds a learning-confidence tile to the Overview; tap it to open the Climate AI view.")}
      ${boolRow(sv, "Quick-toggle devices row", "showDeviceQuick")}
      ${note("Shows a compact row of icon buttons above the device tiles for fast on/off toggling.")}
      ${sv.v("showDeviceQuick") ? html`
        ${boolRow(sv, "Remember device settings on toggle", "deviceQuickRemember", "margin-top:6px")}
        ${note("On quick-off, remember the device's mode; on quick-on, re-select it so the controller re-applies that mode's settings (instead of a bare manual on). Saved on the controller, so it syncs across your devices.")}` : nothing}
      ` : nothing}`;
}

export function outletsSection(sv: SettingsView, open: boolean, onToggle: () => void): unknown {
  if (!sv.ctx.model.hasOutlets()) return nothing;
  return html`
      ${sectionHeader(open, "Outlets", onToggle, M16)}
      ${open ? html`
      ${boolRow(sv, "Custom outlet names", "customOutletNames", "margin-top:12px")}
      ${note("Give each outlet its own name (e.g. \"Exhaust Fan\", \"Veg Light\"), shown in the Outlets tab in place of \"Outlet 1/2/…\". Edit each name on its outlet after enabling. Saved to the controller, so it sticks across upgrades and your other devices.")}
      ${boolRow(sv, "Show Outlets Log tab", "showOutletsLog")}
      ${note("Adds an \"Outlets Log\" tab with a 24h/7d on-off timeline per outlet (from Home Assistant's recorder history). Tap a row to see its recent switch events.")}
      ${boolRow(sv, "Quick-toggle outlets row", "showOutletQuick")}
      ${note("Shows a compact row of numbered on/off buttons above the outlet tiles for fast toggling.")}
      ${sv.v("showOutletQuick") ? html`
        ${boolRow(sv, "Show outlet names on quick buttons", "outletQuickNames", "margin-top:6px")}
        ${note("On: buttons show the outlet number + name (e.g. \"4-Heater\"), or just the number for unnamed outlets. Off: a status dot + number.")}
        ${boolRow(sv, "Remember outlet settings on toggle", "outletQuickRemember", "margin-top:6px")}
        ${note("On: quick-on restores the outlet's last mode/config (saved when you quick-off it). Off: plain on/off — a bare toggle reverts the outlet to Manual, like the device does.")}` : nothing}
      ` : nothing}`;
}

export function layoutSection(sv: SettingsView, open: boolean, onToggle: () => void): unknown {
  const { ctx, accent } = sv;
  const m = ctx.model;
  const customLayout = sv.v("customLayout");
  const scale = sv.v("cardScale");
  const cols = sv.v("tileCols");
  const unified = sv.v("layoutMode") === "unified";
  const devCount = m.overviewDevices().length;
  const hasOutlets = m.hasOutlets();
  return html`
      ${sectionHeader(open, "Layout", onToggle, M16)}
      ${open ? html`
      ${note("Resize the whole card and choose how many tiles sit per row. Saved to the controller, so it sticks across upgrades and your other devices.")}
      ${boolRow(sv, "Custom layout", "customLayout", "")}
      ${customLayout ? html`
        <div class="set-note" style="margin-top:10px;display:flex;justify-content:space-between">
          <span id="sf-scale-l">${loc("Scale")}</span><span style="color:${accent};font-weight:500">${scale}%</span>
        </div>
        <input type="range" min="70" max="150" step="5" .value=${String(scale)} style="width:100%"
          aria-labelledby="sf-scale-l"
          @input=${(e: Event) => sv.stage({ cardScale: Number((e.target as HTMLInputElement).value) })} />
        <div class="set-note" style="margin-top:10px">${loc("Tiles per row")}</div>
        <div class="seg-row" style="grid-template-columns:repeat(4,1fr)">
          ${[2, 3, 4, 5].map((c) => html`
            <button class="seg ${cols === c ? "on" : ""}" aria-pressed=${cols === c ? "true" : "false"}
              style=${cols === c ? `border-color:${accent};color:${accent}` : nothing}
              @click=${() => sv.stage({ tileCols: c })}><span>${c}</span></button>`)}
        </div>
        ${!m.outletOnly() ? html`
        <div class="toggle-row" style="margin-top:12px">
          <span>${loc("Free-move panel")}</span>
          ${toggleUnified(sv, unified)}
        </div>
        ${note("On: all tiles — sensors, energy, devices, outlets — merge into one grid with no section headings, so any tile can go anywhere. Off: tiles reorder within their own section (sensors, devices, outlets stay grouped).", "margin-top:2px;opacity:.8")}
        ${unified && (devCount || hasOutlets) ? html`
        ${devCount ? boolRow(sv, "Show device quick row", "unifiedDeviceQuick", "margin-top:10px") : nothing}
        ${hasOutlets ? boolRow(sv, "Show outlet quick row", "unifiedOutletQuick", "margin-top:6px") : nothing}
        ${note("Adds the quick-toggle row(s) as full-width bars in the panel — draggable in Rearrange like any tile.", "margin-top:2px;opacity:.8")}` : nothing}
        <div class="section-label" style="margin-top:16px">${loc("Rearrange tiles")}</div>
        ${note("Drag Overview tiles to reorder them and close gaps, or tap a tile's eye icon to hide it. Opens Overview in rearrange mode; changes save on Apply.", "margin-top:2px;opacity:.8")}
        <button class="seg" style="margin-top:8px;width:auto;padding:7px 12px"
          @click=${() => ctx.overview.enterReorder()}>
          <ha-icon icon="mdi:drag-variant" style="--mdc-icon-size:18px"></ha-icon>
          <span style="margin-left:6px">${loc("Rearrange / Hide Tiles")}</span>
        </button>` : nothing}` : nothing}
      ` : nothing}`;
}

function toggleUnified(sv: SettingsView, unified: boolean): unknown {
  return html`<button class="toggle ${unified ? "on" : ""}" role="switch"
      aria-checked=${unified ? "true" : "false"} aria-label=${loc("Free-move panel")}
      style=${unified ? `background:${sv.accent}` : nothing}
      @click=${() => sv.stage({ layoutMode: unified ? "sections" : "unified" })}></button>`;
}

export function soilSection(sv: SettingsView, open: boolean, onToggle: () => void): unknown {
  if (!sv.ctx.model.soilProbeSlots().length) return nothing;
  const soilMode = sv.v("soilMode");
  const soilKeep = sv.v("soilKeep");
  const b = (t: string) => html`<b>${loc(t)}</b>`;
  return html`
      ${sectionHeader(open, "Soil sensors", onToggle, M16)}
      ${open ? html`
      <div class="set-note">
        ${locHtml("How the soil probes appear on Overview. {averaged} keeps one tile per metric (averaged across probes). {perSensor} shows one tile per probe with Temp, Moisture and EC on it, tap for its graph. {split} gives each probe three separate tiles.", {
          averaged: b("Averaged"), perSensor: b("Per sensor"), split: b("Split"),
        })}
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">
        ${([["avg", "Averaged"], ["sensor", "Per sensor"], ["split", "Split (3 tiles)"]] as const).map(([val, l]) =>
          seg(sv, soilMode, val, l, "", () => sv.stage({ soilMode: val })))}
      </div>
      ${soilMode !== "avg" ? html`
        <div class="toggle-row" style="margin-top:12px"><span>${loc("Averaged tiles & stats")}</span></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px">
          ${([["replace", "Replace"], ["keep", "Keep"], ["stats", "Stats only"]] as const).map(([val, l]) =>
            seg(sv, soilKeep, val, l, "", () => sv.stage({ soilKeep: val })))}
        </div>
        <div class="set-note">
          ${locHtml("{replace}: show only the per-sensor tiles. {keep}: also keep the averaged tiles and All Soil Stats. {stats}: keep just the All Soil Stats summary tile above the per-sensor tiles.", {
            replace: b("Replace"), keep: b("Keep"), stats: b("Stats only"),
          })}
        </div>` : nothing}
      ` : nothing}`;
}

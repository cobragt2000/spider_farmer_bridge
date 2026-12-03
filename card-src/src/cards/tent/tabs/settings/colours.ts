// Settings → "Colours & tile appearance".
import { html, nothing } from "lit";
import { ALARM_HI } from "../../../../core/constants";
import { loc } from "../../../../core/i18n";
import { locHtml } from "../../../../ui/i18n-html";
import { sectionHeader } from "../../../../ui/section";
import { modeSegs, srcSeg, swatch, boolRow, type SettingsView } from "./shared";

const span = (color: string, text: string) => html`<span style="color:${color}">${loc(text)}</span>`;

export function colourSection(sv: SettingsView, open: boolean, onToggle: () => void): unknown {
  const { ctx, accent } = sv;
  const m = ctx.model;
  const outletOnly = m.outletOnly();
  const hasLight2 = !!ctx.r.get(m.eid("light", "light_2"));
  const hasOutlets = m.hasOutlets();
  const hasDevices = m.overviewDevices().length > 0;
  const v = sv.v.bind(sv);
  const tileRadius = v("tileRadius");
  const tileBorderW = v("tileBorderW");
  const tileBorderCol = v("tileBorderCol");
  const tileBg = v("tileBg");
  return html`
      ${sectionHeader(open, "Colours & tile appearance", onToggle)}
      ${open ? html`
      ${outletOnly ? nothing : html`
      <div class="section-label">${loc("Colour by")}</div>
      <div class="set-note">
        ${locHtml("What drives the tile highlight — {alarms} (the controller's alarm limits on the Alerts tab), {targets} (the environment day/night target ± dead zone), or {both} (an active alarm wins; targets colour everything else). Targets add a small “target …” line to Temp / Humidity / CO2 tiles.", {
          alarms: span(accent, "Alarms"), targets: span(accent, "Targets"), both: span(accent, "Both"),
        })}
      </div>
      <div class="seg-row">
        ${srcSeg(sv, "alarms", "Alarms", "mdi:bell-outline")}
        ${srcSeg(sv, "targets", "Targets", "mdi:target")}
        ${srcSeg(sv, "both", "Both", "mdi:set-center")}
      </div>

      <div class="section-label" style="margin-top:16px">${loc("Out-of-range highlight")}</div>
      <div class="set-note">
        ${locHtml("Colour an Overview reading when it crosses its alarm limits — {above}, {below}. Saved to the controller, so it sticks across upgrades and your other devices.", {
          above: span(v("colHi"), "above max"), below: span(v("colLo"), "below min"),
        })}
      </div>
      ${modeSegs(sv, v("colorMode"), (x) => sv.stage({ colorMode: x }))}
      <div class="color-row">
        ${swatch("Above max", v("colHi"), (x) => sv.stage({ colHi: x }))}
        ${swatch("Below min", v("colLo"), (x) => sv.stage({ colLo: x }))}
        ${swatch("Near edge", v("colWarn"), (x) => sv.stage({ colWarn: x }))}
      </div>

      <div class="section-label" style="margin-top:16px">${loc("In-range highlight")}</div>
      <div class="set-note">
        ${locHtml("Colour a reading that's {within} its limits. Applies to every reading; off by default.", {
          within: span(v("colIn"), "within"),
        })}
      </div>
      ${modeSegs(sv, v("colorModeIn"), (x) => sv.stage({ colorModeIn: x }))}
      <div class="color-row">
        ${swatch("In range", v("colIn"), (x) => sv.stage({ colIn: x }))}
      </div>
      `}

      ${hasLight2 ? html`
            <div class="section-label" style="margin-top:16px">${loc("Devices")}</div>
            <div class="set-note">
              ${loc("A phantom Light 2 or Fan tile? Manage per-device accessories in the integration: Settings → Devices & services → Spider Farmer Bridge → Configure → “Device accessories”. HA then skips the entity entirely.")}
            </div>` : nothing}

      ${hasOutlets ? html`
            <div class="section-label" style="margin-top:16px">${loc("Outlet active color")}</div>
            <div class="set-note">
              ${locHtml("Colour an outlet tile while it's on, by its mode — {manual}, {scheduled}, {environment}, {drip}. Off outlets stay neutral.", {
                manual: span(v("ocManual"), "Manual"), scheduled: span(v("ocSched"), "Scheduled"),
                environment: span(v("ocEnv"), "Environment"), drip: span(v("ocDrip"), "Drip"),
              })}
            </div>
            ${modeSegs(sv, v("outletColorMode"), (x) => sv.stage({ outletColorMode: x }))}
            <div class="color-row">
              ${swatch("Manual", v("ocManual"), (x) => sv.stage({ ocManual: x }))}
              ${swatch("Scheduled", v("ocSched"), (x) => sv.stage({ ocSched: x }))}
            </div>
            <div class="color-row">
              ${swatch("Environment", v("ocEnv"), (x) => sv.stage({ ocEnv: x }))}
              ${swatch("Drip", v("ocDrip"), (x) => sv.stage({ ocDrip: x }))}
            </div>` : nothing}

      ${hasDevices ? html`
            <div class="section-label" style="margin-top:16px">${loc("Device active color")}</div>
            <div class="set-note">
              ${locHtml("Colour a device tile while it's on, by its mode — {manual}, {scheduled}, {auto} (Environment / PPFD). A {fault} always overrides.", {
                manual: span(v("dcManual"), "Manual"), scheduled: span(v("dcSched"), "Scheduled"),
                auto: span(v("dcAuto"), "Auto"), fault: span(ALARM_HI, "fault"),
              })}
            </div>
            ${modeSegs(sv, v("deviceColorMode"), (x) => sv.stage({ deviceColorMode: x }))}
            <div class="color-row">
              ${swatch("Manual", v("dcManual"), (x) => sv.stage({ dcManual: x }))}
              ${swatch("Scheduled", v("dcSched"), (x) => sv.stage({ dcSched: x }))}
              ${swatch("Auto", v("dcAuto"), (x) => sv.stage({ dcAuto: x }))}
            </div>` : nothing}

      <div class="section-label" style="margin-top:16px">${loc("Tile appearance")}</div>
      <div class="set-note">${loc("Edges, border, and background for every tile.")}</div>
      <div class="set-note" style="margin-top:6px;display:flex;justify-content:space-between">
        <span id="sf-rad-l">${loc("Corner radius")}</span><span style="color:${accent};font-weight:500">${tileRadius}px</span>
      </div>
      <input type="range" min="0" max="20" step="1" .value=${String(tileRadius)} style="width:100%"
        aria-labelledby="sf-rad-l"
        @input=${(e: Event) => sv.stage({ tileRadius: Number((e.target as HTMLInputElement).value) })} />
      <div class="set-note" style="margin-top:8px;display:flex;justify-content:space-between">
        <span id="sf-bw-l">${loc("Border width")}</span><span style="color:${accent};font-weight:500">${tileBorderW}px</span>
      </div>
      <input type="range" min="0" max="4" step="1" .value=${String(tileBorderW)} style="width:100%"
        aria-labelledby="sf-bw-l"
        @input=${(e: Event) => sv.stage({ tileBorderW: Number((e.target as HTMLInputElement).value) })} />
      <div class="color-row" style="margin-top:8px">
        ${swatch("Border", tileBorderCol || accent, (x) => sv.stage({ tileBorderCol: x }))}
        ${swatch("Background", tileBg || "#1e1e1e", (x) => sv.stage({ tileBg: x }))}
      </div>
      <div class="ta-preview"
        style="border-radius:${tileRadius}px;border:${tileBorderW}px solid ${tileBorderCol || "transparent"};background:${tileBg || "var(--secondary-background-color)"}">
        <span style="color:${tileBg ? "#fff" : "var(--secondary-text-color)"}">${loc("Heater")}</span>
        <b style="color:${tileBg ? "#fff" : "var(--primary-text-color)"}">L4</b>
        <span style="font-size:10px;color:var(--secondary-text-color)">${loc("preview")}</span>
      </div>
      <div class="toggle-row" style="margin-top:6px">
        <span style="font-size:13px;color:var(--secondary-text-color)">${loc("Reset background & border to theme")}</span>
        <button class="olog-rb" @click=${() => sv.stage({ tileBg: "", tileBorderCol: "", tileBorderW: 1 })}>${loc("Reset")}</button>
      </div>
      <div class="set-note" style="margin-top:12px">${loc("Apply appearance to")}</div>
      ${boolRow(sv, "Sensor tiles", "taTiles", "")}
      ${boolRow(sv, "Device tiles", "taDevices")}
      ${boolRow(sv, "Outlet tiles", "taOutlets")}
      ` : nothing}`;
}

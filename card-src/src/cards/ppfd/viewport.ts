// Markup of the PPFD view area: the canvas stage with its toolbar (preset views,
// reset, value grid, full screen), the interaction hint, the HTML label layer,
// and the legend under it (scale, canopy range, plants, growth zones).
// The canvas stays in the DOM across tabs (only hidden) so the WebGL context survives.

import { html, nothing, svg } from "lit";
import { loc } from "../../core/i18n";
import { VIEW_MODES, type ViewMode } from "./camera";
import type { FsMode } from "./fullscreen";
import { fieldRange, scaleFrac, scaleGradientCss, scaleZones, SCALE_TICKS, type Field } from "./lightmap";
import type { HintKind } from "./controls";

export interface ViewportState {
  shown: boolean;
  mode: ViewMode;
  grid: boolean;
  fs: FsMode;
  interactive: boolean;
  hint: HintKind | null;
  field: Field;
  plantValues: number[];
  dark: boolean;
}

export interface ViewportActions {
  setView(m: ViewMode): void;
  resetView(): void;
  toggleGrid(): void;
  toggleFullscreen(): void;
  onViewKey(e: KeyboardEvent): void;
}

const VIEW_LABEL: Readonly<Record<ViewMode, string>> = { "3d": "3D", top: "Top view", side: "Side" };

const ICON = {
  reset: "M13,3A9,9 0 0,0 4,12H1L4.89,15.89L4.96,16.03L9,12H6A7,7 0 0,1 13,5A7,7 0 0,1 20,12A7,7 0 0,1 13,19C11.07,19 9.32,18.21 8.06,16.94L6.64,18.36C8.27,20 10.5,21 13,21A9,9 0 0,0 22,12A9,9 0 0,0 13,3Z",
  grid: "M4,17V9H2V7H6V17H4M22,15C22,16.11 21.1,17 20,17H16V15H20V13H18V11H20V9H16V7H20A2,2 0 0,1 22,9V10.5A1.5,1.5 0 0,1 20.5,12A1.5,1.5 0 0,1 22,13.5V15M14,15V17H8V13C8,11.89 8.9,11 10,11H12V9H8V7H12A2,2 0 0,1 14,9V11C14,12.11 13.1,13 12,13H10V15H14Z",
  fs: "M5,5H10V7H7V10H5V5M14,5H19V10H17V7H14V5M17,14H19V19H14V17H17V14M10,17V19H5V14H7V17H10Z",
  fsExit: "M14,14H19V16H16V19H14V14M5,14H10V19H8V16H5V14M8,5H10V10H5V8H8V5M19,8V10H14V5H16V8H19Z",
};
const icon = (d: string) => svg`<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d=${d}></path></svg>`;

export function renderViewport(st: ViewportState, act: ViewportActions): unknown {
  const fsLabel = st.fs ? loc("Exit fullscreen") : loc("Fullscreen");
  const hintText = st.hint === "touch" ? loc("Use two fingers to rotate and zoom") : st.hint ? loc("Click to interact") : "";
  return html`
    <div class="vw ${st.dark ? "dark" : "light"} ${st.fs === "native" ? "fs" : ""} ${st.fs === "fallback" ? "big" : ""}"
      style=${st.shown ? "" : "display:none"} @keydown=${(e: KeyboardEvent) => act.onViewKey(e)}>
      <div class="stage ${st.interactive ? "act" : ""}">
        <canvas id="c" tabindex="0" role="img" aria-label=${loc("3D view of the light distribution in the tent")}
          aria-describedby="ppfd-kbd"></canvas>
        <div class="ov" aria-hidden="true"></div>
        <div class="vbar">
          <div class="vseg" role="group" aria-label=${loc("View")}>
            ${VIEW_MODES.map((m) => html`<button class="vbtn ${st.mode === m ? "on" : ""}" data-v=${m}
              aria-pressed=${st.mode === m ? "true" : "false"} @click=${() => act.setView(m)}>${loc(VIEW_LABEL[m])}</button>`)}
          </div>
          <div class="vtools">
            ${st.mode === "top" ? html`<button class="vbtn ico ${st.grid ? "on" : ""}" data-t="grid" aria-pressed=${st.grid ? "true" : "false"}
              aria-label=${loc("Value grid")} title=${loc("Value grid")} @click=${() => act.toggleGrid()}>${icon(ICON.grid)}</button>` : nothing}
            <button class="vbtn ico" data-t="reset" aria-label=${loc("Reset view")} title=${loc("Reset view")}
              @click=${() => act.resetView()}>${icon(ICON.reset)}</button>
            <button class="vbtn ico ${st.fs ? "on" : ""}" data-t="fs" aria-pressed=${st.fs ? "true" : "false"} aria-label=${fsLabel}
              title=${fsLabel} @click=${() => act.toggleFullscreen()}>${icon(st.fs ? ICON.fsExit : ICON.fs)}</button>
          </div>
        </div>
        <div class="vhint ${st.hint ? "show" : ""}" aria-hidden="true"><span>${hintText}</span></div>
        <span id="ppfd-kbd" class="vh">${loc("Drag to rotate, scroll to zoom after a click, point at the canopy for values. Keys: arrows rotate, + and − zoom, 0 resets, Esc ends.")}</span>
      </div>
      ${renderLegend(st.field, st.plantValues)}
    </div>`;
}

/** Scale bar with the canopy's range and the plants on it, the growth zones that occur and the area average. */
export function renderLegend(field: Field, plantValues: number[]): unknown {
  const { min, max } = fieldRange(field);
  const pct = (v: number) => `${(scaleFrac(v) * 100).toFixed(2)}%`;
  const zones = scaleZones().filter((z) => z.hi > Math.floor(min) && z.lo <= Math.ceil(max));
  const lo = Math.round(min), hi = Math.round(max);
 // The fixture's average over the footprint (ppfdAt), the light the whole area gets on average.
  const areaAvg = Math.round(field.avg * field.cal);
  return html`
    <div class="vleg" role="group" aria-label=${loc("Light on the canopy: {min}–{max} μmol/m²/s", { min: lo, max: hi })}>
      <div class="lgrow">
        <span class="lgend">${loc("Low")}</span>
        <div class="lgmid">
          <div class="lgbar" style="background:${scaleGradientCss()}">
            <span class="lgrange" style="left:${pct(min)};width:calc(${pct(max)} - ${pct(min)})"></span>
            ${plantValues.map((v) => html`<span class="lgplant" style="left:${pct(v)}"></span>`)}
          </div>
          <div class="lgticks">${SCALE_TICKS.map((t) => html`<span style="left:${pct(t)}">${t}</span>`)}</div>
        </div>
        <span class="lgend">${loc("High PPFD")}</span>
      </div>
      <div class="lgzones">
        ${zones.map((z) => html`<span class="lgz"><i style="background:${z.color}"></i>${loc(z.label)}</span>`)}
        <span class="lgavg">${loc("Area avg {v} μmol/m²/s", { v: areaAvg })}</span>
      </div>
    </div>`;
}

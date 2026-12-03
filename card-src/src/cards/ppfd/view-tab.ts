// The View tab: stat tiles, per-plant note, growth zone and the light/plant
// height and brightness sliders. The colour legend sits
// under the canvas (viewport.ts), so it stays with the picture in full screen.
import { html } from "lit";
import { loc } from "../../core/i18n";
import type { PpfdHost } from "./host";
import { lightOrDefault } from "./lights";
import { plantPpfds, ppfdAt, ppfdZone } from "./model";

export interface PpfdStats {
  center: number; avg: number; edge: number;
  perPlant: number[]; canopyMin: number; canopyMax: number;
  photo: number; dli: string; effectiveH: number; cal: number;
}

export function computeStats(h: PpfdHost): PpfdStats {
  const s = h.settings.s;
  const light = lightOrDefault(s.model);
  const effectiveH = Math.max(1, s.hin - s.plantIn);
  const raw = ppfdAt(light, effectiveH, s.dim);
  const cal = s.cal || 1;
  const perPlant = plantPpfds(s, raw.center, raw.avg, raw.edge);
  const canopyAvg = perPlant.length
    ? Math.round(perPlant.reduce((a, b) => a + b, 0) / perPlant.length) : Math.round(raw.avg * cal);
  const canopyMin = perPlant.length ? Math.min(...perPlant) : canopyAvg;
  const canopyMax = perPlant.length ? Math.max(...perPlant) : canopyAvg;
  const photo = h.effectivePhoto();
  return {
    center: Math.round(raw.center * cal), avg: canopyAvg, edge: Math.round(raw.edge * cal),
    perPlant, canopyMin, canopyMax, photo,
    dli: ((canopyAvg * photo * 3600) / 1e6).toFixed(1), effectiveH, cal,
  };
}

/**
 * A whole-centimetre height slider value in inches (the settings keep inches): the whole inch when it shows
 * the same centimetre, so values stay whole inches where they can, otherwise
 * two decimals (42 cm -> 16.54, which whole-inch steps could not reach).
 */
export function cmToInches(cm: number): number {
  const whole = Math.round(cm / 2.54);
  return Math.round(whole * 2.54) === cm ? whole : Math.round((cm / 2.54) * 100) / 100;
}

export function renderViewTab(h: PpfdHost): unknown {
  const st = h.settings;
  const s = st.s;
  const t = computeStats(h);
  const zone = ppfdZone(t.avg);
  const ti = st.tentInches();
 // Height sliders: whole centimetres in metric (the settings keep inches), whole inches otherwise.
  const hs = (inches: number): string => String(s.metric ? Math.round(inches * 2.54) : inches);
  const calNote = Math.abs(t.cal - 1) > 0.001
    ? " · " + loc("calibrated ×{f}", { f: t.cal.toFixed(2) }) + (s.calRef ? " @ " + h.calRefText() : "")
    : "";
  return html`
          <div class="stats">
            <div class="stat"><div class="sl">${loc("Center PPFD")}</div><div class="sv">${t.center.toLocaleString()}<span class="su">μmol/m²/s</span></div></div>
            <div class="stat"><div class="sl">${loc("Avg canopy")}</div><div class="sv">${t.avg.toLocaleString()}<span class="su">μmol/m²/s</span></div></div>
            <div class="stat"><div class="sl">${loc("Edge PPFD")}</div><div class="sv">${t.edge.toLocaleString()}<span class="su">μmol/m²/s</span></div></div>
            <div class="stat"><div class="sl">${loc("DLI @ {hours}h", { hours: t.photo })}</div><div class="sv">${t.dli}<span class="su">${loc("mol/m²/d")}</span></div></div>
          </div>
          <div class="pnote">
            ${t.perPlant.length > 1
              ? loc("{n} plants · {min}–{max} μmol/m²/s at canopy", { n: t.perPlant.length, min: t.canopyMin, max: t.canopyMax })
              : loc("{n} plant at canopy", { n: t.perPlant.length })}${calNote}
          </div>
          <div class="zone">
            <span class="zbadge" style="background:${zone.color}22;color:${zone.color};border:1px solid ${zone.color}44">${loc(zone.label)}</span>
            ${loc("{height} light-to-canopy · {dim}% brightness · {hours}h light", { height: h.fmtSmall(t.effectiveH), dim: s.dim, hours: t.photo })}
          </div>
          <div class="div"></div>
          <div class="sec">${loc("Light & plants")}</div>
          <div class="ctrls">
            <div class="r3">
              <div class="cg"><span class="cl">${loc("Light height")} <span class="cv">${h.fmtSmall(s.hin)}</span></span><input type="range" data-unit=${s.metric ? "cm" : "in"} min=${hs(8)} max=${hs(ti)} step="1" .value=${hs(s.hin)} aria-label=${loc("Light height")} @input=${(e: Event) => h.onSlider("hin", e)}></div>
              <div class="cg"><span class="cl">${loc("Plant height")} <span class="cv">${h.fmtSmall(s.plantIn)}</span></span><input type="range" data-unit=${s.metric ? "cm" : "in"} min=${hs(1)} max=${hs(ti)} step="1" .value=${hs(s.plantIn)} aria-label=${loc("Plant height")} @input=${(e: Event) => h.onSlider("plantIn", e)}></div>
              <div class="cg"><span class="cl">${loc("Brightness")} <span class="cv">${s.dim}%</span></span><input type="range" min="10" max="100" step="5" .value=${String(s.dim)} ?disabled=${st.followsLight} aria-label=${loc("Brightness")} @input=${(e: Event) => h.onSlider("dim", e)}></div>
            </div>
          </div>
        `;
}

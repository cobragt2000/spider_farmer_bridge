// The Settings tab: brightness source, plants and photoperiod, placement (with
// the drag map), tent dimensions, PPFD calibration and the staged Apply/Discard
// bar. Calibration applies at once.
import { html, nothing } from "lit";
import { loc } from "../../core/i18n";
import { commitBar } from "../../ui/commit-bar";
import type { PpfdHost } from "./host";
import { lightOrDefault } from "./lights";
import { PLACE_LABEL, PLACEMENTS, ppfdAt } from "./model";

export function renderSettingsTab(h: PpfdHost): unknown {
  const st = h.settings;
  const s = st.s;
  const light = lightOrDefault(s.model);
  const u = h.tentUnit();
  const opts = h.brightOptions();
  const ppfdSensor = h.panelPpfd();
  const photo = h.effectivePhoto();
  const margin = Math.round((s.margin ?? 0.14) * 100);
  return html`
          <div class="sec">${loc("Brightness")}</div>
          <div class="set">
            <label class="setrow"><input type="checkbox" .checked=${st.auto} @change=${(e: Event) => h.onAuto(e)}> ${loc("Auto-read brightness from a light")}</label>
            <div class="cg"><span class="cl" id="ppfd-src-l">${loc("Light source")}</span>
              <select .value=${st.brightSrc} aria-labelledby="ppfd-src-l" @change=${(e: Event) => h.onBrightSrc(e)}>
                <option value="" ?selected=${!st.brightSrc}>${loc("— none —")}</option>
                ${opts.map((o) => html`<option value=${o.id} ?selected=${st.brightSrc === o.id}>${o.name}</option>`)}
              </select>
            </div>
            <div class="hint">
              ${st.followsLight
                ? loc("Reading {name}: {pct}%", { name: h.friendlyName(st.brightSrc), pct: s.dim })
                : loc("Pick a Spider Farmer light (live brightness) or a Schedule Brightness (target) and the value tracks it live.")}
            </div>
          </div>
          <div class="div"></div>
          <div class="sec">${loc("Plants & photoperiod")}</div>
          <div class="ctrls">
            <div class="r3">
              <div class="cg"><span class="cl">${loc("Number of plants")}</span><input type="number" min="1" max="12" step="1" ?disabled=${s.placement === "grid"} .value=${String(s.numPlants)} aria-label=${loc("Number of plants")} @change=${(e: Event) => h.onSlider("numPlants", e)}></div>
              <div class="cg"><span class="cl">${loc("Photoperiod (h)")}</span><input type="number" min="1" max="24" step="1" .value=${String(photo)} ?disabled=${st.photoFollowsLight} aria-label=${loc("Photoperiod (h)")} @change=${(e: Event) => h.onSlider("photo", e)}></div>
            </div>
            ${st.photoFollowsLight
              ? html`<div class="hint">${loc("Auto from the selected light's schedule — {hours}h. Uncheck “Auto-read brightness from a light” to set hours manually.", { hours: photo })}</div>`
              : nothing}
            <div class="cg" style="margin-top:10px"><span class="cl">${loc("Plant placement")}</span>
              <div class="segrow" role="group" aria-label=${loc("Plant placement")}>
                ${PLACEMENTS.map((m) => html`
                  <button class="pbtn ${s.placement === m ? "on" : ""}" aria-pressed=${s.placement === m ? "true" : "false"} @click=${() => h.setPlace(m)}>${loc(PLACE_LABEL[m])}</button>`)}
              </div>
            </div>
            ${s.placement === "grid" ? html`
              <div class="r2" style="margin-top:8px">
                <div class="cg"><span class="cl">${loc("Rows")}</span><input type="number" min="1" max="12" step="1" .value=${String(s.rows)} aria-label=${loc("Rows")} @change=${(e: Event) => h.onSlider("rows", e)}></div>
                <div class="cg"><span class="cl">${loc("Columns")}</span><input type="number" min="1" max="12" step="1" .value=${String(s.cols)} aria-label=${loc("Columns")} @change=${(e: Event) => h.onSlider("cols", e)}></div>
              </div>` : nothing}
            ${s.placement !== "custom" ? html`
              <div class="cg" style="margin-top:8px"><span class="cl">${loc("Edge margin")} <span class="cv">${margin}%</span></span><input type="range" min="0" max="40" step="1" .value=${String(margin)} aria-label=${loc("Edge margin")} @input=${(e: Event) => h.onSlider("margin", e)}></div>`
              : h.plantMap.render()}
          </div>
          <div class="div"></div>
          <div class="sec">${loc("Tent dimensions")}</div>
          <div class="ctrls">
            <div class="r3">
              <div class="cg"><span class="cl">${loc("Width ({unit})", { unit: u })}</span><input type="number" min=${s.metric ? "0.3" : "1"} max=${s.metric ? "3.0" : "10"} step="0.1" .value=${h.fmtTentDim(s.tW / 0.3048)} aria-label=${loc("Width ({unit})", { unit: u })} @change=${(e: Event) => h.onTent("tW", e)}></div>
              <div class="cg"><span class="cl">${loc("Length ({unit})", { unit: u })}</span><input type="number" min=${s.metric ? "0.3" : "1"} max=${s.metric ? "3.6" : "12"} step="0.1" .value=${h.fmtTentDim(s.tL / 0.3048)} aria-label=${loc("Length ({unit})", { unit: u })} @change=${(e: Event) => h.onTent("tL", e)}></div>
              <div class="cg"><span class="cl">${loc("Height ({unit})", { unit: u })}</span><input type="number" min=${s.metric ? "0.9" : "3"} max=${s.metric ? "3.6" : "12"} step="0.1" .value=${h.fmtTentDim(s.tH / 0.3048)} aria-label=${loc("Height ({unit})", { unit: u })} @change=${(e: Event) => h.onTent("tH", e)}></div>
            </div>
          </div>
          <div class="div"></div>
          <div class="sec">${loc("PPFD calibration")}</div>
          <div class="set">
            ${ppfdSensor ? html`
              <div class="prow" style="margin-bottom:8px">
                <button class="pbtn" @click=${() => h.onCalibrateSensor()}>${loc("Calibrate from panel sensor")}</button>
                <span class="cnote">${loc("reads {v} now", { v: Math.round(ppfdSensor.val) })}</span>
              </div>
              <div class="hint">${loc("Uses this panel's own PPFD sensor at the current height and brightness — no meter needed. Or enter a handheld reading below.")}</div>`
              : html`<div class="hint">${loc("Have a PPFD/quantum meter? Turn the light to full brightness, hold the meter flat under the centre at {a} (and/or {b}), and enter the reading(s). The card scales to match your room and keeps the fixture's falloff with height.", { a: h.fmtSmall(12), b: h.fmtSmall(24) })}</div>`}
            <div class="r2">
              <div class="cg"><span class="cl">${loc("Reading at {d}", { d: h.fmtSmall(12) })}</span><input id="cal12" type="number" min="1" step="1" placeholder=${String(Math.round(ppfdAt(light, 12, 100).center))} aria-label=${loc("Reading at {d}", { d: h.fmtSmall(12) })}></div>
              <div class="cg"><span class="cl">${loc("Reading at {d}", { d: h.fmtSmall(24) })}</span><input id="cal24" type="number" min="1" step="1" placeholder=${String(Math.round(ppfdAt(light, 24, 100).center))} aria-label=${loc("Reading at {d}", { d: h.fmtSmall(24) })}></div>
            </div>
            <div class="prow">
              <button class="pbtn" @click=${() => h.onCalibrate()}>${loc("Calibrate")}</button>
              ${(Math.abs((s.cal || 1) - 1) > 0.001)
                ? html`<span class="cnote">${loc("×{f}, set at {r}", { f: (s.cal || 1).toFixed(2), r: h.calRefText() || loc("meter") })}</span><button class="pbtn ghost" @click=${() => h.onCalReset()}>${loc("Reset")}</button>`
                : html`<span class="cnote">${loc("not calibrated")}</span>`}
            </div>
          </div>
          ${commitBar("var(--primary-color, #03a9f4)", st.dirty(),
            () => h.applySettings(), () => h.discardSettings(), "ppfd-apply")}
        `;
}

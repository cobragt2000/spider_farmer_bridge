// Control tab: VPD-based adaptive control. Observe-first — it shows what the
// controller WOULD do (from the ai_confidence "control" attribute, published by
// features/ai/controller.plan_summary) and stages its config (mode, VPD target,
// leaf offset, humidity bounds, confidence gate, shadow/allow, per-device gain
// overrides) onto the same Apply/Discard draft as Settings. Nothing here actuates;
// live actuation needs shadow off, a confident model, and the integration's own
// "Allow device control" option.
import { html, nothing } from "lit";
import { live as liveValue } from "lit/directives/live.js";
import { loc } from "../../core/i18n";
import { commitBar } from "../../ui/commit-bar";
import { toggle, toggleRow } from "../../ui/toggle";
import { AI_ACCENT, type AiContext } from "./context";
import { metricLabel, type AiAttributes, type AiControl, type AiControlCommand } from "./model";
import { noPanelDataNote } from "./overview";
import { type VpdMode } from "./options";

/** Control roles and the metric each drives (lights/others are not levers). */
const ROLE_METRIC: Record<string, string> = {
  humidifier: "humidity",
  dehumidifier: "humidity",
  heater: "temperature",
  cooler: "temperature",
};

/** Built-in accessories the controller uses without a role, in display order. */
const BUILT_IN = ["blower", "heater", "humidifier", "dehumidifier"];
/** Which way a device can move its metric; a learned gain the other way is not used. */
const ROLE_SIGN: Record<string, number> = { humidifier: 1, dehumidifier: -1, heater: 1, cooler: -1 };
const baseOf = (key: string): string => key.slice(key.lastIndexOf(":") + 1);

export interface GainLever { key: string; metric: string; sign?: number }

/** Every device the controller can plan with (the same rule as passes.py _shadow_control):
 * built-in accessories by type plus outlets/externals with a lever role. The blower moves both
 * metrics, so it gets a row for each. Lights stay disturbances. */
export function gainLevers(attrs: AiAttributes, roles: Record<string, string>): GainLever[] {
  const meta = attrs.device_meta ?? {};
  const keys = new Set<string>([
    ...Object.values(attrs.models ?? {}).flatMap((m) => Object.keys(m?.gains ?? {})),
    ...Object.keys(meta),
    ...Object.keys(roles),
  ]);
  const rank = (k: string): number => {
    const i = BUILT_IN.indexOf(baseOf(k));
    return i < 0 ? BUILT_IN.length : i;
  };
  return [...keys]
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b, undefined, { numeric: true }))
    .flatMap((key): GainLever[] => {
      const base = baseOf(key);
      if (base === "blower") return [{ key, metric: "temperature" }, { key, metric: "humidity" }];
      const role = String(roles[key] || meta[key]?.role || base);
      const metric = ROLE_METRIC[role];
      return metric ? [{ key, metric, sign: ROLE_SIGN[role] }] : [];
    });
}

// Temperatures are STORED in Celsius (leaf_offset_c / temp_target_c match the
// backend) but SHOWN in the user's unit — the panel's air-sensor unit, like the
// rest of the card. Absolute values offset by 32; differences (leaf offset) do not.
function tUnit(ctx: AiContext): string {
  const u = ctx.tentReading("temperature")?.attributes.unit_of_measurement;
  return String(u || ctx.hass?.config?.unit_system?.temperature || "°F");
}
const isF = (u: string): boolean => u.toUpperCase().includes("F");
const cToDisp = (c: number, f: boolean): number => (f ? (c * 9) / 5 + 32 : c);
const dispToC = (d: number, f: boolean): number => (f ? ((d - 32) * 5) / 9 : d);
const dCToDisp = (c: number, f: boolean): number => (f ? (c * 9) / 5 : c); // difference
const dDispToC = (d: number, f: boolean): number => (f ? (d * 5) / 9 : d); // difference
const show1 = (n: number): string => String(Math.round(n * 10) / 10);

function stageGain(ctx: AiContext, gk: string, raw: string, locked: boolean): void {
  const gains = { ...ctx.options.value("vpdGains") };
  const v = raw.trim();
  if (v === "" || !Number.isFinite(Number(v))) delete gains[gk];
  else gains[gk] = { value: Number(v), locked };
  ctx.options.stage({ vpdGains: gains });
}

/** " from the plan" / " from Environment" behind a value the panel's own settings give. */
function sourceText(source: string | undefined): unknown {
  const t = source === "plan" ? loc("from the plan") : source === "environment" ? loc("from Environment")
    : source === "calibration" ? loc("from Calibration") : "";
  return t ? html` <small>${t}</small>` : nothing;
}

/** What a suggested device is for: "Lower humidity", or "Hold temperature" against the others. */
function jobText(cmd: AiControlCommand): string {
  const temp = cmd.metric === "temperature";
  if (cmd.why === "hold") return temp ? loc("Hold temperature") : loc("Hold humidity");
  if (!cmd.need) return loc(metricLabel(cmd.metric));
  if (cmd.need > 0) return temp ? loc("Raise temperature") : loc("Raise humidity");
  return temp ? loc("Lower temperature") : loc("Lower humidity");
}

function liveState(ctx: AiContext): unknown {
  const c: AiControl | null | undefined = ctx.attrs().control;
  if (!c || !c.enabled) {
    return html`<div class="note">${loc("No live state yet — turn on adaptive climate and give it a learning pass.")}</div>`;
  }
  const sp = c.setpoint;
  const u = tUnit(ctx);
  const f = isF(u);
  const two = (n: number | undefined) => (n == null ? "—" : n.toFixed(2));
  const errTxt = c.vpd_error == null ? ""
    : ` (\u0394 ${c.vpd_error > 0 ? "+" : ""}${c.vpd_error.toFixed(2)} kPa)`;
  return html`<div class="store-stat">
      <div class="ss-row"><ha-icon icon="mdi:water-opacity"></ha-icon>
        <span>${loc("Measured")} · ${loc("Target")}</span>
        <span class="ss-v">${two(c.measured_vpd)} · ${two(c.target_vpd)} kPa${errTxt}</span></div>
      ${sp ? html`<div class="ss-row"><ha-icon icon="mdi:target"></ha-icon>
        <span>${loc("Setpoint")}${sourceText(sp.source)}</span>
        <span class="ss-v">${sp.rh.toFixed(0)}% RH @ ${cToDisp(sp.temp_c, f).toFixed(1)}${u}${sp.clamped ? " ⚠" : ""}</span></div>` : nothing}
      <div class="ss-row"><ha-icon icon="mdi:cog-play"></ha-icon>
        <span>${c.shadow ? loc("Shadow — would run") : loc("Would run")}</span>
        <span class="ss-v">${c.commands && c.commands.length ? "" : loc("Holding (within range)")}</span></div>
      ${(c.commands ?? []).map((cmd) => html`<div class="ss-row would-run"><ha-icon icon="mdi:chevron-right"></ha-icon>
        <span>${ctx.devLabel(cmd.key)} <small>${jobText(cmd)}</small></span>
        <span class="ss-v">${cmd.display ?? `${cmd.output.toFixed(0)}%`}</span></div>`)}
      ${c.notes && c.notes.length
        ? html`<div class="note">${c.notes.join(" · ")}</div>` : nothing}
    </div>`;
}

function gainOverrides(ctx: AiContext): unknown {
  const o = ctx.options;
  const roles = o.value("outletRoles");
  const entries = gainLevers(ctx.attrs(), roles);
  // The controller works in °C: a temperature gain is stored per °C, shown per display degree.
  const f = isF(tUnit(ctx));
  const toShown = (v: number, metric: string): number =>
    Number((metric === "temperature" ? dCToDisp(v, f) : v).toPrecision(6));
  const toStored = (raw: string, metric: string): string =>
    raw.trim() === "" || metric !== "temperature" ? raw : String(dDispToC(Number(raw), f));
  if (!entries.length) {
    return html`<div class="note">${loc("Assign device roles in Settings to tune their gains here.")}</div>`;
  }
  const models = ctx.attrs().models ?? {};
  const gains = o.value("vpdGains");
  return html`<div class="sec-h">${loc("Device gains")}</div>
      <div class="note">${loc("A manual gain (Δmetric/min per output-%) seeds control before the model is confident and overrides a mis-learned one. Lock to keep yours; otherwise it blends toward the learned value as confidence grows.")}</div>
      ${entries.map(({ key, metric, sign }) => {
        const learned = models[metric]?.gains?.[key];
        const gk = `${key}:${metric}`;
        const ov = gains[gk];
        const wrong = !ov && !!sign && !!learned && learned * sign < 0;
        return html`<div class="toggle-row">
          <span>${ctx.devLabel(key)}
            <small>${loc(metricLabel(metric))} · ${loc("Learned")}: ${learned != null ? learned.toFixed(4) : "—"}${wrong ? html` <span class="gain-wrong">⚠ ${loc("wrong direction, not used")}</span>` : nothing}</small></span>
          <span class="daybox">
            <input type="number" step="0.001" aria-label=${`${ctx.devLabel(key)} · ${loc(metricLabel(metric))} · ${loc("Override")}`} placeholder=${loc("Override")}
              .value=${ov ? String(toShown(ov.value, metric)) : ""}
              @change=${(e: Event) => stageGain(ctx, gk, toStored((e.target as HTMLInputElement).value, metric), ov?.locked ?? false)}>
            ${toggle({ on: ov?.locked ?? false, accent: AI_ACCENT, label: loc("Lock"),
              onToggle: () => stageGain(ctx, gk, ov ? String(ov.value) : "", !(ov?.locked ?? false)) })}
          </span></div>`;
      })}`;
}

function controlBody(ctx: AiContext): unknown {
  const o = ctx.options;
  const mode = o.value("vpdMode");
  const u = tUnit(ctx);
  const f = isF(u);
  const num = (labelKey: string, name: "vpdTarget" | "vpdRhMin" | "vpdRhMax" | "vpdConfidence",
               step: string, unit: string) => html`
      <div class="toggle-row"><span>${loc(labelKey)}</span>
        <span class="daybox">
          <input type="number" step=${step} aria-label=${loc(labelKey)} .value=${String(o.value(name))}
            @change=${(e: Event) => o.stage({ [name]: Number((e.target as HTMLInputElement).value) })}>
          ${unit ? html`<span class="unit">${unit}</span>` : nothing}
        </span></div>`;
  const tt = o.value("vpdTempTarget");
  const live: AiControl | null | undefined = ctx.attrs().control;
  const lim = live?.enabled ? live.limits : undefined;
  const sp = live?.enabled ? live.setpoint : undefined;
  const fixed = (label: string, value: string, source: string | undefined) => html`
        <div class="toggle-row follow-row"><span>${loc(label)}${sourceText(source)}</span>
          <span class="follow-v">${value}</span></div>`;
  // Leaf minus air, the sign of the Calibration tab; stored as K below the air.
  const leafShown = (belowC: number): string => show1(-dCToDisp(belowC, f) || 0);
  const stored = o.value("vpdLeafOffset");
  const lo = Number.isFinite(Number(stored)) ? stored.trim() : "";
  const follows = sp && lim && (sp.source === "plan" || sp.source === "environment");
  const ttDisp = tt === "" ? "" : show1(cToDisp(Number(tt), f));
  return html`
      <div class="sec-h">${loc("VPD control")}</div>
      <div class="note set-note">${loc("Experimental and observe-only: it shows what it would do but never actuates until you turn Shadow off — and even then only when the model is confident and the integration's \"Allow device control\" is on.")}</div>
      <div class="toggle-row"><span>${loc("Mode")}</span>
        <select aria-label=${loc("Mode")} .value=${liveValue(mode)}
          @change=${(e: Event) => o.stage({ vpdMode: (e.target as HTMLSelectElement).value as VpdMode })}>
          <option value="off" ?selected=${mode === "off"}>${loc("Off")}</option>
          <option value="temp_priority" ?selected=${mode === "temp_priority"}>${loc("Temp-priority")}</option>
          <option value="joint" ?selected=${mode === "joint"}>${loc("Balanced")}</option>
        </select>
      </div>
      ${mode === "off" ? nothing : html`
        ${num("Target VPD", "vpdTarget", "0.1", "kPa")}
        <div class="toggle-row"><span>${loc("Leaf offset")}
          <small>${loc("— + warmer, − cooler than air; blank uses Calibration")}</small></span>
          <span class="daybox">
            <input type="number" step="0.5" aria-label=${loc("Leaf offset")}
              placeholder=${lim?.leaf_source === "calibration" ? leafShown(lim.leaf_offset) : "0"}
              .value=${lo === "" ? "" : leafShown(Number(lo))}
              @change=${(e: Event) => {
                const raw = (e.target as HTMLInputElement).value.trim();
                o.stage({ vpdLeafOffset: raw === "" ? "" : String(-dDispToC(Number(raw), f) || 0) });
              }}>
            <span class="unit">${u}</span>
          </span></div>
        <div class="toggle-row"><span>${loc("Temperature target")}
          <small>${loc("— blank follows the plan")}</small></span>
          <span class="daybox">
            <input type="number" step="0.5" aria-label=${loc("Temperature target")} placeholder=${follows ? show1(cToDisp(sp.temp_c, f)) : loc("follow the plan")}
              .value=${ttDisp}
              @change=${(e: Event) => {
                const raw = (e.target as HTMLInputElement).value.trim();
                o.stage({ vpdTempTarget: raw === "" ? "" : show1(dispToC(Number(raw), f)) });
              }}>
            <span class="unit">${u}</span>
          </span></div>
        ${follows ? fixed("Temperature range", `${show1(cToDisp(sp.temp_c - lim.temp_dead, f))} – ${
          show1(cToDisp(sp.temp_c + lim.temp_dead, f))} ${u}`, sp.source) : nothing}
        ${lim && lim.rh_source !== "manual"
          ? fixed("Humidity range", `${show1(lim.rh_min)} – ${show1(lim.rh_max)} %`, lim.rh_source)
          : html`${num("Minimum humidity", "vpdRhMin", "1", "%")}
        ${num("Maximum humidity", "vpdRhMax", "1", "%")}`}
        ${num("Confidence threshold", "vpdConfidence", "0.05", "")}
        ${toggleRow(loc("Shadow mode (recommend only)"), o.value("vpdShadow"), AI_ACCENT,
          () => o.stage({ vpdShadow: !o.value("vpdShadow") }))}
        ${toggleRow(loc("Allow AI to control devices"), o.value("vpdAllow"), AI_ACCENT,
          () => o.stage({ vpdAllow: !o.value("vpdAllow") }))}
        <div class="sec-h">${loc("Live state")}</div>
        ${liveState(ctx)}
        ${gainOverrides(ctx)}`}
      ${commitBar(AI_ACCENT, o.dirty(), () => void o.apply(), () => o.discard(), "apply-bar")}`;
}

export function renderControl(ctx: AiContext): unknown {
  const list = ctx.sensors();
  const active = ctx.activePanel();
  const noData = ctx.noPanelData();
  const panels = list.map((s) => s.panel);
  if (noData) panels.unshift(active);
  return html`<div class="set">
      ${panels.length > 1 ? html`
        <div class="toggle-row"><span>${loc("Panel")}</span>
          <select aria-label=${loc("Panel")} @change=${(e: Event) => {
            ctx.panel = (e.target as HTMLSelectElement).value;
            ctx.requestUpdate();
          }}>
            ${panels.map((p) => html`<option value=${p} ?selected=${p === active}>${p}</option>`)}
          </select>
        </div>` : nothing}
      ${noData ? noPanelDataNote(ctx) : controlBody(ctx)}
    </div>`;
}

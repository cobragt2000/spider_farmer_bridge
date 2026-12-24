// The Settings tab: every choice about the picture. The picture stays in view above
// the form and follows every change; the card saves a moment later.
import { html, nothing, type TemplateResult } from "lit";
import { live } from "lit/directives/live.js";
import { currentLanguage, loc } from "../../core/i18n";
import { PPFD_LIGHTS } from "../ppfd/lights";
import { ppfdGrouped } from "../ppfd/model";
import { DECORS, decorNext, decorOn, type Decor, type Holiday } from "./decor";
import { isHidden, loadName, type Device, type Equipment } from "./equipment";
import { inCups } from "./layout";
import {
  BASES, DUCT_KINDS, FAN_KINDS, LOAD_KINDS, MAX_CHANNELS, MAX_EXTRAS, MAX_PLANTS, newExtraId, PLANT_KINDS, POT_COLORS, POT_KINDS, QUALITIES, SYSTEMS, TANK_KINDS, TENT_PRESETS, TENT_STYLES,
  type BaseKind, type DuctKind, type ExtraSetting, type FanKind, type LoadKind, type OutletSetting, type PlantKind, type PotColor, type PotKind, type Quality, type Settings, type System, type TankKind, type TentStyle,
} from "./settings";

/** Readings of the water. */
export type Reading = "level" | "ph" | "ec" | "temp";

export interface SettingsHost {
  settings: Settings;
  eq: Equipment;
  metric: boolean;
  /** ISO code of the country set in Home Assistant, "" = none. */
  country: string;
  /** Number of plants drawn now. */
  plants: number;
  /** Channels drawn now (NFT). */
  channels: number;
  /** Entities that can be linked to an extra device or a reading of the water, by kind. */
  entities(kind: LoadKind | Reading): { id: string; name: string }[];
  change(edit: (s: Settings) => void): void;
  resetAll(): void;
}

const styleName = (k: TentStyle): string => (k === "dark" ? loc("Black tent") : k === "light" ? loc("White tent") : loc("No tent (open room)"));
export function systemName(k: System): string {
  switch (k) {
    case "pots": return loc("Pots (soil, coco, rockwool)");
    case "valve": return loc("Self-filling pots (no pump)");
    case "dwc": return loc("Bubble buckets (DWC)");
    case "rdwc": return loc("Connected buckets (RDWC)");
    case "nft": return loc("Channels (NFT)");
    case "flood": return loc("Flood table (ebb and flow)");
    case "raft": return loc("Floating raft");
    default: return loc("Mist box (aeroponics)");
  }
}
const plantName = (k: PlantKind): string =>
  k === "flower" ? loc("Flowering plant") : k === "veg" ? loc("Leafy plant (vegetative)") : k === "tomato" ? loc("Tomato") : k === "lettuce" ? loc("Lettuce / herbs")
    : k === "seedling" ? loc("Seedling") : loc("Empty pot");
const potName = (k: PotKind): string =>
  k === "fabric" ? loc("Fabric pot") : k === "plastic" ? loc("Round plastic pot") : k === "square" ? loc("Square pot") : k === "bucket" ? loc("Bucket with lid") : loc("Rockwool block");
const colorName = (k: PotColor): string => (k === "black" ? loc("Black") : k === "beige" ? loc("Beige") : loc("White"));
const ductName = (k: DuctKind): string => (k === "black" ? loc("Black") : k === "quiet" ? loc("Black, soundproof") : loc("Silver (aluminium)"));
const baseName = (k: BaseKind): string => (k === "none" ? loc("On the floor") : k === "tray" ? loc("Drip tray") : loc("Grow table"));
const tankName = (k: TankKind): string =>
  k === "box" ? loc("Clear tank") : k === "drum" ? loc("Barrel") : k === "can" ? loc("Canister") : k === "bucket" ? loc("Bucket") : loc("Caged tank (IBC)");
const fanName = (k: FanKind): string =>
  k === "clip" ? loc("Swinging clip fan, 15 cm (6 in)") : k === "clip20" ? loc("Swinging clip fan, 20 cm (8 in)") : k === "mini" ? loc("Small clip fan") : k === "axial" ? loc("Axial fan (square)")
    : k === "wall" ? loc("Wall fan") : k === "pedestal" ? loc("Pedestal fan") : k === "tower" ? loc("Tower fan") : k === "box" ? loc("Box fan") : loc("Floor fan");
const qualityName = (k: Quality): string => (k === "auto" ? loc("Automatic") : k === "low" ? loc("Simple (slow devices)") : loc("Always full"));

export function holidayName(h: Holiday): string {
  switch (h) {
    case "newyear": return loc("New Year");
    case "lunar": return loc("Lunar New Year");
    case "valentine": return loc("Valentine's Day");
    case "patrick": return loc("St. Patrick's Day");
    case "easter": return loc("Easter");
    case "eid": return loc("Eid al-Fitr");
    case "halloween": return loc("Halloween");
    case "dead": return loc("Day of the Dead");
    case "diwali": return loc("Diwali");
    default: return loc("Christmas");
  }
}
const decorName = (k: Decor): string => (k === "none" ? loc("Off") : k === "auto" ? loc("Automatic (by date)") : holidayName(k));
/** What "automatic" shows today, or what comes next and when. */
function decorNote(country: string): string {
  const now = new Date(), today = decorOn("auto", now, country), next = decorNext(now, country);
  if (today) return loc("Today: {name}", { name: holidayName(today) });
  return next ? loc("Nothing today. Next: {name}, from {date}", { name: holidayName(next.name), date: next.date.toLocaleDateString(currentLanguage(), { day: "numeric", month: "long" }) }) : "";
}

const value = (e: Event): string => (e.target as HTMLInputElement).value;
const checked = (e: Event): boolean => (e.target as HTMLInputElement).checked;

function select<T extends string>(label: string, now: string, list: readonly { v: T; t: string }[], set: (v: T) => void): TemplateResult {
  return html`<label class="f"><span>${label}</span><select .value=${live(now)} @change=${(e: Event) => set(value(e) as T)}>
    ${list.map((o) => html`<option value=${o.v} ?selected=${o.v === now}>${o.t}</option>`)}</select></label>`;
}
const opts = <T extends string>(list: readonly T[], name: (k: T) => string): { v: T; t: string }[] => list.map((v) => ({ v, t: name(v) }));
const check = (label: string, on: boolean, set: (v: boolean) => void): TemplateResult =>
  html`<label class="f chk"><input type="checkbox" .checked=${live(on)} @change=${(e: Event) => set(checked(e))}><span>${label}</span></label>`;

/** A length in cm shown in the user's units. */
export function lengthSlider(label: string, cm: number, lo: number, hi: number, metric: boolean, set: (cm: number) => void): TemplateResult {
  const show = (v: number) => (metric ? `${Math.round(v)} cm` : `${Math.round(v / 2.54)} in`);
  const k = metric ? 1 : 2.54;
  return html`<label class="f sl"><span>${label}</span>
    <input type="range" min=${Math.ceil(lo / k)} max=${Math.floor(hi / k)} step="1" .value=${live(String(Math.round(cm / k)))}
      @input=${(e: Event) => set(Number(value(e)) * k)}><b>${show(cm)}</b></label>`;
}
const slider = (label: string, v: number, lo: number, hi: number, step: number, text: string, set: (v: number) => void): TemplateResult =>
  html`<label class="f sl"><span>${label}</span><input type="range" min=${lo} max=${hi} step=${step} .value=${live(String(v))} @input=${(e: Event) => set(Number(value(e)))}><b>${text}</b></label>`;

function lightOptions(now: string, auto: string): TemplateResult {
  return html`<option value="" ?selected=${!now}>${auto}</option>
    ${ppfdGrouped().map((g) => html`<optgroup label=${loc(g.label)}>${g.models.map((m) => html`<option value=${m} ?selected=${m === now}>${PPFD_LIGHTS[m].name} · ${PPFD_LIGHTS[m].watts} W</option>`)}</optgroup>`)}`;
}

/** Devices with their own checkbox; outlets, tank and plants have their own settings. */
const LISTED: readonly Device["kind"][] = ["light", "fan", "blower", "heater", "humidifier", "dehumidifier", "air", "ppfd", "panel", "strip", "station", "camera"];

export function renderSettings(h: SettingsHost): TemplateResult {
  const s = h.settings, m = h.metric, t = s.tent, p = s.plants, set = h.change;
  const preset = TENT_PRESETS.findIndex(([w, d, q]) => w === t.w && d === t.d && q === t.h);
  const size = ([w, d, q]: readonly [number, number, number]) => (m ? `${w} × ${d} × ${q} cm` : [w, d, q].map((v) => (v / 30.48).toFixed(1)).join(" × ") + " ft");
  const found = h.eq.devices.filter((d) => LISTED.includes(d.kind)), there = h.eq.devices.filter((d) => !isHidden(s, d));
  const lights = there.filter((d) => d.kind === "light"), fans = there.filter((d) => d.kind === "fan" || d.load === "fan"), exhausts = there.filter((d) => d.kind === "blower" || d.load === "exhaust");
  const strips = h.eq.devices.filter((d) => d.outlets);
  const probes = h.eq.devices.filter((d) => d.kind === "soil").length;
  const cups = inCups(p.system), bucket = p.system === "dwc" || p.system === "rdwc", stand = p.system === "nft" || p.system === "flood";
  return html`<div class="set">
    <h4>${loc("Tent")}</h4>
    ${select(loc("Size"), String(preset), [...TENT_PRESETS.map((x, i) => ({ v: String(i), t: size(x) })), { v: "-1", t: loc("Custom") }], (v) => {
      const x = TENT_PRESETS[Number(v)];
      if (x) set((n) => { [n.tent.w, n.tent.d, n.tent.h] = x; });
    })}
    ${lengthSlider(loc("Width"), t.w, 40, 600, m, (v) => set((n) => { n.tent.w = v; }))}
    ${lengthSlider(loc("Depth"), t.d, 40, 600, m, (v) => set((n) => { n.tent.d = v; }))}
    ${lengthSlider(loc("Height"), t.h, 60, 400, m, (v) => set((n) => { n.tent.h = v; }))}
    ${select(loc("Look"), t.style, opts(TENT_STYLES, styleName), (v) => set((n) => { n.tent.style = v; }))}

    <h4>${loc("Plants")}</h4>
    ${select(loc("Growing system"), p.system, opts(SYSTEMS, systemName), (v) => set((n) => { n.plants.system = v; }))}
    ${p.system === "pots" || p.system === "valve" ? nothing : html`<div class="note">${loc("Bubbles and water move while your air pump and water pump run. Choose them under Outlets or Other devices.")}</div>`}
    ${slider(loc("Number of plants"), p.count, 0, MAX_PLANTS, 1, p.count ? String(p.count) : loc("Auto ({n})", { n: h.plants }), (v) => set((n) => { n.plants.count = v; }))}
    ${probes && !cups ? html`<div class="note">${loc("Automatic draws one plant per soil probe. Drag plants to where they really stand with Arrange.")}</div>` : nothing}
    ${select(loc("Plant"), p.kind, opts(PLANT_KINDS, plantName), (v) => set((n) => { n.plants.kind = v; }))}
    ${p.kind === "flower" || p.kind === "veg" ? check(loc("Flat canopy (topped / netted)"), p.flat, (v) => set((n) => { n.plants.flat = v; })) : nothing}
    ${p.kind === "none" ? nothing : lengthSlider(loc("Plant height"), p.height, 5, 250, m, (v) => set((n) => { n.plants.height = v; n.plants.heights = {}; }))}
    ${p.kind === "flower" || p.kind === "tomato" ? html`
      ${check(loc("Ripeness follows the planting plan"), p.stage < 0, (v) => set((n) => { n.plants.stage = v ? -1 : 50; }))}
      ${p.stage >= 0 ? slider(loc("Ripeness"), p.stage, 0, 100, 5, `${p.stage} %`, (v) => set((n) => { n.plants.stage = v; })) : nothing}` : nothing}
    ${p.system === "nft" ? slider(loc("Channels"), p.channels, 0, MAX_CHANNELS, 1, p.channels ? String(p.channels) : loc("Auto ({n})", { n: h.channels }), (v) => set((n) => { n.plants.channels = v; })) : nothing}
    ${cups || bucket ? nothing : select(loc("Pot"), p.pot, opts(POT_KINDS, potName), (v) => set((n) => { n.plants.pot = v; }))}
    ${cups || bucket || !["fabric", "plastic", "square"].includes(p.pot) ? nothing : select(loc("Pot color"), p.color, opts(POT_COLORS, colorName), (v) => set((n) => { n.plants.color = v; }))}
    ${cups ? nothing : slider(bucket ? loc("Bucket size") : loc("Pot size"), p.litres, 1, 60, 1, m ? `${Math.round(p.litres)} L` : `${(p.litres / 3.785).toFixed(1)} gal`, (v) => set((n) => { n.plants.litres = v; }))}
    ${stand ? nothing : select(loc("Standing"), cups && p.base === "tray" ? "none" : p.base, opts(cups ? BASES.filter((x) => x !== "tray") : BASES, baseName), (v) => set((n) => { n.plants.base = v; }))}
    ${stand || p.base === "table" ? lengthSlider(p.system === "nft" ? loc("Stand height") : loc("Table height"), p.baseHeight, 10, 150, m, (v) => set((n) => { n.plants.baseHeight = v; })) : nothing}
    ${check(loc("Support net"), p.net, (v) => set((n) => { n.plants.net = v; }))}
    ${p.net ? lengthSlider(loc("Net height"), p.netHeight, 10, Math.max(20, t.h - 12), m, (v) => set((n) => { n.plants.netHeight = v; })) : nothing}

    ${found.length ? html`<h4>${loc("Devices found")}</h4>
      <div class="note">${loc("Ports with nothing plugged in are left out. Tick what should be in the picture.")}</div>
      <div class="two">${found.map((d) => check(d.name, !isHidden(s, d), (v) => set((n) => {
        n.hidden = n.hidden.filter((x) => x !== d.id); n.shown = n.shown.filter((x) => x !== d.id);
        if (!v && !d.absent) n.hidden.push(d.id); else if (v && d.absent) n.shown.push(d.id);
      })))}</div>` : nothing}

    ${lights.length ? html`<h4>${loc("Lights")}</h4>
      <label class="f"><span>${loc("Light model")}</span><select @change=${(e: Event) => { const v = value(e); set((n) => { n.light.model = v; n.light.models = {}; }); }}>
        ${lightOptions(s.light.model, loc("By tent size"))}</select></label>
      ${lights.length > 1 ? lights.map((d) => html`<label class="f sub"><span>${d.name}</span><select @change=${(e: Event) => { const v = value(e); set((n) => { if (v) n.light.models[d.id] = v; else delete n.light.models[d.id]; }); }}>
        ${lightOptions(s.light.models[d.id] ?? "", loc("Same as above"))}</select></label>`) : nothing}
      ${check(loc("Light height automatic"), s.light.height === 0, (v) => set((n) => { n.light.height = v ? 0 : Math.round(t.h - 45); }))}
      ${s.light.height > 0 ? lengthSlider(loc("Light height (from the floor)"), s.light.height, 20, t.h - 8, m, (v) => set((n) => { n.light.height = v; })) : nothing}` : nothing}

    ${fans.length || exhausts.length ? html`<h4>${loc("Air")}</h4>
      ${fans.map((d) => select(d.name, s.fans[d.id] ?? "clip", opts(FAN_KINDS, fanName), (v) => set((n) => { n.fans[d.id] = v; delete n.pos[d.id]; })))}
      ${exhausts.length ? html`${check(loc("Carbon filter on the exhaust fan"), s.filter, (v) => set((n) => { n.filter = v; }))}${check(loc("Duct on the exhaust fan"), !exhausts.every((d) => s.hidden.includes(`duct:${d.id}`)), (v) => set((n) => {
        n.hidden = n.hidden.filter((x) => !x.startsWith("duct:")).concat(v ? [] : exhausts.map((d) => `duct:${d.id}`));
      }))}
        ${exhausts.every((d) => s.hidden.includes(`duct:${d.id}`)) ? nothing : select(loc("Duct"), s.duct, opts(DUCT_KINDS, ductName), (v) => set((n) => { n.duct = v; }))}` : nothing}` : nothing}

    ${strips.length ? html`<h4>${loc("Outlets")}</h4>
      <div class="note">${loc("What is plugged in? “Automatic” goes by the outlet's name and mode.")}</div>
      ${strips.map((d) => outletRows(h, d))}` : nothing}

    <h4>${loc("Water tank")}</h4>
    ${select(loc("Show"), s.tank.show, [{ v: "auto", t: loc("Automatic") }, { v: "yes", t: loc("Always") }, { v: "no", t: loc("Never") }] as const, (v) => set((n) => { n.tank.show = v; }))}
    ${s.tank.show === "no" ? nothing : html`
      ${select(loc("Tank"), s.tank.kind, opts(TANK_KINDS, tankName), (v) => set((n) => { n.tank.kind = v; }))}
      ${slider(loc("Volume"), s.tank.litres, 5, 300, 5, m ? `${Math.round(s.tank.litres)} L` : `${Math.round(s.tank.litres / 3.785)} gal`, (v) => set((n) => { n.tank.litres = v; }))}
      ${p.system === "pots" && p.base !== "none" ? check(loc("Drain water flows back into the tank"), s.tank.back, (v) => set((n) => { n.tank.back = v; })) : nothing}`}

    <h4>${loc("Water readings")}</h4>
    <div class="note">${loc("Link the sensors of your water, of any brand. Their values appear in the picture.")}</div>
    ${entitySelect("pH", s.tank.ph, h.entities("ph"), (v) => set((n) => { n.tank.ph = v; }))}
    ${entitySelect(loc("EC"), s.tank.ec, h.entities("ec"), (v) => set((n) => { n.tank.ec = v; }))}
    ${entitySelect(loc("Water temperature"), s.tank.temp, h.entities("temp"), (v) => set((n) => { n.tank.temp = v; }))}
    ${entitySelect(loc("Level sensor (%)"), s.tank.level, h.entities("level"), (v) => set((n) => { n.tank.level = v; }))}

    <h4>${loc("Other devices")}</h4>
    <div class="note">${loc("Add anything that is not a Spider Farmer device and link it to its Home Assistant entity.")}</div>
    ${s.extras.map((x) => extraRow(h, x))}
    ${s.extras.length < MAX_EXTRAS ? select(loc("Add a device"), "", [{ v: "", t: loc("Choose …") }, ...opts(LOAD_KINDS, loadName)] as { v: string; t: string }[], (v) => {
      if (v) set((n) => { n.extras.push({ id: newExtraId(), kind: v as LoadKind, entity: "", name: "" }); });
    }) : nothing}

    <h4>${loc("Holiday decorations")}</h4>
    ${select(loc("Decorate for"), s.decor, opts(DECORS, decorName), (v) => set((n) => { n.decor = v; }))}
    ${s.decor === "auto" ? html`<div class="note">${decorNote(h.country)}</div>` : nothing}

    <h4>${loc("Display")}</h4>
    ${check(loc("Labels"), s.labels, (v) => set((n) => { n.labels = v; }))}
    ${check(loc("Moving air"), s.air, (v) => set((n) => { n.air = v; }))}
    ${select(loc("Quality"), s.quality, opts(QUALITIES, qualityName), (v) => set((n) => { n.quality = v; }))}
    ${s.hidden.length ? html`<button class="btn" @click=${() => set((n) => { n.hidden = []; })}>${loc("Show hidden items ({n})", { n: s.hidden.length })}</button>` : nothing}
    ${Object.keys(s.pos).length ? html`<button class="btn" @click=${() => set((n) => { n.pos = {}; })}>${loc("Put everything back in place")}</button>` : nothing}
    <button class="btn" @click=${() => h.resetAll()}>${loc("Reset all settings")}</button>
  </div>`;
}

function entitySelect(label: string, now: string, list: { id: string; name: string }[], set: (v: string) => void): TemplateResult {
  const known = !now || list.some((e) => e.id === now);
  return select(label, now, [{ v: "", t: loc("— none —") }, ...(known ? [] : [{ v: now, t: now }]), ...list.map((e) => ({ v: e.id, t: e.name }))], set);
}

/** Systems in which each pump can water some plants and not others. */
const ONE_BY_ONE: readonly System[] = ["pots", "valve", "dwc"];

function outletRows(h: SettingsHost, strip: Device): TemplateResult {
  const set = h.change;
  return html`<div class="grp"><div class="gh">${strip.name}</div>
    ${(strip.outlets ?? []).map((o) => {
      const key = `${strip.slot}:${o.n}`, cur: OutletSetting = h.settings.outlets[key] ?? { kind: "auto", pots: [] };
      const load = h.eq.devices.find((d) => d.id === `load:${key}`);
      const auto = cur.kind === "auto" && load?.load ? `${loc("Automatic")}: ${loadName(load.load)}` : loc("Automatic");
      const edit = (f: (x: OutletSetting) => void) => set((n) => { const x = n.outlets[key] ?? { kind: "auto", pots: [] }; f(x); n.outlets[key] = x; });
      return html`${select(o.name, cur.kind, [{ v: "auto", t: auto }, { v: "none", t: loc("Nothing / do not show") }, ...opts(LOAD_KINDS, loadName)] as { v: OutletSetting["kind"]; t: string }[],
        (v) => edit((x) => { x.kind = v; }))}
        ${load?.load === "pump" && ONE_BY_ONE.includes(h.settings.plants.system) ? html`<div class="f pots"><span>${loc("Waters plant")}</span><span class="chips">
          ${Array.from({ length: h.plants }, (_, i) => i + 1).map((n) => {
            const on = cur.pots.includes(n) || (!cur.pots.length && (!load.pots?.length || load.pots.includes(n)));
            return html`<button class="chip ${on ? "on" : ""}" aria-pressed=${on ? "true" : "false"} @click=${() => edit((x) => {
              const all = Array.from({ length: h.plants }, (_q, i) => i + 1), was = x.pots.length ? x.pots : load.pots?.length ? load.pots : all;
              const next = on ? was.filter((q) => q !== n) : [...was, n];
              x.pots = (next.length ? next : [n]).sort((a, b) => a - b);
            })}>${n}</button>`;
          })}</span></div>` : nothing}`;
    })}</div>`;
}

function extraRow(h: SettingsHost, x: ExtraSetting): TemplateResult {
  const edit = (f: (q: ExtraSetting) => void) => h.change((n) => { const q = n.extras.find((e) => e.id === x.id); if (q) f(q); });
  return html`<div class="grp"><div class="gh">${x.name || loadName(x.kind)}
      <button class="btn sm" @click=${() => h.change((n) => { n.extras = n.extras.filter((e) => e.id !== x.id); delete n.pos[`extra:${x.id}`]; n.hidden = n.hidden.filter((q) => q !== `extra:${x.id}`); })}>${loc("Remove")}</button></div>
    <label class="f"><span>${loc("Name")}</span><input type="text" maxlength="40" .value=${live(x.name)} @change=${(e: Event) => { const v = value(e).trim(); edit((q) => { q.name = v; }); }}></label>
    ${entitySelect(loc("Entity"), x.entity, h.entities(x.kind), (v) => edit((q) => { q.entity = v; }))}</div>`;
}

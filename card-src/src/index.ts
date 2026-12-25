// Bundle entry: defines every card and editor element (guarded, so a second
// load does not throw), registers the card-picker entries (de-duplicated by
// type), runs the cold-load self-heal and brings an outdated page up to date.
// Tags and picker entries are the external contract; a variant build appends its
// suffix to every tag (core/variant.ts).
import { loc, setLanguage } from "./core/i18n";
import { PICKER_LABEL, tag } from "./core/variant";
import { SpiderFarmerCard } from "./cards/tent/card";
import { SpiderFarmerCardEditor } from "./cards/tent/editor";
import { SpiderLightCard } from "./cards/light/card";
import { SpiderLightCardEditor } from "./cards/light/editor";
import { SpiderPpfdCard } from "./cards/ppfd/card";
import { SpiderPpfdCardEditor } from "./cards/ppfd/editor";
import { SpiderTimelapseCard } from "./cards/timelapse/card";
import { SpiderTimelapseCardEditor } from "./cards/timelapse/editor";
import { SpiderAiStatsCard } from "./cards/ai/card";
import { SpiderAiStatsCardEditor } from "./cards/ai/editor";
import { SpiderTent3dCard } from "./cards/tent3d/card";
import { SpiderTent3dCardEditor } from "./cards/tent3d/editor";
import { selfHeal } from "./self-heal";
import { stayCurrent } from "./stay-current";

// Replaced with package.json's version by the build (rollup replace).
const CARD_VERSION = "__CARD_VERSION__";

export const ELEMENTS: [string, CustomElementConstructor][] = [
  [tag("spider-ai-card"), SpiderAiStatsCard],
  [tag("spider-ai-card-editor"), SpiderAiStatsCardEditor],
  [tag("spider-light-card-editor"), SpiderLightCardEditor],
  [tag("spider-ppfd-card-editor"), SpiderPpfdCardEditor],
  [tag("spider-farmer-card"), SpiderFarmerCard],
  [tag("spider-timelapse-card"), SpiderTimelapseCard],
  [tag("spider-timelapse-card-editor"), SpiderTimelapseCardEditor],
  [tag("spider-farmer-card-editor"), SpiderFarmerCardEditor],
  [tag("spider-light-card"), SpiderLightCard],
  [tag("ppfd-3d-card"), SpiderPpfdCard],
  [tag("spider-tent-3d-card"), SpiderTent3dCard],
  [tag("spider-tent-3d-card-editor"), SpiderTent3dCardEditor],
];

export function defineAll(): void {
  for (const [name, ctor] of ELEMENTS) {
    if (!customElements.get(name)) {
      try {
        customElements.define(name, ctor);
      } catch {
        /* raced with another copy — already defined */
      }
    }
  }
}
defineAll();

interface PickerEntry { type: string; name: string; description: string; preview: boolean; documentationURL: string }
const DOCS = "https://github.com/cobragt2000/spider_farmer_bridge";
export const PICKER: PickerEntry[] = [
  { type: tag("spider-farmer-card"), name: "Spider Farmer Card", description: "Tent overview + config for the Spider Farmer Bridge integration", preview: true, documentationURL: DOCS },
  { type: tag("spider-light-card"), name: "Spider Light Card", description: "Brightness dial, mode, and schedule for a Spider Farmer SE-series light", preview: true, documentationURL: DOCS },
  { type: tag("ppfd-3d-card"), name: "PPFD 3D Grow Light Card", description: "3D PPFD visualizer for Spider Farmer SE4500, SE5000, SF2000, SF7000 & G1000W", preview: true, documentationURL: DOCS },
  { type: tag("spider-timelapse-card"), name: "Spider Time-lapse Card", description: "Camera time-lapse for the Spider Farmer Bridge — capture, scrub, env overlay, export", preview: true, documentationURL: DOCS },
  { type: tag("spider-ai-card"), name: "Spider AI Climate Stats", description: "Adaptive-climate learning: confidence, per-metric response models, cross-coupling", preview: true, documentationURL: DOCS },
  { type: tag("spider-tent-3d-card"), name: "Spider Tent 3D Card", description: "Your whole tent in 3D, live: lights, fans, climate, watering, probes and strips", preview: true, documentationURL: DOCS },
];

const w = window as unknown as { customCards?: PickerEntry[] };
const cards: PickerEntry[] = (w.customCards = w.customCards || []);
/** Is this the first copy of the cards on the page? If not, the elements in use are the first one's. */
const first = !cards.some((c) => c && c.type === PICKER[0].type);
// Picker names/descriptions in the frontend's language (HA sets <html lang>).
setLanguage({ language: (typeof document !== "undefined" && document.documentElement.lang) || "en" });
for (const def of PICKER) {
  if (!cards.some((c) => c && c.type === def.type)) {
    cards.push({ ...def, name: loc(def.name) + PICKER_LABEL, description: loc(def.description) });
  }
}

console.info(
  `%c SPIDER-FARMER-CARD %c v${CARD_VERSION} `,
  "color:#fff;background:#ff7a1a;border-radius:3px 0 0 3px;padding:2px 4px",
  "color:#ff7a1a;background:#222;border-radius:0 3px 3px 0;padding:2px 4px",
);

selfHeal(defineAll);
stayCurrent(import.meta.url, first);

// What an outlet feeds, guessed from the name its owner gave it (the languages of
// the card). Only a starting point: the Settings tab overrides it per outlet.
import type { LoadKind } from "./settings";

// Order matters: "dehumidifier" contains "humidifier", "air pump" contains "pump".
const RULES: readonly (readonly [LoadKind, RegExp])[] = [
  ["dehumidifier", /dehumid|deshumid|déshumid|deumid|entfeucht|osuszacz/],
  ["humidifier", /humidif|umidific|befeucht|luftbefeucht|nawilżacz|fogger|mister/],
  ["airpump", /air ?pump|air ?stone|aerator|bubbler|bomba de aire|aireador|oxigenador|pompe à air|bulleur|pompa (?:dell'|d')?aria|luftpumpe|belüfterstein|pompka powietrza/],
  ["chiller", /chiller|water ?cool|enfriador de agua|enfriador del agua|refroidisseur|refrigerator[ei] d|wasserkühl|chłodziark|chłodnica|chłodzenie wody/],
  // Only what clearly doses: a plain "nutrient pump" waters the plants.
  ["doser", /\bdos(?:er|ing|eus|ier|ific|at|ag)|perist|dozow|dozuj|\bph ?(?:down|up|minus|plus|[-+])/],
  ["pump", /pump|bomba|pompe|pompa|irrig|riego|arros|bewässer|nawadnia|podlewan|drip|goteo|watering|recirc|\br?dwc\b|\bnft\b|\bflood(?! ?light)/],
  ["purifier", /purif|luftreiniger|oczyszczacz/],
  ["heater", /heat|calefac|estuf|calentador|chauff|riscald|stufa|heiz|grzejnik|grzałka|radiator/],
  ["exhaust", /exhaust|extract|estrattore|abluft|blower|wyciąg|inline/],
  ["ac", /\ba\/?c\b|air ?con|aire acond|climatis|condizionator|klimaanlage|klimatyz|cooler|cooling/],
  ["co2", /\bco2\b|\bco₂\b/],
  ["camera", /camera|cámara|camara|caméra|kamera|telecamera|webcam/],
  ["fan", /\bfan\b|ventil|wentylator|lüfter/],
  ["light", /light|\bluz\b|\bluces\b|\bled\b|lamp|licht|leuchte|lumière|\bluce\b|\bluci\b|światło|\buv\b/],
];

export function guessLoad(name: string): LoadKind | null {
  const n = name.toLowerCase();
  for (const [kind, re] of RULES) if (re.test(n)) return kind;
  return null;
}

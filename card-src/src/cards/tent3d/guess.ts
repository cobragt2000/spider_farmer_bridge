// What an outlet feeds, guessed from the name its owner gave it (the languages of
// the card). Only a starting point: the Settings tab overrides it per outlet.
import type { LoadKind } from "./settings";

// Order matters: "dehumidifier" contains "humidifier", "air pump" contains "pump".
const RULES: readonly (readonly [LoadKind, RegExp])[] = [
  ["dehumidifier", /dehumid|deshumid|déshumid|deumid|entfeucht|osuszacz/],
  ["humidifier", /humidif|umidific|befeucht|luftbefeucht|nawilżacz|fogger|mister/],
  ["airpump", /air ?pump|air ?stone|aerator|bubbler|bomba de aire|aireador|oxigenador|pompe à air|bulleur|pompa (?:dell'|d')?aria|luftpumpe|belüfterstein|pompka powietrza/],
  ["sulfur", /sulfur|sulphur|azufre|soufre|schwefel|zolfo|siark/],
  ["osmosis", /osmos|ósmosis|osmoz/],
  ["waterheater", /(?:water|aquarium|tank|reservoir)[ -]?heat|calentador (?:del? )?(?:agua|acuario|dep[óo]sito|tanque)|calienta ?agua|chauffe-?eau|chauffage (?:de |d'|de l')?(?:eau|aquarium)|scalda(?:acqua|bagno)|riscaldatore (?:d'|dell'|per )?acqu|wasserheiz|wassererw|heizstab|aquarien?-?heiz|grzałka (?:do )?(?:wody|akwar)|podgrzewacz wody/],
  // What fills the tank, not what waters the plants.
  ["valve", /\btop[ -]?(?:up|off)\b|\bre-?fill|auto[ -]?fill|llenado|rellen(?:o|ado|ar)\b|remplissage|nachfüll|befüll|rabbocc|riempiment|napełniani|uzupełniani/],
  ["mixer", /\bmix(?:er|ing)\b|stirr|agitat|agitador|mezclador|mélangeur|rührwerk|mescolat|miscelat|mieszad|mieszacz/],
  ["chiller", /chiller|water ?cool|enfriador de agua|enfriador del agua|refroidisseur|refrigerator[ei] d|wasserkühl|chłodziark|chłodnica|chłodzenie wody/],
  // Only what clearly doses: a plain "nutrient pump" waters the plants.
  ["doser", /\bdos(?:er|ing|eus|ier|ific|at|ag)|perist|dozow|dozuj|\bph ?(?:down|up|minus|plus|[-+])/],
  ["pump", /pump|bomba|pompe|pompa|irrig|riego|arros|bewässer|nawadnia|podlewan|drip|goteo|watering|recirc|\br?dwc\b|\bnft\b|\bflood(?! ?light)/],
  ["purifier", /purif|luftreiniger|oczyszczacz|ozon/],
  ["heater", /heat|calefac|estuf|calentador|chauff|riscald|stufa|heiz|grzejnik|grzałka|radiator/],
  ["exhaust", /exhaust|extract|estrattore|abluft|blower|wyciąg|inline/],
  ["ac", /\ba\/?c\b|air ?con|aire acond|climatis|condizionator|klimaanlage|klimatyz|cooler|cooling/],
  ["co2", /\bco2\b|\bco₂\b/],
  ["camera", /camera|cámara|camara|caméra|kamera|telecamera|webcam/],
  ["fan", /\bfan\b|ventil|wentylator|lüfter/],
  ["uv", /steril|stéril|sterylizat/],
  ["light", /light|\bluz\b|\bluces\b|\bled\b|lamp|licht|leuchte|lumière|\bluce\b|\bluci\b|światło|\buv\b/],
  ["cloner", /\bclon(?:er|ing|ador|eur|atore)|klonownic|stecklings|esquejera|bouturage/],
  ["propagator", /propagat|propagador|germinador|semillero|anzucht|mini-?serre|germoir|germinatoio|mnożark|\bseedling/],
  ["brewer", /\bbrew|(?:compost|worm) tea|\bt[ée] de (?:compost|humus)|\bthé de compost|komposttee|\btè di compost|herbat\S* kompost/],
  ["fishfilter", /bio-?\s?filt/],
  ["feeder", /fish[ -]?(?:feed|food)|comedero|futterautomat|mangeoire|mangiatoia|karmnik/],
  ["trimmer", /\btrimm(?:er|ing)|peladora/],
  ["fishtank", /aquari|acuari|acquari|akwari|pecera|fish ?tank/],
];

export function guessLoad(name: string): LoadKind | null {
  const n = name.toLowerCase();
  for (const [kind, re] of RULES) if (re.test(n)) return kind;
  return null;
}

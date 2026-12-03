// All snapshot scenarios. Each area keeps its own file (owned by that area's module).
import type { Scenario } from "../scenario";
import settings from "./settings";
import overview from "./overview";
import devices from "./devices";
import environment from "./environment";
import outlets from "./outlets";
import logs from "./logs";
import vpdCali from "./vpd-cali";
import light from "./light";
import ppfd from "./ppfd";
import timelapse from "./timelapse";
import ai from "./ai";

export const SCENARIOS: Scenario[] = [
  ...settings, ...overview, ...devices, ...environment, ...outlets, ...logs, ...vpdCali,
  ...light, ...ppfd, ...timelapse, ...ai,
];

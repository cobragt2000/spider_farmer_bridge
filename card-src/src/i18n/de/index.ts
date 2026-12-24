// The German table: base texts plus the per-area additions.
// Later files win, so an area can replace a base translation.
import baseline from "./baseline";
import core from "./core";
import tent from "./tent";
import overview from "./overview";
import devices from "./devices";
import environment from "./environment";
import outlets from "./outlets";
import logs from "./logs";
import vpd from "./vpd";
import calibration from "./calibration";
import settings from "./settings";
import light from "./light";
import ppfd from "./ppfd";
import timelapse from "./timelapse";
import ai from "./ai";
import editors from "./editors";
import tent3d from "./tent3d";

const de: Record<string, string> = {
  ...baseline, ...core, ...tent, ...overview, ...devices, ...environment, ...outlets, ...logs,
  ...vpd, ...calibration, ...settings, ...light, ...ppfd, ...timelapse, ...ai, ...editors, ...tent3d,
};
export default de;

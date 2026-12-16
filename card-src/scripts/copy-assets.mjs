// Copies the freshly built bundle into the integration and refreshes card-version.json.
// three.min.js and its licence are committed, vendored assets under
// custom_components/sf/cards (they do not change between builds), so the build leaves
// them in place and needs no external reference tree.
import { copyFileSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..", "..");
const out = resolve(root, "custom_components/sf/cards");
mkdirSync(out, { recursive: true });
copyFileSync(resolve(here, "../dist/spider-farmer-card.js"), resolve(out, "spider-farmer-card.js"));
const pkg = JSON.parse(readFileSync(resolve(here, "../package.json"), "utf8"));
writeFileSync(resolve(out, "card-version.json"),
  JSON.stringify({ version: pkg.version, "spider-farmer-card": pkg.version }));
const size = readFileSync(resolve(out, "spider-farmer-card.js")).length;
console.log(`spider-farmer-card.js: ${size} bytes`);

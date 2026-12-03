// Copies the built bundle into the integration and places the unchanged three.js
// build (and its licence note) from the baseline beside it.
import { copyFileSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..", "..");
const out = resolve(root, "custom_components/sf/cards");
const base = resolve(root, "baseline/custom_components/sf/cards");
mkdirSync(out, { recursive: true });
copyFileSync(resolve(here, "../dist/spider-farmer-card.js"), resolve(out, "spider-farmer-card.js"));
for (const f of ["three.min.js", "LICENSE-threejs.txt"]) copyFileSync(resolve(base, f), resolve(out, f));
const pkg = JSON.parse(readFileSync(resolve(here, "../package.json"), "utf8"));
writeFileSync(resolve(out, "card-version.json"),
  JSON.stringify({ version: pkg.version, "spider-farmer-card": pkg.version }));
const size = readFileSync(resolve(out, "spider-farmer-card.js")).length;
const baseSize = readFileSync(resolve(base, "spider-farmer-card.js")).length;
console.log(`spider-farmer-card.js: ${size} bytes (baseline ${baseSize})`);

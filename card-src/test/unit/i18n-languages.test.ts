// Every language table translates what the German table translates AND the cards still use. The
// i18n test only sees texts passed to loc() literally; mode names, option lists and labels reach
// loc() through variables, so their literal must merely occur somewhere in src/. German entries
// whose text no longer occurs in src/ (sentence fragments of the original card, replaced by
// whole-sentence keys) are not required (2026-11-21: es, fr, it, pl added).
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { translationTables } from "../../src/core/i18n";

const SRC = join(__dirname, "../../src");
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return n === "i18n" ? [] : files(p);
    return p.endsWith(".ts") ? [p] : [];
  });
}
const source = files(SRC).map((f) => readFileSync(f, "utf8")).join("\n");
const used = (key: string): boolean =>
  [`"${key}"`, `'${key}'`, `\`${key}\``].some((lit) => source.includes(lit)) ||
  source.includes(JSON.stringify(key));

const PH = /\{(\w+)\}/g;
const tables = translationTables();
// German entries that equal their key ("Grow", "PPFD") need no translation: loc() falls back to the key.
const required = Object.keys(tables.de).filter((k) => tables.de[k] !== k && used(k));

describe("language tables", () => {
  it("finds the German keys still used by the cards", () => {
    expect(required.length).toBeGreaterThan(600);
  });
  for (const [lang, table] of Object.entries(tables)) {
    if (lang === "de") continue;
    it(`${lang} has every German key the cards use`, () => {
      expect(required.filter((k) => !(k in table))).toEqual([]);
    });
    it(`${lang} keeps placeholders and has no empty texts`, () => {
      const bad = Object.entries(table).filter(([k, v]) =>
        !v.trim() || [...k.matchAll(PH)].map((m) => m[1]).sort().join() !== [...v.matchAll(PH)].map((m) => m[1]).sort().join());
      expect(bad.map(([k]) => k)).toEqual([]);
    });
  }
});

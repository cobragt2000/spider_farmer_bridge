// Card translations. Keys are the English text (whole sentences; placeholders in
// {braces}); loc returns the text for the user's HA language or the English
// key itself. Sentences with inline markup use locHtml from ui/i18n-html.ts so
// translators see the whole sentence instead of fragments.
//
// Adding a language: add src/i18n/<code>/index.ts with the same keys and one
// TABLES entry below. test/unit/i18n.test.ts checks that every loc("…") text in
// src/ has an entry in every table, with the same placeholders.
import de from "../i18n/de/index";
import es from "../i18n/es/index";
import fr from "../i18n/fr/index";
import it from "../i18n/it/index";
import pl from "../i18n/pl/index";
import { hassLanguage } from "./hass";

const TABLES: Record<string, Record<string, string>> = { de, es, fr, it, pl };

let table: Record<string, string> | undefined;
let current = "";

/** Follow the user's HA language (profile setting, else the server language). */
export function setLanguage(hass: { locale?: { language?: string }; language?: string } | undefined): void {
  const lang = hassLanguage(hass);
  if (lang === current) return;
  current = lang;
  table = TABLES[lang] || TABLES[lang.split("-")[0]];
}

export function currentLanguage(): string {
  return current || "en";
}

/** Translate an English UI text; unknown texts pass through unchanged. */
export function loc(text: string, vars?: Record<string, string | number>): string {
  let out = (table && table[text]) || text;
  if (vars) out = out.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
  return out;
}

/** The raw translated template (placeholders kept) — for locHtml(). */
export function locTemplate(text: string): string {
  return (table && table[text]) || text;
}

/** All tables (tests). */
export function translationTables(): Record<string, Record<string, string>> {
  return TABLES;
}

// Every text passed to loc()/locHtml() has a German entry with the same
// {placeholders}; loc() output is never used as data.
import { describe, expect, it } from "vitest";
import { translationTables } from "../../src/core/i18n";
import { callArgs, callKeys, read, rel, sourceFiles } from "./src-scan";

const ph = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("card translations", () => {
  const files = sourceFiles().filter((f) => !f.includes("/i18n/"));
  const keys = new Map<string, string>();
  for (const f of files) {
    const src = read(f);
    for (const k of [...callKeys(src, "loc"), ...callKeys(src, "locHtml")]) if (!keys.has(k)) keys.set(k, rel(f));
  }

  it("found the loc() texts", () => {
    expect(keys.size).toBeGreaterThan(50);
  });

  for (const [lang, table] of Object.entries(translationTables())) {
    it(`${lang} covers every text with the same placeholders`, () => {
      const missing = [...keys].filter(([k]) => !(k in table)).map(([k, f]) => `${f}: ${k}`);
      expect(missing, `missing ${lang} texts`).toEqual([]);
      for (const [k, v] of Object.entries(table)) {
        expect(v.trim(), `empty text for ${k}`).not.toBe("");
        expect(ph(v), `placeholders differ for ${k}`).toEqual(ph(k));
      }
    });
  }

  it("never uses translated text as data", () => {
    const bad: string[] = [];
    for (const f of files) {
      const src = read(f);
      const line = (pos: number) => `${rel(f)}:${src.slice(0, pos).split("\n").length}`;
      for (const m of src.matchAll(/\bvalue="?\$\{\s*loc\(/g)) bad.push(`${line(m.index!)} value`);
      for (const m of src.matchAll(/(?:===|!==|==|!=)\s*loc\(/g)) bad.push(`${line(m.index!)} compared`);
      for (const m of src.matchAll(/\bloc\(/g)) {
        const { end } = callArgs(src, m.index! + m[0].length);
        if (/^\s*(?:===|!==|==|!=)/.test(src.slice(end + 1))) bad.push(`${line(m.index!)} compared`);
      }
      for (const fn of ["callService", "call", "sendMessagePromise", "setRaw", "setItem", "stage", "set"]) {
        for (const m of src.matchAll(new RegExp(`\\.${fn}\\(`, "g"))) {
          const { args } = callArgs(src, m.index! + m[0].length);
          if (fn === "stage" || fn === "set") {
            // options.stage({ x: loc(…) }) / options.set("x", loc(…))
            if (args.some((a) => /\bloc\(/.test(a) && !/=>/.test(a))) bad.push(`${line(m.index!)} ${fn}`);
          } else if (args.some((a) => /\bloc\(/.test(a))) bad.push(`${line(m.index!)} ${fn}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });
});

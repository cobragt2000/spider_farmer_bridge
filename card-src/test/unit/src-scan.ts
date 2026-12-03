// Helpers to scan the TypeScript sources for the i18n coverage checks.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "../../src");

export function sourceFiles(dir = SRC): string[] {
  const out: string[] = [];
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) out.push(...sourceFiles(p));
    else if (p.endsWith(".ts")) out.push(p);
  }
  return out;
}
export const rel = (p: string) => relative(SRC, p);

function jsString(raw: string, quote: string): string {
  if (quote === "'") raw = raw.replace(/\\'/g, "'").replace(/(?<!\\)"/g, '\\"');
  return JSON.parse(`"${raw}"`) as string;
}

/** String literals in the first argument of every `name(` call (both ?: branches). */
export function callKeys(src: string, name = "loc"): Set<string> {
  const keys = new Set<string>();
  const re = new RegExp(`\\b${name}\\(`, "g");
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    let i = m.index + m[0].length, depth = 1, argEnd: number | null = null, quote: string | null = null, start = 0;
    const lits: [number, string][] = [];
    while (i < src.length && depth) {
      const c = src[i];
      if (quote) {
        if (c === "\\") { i += 2; continue; }
        if (c === quote) {
          if (quote !== "`") lits.push([start, jsString(src.slice(start + 1, i), quote)]);
          quote = null;
        }
      } else if (c === '"' || c === "'" || c === "`") { quote = c; start = i; }
      else if ("([{".includes(c)) depth++;
      else if (")]}".includes(c)) depth--;
      else if (c === "," && depth === 1 && argEnd === null) argEnd = i;
      i++;
    }
    const end = argEnd ?? i;
    for (const [pos, t] of lits) if (pos < end) keys.add(t);
  }
  return keys;
}

/** Top-level argument texts of the call whose "(" ends at index i. */
export function callArgs(src: string, i: number): { args: string[]; end: number } {
  let depth = 1, quote: string | null = null, start = i, j = i;
  const args: string[] = [];
  while (j < src.length) {
    const c = src[j];
    if (quote) {
      if (c === "\\") { j += 2; continue; }
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'" || c === "`") quote = c;
    else if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) {
      depth--;
      if (depth === 0) { args.push(src.slice(start, j)); return { args, end: j }; }
    } else if (c === "," && depth === 1) { args.push(src.slice(start, j)); start = j + 1; }
    j++;
  }
  return { args, end: j };
}

/** Source text with comment lines and block comments blanked (line numbers kept). */
export function read(p: string): string {
  return readFileSync(p, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "))
    .replace(/^\s*\/\/.*$/gm, (c) => " ".repeat(c.length));
}

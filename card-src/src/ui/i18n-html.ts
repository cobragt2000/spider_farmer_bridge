// Translate a whole sentence that contains inline markup:
// locHtml("Colour a reading that's {within} its limits.", { within: html`<span …>${loc("within")}</span>` })
// The table holds the full sentence, so word order can change per language.
import { html } from "lit";
import { locTemplate } from "../core/i18n";

export function locHtml(key: string, parts: Record<string, unknown> = {}): unknown {
  const tpl = locTemplate(key);
  const out: unknown[] = [];
  let last = 0;
  tpl.replace(/\{(\w+)\}/g, (m, name: string, offset: number) => {
    out.push(tpl.slice(last, offset));
    out.push(name in parts ? parts[name] : m);
    last = offset + m.length;
    return m;
  });
  out.push(tpl.slice(last));
  return html`${out}`;
}

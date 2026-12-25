// Cold-load self-heal. On a cache-cold refresh HA can
// build a view's cards before this module has registered its elements and then
// shows a "Configuration error" card. Ensure our elements are defined and nudge
// any error card that is one of ours with `ll-rebuild`. Runs a few short passes
// (~3 s) and stops.
// The element list now includes spider-ppfd-card-editor.
import { tag } from "./core/variant";

export const OUR_TAGS = ["spider-farmer-card", "spider-light-card", "ppfd-3d-card", "spider-timelapse-card", "spider-ai-card", "spider-tent-3d-card"].map(tag);
const OUR_TYPES = new Set([...OUR_TAGS, ...OUR_TAGS.map((t) => `custom:${t}`)]);

/** Every element that matches, looking into shadow roots. */
export function findAll(selector: string): Element[] {
  const found: Element[] = [];
  const seen = new Set<Document | ShadowRoot>();
  const rec = (root: Document | ShadowRoot) => {
    if (!root || seen.has(root)) return;
    seen.add(root);
    try {
      root.querySelectorAll(selector).forEach((n) => found.push(n));
      root.querySelectorAll("*").forEach((el) => {
        const sr = (el as Element & { shadowRoot?: ShadowRoot | null }).shadowRoot;
        if (sr) rec(sr);
      });
    } catch {
      /* closed / detached root */
    }
  };
  rec(document);
  return found;
}

function heal(): number {
  let healed = 0;
  for (const node of findAll("hui-error-card")) {
    const cfg = (node as Element & { _config?: { type?: string; origConfig?: { type?: string } } })._config || {};
    const type = (cfg.origConfig && cfg.origConfig.type) || cfg.type || "";
    if (OUR_TYPES.has(type)) {
      node.dispatchEvent(new CustomEvent("ll-rebuild", { bubbles: true, composed: true }));
      healed++;
    }
  }
  return healed;
}

export function selfHeal(ensureDefined: () => void): void {
  if (typeof document === "undefined") return;
  let passes = 0;
  const tick = () => {
    ensureDefined();
    heal();
    if (++passes < 12) setTimeout(tick, 250);
  };
  const start = () => {
    ensureDefined();
    tick();
  };
  if (document.readyState === "complete") start();
  else window.addEventListener("load", start, { once: true });
}

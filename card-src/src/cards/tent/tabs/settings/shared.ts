// Small building blocks of the Settings tab.
import { html, nothing } from "lit";
import type { ColorMode, ColorSource } from "../../../../core/constants";
import { loc } from "../../../../core/i18n";
import { toggle } from "../../../../ui/toggle";
import type { TentValues } from "../../options";
import type { TentContext } from "../../context";

export type Draft = Partial<TentValues>;

export interface SettingsView {
  ctx: TentContext;
  accent: string;
  /** Draft-aware value. */
  v<K extends keyof TentValues & string>(name: K): TentValues[K];
  stage(patch: Draft): void;
}

/** Segmented button (No color / Tile color / Text color …). */
export function seg<T extends string>(sv: SettingsView, cur: T, m: T, label: string, icon: string, pick: () => void): unknown {
  return html`
      <button class="seg ${cur === m ? "on" : ""}" aria-pressed=${cur === m ? "true" : "false"}
        style=${cur === m ? `border-color:${sv.accent};color:${sv.accent}` : nothing}
        @click=${pick}>${icon
          ? html`<ha-icon icon=${icon}></ha-icon><span>${loc(label)}</span>`
          : loc(label)}</button>`;
}

/** The three colour-mode buttons of a highlight section. */
export function modeSegs(sv: SettingsView, cur: ColorMode, pick: (m: ColorMode) => void): unknown {
  return html`<div class="seg-row">
        ${seg(sv, cur, "off", "No color", "mdi:circle-off-outline", () => pick("off"))}
        ${seg(sv, cur, "tile", "Tile color", "mdi:square-rounded", () => pick("tile"))}
        ${seg(sv, cur, "text", "Text color", "mdi:format-color-text", () => pick("text"))}
      </div>`;
}

export function srcSeg(sv: SettingsView, m: ColorSource, label: string, icon: string): unknown {
  const src = sv.v("colorSource");
  return seg(sv, src, m, label, icon, () => sv.stage({ colorSource: m }));
}

/** Colour swatch (round "pinwheel" colour input). */
export function swatch(label: string, value: string, oninput: (v: string) => void): unknown {
  return html`
      <label class="color-field">
        <span>${loc(label)}</span>
        <input class="pinwheel" type="color" .value=${value}
          @input=${(ev: Event) => oninput((ev.target as HTMLInputElement).value)} />
      </label>`;
}

/** Settings row with a staged boolean toggle. */
export function boolRow(
  sv: SettingsView, label: string, name: keyof TentValues & string, style = "margin-top:8px",
): unknown {
  const on = !!sv.v(name);
  return html`<div class="toggle-row" style=${style || nothing}>
        <span>${loc(label)}</span>
        ${toggle({ on, accent: sv.accent, label: loc(label), onToggle: () => sv.stage({ [name]: !on } as Draft) })}
      </div>`;
}

export function note(text: string, style?: string): unknown {
  return html`<div class="set-note" style=${style ?? nothing}>${loc(text)}</div>`;
}

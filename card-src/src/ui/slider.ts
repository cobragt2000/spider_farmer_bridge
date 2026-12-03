// Range slider with a live value bubble.
import { css, html, nothing } from "lit";
import { loc } from "../core/i18n";
import { stepDecimals } from "../core/util";

/** @input handler: move the .sl-bub sibling with the thumb (no re-render while dragging). */
export function sliderBubble(ev: Event): void {
  const el = ev.currentTarget as HTMLInputElement;
  const bub = el.parentElement?.querySelector<HTMLElement>(".sl-bub");
  if (!bub) return;
  const min = Number(el.min || "0");
  const max = Number(el.max || "100");
  const v = Number(el.value);
  const frac = max > min ? (v - min) / (max - min) : 0;
  const decimals = stepDecimals(Number(el.step || "1"));
  const text = Number.isFinite(v) ? v.toFixed(decimals) : el.value;
  bub.textContent = el.dataset.off === "1" && v <= min ? loc("off") : `${text}${el.dataset.unit ?? ""}`;
  bub.style.left = `calc(${frac} * (100% - 18px) + 9px)`;
}

export interface SliderOpts {
  min: number;
  max: number;
  step?: number;
  value: number;
  unit?: string;
  /** Show "off" at the minimum. */
  off?: boolean;
  label?: string;
  disabled?: boolean;
  onChange: (v: number) => void;
  onInput?: (v: number) => void;
  style?: string;
}

/** <div class="sl-live"><input type=range><span class="sl-bub"></span></div> */
export function slider(o: SliderOpts): unknown {
  return html`<div class="sl-live" style=${o.style ?? nothing}>
    <input type="range" min=${o.min} max=${o.max} step=${o.step ?? 1} .value=${String(o.value)}
      data-unit=${o.unit ?? ""} data-off=${o.off ? "1" : "0"} aria-label=${o.label ?? nothing}
      ?disabled=${!!o.disabled}
      @input=${(e: Event) => { sliderBubble(e); o.onInput?.(Number((e.target as HTMLInputElement).value)); }}
      @change=${(e: Event) => o.onChange(Number((e.target as HTMLInputElement).value))} />
    <span class="sl-bub"></span>
  </div>`;
}

export const SLIDER_BUBBLE_CSS = css`
  .sl-live {
    position: relative; flex: 1 1 auto; min-width: 0;
    display: flex; align-items: center;
  }
  .sl-live > input[type="range"] { flex: 1; min-width: 0; width: 100%; }
  .sl-bub {
    position: absolute; bottom: calc(100% + 6px); transform: translateX(-50%);
    padding: 1px 7px; border-radius: 8px; font-size: 12px; font-weight: 600;
    line-height: 1.5; white-space: nowrap; pointer-events: none;
    opacity: 0; transition: opacity 0.1s ease;
    background: var(--primary-color, #3391ff);
    color: var(--text-primary-color, #fff);
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.3); z-index: 3;
  }
  .sl-live > input[type="range"]:active ~ .sl-bub,
  .sl-live > input[type="range"]:focus-visible ~ .sl-bub { opacity: 1; }
`;

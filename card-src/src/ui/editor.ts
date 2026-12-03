// Shared bits of the five card editors.
import { css } from "lit";

/** Fire HA's config-changed event from an editor element. */
export function emitConfig<T extends object>(el: HTMLElement, config: T): void {
  el.dispatchEvent(new CustomEvent("config-changed", { detail: { config }, bubbles: true, composed: true }));
}

/** Form styles shared by the editors. */
export const editorStyles = css`
  .form { display: flex; flex-direction: column; gap: 16px; padding: 8px 4px; }
  .field { display: flex; flex-direction: column; gap: 6px; }
  .flabel { font-size: 13px; font-weight: 500; color: var(--primary-text-color); }
  .hint { font-size: 12px; color: var(--secondary-text-color); }
  select, input[type="text"] {
    width: 100%; box-sizing: border-box; font-size: 14px;
    background: var(--card-background-color, #fff); color: var(--primary-text-color);
    border: 1px solid var(--divider-color, #ccc); border-radius: 8px; padding: 8px 10px;
  }
  .checks { display: flex; flex-direction: column; gap: 8px; }
  .check {
    display: flex; align-items: center; gap: 8px; font-size: 14px;
    color: var(--primary-text-color); cursor: pointer;
  }
  .check input { width: 18px; height: 18px; }
`;

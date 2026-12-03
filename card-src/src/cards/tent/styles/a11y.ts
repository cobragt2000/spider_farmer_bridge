// Added: visible keyboard focus for the elements that became
// focusable (tiles, tabs, collapsible headers, toggles). Mouse use is unchanged.
import { css } from "lit";

export const a11yStyles = css`
  ha-card { position: relative; }
  [role="button"]:focus-visible, .tab:focus-visible, .toggle:focus-visible,
  .seg:focus-visible, .oq-btn:focus-visible, button:focus-visible {
    outline: 2px solid var(--primary-color, #03a9f4);
    outline-offset: 2px;
  }
  [role="button"]:focus:not(:focus-visible) { outline: none; }
`;

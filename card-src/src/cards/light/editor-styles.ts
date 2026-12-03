// <spider-light-card-editor> styles: the card's CSS.
import { css } from "lit";

export const lightEditorCss = css`
    .ped { display: flex; flex-direction: column; gap: 10px; padding: 8px 4px; }
    .ped-note { color: var(--secondary-text-color); font-size: .9em; }
    .pf { display: flex; flex-direction: column; gap: 3px; font-size: .9em; }
    .pf > span { color: var(--secondary-text-color); }
    .pf select, .pf input { padding: 6px 8px; box-sizing: border-box; width: 100%;
      border: 1px solid var(--divider-color); border-radius: 6px;
      background: var(--card-background-color); color: var(--primary-text-color); font: inherit; }
    .pf input[type="color"] { height: 38px; padding: 2px; }
`;

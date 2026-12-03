// <spider-timelapse-card-editor> styles: the card's CSS.
import { css } from "lit";

export const timelapseEditorCss = css`
    .ed { display: flex; flex-direction: column; gap: 12px; padding: 8px 4px; }
    .ed-note { color: var(--secondary-text-color); font-size: .9em; }
    ha-entity-picker { display: block; width: 100%; }
    .ed-field { display: flex; flex-direction: column; gap: 4px; font-size: .9em; }
    .ed-field > span { color: var(--secondary-text-color); }
    .ed-field select, .ed-input { padding: 7px 8px; box-sizing: border-box; width: 100%;
      border: 1px solid var(--divider-color); border-radius: 6px;
      background: var(--card-background-color); color: var(--primary-text-color); font: inherit; }
`;

// <spider-timelapse-card> styles: the card's CSS.
import { css } from "lit";

export const timelapseCss = css`
    ha-card { overflow: hidden; }
    .tl-head { display: flex; justify-content: space-between; align-items: center; padding: 12px 14px 6px; font-weight: 600; }
    .tl-sub { font-weight: 400; color: var(--secondary-text-color); font-size: .9em; }
    .tl-stage { background: #000; aspect-ratio: 16 / 9; display: flex; align-items: center; justify-content: center; }
    .tl-stage img { width: 100%; height: 100%; object-fit: contain; display: block; }
    .tl-empty { color: var(--secondary-text-color); }
    .tl-note { padding: 16px; color: var(--secondary-text-color); }
    .tl-scrub { display: flex; align-items: center; gap: 10px; padding: 8px 14px 2px; }
    .tl-scrub input[type=range] { flex: 1; }
    .tl-btn { background: var(--primary-color); color: #fff; border: none; border-radius: 6px; width: 34px; height: 30px; cursor: pointer; font-size: 14px; }
    .tl-count { color: var(--secondary-text-color); font-size: .85em; min-width: 52px; text-align: right; }
    .tl-time { text-align: center; color: var(--secondary-text-color); font-size: .85em; padding: 0 14px; min-height: 1em; }
    .tl-controls { display: flex; gap: 8px; padding: 10px 14px 14px; }
    .tl-ctl { background: var(--secondary-background-color); color: var(--primary-text-color); border: 1px solid var(--divider-color); border-radius: 6px; padding: 7px 12px; cursor: pointer; }
    .tl-ctl:hover { border-color: var(--primary-color); }
    .tl-ctl[disabled] { opacity: .6; cursor: default; border-color: var(--divider-color); }
    .tl-danger { color: var(--error-color, #c00); margin-left: auto; }
    .tl-danger:hover { border-color: var(--error-color, #c00); }
    .tl-err { color: var(--error-color, #c00); padding: 0 14px 12px; font-size: .85em; }
    .tl-right { display: inline-flex; align-items: center; gap: 8px; }
    .tl-gear { cursor: pointer; color: var(--secondary-text-color); --mdc-icon-size: 18px; }
    .tl-gear:hover { color: var(--primary-text-color); }
    .tl-stage { position: relative; overflow: hidden; }
    .tl-overlay { position: absolute; left: 10px; bottom: 10px; background: rgba(0,0,0,.55); color: #fff; padding: 6px 9px; border-radius: 5px; font-size: .85em; line-height: 1.3; white-space: pre; pointer-events: none; }
    .tl-ov { position: absolute; background: rgba(0,0,0,.5); padding: 3px 7px; border-radius: 0; font-family: "SF Overlay", var(--primary-font-family, sans-serif); font-size: .8em; line-height: 1.25; white-space: pre; width: max-content; max-width: 96%; pointer-events: none; text-shadow: 0 1px 2px rgba(0,0,0,.85); }
    .tl-ov.drag { pointer-events: auto; cursor: move; outline: 1px dashed rgba(255,255,255,.65); outline-offset: -1px; touch-action: none; }
    .tl-wheelwrap { display: inline-flex; align-items: center; gap: 10px; }
    .tl-wheel { border-radius: 50%; cursor: crosshair; touch-action: none; }
    .tl-swatch { width: 22px; height: 22px; border-radius: 50%; border: 2px solid var(--divider-color); display: inline-block; }
    .tl-hint { color: var(--secondary-text-color); font-size: .8em; padding: 2px 0 4px; }
    .tl-manage { border-top: 1px solid var(--divider-color); margin-top: 6px; padding-top: 8px; }
    .tl-manage-h { font-size: .8em; color: var(--secondary-text-color); margin-bottom: 4px; }
    .tl-manage-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 3px 0; }
    .tl-manage-name { font-size: .88em; display: flex; flex-direction: column; }
    .tl-manage-sub { color: var(--secondary-text-color); font-size: .82em; }
    .tl-xbtn { background: none; border: none; cursor: pointer; font-size: 1em; opacity: .8; color: inherit; }
    .tl-xbtn:hover { opacity: 1; }
    .tl-xbtn.danger { opacity: 1; color: var(--error-color, #db4437); font-weight: 600; font-size: .85em;
      border: 1px solid var(--error-color, #db4437); border-radius: 6px; padding: 2px 8px; }
    .tl-settings { padding: 8px 14px 12px; border-bottom: 1px solid var(--divider-color); }
    .tl-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 14px; padding: 2px 0 4px; }
    .tl-field { display: flex; flex-direction: column; gap: 2px; min-width: 0; align-items: flex-start; }
    .tl-field > span { color: var(--secondary-text-color); font-size: .8em; }
    .tl-field select, .tl-field input { width: 7rem; max-width: 100%; box-sizing: border-box; }
    .tl-field input.tl-text { padding: 4px 6px; border: 1px solid var(--divider-color);
      border-radius: 4px; background: var(--card-background-color);
      color: var(--primary-text-color); font: inherit; }
    .tl-checks { display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: center; padding: 6px 0; }
    .tl-check { display: inline-flex; align-items: center; gap: 6px; font-size: .85em; color: var(--secondary-text-color); cursor: pointer; }
    .tl-inline { display: inline-flex; align-items: center; gap: 6px; font-size: .85em; color: var(--secondary-text-color); }
    .tl-narrow { max-width: 150px; }
    .tl-row select.tl-xnarrow { max-width: 96px; flex: 0 0 auto; }
    .tl-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 4px 0; font-size: .9em; }
    .tl-row.tl-adj { justify-content: flex-start; gap: 10px; flex-wrap: wrap; }
    .tl-row.tl-adj > select { flex: 0 0 auto; }
    .tl-row.tl-adj .tl-gap { margin-left: 6px; }
    .tl-row > span { color: var(--secondary-text-color); }
    .tl-row select, .tl-row input[type=text], .tl-row input[type=number] { max-width: 60%; flex: 1; }
    .tl-fields { display: flex; flex-wrap: wrap; gap: 6px; padding: 6px 0 2px; }
    .tl-chip { background: var(--secondary-background-color); color: var(--secondary-text-color); border: 1px solid var(--divider-color); border-radius: 12px; padding: 3px 10px; cursor: pointer; font-size: .85em; }
    .tl-chip.on { background: var(--primary-color); color: #fff; border-color: var(--primary-color); }
    .tl-apply { display: flex; gap: 8px; padding-top: 8px; }
`;

// Added: anchor for the in-card confirmation, visible keyboard focus.
export const timelapseA11yCss = css`
    ha-card { position: relative; }
    [role="button"]:focus-visible, button:focus-visible {
      outline: 2px solid var(--primary-color, #03a9f4);
      outline-offset: 2px;
    }
`;

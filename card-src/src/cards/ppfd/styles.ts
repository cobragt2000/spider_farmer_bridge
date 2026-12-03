// The PPFD card's CSS for the tabs, tiles and
// controls, focus outlines for the controls made keyboard-reachable,
// and the redesigned view area (viewportStyles: stage, toolbar, labels, legend).
import { css } from "lit";

const viewportStyles = css`
    .vw { width: 100%; position: relative; }
    .stage {
      position: relative; width: 100%; aspect-ratio: 4 / 3; max-height: 560px; overflow: hidden;
      user-select: none; -webkit-user-select: none; -webkit-tap-highlight-color: transparent;
    }
    @media (max-width: 600px) { .stage { aspect-ratio: 1 / 0.95; } }
    .vw.dark .stage { background: radial-gradient(130% 95% at 50% 28%, #2a313d 0%, #181c23 58%, #101318 100%); }
    .vw.light .stage { background: radial-gradient(130% 95% at 50% 28%, #ffffff 0%, #eef1f5 60%, #e1e6ed 100%); }
    .stage canvas {
      position: absolute; inset: 0; width: 100%; height: 100%; display: block;
      touch-action: pan-y; cursor: grab; outline: none;
    }
    .stage canvas:active { cursor: grabbing; }
    .stage.act::after {
      content: ""; position: absolute; inset: 0; pointer-events: none;
      box-shadow: inset 0 0 0 2px var(--primary-color, #03a9f4);
    }
    .ov { position: absolute; inset: 0; pointer-events: none; overflow: hidden; }

    /* toolbar */
    .vbar { position: absolute; top: 8px; left: 8px; right: 8px; display: flex; justify-content: space-between; gap: 6px; pointer-events: none; }
    .vseg, .vtools { display: flex; gap: 2px; padding: 2px; border-radius: 9px; pointer-events: auto;
      backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px); }
    .vw.dark .vseg, .vw.dark .vtools { background: rgba(16, 20, 27, 0.72); box-shadow: 0 0 0 1px rgba(255,255,255,0.08); }
    .vw.light .vseg, .vw.light .vtools { background: rgba(255, 255, 255, 0.82); box-shadow: 0 0 0 1px rgba(0,0,0,0.08), 0 1px 3px rgba(0,0,0,0.08); }
    .vbtn {
      font: inherit; font-size: 12px; font-weight: 500; line-height: 1; height: 28px; padding: 0 10px; border: 0; border-radius: 7px;
      background: transparent; color: var(--primary-text-color); cursor: pointer; white-space: nowrap; touch-action: manipulation;
    }
    .vbtn:hover { background: rgba(127, 127, 127, 0.16); }
    .vbtn.on { background: var(--primary-color, #03a9f4); color: #fff; }
    .vbtn.ico { width: 30px; padding: 0; display: inline-flex; align-items: center; justify-content: center; }
    .vbtn svg { width: 18px; height: 18px; fill: currentColor; }
    .vbtn:focus-visible, .stage canvas:focus-visible { outline: 2px solid var(--primary-color, #03a9f4); outline-offset: -2px; }

    /* interaction hint: wheel before a click, one finger on touch */
    .vhint {
      position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; pointer-events: none;
      background: rgba(8, 10, 14, 0.32); opacity: 0; transition: opacity 0.2s ease;
    }
    .vhint span { font-size: 13px; font-weight: 500; padding: 8px 14px; border-radius: 16px; white-space: nowrap;
      background: rgba(12, 15, 20, 0.85); color: #fff; box-shadow: 0 2px 10px rgba(0, 0, 0, 0.3); }
    .vhint.show { opacity: 1; }
    .vh { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

    /* HTML labels (overlay.ts) */
    .pin { position: absolute; left: 0; top: 0; white-space: nowrap; pointer-events: none;
      font-size: 11px; font-weight: 600; line-height: 1; font-variant-numeric: tabular-nums; }
    .pin-plant { display: flex; align-items: center; gap: 5px; padding: 4px 8px 4px 6px; border-radius: 10px; }
    .pin-plant::after { content: ""; position: absolute; left: 50%; bottom: -5px; margin-left: -5px;
      border: 5px solid transparent; border-bottom: 0; }
    .pin-plant i { width: 8px; height: 8px; border-radius: 50%; box-shadow: 0 0 0 1px rgba(0,0,0,0.25); }
    .vw.dark .pin-plant { background: rgba(18, 22, 30, 0.9); color: #f2f4f7; box-shadow: 0 0 0 1px rgba(255,255,255,0.22); }
    .vw.dark .pin-plant::after { border-top-color: rgba(18, 22, 30, 0.9); }
    .vw.light .pin-plant { background: rgba(255, 255, 255, 0.96); color: #1b222c; box-shadow: 0 0 0 1px rgba(20,30,45,0.18), 0 1px 3px rgba(0,0,0,0.12); }
    .vw.light .pin-plant::after { border-top-color: rgba(255, 255, 255, 0.96); }
    .pin-contour { font-size: 10px; padding: 2px 4px; border-radius: 6px; background: rgba(8, 12, 18, 0.58); color: #fff; }
    .pin-grid { font-size: 9.5px; color: #fff; text-shadow: 0 0 2px rgba(0,0,0,0.95), 0 0 4px rgba(0,0,0,0.6); }
    .pin-dim { font-size: 10.5px; font-weight: 500; color: var(--secondary-text-color); }

    /* probe */
    .probe {
      position: absolute; left: 0; top: 0; pointer-events: none; padding: 6px 9px; border-radius: 8px; white-space: nowrap;
      font-size: 11px; line-height: 1.35; color: var(--primary-text-color);
      background: var(--ha-card-background, var(--card-background-color, #1c1c1c));
      border: 1px solid var(--divider-color, rgba(127,127,127,0.25)); box-shadow: 0 4px 14px rgba(0, 0, 0, 0.28);
    }
    .probe .pv { color: var(--secondary-text-color); }
    .probe .pv b { font-size: 15px; font-weight: 600; color: var(--primary-text-color); font-variant-numeric: tabular-nums; }
    .probe .pl { color: var(--secondary-text-color); font-size: 10.5px; }
    .probe-mark { position: absolute; left: 0; top: 0; width: 12px; height: 12px; margin: -6px 0 0 -6px; border-radius: 50%;
      pointer-events: none; border: 2px solid #fff; box-shadow: 0 0 0 1.5px rgba(0,0,0,0.55); }

    /* legend */
    .vleg { padding: 8px 12px 2px; font-size: 11px; color: var(--secondary-text-color); }
    .lgrow { display: flex; align-items: flex-start; gap: 8px; }
    .lgend { font-size: 11px; line-height: 10px; white-space: nowrap; }
    .lgmid { flex: 1; min-width: 0; }
    .lgbar { position: relative; height: 10px; border-radius: 5px; }
    .lgrange { position: absolute; top: -3px; bottom: -3px; min-width: 4px; border-radius: 6px;
      box-shadow: 0 0 0 2px var(--primary-text-color), 0 0 0 3px var(--ha-card-background, var(--card-background-color, #1c1c1c)); }
    .lgplant { position: absolute; top: -9px; width: 0; height: 0; margin-left: -4px;
      border: 4px solid transparent; border-bottom: 0; border-top: 5px solid var(--primary-text-color); }
    .lgticks { position: relative; height: 14px; margin-top: 4px; }
    .lgticks span { position: absolute; top: 0; transform: translateX(-50%); font-size: 9.5px; font-variant-numeric: tabular-nums; }
    .lgticks span:first-child { transform: none; }
    .lgzones { display: flex; flex-wrap: wrap; align-items: center; gap: 3px 12px; margin-top: 2px; }
    .lgz { display: inline-flex; align-items: center; gap: 5px; color: var(--primary-text-color); }
    .lgz i { width: 8px; height: 8px; border-radius: 2px; }
    .lgavg { margin-left: auto; white-space: nowrap; color: var(--primary-text-color); font-variant-numeric: tabular-nums; }

    /* full screen (native) and the enlarged in-card fallback */
    .vw.fs, .vw:fullscreen { display: flex; flex-direction: column; width: 100%; height: 100%;
      background: var(--ha-card-background, var(--card-background-color, #1c1c1c)); }
    .vw.fs .stage, .vw:fullscreen .stage { flex: 1 1 auto; aspect-ratio: auto; max-height: none; height: auto; }
    .vw.fs .vleg { padding-bottom: 10px; }
    /* fallback where the browser refuses full screen (iPhone, app webviews): the view covers the window instead of
       growing inside the card, which would spill over the sections below a fixed-height cell */
    .vw.big { position: fixed; inset: 0; z-index: 100; display: flex; flex-direction: column;
      background: var(--ha-card-background, var(--card-background-color, #1c1c1c));
      padding: env(safe-area-inset-top, 0) env(safe-area-inset-right, 0) env(safe-area-inset-bottom, 0) env(safe-area-inset-left, 0); }
    .vw.big .stage { flex: 1 1 auto; aspect-ratio: auto; max-height: none; height: auto; }
    .vw.big .stage canvas { touch-action: none; }
    .vw.big .vleg { padding-bottom: 10px; }
`;

export const ppfdStyles = css`
    :host { display: block; }
    /* sections cell (HA layout "grid"): fill the cell, the 3D view takes the height that is left */
    :host([fill]) { height: 100%; }
    :host([fill]) #w { height: 100%; display: flex; flex-direction: column; overflow-y: auto; }
    :host([fill]) #w > :not(.vw) { flex-shrink: 0; }
    :host([fill]) .vw:not(.fs):not(.big) { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; }
    :host([fill]) .vw:not(.fs):not(.big) .stage { flex: 1 1 0; min-height: 170px; aspect-ratio: auto; max-height: none; }
    :host([fill]) .vw:not(.fs):not(.big) .vleg { flex-shrink: 0; }
 * { box-sizing: border-box; }
    #w {
      background: var(--ha-card-background, var(--card-background-color, #fff));
      border-radius: var(--ha-card-border-radius, 12px);
      border: 1px solid var(--divider-color, rgba(0,0,0,.1));
      overflow: hidden;
      font-family: var(--primary-font-family, sans-serif);
    }
    .top { padding: 10px 14px 0; display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .title { font-size: 14px; font-weight: 500; color: var(--primary-text-color); }
    select, input[type=number] {
      background: var(--secondary-background-color, #f0f0f0);
      color: var(--primary-text-color);
      border: 1px solid var(--divider-color, rgba(0,0,0,.15));
      border-radius: 6px; padding: 4px 8px; font-size: 12px; width: 100%;
    }
    input[type=range] { width: 100%; }
    input[type=range]:disabled { opacity: .45; cursor: not-allowed; }
    .stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; padding: 8px 12px; }
    .stat { background: var(--secondary-background-color, #f0f0f0); border-radius: 8px; padding: 7px 10px; text-align: center; }
    .sl { font-size: 10px; color: var(--secondary-text-color); margin-bottom: 2px; }
    .sv { font-size: 16px; font-weight: 500; color: var(--primary-text-color); line-height: 1.1; }
    .su { display: block; font-size: 10px; color: var(--secondary-text-color); margin-top: 2px; }
    .zone { padding: 2px 12px 6px; font-size: 11px; color: var(--secondary-text-color); }
    .zbadge { display: inline-block; padding: 2px 8px; border-radius: 9px; font-size: 11px; font-weight: 500; margin-right: 6px; }
    .div { height: 1px; background: var(--divider-color, rgba(0,0,0,.1)); }
    .sec { font-size: 10px; font-weight: 500; color: var(--secondary-text-color); text-transform: uppercase; letter-spacing: .05em; padding: 6px 12px 2px; }
    .ctrls { padding: 6px 12px 8px; display: flex; flex-direction: column; gap: 6px; }
    .r4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
    .r3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
    .r2 { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; }
    .segrow { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 4px; }
    .pbtn { flex: 0 0 auto; padding: 5px 11px; border-radius: 7px; border: 1px solid var(--divider-color, #444);
      background: var(--secondary-background-color, #2a2a2a); color: var(--primary-text-color, #eee);
      font-size: 12px; cursor: pointer; }
    .pbtn.on { background: var(--primary-color, #03a9f4); border-color: var(--primary-color, #03a9f4); color: #fff; }
    .pbtn.ghost { background: transparent; }
    .prow { display: flex; align-items: center; gap: 10px; margin-top: 8px; }
    .cnote { font-size: 12px; color: var(--secondary-text-color, #9aa); }
    .pnote { padding: 2px 12px 6px; font-size: 11px; color: var(--secondary-text-color, #9aa); }
    .pmapwrap { margin-top: 8px; }
    .pmap { width: 100%; max-width: 320px; max-height: 300px; display: block; margin: 6px auto 0; touch-action: none; background: var(--secondary-background-color, #222); border-radius: 8px; }
    .pmaptent { fill: none; stroke: var(--divider-color, #555); stroke-width: 1.2; }
    .pmapmid { stroke: var(--divider-color, #555); stroke-width: 0.5; stroke-dasharray: 2 2; }
    .pmapdot { fill: var(--primary-color, #03a9f4); stroke: #fff; stroke-width: 1; cursor: grab; }
    .pmaptxt { fill: #fff; font-size: 5px; text-anchor: middle; pointer-events: none; font-weight: 700; }
    .cg { display: flex; flex-direction: column; gap: 3px; }
    .cl { font-size: 11px; color: var(--secondary-text-color); white-space: nowrap; }
    .cv { font-size: 12px; font-weight: 500; color: var(--primary-text-color); }
    .tabs { display: flex; gap: 4px; padding: 6px 12px 0; border-bottom: 1px solid var(--divider-color, rgba(0,0,0,.1)); }
    .tab { font-size: 12px; padding: 5px 12px; border-radius: 8px 8px 0 0; cursor: pointer; color: var(--secondary-text-color); }
    .tab.on { color: var(--primary-text-color); background: var(--secondary-background-color, #f0f0f0); font-weight: 500; }
    .set { padding: 10px 12px 12px; display: flex; flex-direction: column; gap: 10px; }
    .setrow { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--primary-text-color); cursor: pointer; }
    .hint { font-size: 11px; color: var(--secondary-text-color); line-height: 1.4; }
    .save-bar { display: flex; justify-content: flex-end; gap: 8px; }
    .save-bar.ppfd-apply { padding: 10px 12px 12px; margin-top: 2px; border-top: 0.5px solid var(--divider-color, rgba(0,0,0,.1)); }
    .save-bar button { font: inherit; font-size: 13px; font-weight: 500; cursor: pointer; border-radius: 8px; padding: 6px 16px; border: none; }
    .save-btn { color: #fff; }
    .save-btn[disabled] { background: var(--divider-color, #444) !important; color: var(--secondary-text-color); cursor: default; }
    .discard-btn { background: transparent; color: var(--secondary-text-color); border: 1px solid var(--divider-color, #444) !important; }
    .discard-btn[disabled] { opacity: .5; cursor: default; }
    .tab:focus-visible, .pmapdot:focus-visible { outline: 2px solid var(--primary-color, #03a9f4); outline-offset: 1px; }
${viewportStyles}
`;

// The editor's CSS.
export const ppfdEditorStyles = css`
    .ped { display: flex; flex-direction: column; gap: 10px; padding: 8px 4px; }
    .ped-note { color: var(--secondary-text-color); font-size: .9em; }
    .ped-h { font-weight: 600; margin-top: 4px; }
    .pf { display: flex; flex-direction: column; gap: 3px; font-size: .9em; }
    .pf.pf-row { flex-direction: row; align-items: center; gap: 8px; }
    .pf.pf-row > span { color: var(--primary-text-color); }
    .pf.pf-row input { width: auto; }
    .pf > span { color: var(--secondary-text-color); }
    .pf select, .pf input { padding: 6px 8px; box-sizing: border-box; width: 100%;
      border: 1px solid var(--divider-color); border-radius: 6px;
      background: var(--card-background-color); color: var(--primary-text-color); font: inherit; }
    .pgrid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
`;

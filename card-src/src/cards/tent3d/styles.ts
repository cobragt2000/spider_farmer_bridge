import { css } from "lit";

export const tent3dStyles = css`
  :host { display: block; }
  ha-card, .card { display: flex; flex-direction: column; overflow: hidden; background: var(--ha-card-background, var(--card-background-color, #1c1f24)); border-radius: var(--ha-card-border-radius, 12px);
    border: var(--ha-card-border-width, 1px) solid var(--ha-card-border-color, var(--divider-color, #333)); color: var(--primary-text-color, #e6e8eb); font-family: var(--primary-font-family, Roboto, system-ui, sans-serif); }
  :host([embedded]) .card { border: 0; background: none; border-radius: 0; }
  :host([embedded]) .stage { border-radius: 10px; }
  :host([embedded]) .top { padding: 4px 2px 8px; }
  :host([embedded]) .set { padding: 4px 2px 12px; }
  :host([fill]) { height: 100%; }
  :host([fill]) .card { height: 100%; box-sizing: border-box; }
  :host([fill]) .stage { flex: 1 1 0; height: auto; min-height: 180px; }
  :host([fill]) .set { flex: 1 1 0; min-height: 0; max-height: none; }
  .top { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 12px 14px 8px; }
  .title { font-size: 16px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .bt-mark { margin-right: auto; }
  .tabs { display: flex; gap: 4px; }
  button { font: inherit; color: inherit; }
  .tab { border: 0; background: none; padding: 6px 12px; border-radius: 8px; font-size: 13px; cursor: pointer; color: var(--secondary-text-color, #9aa0a6); }
  .tab.on { background: var(--secondary-background-color, #2a2f36); background: color-mix(in srgb, var(--primary-color, #ff7a1a) 20%, transparent); color: var(--primary-text-color, #fff); font-weight: 600; }
  .stage { position: relative; overflow: hidden; background: radial-gradient(120% 95% at 50% 8%, #36424f 0%, #1d252e 58%, #12171d 100%); }
  /* On the Settings tab the picture stays above the form, so every change is seen at once. */
  .stage.mini { height: clamp(190px, 38vw, 300px); }
  .stage.light { background: radial-gradient(120% 95% at 50% 8%, #f7f9fb 0%, #dfe6ec 60%, #c6d0d9 100%); }
  .stage.fs { position: fixed; inset: 0; z-index: 9999; height: 100% !important; }
  .stage:fullscreen { height: 100% !important; }
  .cv { position: absolute; inset: 0; }
  canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; touch-action: pan-y; outline: none; cursor: grab; }
  canvas:active { cursor: grabbing; }
  canvas:focus-visible { box-shadow: inset 0 0 0 2px var(--primary-color, #ff7a1a); }
  .ov { position: absolute; inset: 0; pointer-events: none; overflow: hidden; }
  .ld { position: absolute; inset: 0; width: 100%; height: 100%; }
  .ld path { fill: none; stroke: rgba(225, 233, 240, .7); stroke-width: 1; }
  .stage.light .ld path { stroke: rgba(40, 52, 64, .7); }
  .lb { position: absolute; left: 0; top: 0; opacity: 0; transition: opacity .15s; display: flex; flex-direction: column; align-items: center; white-space: nowrap; max-width: 220px;
    font-size: 11.5px; line-height: 1.3; padding: 3px 8px; border-radius: 8px; color: #eef2f5; background: rgba(15, 20, 26, .78); border: 1px solid rgba(255, 255, 255, .14); }
  .lb.in { opacity: 1; }
  .lb.sm { font-size: 10.5px; padding: 1px 6px; max-width: 104px; }
  .lb span { max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
  .lb .n { font-weight: 600; }
  .lb .v { color: #b9c4ce; font-variant-numeric: tabular-nums; }
  .lb .m { color: #93a1ad; font-size: 10.5px; font-variant-numeric: tabular-nums; }
  .lb.on .v { color: #7ee2a8; }
  .lb.data .v { color: #ffd08a; }
  .lb.alert { border-color: #ff7a5c; }
  .lb.alert .v { color: #ff9a80; font-weight: 600; }
  .bar { position: absolute; left: 8px; right: 8px; top: 8px; display: flex; flex-wrap: wrap; gap: 4px; z-index: 2; pointer-events: none; }
  .bar .sp { flex: 1; }
  .vb { pointer-events: auto; min-width: 32px; height: 30px; padding: 0 10px; border-radius: 8px; border: 1px solid rgba(255, 255, 255, .14); background: rgba(15, 20, 26, .72); color: #e6ebf0; font-size: 12px; cursor: pointer; }
  .vb:hover { background: rgba(40, 50, 61, .9); }
  .vb.on { background: var(--primary-color, #ff7a1a); border-color: transparent; color: var(--text-primary-color, #fff); font-weight: 600; }
  .vb:focus-visible, .btn:focus-visible, .tab:focus-visible, .chip:focus-visible { outline: 2px solid var(--primary-color, #ff7a1a); outline-offset: 1px; }
  .msg { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; text-align: center; padding: 56px 24px 24px; font-size: 14px; line-height: 1.5; color: #dfe5ea; pointer-events: none; z-index: 1; }
  .msg.low { align-items: flex-end; padding-bottom: 18px; font-size: 12.5px; }
  .pick { pointer-events: auto; display: block; margin: 6px auto 0; max-width: 260px; font: inherit; padding: 5px 8px; border-radius: 8px; border: 1px solid rgba(255, 255, 255, .24); background-color: #1a222b; color: #eef2f5; }
  .msg.low span { background: rgba(15, 20, 26, .8); border-radius: 8px; padding: 6px 12px; }
  .stage.light .msg:not(.low) { color: #33404c; }
  .info { position: absolute; z-index: 3; left: 8px; right: 8px; bottom: 8px; margin: 0 auto; max-width: 420px; box-sizing: border-box; max-height: calc(100% - 56px); overflow: auto; font-size: 13px; padding: 10px 12px;
    border-radius: 12px; color: #eef2f5; background: rgba(18, 24, 31, .94); border: 1px solid rgba(255, 255, 255, .16); }
  .info.under { position: static; flex: none; width: calc(100% - 16px); max-width: none; max-height: none; margin: 8px auto;
    color: var(--primary-text-color, #e6e8eb); background: var(--secondary-background-color, #23272d); border-color: var(--divider-color, #444); }
  :host([fill]) .info.under { flex: 0 1 auto; min-height: 0; max-height: 50%; }
  .ih { display: flex; align-items: center; gap: 8px; font-weight: 600; }
  .ih > span { flex: 1; overflow: hidden; text-overflow: ellipsis; }
  .ih button { border: 0; background: none; cursor: pointer; font-size: 16px; padding: 4px 8px; color: #b9c4ce; }
  .rows { display: grid; grid-template-columns: 1fr auto; gap: 2px 14px; margin: 6px 0; }
  .rows span:nth-child(odd) { color: #9fb0bd; overflow: hidden; text-overflow: ellipsis; }
  .rows span:nth-child(even) { font-variant-numeric: tabular-nums; text-align: right; }
  .under .ih button, .under .rows span:nth-child(odd) { color: var(--secondary-text-color, #9aa0a6); }
  .act { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
  .btn { border: 1px solid var(--divider-color, #444); background: none; border-radius: 8px; padding: 7px 12px; font-size: 13px; cursor: pointer; margin: 4px 6px 0 0; }
  .info .btn { border-color: rgba(255, 255, 255, .24); margin: 0; }
  .info.under .btn { border-color: var(--divider-color, #444); }
  .btn.sm { padding: 3px 9px; font-size: 12px; margin: 0; }
  .set { padding: 4px 14px 16px; max-height: min(58vh, 560px); overflow-y: auto; }
  .set h4 { margin: 18px 0 6px; font-size: 14px; font-weight: 600; }
  .f { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin: 7px 0; font-size: 13.5px; min-height: 30px; }
  .f > span:first-child { flex: 1 1 40%; min-width: 0; overflow-wrap: anywhere; }
  .two { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 0 14px; }
  .f.sub { padding-left: 12px; }
  .more > summary { padding: 6px 0; font-size: 13.5px; cursor: pointer; }
  .f.chk { justify-content: flex-start; cursor: pointer; }
  .f.chk > span { flex: 1; }
  .f input[type="checkbox"] { width: 18px; height: 18px; flex: none; accent-color: var(--primary-color, #ff7a1a); }
  .f select, .f input[type="text"] { flex: 0 1 58%; min-width: 0; max-width: 58%; box-sizing: border-box; padding: 7px 8px; font: inherit; font-size: 13px; border-radius: 8px; border: 1px solid var(--divider-color, #444);
    background-color: var(--secondary-background-color, #23272d); color: var(--primary-text-color, #e6e8eb); }
  /* Own arrow: some browsers paint their native select white under the theme's light text. */
  .f select, .pick { appearance: none; -webkit-appearance: none; padding-right: 26px; text-overflow: ellipsis; background-repeat: no-repeat; background-position: right 8px center; background-size: 12px;
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12'%3E%3Cpath d='M2 4.2 6 8.2 10 4.2' fill='none' stroke='%23909aa4' stroke-width='1.6'/%3E%3C/svg%3E"); }
  .f select option { background-color: var(--card-background-color, #1c1f24); color: var(--primary-text-color, #e6e8eb); }
  .pick option { background-color: #1a222b; color: #eef2f5; }
  .f.sl input { flex: 1 1 40%; min-width: 60px; accent-color: var(--primary-color, #ff7a1a); }
  .f.sl b { flex: none; min-width: 74px; text-align: right; font-weight: 500; font-variant-numeric: tabular-nums; }
  .info .f { margin: 3px 0; font-size: 12.5px; }
  .note { font-size: 12.5px; line-height: 1.45; color: var(--secondary-text-color, #9aa0a6); margin: 2px 0 6px; }
  .grp { border: 1px solid var(--divider-color, #3a3f45); border-radius: 10px; padding: 6px 10px; margin: 8px 0; }
  .gh { display: flex; justify-content: space-between; align-items: center; gap: 8px; font-size: 13px; font-weight: 600; }
  .chips { display: flex; flex-wrap: wrap; gap: 4px; justify-content: flex-end; flex: 0 1 62%; }
  .chip { min-width: 28px; height: 28px; border-radius: 8px; border: 1px solid var(--divider-color, #444); background: none; cursor: pointer; font-size: 12.5px; padding: 0 4px; }
  .chip.on { background: #2586b0; border-color: transparent; color: #fff; }
`;

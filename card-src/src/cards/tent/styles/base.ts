// Tent card styles (base).
import { css } from "lit";

export const baseStyles = css`
    ha-card { padding: 12px 14px 16px; }
    .header {
      display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap;
      margin-bottom: 10px;
    }
    .header .title { font-size: 18px; font-weight: 500; }
    .header .device { font-size: 12px; color: var(--secondary-text-color); }
    /* Connection info: online dot + signal bars + dBm, pushed to the right edge
       of the header row. Wraps below the name on very narrow cards. */
    .header .conn {
      margin-left: auto; display: inline-flex; align-items: center; gap: 8px;
      font-size: 11px; color: var(--secondary-text-color); white-space: nowrap;
      align-self: center;
    }
    .header .conn .conn-st { display: inline-flex; align-items: center; gap: 4px; font-weight: 500; }
    .header .conn .conn-dot { width: 7px; height: 7px; border-radius: 50%; }
    .header .conn svg { display: block; }
    .header .conn .conn-eth { --mdc-icon-size: 16px; width: 16px; height: 16px; }
    /* Outlets Log tab */
    .olog-range { display: flex; gap: 6px; margin: 2px 0 10px; }
    .olog-rb {
      font: inherit; font-size: 11px; padding: 3px 10px; border-radius: 6px; cursor: pointer;
      border: 1px solid var(--divider-color, #333); background: transparent; color: var(--secondary-text-color);
    }
    .olog-row {
      display: flex; align-items: center; gap: 10px; padding: 8px 2px; cursor: pointer;
      border-bottom: 1px solid var(--divider-color, rgba(0,0,0,.1));
    }
    .olog-nm { width: 96px; flex: 0 0 auto; font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .olog-nm .olog-cur { display: block; font-size: 10px; color: var(--secondary-text-color); }
    .olog-tl {
      position: relative; flex: 1; height: 14px; border-radius: 4px; overflow: hidden;
      background: var(--secondary-background-color, #24272d);
    }
    .olog-seg { position: absolute; top: 0; bottom: 0; background: #54c06a; border-radius: 2px; }
    .olog-load { position: absolute; left: 6px; top: 0; font-size: 10px; color: var(--secondary-text-color); }
    .olog-chev { --mdc-icon-size: 18px; color: var(--secondary-text-color); flex: 0 0 auto; }
    .olog-exp { margin: 2px 0 8px 106px; border-left: 2px solid var(--divider-color, #2f333a); padding-left: 10px; }
    .olog-ev { display: flex; justify-content: space-between; font-size: 11px; color: var(--primary-text-color); padding: 2px 0; }
    .olog-ev .on { color: #54c06a; font-weight: 500; }
    .olog-ev .off { color: var(--secondary-text-color); font-weight: 500; }
    .olog-ev .dur { color: var(--secondary-text-color); }
    .olog-axis { display: flex; justify-content: space-between; font-size: 9px; color: var(--secondary-text-color); margin: 4px 0 0 106px; }
    /* Apply "saving…" spinner */
    .save-spin {
      width: 11px; height: 11px; border-radius: 50%; display: inline-block; margin-right: 6px;
      vertical-align: -1px; border: 2px solid rgba(255,255,255,.4); border-top-color: #fff;
      animation: sf-spin .7s linear infinite;
    }
    @keyframes sf-spin { to { transform: rotate(360deg); } }
    /* Quick-toggle outlets row */
    .oq-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin: 0 0 8px; }
    .oq-lab { font-size: 9px; color: var(--secondary-text-color); display: inline-flex; align-items: center; gap: 4px;
      border: 1px solid var(--divider-color, #2a2f31); border-radius: 8px; padding: 3px 8px; }
    .oq-lab ha-icon { --mdc-icon-size: 14px; }
    .oq-lab-lines { display: flex; flex-direction: column; line-height: 1.05; text-align: left; }
    .oq-lab-lines b { font-weight: 600; font-size: 10px; color: var(--primary-text-color); }
    .oq-btn {
      font: inherit; font-size: 11px; border-radius: 7px; padding: 4px 9px; cursor: pointer;
      display: inline-flex; align-items: center; gap: 5px;
      border: 1px solid var(--divider-color, #3a3e44); background: var(--secondary-background-color, #26292e);
      color: var(--primary-text-color);
    }
    .oq-btn .oq-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--secondary-text-color); }
    /* saved quick-toggle profile active: full green box (border + bg) + green dot + number */
    .oq-btn.on { border-color: #54c06a; background: rgba(84,192,106,.14); color: #54c06a; }
    .oq-btn.on .oq-dot { background: #54c06a; }
    /* outlet simply on (no saved profile): green dot + green number, no box */
    .oq-btn.live { color: #54c06a; }
    .oq-btn.live .oq-dot { background: #54c06a; }
    /* Copy-outlet-config panel */
    .oc-copybtn {
      font: inherit; font-size: 11px; display: inline-flex; align-items: center; gap: 4px; cursor: pointer;
      border: 1px solid var(--divider-color, #3a3e44); background: var(--secondary-background-color, #26292e);
      color: var(--primary-text-color); border-radius: 6px; padding: 3px 8px;
    }
    .oc-copybtn ha-icon { --mdc-icon-size: 15px; }
    .oc-panel { background: var(--card-background-color, #22252b); border-radius: 8px; padding: 8px 10px; margin: 6px 0 4px; }
    .oc-title { font-size: 11px; color: var(--secondary-text-color); margin-bottom: 6px; }
    .oc-ck { display: flex; align-items: center; gap: 8px; font-size: 12px; padding: 3px 0; cursor: pointer; }
    .oc-fromitem {
      display: block; width: 100%; text-align: left; font: inherit; font-size: 12px;
      background: none; border: none; color: var(--primary-text-color);
      padding: 4px 6px; border-radius: 6px; cursor: pointer;
    }
    .oc-fromitem:hover { background: var(--secondary-background-color); }
    .oc-mode { color: var(--secondary-text-color); font-size: 11px; }
    /* One column per strip; wraps to a single column on narrow widths. */
    .oc-cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 14px; }
    .oc-col { min-width: 0; }
    .oc-colhd {
      font-size: 10px; letter-spacing: .04em; text-transform: uppercase;
      color: var(--secondary-text-color); padding-bottom: 4px; margin-bottom: 6px;
      border-bottom: 1px solid var(--divider-color, #2f333a);
      display: flex; align-items: center; gap: 6px;
    }
    .oc-cur {
      font-size: 9px; color: var(--sf-accent, #ff9800); text-transform: none; letter-spacing: 0;
      border: 1px solid var(--sf-accent, #ff9800); border-radius: 5px; padding: 0 5px;
    }
    .oc-apply {
      margin-top: 8px; background: var(--sf-accent, #ff9800); color: #fff; border: none;
      border-radius: 7px; font-size: 12px; padding: 5px 12px; cursor: pointer;
    }
    .oc-apply[disabled] { background: var(--divider-color, #444); color: var(--secondary-text-color); cursor: default; }
    .tabs {
      display: flex; gap: 4px; border-bottom: 1px solid var(--divider-color, #e0e0e0);
      margin-bottom: 6px;
      /* v0.17.1: with six tabs a narrow card can't fit one row. Wrap to a
         second row rather than scrolling — a half-clipped tab reads as a
         rendering bug and hides that the tab is even there. */
      flex-wrap: wrap; row-gap: 0;
    }
    .tab {
      background: none; border: none; border-bottom: 2px solid transparent;
      color: var(--secondary-text-color); font-size: 14px; font-weight: 500;
      padding: 8px 12px; cursor: pointer; margin-bottom: -1px;
      white-space: nowrap; flex: 0 0 auto;
    }
    /* ── Log tab ── */
    .log-filters { display: flex; flex-wrap: wrap; gap: 8px; margin: 6px 0 10px; }
    .log-filters .ctl { flex: 1 1 130px; }
    .log-count {
      font-size: 12px; color: var(--secondary-text-color); margin: 0 0 6px;
    }
    /* Cap the list at ~10 rows and scroll the rest, so a long history can't
       run past the bottom of the card. */
    .log-list { max-height: 560px; overflow-y: auto; padding-right: 2px; }
    .log-list::-webkit-scrollbar { width: 6px; }
    .log-list::-webkit-scrollbar-thumb {
      background: var(--divider-color, #555); border-radius: 3px;
    }
    .log-row {
      background: rgba(255,255,255,.04); border-left: 3px solid;
      border-radius: 8px; padding: 8px 10px; margin-bottom: 8px;
    }
    .log-row.raise { border-left-color: #f85149; }
    .log-row.restore { border-left-color: #3fb950; }
    .log-title { font-size: 14px; }
    .log-time {
      font-size: 12px; color: var(--secondary-text-color); margin-top: 2px;
    }
    .tab.active { border-bottom-width: 2px; border-style: solid; }
    .section-label {
      font-size: 12px; color: var(--secondary-text-color);
      text-transform: uppercase; letter-spacing: 0.04em; margin: 14px 2px 8px;
    }
    /* Parameters header: label | centred light-leak alert | day/night pill. */
    .params-head { display: flex; align-items: center; gap: 8px; margin: 14px 2px 8px; }
    .params-head .ph-label {
      font-size: 12px; color: var(--secondary-text-color);
      text-transform: uppercase; letter-spacing: 0.04em; white-space: nowrap;
    }
    .ph-mid { flex: 1; display: flex; justify-content: center; min-width: 0; }
    .cycle-badge, .leak-badge {
      display: inline-flex; align-items: center; gap: 4px;
      font-size: 11px; font-weight: 500; line-height: 1;
      padding: 3px 9px; border-radius: 999px; white-space: nowrap;
    }
    .cycle-badge { flex: none; }
    .cycle-badge ha-icon, .leak-badge ha-icon { --mdc-icon-size: 14px; }
    .leak-badge {
      color: #ff6b6b; background: rgba(255,107,107,0.16);
      max-width: 100%; min-width: 0; overflow: hidden; text-overflow: ellipsis;
    }
    /* minmax(0,1fr) so a wide value (e.g. "Offline") can't push a column past
       the card and clip the third column off-screen on narrow mobile. */
    /* Rows sized to content (tiles keep their own min-height, so tile rows stay
       uniform) — this lets a full-width row (a tile's inline expansion, or a
       quick-toggle bar) be its own content height instead of a tall tile row.
       Dense flow backfills the empty cells a full-width row would otherwise leave
       in its partial row, so an expanded tile / moved bar never leaves tile gaps.
       (Dense is a no-op on grids without full-width items.) */
    .grid { display: grid; grid-template-columns: repeat(var(--sf-cols, 3), minmax(0, 1fr)); grid-auto-rows: min-content; grid-auto-flow: row dense; gap: 8px; }
    /* During rearrange, use linear flow so a tile's on-screen position matches its
       order in the list — dense would reflow tiles and make drag targeting wrong. */
    .grid.rgrid { grid-auto-flow: row; }
    .tile-exp { min-width: 0; }                    /* inline tile expansion (graph/detail) */
    .ai-exp { padding: 8px 12px; background: var(--secondary-background-color, rgba(127,127,127,.06)); border-radius: 8px; margin-top: 6px; }
    .ai-row { display: flex; align-items: center; gap: 8px; font-size: 12px; padding: 3px 0; color: var(--primary-text-color); }
    .ai-grid { display: grid; gap: 3px 6px; align-items: center; font-size: 12px; margin-bottom: 4px; }
    .ai-fc-glance { display: flex; gap: 3px; align-items: center; justify-content: center; }
    .ai-gh { font-size: 9px; text-transform: uppercase; letter-spacing: .05em; color: var(--secondary-text-color); text-align: center; padding-bottom: 2px; }
    .ai-gn { display: flex; align-items: center; gap: 6px; color: var(--primary-text-color); }
    .ai-gn ha-icon { --mdc-icon-size: 16px; color: var(--secondary-text-color); }
    .ai-fcm { font-size: 11px; font-weight: 700; margin-right: 4px; }
    .ai-gf { text-align: right; font-size: 11px; font-weight: 600; white-space: nowrap; }
    .ai-gv { text-align: center; font-variant-numeric: tabular-nums; font-weight: 600; }
    .ai-row ha-icon { --mdc-icon-size: 16px; color: var(--secondary-text-color); }
    .ai-n { flex: 1 1 auto; }
    .ai-c { color: var(--secondary-text-color); }
    .ai-fc { font-weight: 600; margin-left: 8px; }
    .ai-more { margin-top: 6px; font-size: 12px; color: var(--primary-color, #03a9f4); cursor: pointer; }
    /* Phase 2 — rearrange mode */
    .rspan { grid-column: 1 / -1; }               /* full-width item (quick rows) */
    /* quick rows carry their own bottom margin; inside the grid the gap already
       spaces them, so drop it to avoid a double gap after the row. */
    .rspan .oq-row, .rgrid .rwrap.rfull .oq-row { margin-bottom: 0; }
    .rgrid .rwrap.rfull { grid-column: 1 / -1; align-items: center; }
    .rwrap { position: relative; display: flex; }
    .rwrap > :not(.rhandle):not(.rhide) { flex: 1 1 auto; min-width: 0; pointer-events: none; }
    .rgrid .rwrap { touch-action: none; cursor: grab; -webkit-user-select: none; user-select: none; }
    .rgrid .rwrap.dragging { opacity: .55; cursor: grabbing; outline: 2px dashed #ff7a1a; outline-offset: -2px; border-radius: var(--sf-tile-radius, 12px); }
    .rhandle { position: absolute; top: 3px; right: 3px; z-index: 3; color: var(--secondary-text-color); opacity: .75; --mdc-icon-size: 18px; pointer-events: none; }
    .rhide { position: absolute; top: 3px; left: 3px; z-index: 4; pointer-events: auto; cursor: pointer; background: var(--card-background-color, #1c1c1c); border: 1px solid var(--divider-color, #444); border-radius: 50%; width: 24px; height: 24px; display: inline-flex; align-items: center; justify-content: center; color: var(--secondary-text-color); padding: 0; --mdc-icon-size: 15px; }
    .rhide:hover { color: var(--primary-text-color); border-color: var(--primary-text-color); }
    .hidden-tray { margin-top: 12px; border-top: 1px dashed var(--divider-color, #444); padding-top: 6px; }
    .hidden-tray .rwrap.rhidden { opacity: .6; }
    .ht-note { color: var(--secondary-text-color); font-size: .85em; padding: 4px 2px 8px; }
    .reorder-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; background: var(--secondary-background-color); border-radius: 10px; padding: 8px 10px; margin-bottom: 10px; }
    .reorder-note { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--secondary-text-color); flex: 1 1 160px; }
    .reorder-bar .save-bar { margin: 0; }
    .reorder-reset { background: transparent; border: 1px solid var(--divider-color, #2a2f31); color: var(--primary-text-color); border-radius: 8px; padding: 6px 10px; font-size: 12px; cursor: pointer; }
    .tile-val { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .tile {
      background: var(--sf-tile-bg, var(--secondary-background-color));
      border-radius: var(--sf-tile-radius, 12px);
      border: var(--sf-tile-bw, 0px) solid var(--sf-tile-bc, transparent);
      padding: 10px;
      min-width: 0; overflow: hidden; min-height: 138px; box-sizing: border-box;
      position: relative;
    }
    /* Tile-appearance scope: when a category is excluded (.ta-x-* on the card),
       reset the custom-appearance vars to their invalid value on that category's
       tiles so the var() fallbacks (theme defaults) apply. A tile owns the reset
       so it wins over the inherited value from the card's inline style.
       Sensor tiles = .tile that is neither a device nor an outlet tile. */
    .ta-x-t .tile:not(.tile-device):not(.tile-outlet),
    .ta-x-d .tile.tile-device,
    .ta-x-o .tile.tile-outlet {
      --sf-tile-bg: initial;
      --sf-tile-radius: initial;
      --sf-tile-bw: initial;
      --sf-tile-bc: initial;
    }
    /* Device tiles pin their icon + value to the bottom-left so the value lines up
       across tiles regardless of how many summary lines are above it. */
    .tile-device { display: flex; flex-direction: column; }
    /* Higher specificity than ".tile ha-icon" below so the auto margin wins and
       pushes the icon + value to the bottom. */
    .tile.tile-device > ha-icon { margin-top: auto; }
    /* PPFD target + Daily Light Integral badge, lower-right of a PPFD-mode light tile. */
    .tile-dli {
      position: absolute; right: 8px; bottom: 7px; text-align: right;
      font-size: 10px; line-height: 1.4; color: var(--secondary-text-color); white-space: nowrap;
    }
    .tile-dli-v { color: var(--primary-text-color); }
    .tile-label {
      font-size: 11px; color: var(--secondary-text-color);
      display: flex; align-items: center; justify-content: space-between; gap: 3px;
      min-width: 0;
    }
    .tile-label .tl-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .tile-label .tl-right { display: inline-flex; align-items: center; gap: 2px; flex: 0 0 auto; }
    .tile-trend { --mdc-icon-size: 15px; margin: 0; }
    /* Dead-zone band on a tile. */
    .tile-band {
      height: 5px; border-radius: 3px; margin-top: 7px; position: relative;
      background: var(--card-background-color, #12151a); overflow: hidden;
    }
    .tile-band .bz { position: absolute; top: 0; bottom: 0; }
    .tile-band .bmark {
      position: absolute; top: -2px; width: 2px; height: 9px;
      background: var(--primary-text-color); border-radius: 1px;
      transform: translateX(-50%);
    }
    /* Inline tap-for-graph history sparkline. */
    .param-graph {
      background: var(--secondary-background-color); border-radius: 12px;
      padding: 10px 12px; margin-top: 8px;
    }
    .param-graph .pg-head {
      display: flex; align-items: center; gap: 8px;
      font-size: 12px; color: var(--secondary-text-color); margin-bottom: 4px;
    }
    .param-graph .pg-head > span:first-child { flex: 1; }
    .param-graph .pg-now { font-size: 15px; font-weight: 500; }
    .param-graph .pg-now .pg-u { font-size: 10px; color: var(--secondary-text-color); margin-left: 1px; }
    .param-graph .pg-head ha-icon { --mdc-icon-size: 18px; cursor: pointer; }
    .param-graph .pg-stats {
      display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 6px;
      font-size: 11px; color: var(--secondary-text-color);
    }
    .param-graph .pg-stats b { color: var(--primary-text-color); font-weight: 500; }
    .param-graph .pg-plot { display: flex; align-items: stretch; gap: 6px; }
    .param-graph .pg-yax {
      display: flex; flex-direction: column; justify-content: space-between;
      font-size: 10px; color: var(--secondary-text-color); text-align: right;
      min-width: 30px; padding: 1px 0;
    }
    /* touch-action:none so a finger drag scrubs the cursor instead of scrolling
       the page (otherwise the first touchmove starts a scroll and the pointer
       events are cancelled, so the slider never moves on mobile). (v0.21.73) */
    .param-graph .pg-svg { flex: 1; width: 100%; height: 120px; display: block; touch-action: none; }
    .param-graph .pg-xax {
      display: flex; justify-content: space-between; margin: 3px 0 0 36px;
      font-size: 10px; color: var(--secondary-text-color);
    }
    .param-graph .pg-note { font-size: 13px; color: var(--secondary-text-color); }
    /* Legend for the multi-line soil graph: a swatch + name + the value at the
       cursor (or live value when not scrubbing). The average uses a bar swatch,
       probes a dot. (v0.21.74) */
    .param-graph .pg-legend {
      display: flex; flex-wrap: wrap; gap: 10px; margin: 6px 0 0 36px;
      font-size: 11px; color: var(--secondary-text-color);
    }
    .param-graph .pg-leg { display: inline-flex; align-items: center; gap: 5px; }
    .param-graph .pg-leg i { width: 9px; height: 9px; border-radius: 50%; display: inline-block; flex: none; }
    .param-graph .pg-leg.avg i { width: 14px; height: 3px; border-radius: 2px; }
`;

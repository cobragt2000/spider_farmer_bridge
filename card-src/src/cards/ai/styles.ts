// Styles of <spider-ai-card>: the card's CSS,
// then the card's additions (in-card confirm, visible keyboard focus).
import { css } from "lit";
import { CONFIRM_CSS } from "../../ui/confirm";

export const baseStyles = css`
    ha-card { padding: 12px 14px 16px; --sf-ai-accent: #7c5cff; }
    .header { margin-bottom: 8px; display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .title { font-size: 18px; font-weight: 500; display: inline-flex; align-items: center; gap: 7px; }
    .title ha-icon { color: var(--sf-ai-accent); }
    .follow-v { font-weight: 600; white-space: nowrap; }
    .gain-wrong { color: var(--warning-color, #ffa600); }
    .tabs { display: flex; gap: 4px; border-bottom: 1px solid var(--divider-color, #333); margin-bottom: 12px; }
    .tab { background: none; border: none; border-bottom: 2px solid transparent; color: var(--secondary-text-color);
      padding: 7px 12px; font: inherit; cursor: pointer; }
    .tab.active { color: var(--sf-ai-accent); border-color: var(--sf-ai-accent); }
    .empty { text-align: center; padding: 26px 12px; color: var(--secondary-text-color); }
    .empty ha-icon { --mdc-icon-size: 40px; color: var(--sf-ai-accent); opacity: .7; }
    .empty-t { font-size: 16px; color: var(--primary-text-color); margin: 8px 0 4px; }
    .empty-s { font-size: 13px; line-height: 1.5; max-width: 360px; margin: 0 auto; }
    .regime { display: flex; gap: 4px; justify-content: center; margin: 2px 0 10px; }
    .reg { background: var(--secondary-background-color); color: var(--secondary-text-color);
      border: 1px solid var(--divider-color, #444); border-radius: 7px; padding: 4px 12px;
      font: inherit; font-size: 12px; cursor: pointer; }
    .reg.on { background: var(--sf-ai-accent); color: #fff; border-color: var(--sf-ai-accent); }
    .meter { display: flex; align-items: center; gap: 16px; flex-wrap: wrap; justify-content: center; }
    .gauge { width: 200px; height: auto; }
    .g-val { font-size: 34px; font-weight: 700; fill: var(--primary-text-color); }
    .g-pct { font-size: 16px; }
    .g-sub { font-size: 9px; fill: var(--secondary-text-color); text-transform: uppercase; letter-spacing: .5px; }
    .meter-stats { display: flex; gap: 10px; }
    .ms { background: var(--secondary-background-color); border-radius: 10px; padding: 8px 12px; text-align: center; min-width: 64px; }
    .ms-v { display: block; font-size: 18px; font-weight: 600; }
    .ms-k { font-size: 10px; color: var(--secondary-text-color); text-transform: uppercase; letter-spacing: .4px; }
    .countdown { display: flex; flex-direction: column; align-items: center; gap: 2px;
      margin: 12px auto 2px; text-align: center; font-size: 13px; color: var(--primary-text-color); }
    .countdown .cd-main { display: flex; align-items: center; gap: 8px; justify-content: center; }
    .countdown ha-icon { --mdc-icon-size: 18px; color: var(--sf-ai-accent); }
    .countdown b { font-variant-numeric: tabular-nums; }
    .countdown .cd-sub { font-size: 11px; color: var(--secondary-text-color); }
    .intake { margin: 8px auto 0; max-width: 320px; background: var(--secondary-background-color);
      border-radius: 10px; padding: 7px 11px; }
    .ic-h { font-size: 10px; text-transform: uppercase; letter-spacing: .4px;
      color: var(--secondary-text-color); margin-bottom: 3px; }
    .ic-row { display: flex; align-items: center; gap: 6px; font-size: 13px;
      font-variant-numeric: tabular-nums; margin: 2px 0; }
    .ic-row > ha-icon { --mdc-icon-size: 16px; color: var(--sf-ai-accent); }
    .ic-l { width: 64px; color: var(--secondary-text-color); font-size: 12px; }
    .ic-v { min-width: 56px; text-align: right; }
    .ic-arrow { --mdc-icon-size: 14px; color: var(--secondary-text-color); }
    .ic-d { margin-left: auto; font-size: 12px; padding: 1px 7px; border-radius: 9px;
      background: var(--divider-color, #444); color: var(--secondary-text-color); }
    .ic-d.up { background: #e0533b22; color: #e0533b; }
    .ic-d.dn { background: #2f6fed22; color: #4a8cff; }
    .amb-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin: 6px 0; }
    .amb-row > span { color: var(--secondary-text-color); font-size: 13px; white-space: nowrap; }
    .amb-row ha-entity-picker { flex: 1; min-width: 0; }
    .prof-save { display: flex; gap: 8px; margin: 6px 0; }
    .prof-save input { flex: 1; min-width: 0; background: var(--card-background-color);
      color: var(--primary-text-color); border: 1px solid var(--divider-color, #444);
      border-radius: 6px; padding: 6px 9px; font: inherit; }
    .prof-btn { flex: 0 0 auto; }
    .prof-list { display: flex; flex-direction: column; gap: 4px; margin-top: 4px; }
    .prof-row { display: flex; align-items: center; gap: 8px; background: var(--secondary-background-color);
      border-radius: 8px; padding: 5px 9px; }
    .prof-n { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .prof-m { margin-left: auto; font-size: 11px; color: var(--secondary-text-color);
      white-space: nowrap; font-variant-numeric: tabular-nums; }
    .pseg { flex: 0 0 auto; border: 1px solid var(--divider-color, #555); background: transparent;
      color: var(--primary-text-color); border-radius: 6px; padding: 3px 9px; font-size: 12px; cursor: pointer; }
    .pseg:hover { border-color: var(--sf-ai-accent); }
    .pseg.pdel { color: #d1495b; border-color: #d1495b55; padding: 3px 7px; }
    .zone-badge { display: flex; align-items: center; gap: 7px; justify-content: center; margin: 6px 0 0;
      flex-wrap: wrap; font-size: 12px; color: var(--secondary-text-color); }
    .zone-badge ha-icon { --mdc-icon-size: 16px; color: var(--sf-ai-accent); }
    .zone-badge b, .zone-badge .zname { color: var(--primary-text-color); font-weight: 500; }
    .zchip { background: var(--secondary-background-color); color: var(--primary-text-color);
      border-radius: 20px; padding: 2px 9px; font-size: 11px; font-variant-numeric: tabular-nums; }
    .zchip.zsensor { background: color-mix(in srgb, var(--sf-ai-accent) 22%, transparent);
      color: var(--sf-ai-accent); }
    .sec-h { font-weight: 600; margin: 16px 0 6px; }
    .set-collapse-h { display: flex; align-items: center; justify-content: space-between;
      cursor: pointer; user-select: none; }
    .set-collapse-h ha-icon { color: var(--secondary-text-color); --mdc-icon-size: 20px; }
    .set-collapse-h .count { display: inline-flex; align-items: center; justify-content: center;
      min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px; font-size: 11px;
      font-weight: 600; color: #fff; background: var(--sf-ai-accent); vertical-align: middle; }
    .sec-sub { font-weight: 400; font-size: 11px; color: var(--secondary-text-color); margin-left: 4px; }
    .note { font-size: 12px; color: var(--secondary-text-color); line-height: 1.45; margin-bottom: 8px; }
    .lg { margin-left: 8px; white-space: nowrap; } .lg .sw { display: inline-block; width: 9px; height: 9px; border-radius: 2px; margin-right: 3px; vertical-align: -1px; }
    .sw.cool { background: #3a86ff; } .sw.warm { background: #d1495b; }
    .model { background: var(--secondary-background-color); border-radius: 10px; padding: 9px 11px; margin-bottom: 8px; }
    .model-h { display: flex; align-items: center; gap: 4px; flex-wrap: nowrap; }
    .model-h ha-icon { --mdc-icon-size: 18px; color: var(--sf-ai-accent); }
    .model-name { font-weight: 600; font-size: 13px; white-space: nowrap; flex: 0 0 auto; }
    .chip { font-size: 10px; font-weight: 600; padding: 1px 7px; border-radius: 9px; white-space: nowrap; flex: 0 0 auto; }
    .model-meta { font-size: 11px; color: var(--secondary-text-color); margin-left: auto; font-variant-numeric: tabular-nums; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .model-meta.mm-open { order: 1; flex-basis: 100%; margin-left: 0; margin-top: 3px; overflow: visible; text-overflow: clip; white-space: normal; text-align: left; line-height: 1.35; }
    .m-chev { --mdc-icon-size: 18px; color: var(--secondary-text-color); margin-left: 4px; flex: 0 0 auto; }
    /* Expanded: the n/R²/drift line drops to its own full-width 2nd line, chevron stays top-right. */
    .model:not(.closed) .model-h { flex-wrap: wrap; }
    .model:not(.closed) .m-chev { margin-left: auto; }
    .model.closed { padding-bottom: 6px; }
    .gain-row { display: flex; align-items: center; gap: 8px; margin-top: 6px; }
    .fc-note { font-size: 11px; margin-top: 8px; padding: 5px 8px; border-radius: 6px;
      color: var(--secondary-text-color); background: var(--secondary-background-color, rgba(127,127,127,.08)); }
    .fc-note.failed { color: #e57373; }
    .fc-note.passed { color: #4caf50; }
    .sr-h { font-size: 11px; font-weight: 600; margin-top: 10px; color: var(--secondary-text-color); }
    .sr-d { flex: 1 1 auto; font-size: 11px; color: var(--secondary-text-color); text-align: right; }
    .gain-dev { width: 92px; font-size: 12px; flex: 0 0 auto; }
    .gain-val { width: 56px; text-align: right; font-size: 12px; font-variant-numeric: tabular-nums; flex: 0 0 auto; }
    .gb { position: relative; flex: 1 1 auto; height: 12px; background: var(--card-background-color); border-radius: 6px; overflow: hidden; }
    .gb-mid { position: absolute; left: 50%; top: 0; bottom: 0; width: 1px; background: var(--divider-color, #444); }
    .gb-fill { position: absolute; top: 2px; bottom: 2px; border-radius: 4px; }
    .grid { display: grid; gap: 3px; font-size: 11px; }
    .gc { padding: 5px 4px; border-radius: 5px; text-align: center; font-variant-numeric: tabular-nums; }
    .gc-h { color: var(--secondary-text-color); font-weight: 600; }
    .gc-dev { text-align: left; color: var(--primary-text-color); }
    .gc-cell { background: var(--secondary-background-color); color: var(--primary-text-color); }
    .toggle-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin: 8px 0; }
    .toggle-row small { color: var(--secondary-text-color); font-size: 11px; }
    .toggle { flex: 0 0 auto; width: 42px; height: 24px; border: none; border-radius: 12px; cursor: pointer;
      background: var(--divider-color, #555); position: relative; transition: background .15s; }
    .toggle::after { content: ""; position: absolute; top: 3px; left: 3px; width: 18px; height: 18px;
      border-radius: 50%; background: #fff; transition: left .15s; }
    .toggle.on { background: var(--sf-ai-accent); }
    .toggle.on::after { left: 21px; }
    .toggle-row select, .daybox input { background: var(--card-background-color); color: var(--primary-text-color);
      border: 1px solid var(--divider-color, #444); border-radius: 6px; padding: 5px 8px; font: inherit; }
    .auto-badge { flex: 0 0 auto; font-size: 11px; color: var(--secondary-text-color);
      background: var(--secondary-background-color); border-radius: 10px; padding: 3px 9px; }
    .daybox { display: inline-flex; align-items: center; gap: 5px; } .daybox input { width: 68px; } .daybox .unit { color: var(--secondary-text-color); font-size: 12px; }
    .store-stat { background: var(--secondary-background-color); border-radius: 10px; padding: 8px 11px; margin: 6px 0; }
    .ss-row { display: flex; align-items: center; gap: 8px; font-size: 13px; padding: 3px 0; }
    .ss-row ha-icon { --mdc-icon-size: 17px; color: var(--sf-ai-accent); }
    .ss-row .ss-v { margin-left: auto; font-weight: 600; font-variant-numeric: tabular-nums; }
    .run { margin-top: 10px; display: inline-flex; align-items: center; gap: 6px; background: var(--sf-ai-accent);
      color: #fff; border: none; border-radius: 8px; padding: 9px 16px; font: inherit; font-weight: 600; cursor: pointer; }
    .run[disabled] { opacity: .55; cursor: default; }
    .reseed { margin: 8px 0 0 10px; display: inline-flex; align-items: center; gap: 6px;
      background: transparent; color: var(--secondary-text-color); border: 1px solid var(--divider-color, #444);
      border-radius: 8px; padding: 8px 14px; font: inherit; cursor: pointer; }
    .reseed ha-icon { --mdc-icon-size: 17px; }
    .reseed[disabled] { opacity: .55; cursor: default; }
    .msg { margin-top: 8px; font-size: 12px; color: var(--sf-ai-accent); }
    .set-note { margin-top: 14px; }
    /* Shared Apply/Discard bar (same wording + layout as the main Spider card). */
    .save-bar { display: flex; justify-content: flex-end; gap: 8px;
      padding: 10px 0 2px; border-top: 0.5px solid var(--divider-color, #333); }
    .save-bar.apply-bar { margin-top: 14px; }
    .save-bar button { font: inherit; font-size: 13px; font-weight: 600; cursor: pointer;
      border-radius: 8px; padding: 6px 16px; border: none; }
    .save-btn { color: #fff; }
    .save-btn[disabled] { background: var(--divider-color, #444) !important;
      color: var(--secondary-text-color); cursor: default; }
    .discard-btn { background: transparent; color: var(--secondary-text-color);
      border: 1px solid var(--divider-color, #444) !important; }
    .discard-btn[disabled] { opacity: 0.5; cursor: default; }
`;

/** Added: the confirm overlay anchors to the card; focus rings for keyboard use. */
export const a11yStyles = css`
  ha-card { position: relative; }
  [role="button"]:focus-visible, .tab:focus-visible, .toggle:focus-visible, button:focus-visible,
  select:focus-visible, input:focus-visible {
    outline: 2px solid var(--sf-ai-accent, #7c5cff);
    outline-offset: 2px;
  }
  [role="button"]:focus:not(:focus-visible) { outline: none; }
`;

/** Added: the "Heat model" section and effects not yet told from noise. */
export const thermalStyles = css`
  .gain-row.unsure .gain-val { opacity: .55; }
  .th-row { display: flex; align-items: baseline; gap: 8px; margin-top: 6px; font-size: 12px; }
  .th-row:first-child { margin-top: 0; }
  .th-k { color: var(--secondary-text-color); }
  .th-v { margin-left: auto; text-align: right; font-variant-numeric: tabular-nums; }
  .th-sub { font-size: 11px; color: var(--secondary-text-color); }
  .th-anom { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 6px; }
  .chip.th-warn { background: #e0a53b22; color: #e0a53b; }
  .th-fc { display: grid; gap: 2px 8px; margin-top: 8px; font-size: 11px; font-variant-numeric: tabular-nums; }
  .th-fc > span { text-align: right; white-space: nowrap; }
  .th-fc > .th-k { text-align: left; }
  .th-fh { color: var(--secondary-text-color); font-weight: 600; }
  .th-in .gain-dev { width: auto; flex: 0 1 auto; }
  .th-in .gain-val { width: auto; white-space: nowrap; }
  .th-in.unsure { opacity: .55; }
  .th-inact { margin-top: 6px; opacity: .8; }
`;

export const aiStyles = [baseStyles, CONFIRM_CSS, a11yStyles, thermalStyles];

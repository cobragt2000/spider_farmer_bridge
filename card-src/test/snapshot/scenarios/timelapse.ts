// <spider-timelapse-card>: websocket traffic, capture/export/download/clear,
// the ⚙ settings (sf.timelapse_configure payload), instance removal, set-up from
// config, legacy status sensors, header/overlay rendering and playback.
import type { Driver } from "../../harness/driver";
import { makeHass, st } from "../../harness/fake-hass";
import { panelRegistry, panelStates } from "../../harness/fixtures";
import { TL_CFG, tlHass, tlReply } from "../../harness/fixtures-timelapse";
import type { Scenario } from "../scenario";

const TAG = "spider-timelapse-card";

const gear = (d: Driver) => d.click(d.root.querySelector(".tl-gear")!);
const ctl = (d: Driver, label: string) => d.click(d.find(".tl-ctl", label));
/** The checkbox inside the .tl-check label with this text. */
const check = (d: Driver, label: string) => d.find(".tl-check", label).querySelector("input") as HTMLInputElement;
const tick = async (d: Driver, label: string) => {
  const cb = check(d, label);
  cb.checked = !cb.checked;
  cb.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
  await d.settle();
};
const field = (d: Driver, label: string, sel: string) => d.find(".tl-field", label, { prefix: true }).querySelector(sel) as HTMLElement;
const overlayBoxes = (d: Driver) => d.all(".tl-ov").map((e) => ({
  text: (e.textContent ?? "").trim(), style: (e.getAttribute("style") ?? "").replace(/\s+/g, " ").trim(), cls: e.className.trim(),
}));
const rows = (d: Driver) => d.texts(".tl-manage-row");

const opened: unknown[] = [];

const scenarios: Scenario[] = [
  {
    name: "tl-initial-ws",
    tag: TAG, config: TL_CFG, hass: () => tlHass(),
    run: async () => {},
    result: (d) => ({
      calls: d.hass.calls, ws: d.hass.ws,
      head: d.texts(".tl-head > span:first-child"), sub: d.texts(".tl-sub"), count: d.texts(".tl-count"),
      time: d.texts(".tl-time"), img: d.root.querySelector(".tl-stage img")?.getAttribute("src"),
      controls: d.texts(".tl-controls .tl-ctl"), overlay: overlayBoxes(d),
    }),
  },
  {
    name: "tl-explicit-tl-id-no-session",
    tag: TAG, config: { ...TL_CFG, tl_id: "veg_side_cam_1d" }, hass: () => tlHass({ sessions: [], statusSession: "" }),
    run: async () => {},
    result: (d) => ({
      ws: d.hass.ws, head: d.texts(".tl-head > span:first-child"), sub: d.texts(".tl-sub"),
      empty: d.texts(".tl-empty"), count: d.texts(".tl-count"), controls: d.texts(".tl-controls .tl-ctl"),
    }),
  },
  {
    name: "tl-start-capture",
    tag: TAG, config: TL_CFG, hass: () => tlHass({ attrs: { capturing: false, interval_s: 900 } }),
    run: async (d) => { await ctl(d, "Start capture"); },
  },
  {
    name: "tl-stop-capture",
    tag: TAG, config: TL_CFG, hass: () => tlHass(),
    run: async (d) => { await ctl(d, "Stop capture"); },
  },
  {
    name: "tl-export-default-fps",
    tag: TAG, config: TL_CFG, hass: () => tlHass(),
    run: async (d) => { await ctl(d, "Export MP4"); },
  },
  {
    name: "tl-export-config-fps",
    tag: TAG, config: { ...TL_CFG, fps: 24 }, hass: () => tlHass(),
    run: async (d) => { await ctl(d, "Export MP4"); },
  },
  {
    name: "tl-export-state",
    tag: TAG, config: TL_CFG,
    hass: () => tlHass({ attrs: { export_running: true, last_export: "2026-11-20T11:00:00", last_export_error: "ffmpeg not found" } }),
    run: async () => {},
    result: (d) => ({
      controls: d.texts(".tl-controls .tl-ctl"),
      disabled: d.all(".tl-controls .tl-ctl").map((b) => (b as HTMLButtonElement).disabled),
      err: d.texts(".tl-err"),
    }),
  },
  {
    name: "tl-download",
    tag: TAG, config: TL_CFG, hass: () => tlHass({ attrs: { last_export: "2026-11-20T11:00:00" } }),
    run: async (d) => {
      opened.length = 0;
      window.open = ((url?: string | URL, target?: string) => { opened.push([String(url), target]); return null; }) as typeof window.open;
      await ctl(d, "Download MP4");
      await d.settle();
    },
    result: (d) => ({ calls: d.hass.calls, ws: d.hass.ws, opened: [...opened] }),
  },
  {
    name: "tl-clear-confirm",
    tag: TAG, config: TL_CFG, hass: () => tlHass(),
    run: async (d) => {
      await ctl(d, "Delete all images");
      await d.confirmYes();
      await d.settle(2000);
    },
    result: (d) => ({ calls: d.hass.calls, ws: d.hass.ws, count: d.texts(".tl-count") }),
  },
  {
    name: "tl-settings-open",
    tag: TAG, config: TL_CFG, hass: () => tlHass({ attrs: { overlay: true } }),
    run: async (d) => { await gear(d); },
    result: (d) => ({
      ws: d.hass.ws, rows: rows(d), checks: d.texts(".tl-check"),
      checked: d.all(".tl-check input").map((e) => (e as HTMLInputElement).checked),
      chips: d.texts(".tl-chip"), on: d.texts(".tl-chip.on"), hint: d.texts(".tl-hint"),
      fields: d.texts(".tl-field > span:first-child"), est: d.texts(".tl-field > span:last-child"),
      panels: d.all(".tl-adj select")[0] ? [...(d.all(".tl-adj select")[0] as HTMLSelectElement).options].map((o) => o.value) : [],
    }),
  },
  {
    name: "tl-settings-apply",
    tag: TAG, config: { ...TL_CFG, name: "Grow lapse" }, hass: () => tlHass(),
    run: async (d) => {
      await gear(d);
      await d.change(field(d, "Snapshot interval", "select"), "600", ["change"]);
      await d.change(field(d, "Keep (days)", "input"), "14", ["change"]);
      await tick(d, "Env overlay");
      await tick(d, "Burn into video");
      await tick(d, "Start on the mark");
      const adj = d.all(".tl-adj select");
      await d.change(adj[0], "dp2", ["change"]);
      await d.change(d.all(".tl-adj select")[1], "16", ["change"]);
      await tick(d, "Show labels");
      await d.change(d.find(".tl-inline", "Layout", { prefix: true }).querySelector("select")!, "h", ["change"]);
      await d.click(d.find(".tl-chip", "VPD"));
      await d.click(d.find(".tl-chip", "Day"));
      await d.click(d.find(".tl-chip", "PPFD"));
      await ctl(d, "Apply");
      await d.settle(2000);
    },
    result: (d) => ({ calls: d.hass.calls, ws: d.hass.ws, open: d.all(".tl-settings").length }),
  },
  {
    name: "tl-settings-apply-ungrouped-daily",
    tag: TAG, config: TL_CFG, hass: () => tlHass({ attrs: { overlay: true, overlay_pos: { group: [40, 10] } } }),
    run: async (d) => {
      await gear(d);
      await d.change(field(d, "Snapshot interval", "select"), "86400", ["change"]);
      await d.change(field(d, "Capture daily at", "input"), "06:30", ["change"]);
      await tick(d, "All together");
      await tick(d, "Enable capture");
      await ctl(d, "Apply");
    },
    result: (d) => ({ calls: d.hass.calls, overlay: overlayBoxes(d) }),
  },
  {
    name: "tl-settings-cancel",
    tag: TAG, config: TL_CFG, hass: () => tlHass(),
    run: async (d) => {
      await gear(d);
      await tick(d, "Env overlay");
      await ctl(d, "Cancel");
    },
    result: (d) => ({ calls: d.hass.calls, open: d.all(".tl-settings").length, overlay: overlayBoxes(d) }),
  },
  {
    name: "tl-settings-gear-closes",
    tag: TAG, config: TL_CFG, hass: () => tlHass(),
    run: async (d) => { await gear(d); await gear(d); },
    result: (d) => ({ calls: d.hass.calls, open: d.all(".tl-settings").length }),
  },
  {
    name: "tl-instance-remove",
    tag: TAG, config: TL_CFG, hass: () => tlHass(),
    run: async (d) => {
      await gear(d);
      const btn = () => d.all(".tl-xbtn")[1];
      await d.click(btn());
      await d.click(btn());
      await d.settle(1500);
    },
    result: (d) => ({ calls: d.hass.calls, ws: d.hass.ws, rows: rows(d) }),
  },
  {
    name: "tl-instance-remove-disarms",
    tag: TAG, config: TL_CFG, hass: () => tlHass(),
    run: async (d) => {
      await gear(d);
      await d.click(d.all(".tl-xbtn")[0]);
      await d.settle(4500);
    },
    result: (d) => ({ calls: d.hass.calls, btns: d.texts(".tl-xbtn"), danger: d.all(".tl-xbtn.danger").length }),
  },
  {
    name: "tl-instance-armed",
    tag: TAG, config: TL_CFG, hass: () => tlHass(),
    run: async (d) => {
      await gear(d);
      await d.click(d.all(".tl-xbtn")[2]);
      await d.click(d.all(".tl-xbtn")[0]);
    },
    result: (d) => ({ calls: d.hass.calls, btns: d.texts(".tl-xbtn"), danger: d.all(".tl-xbtn.danger").length }),
  },
  {
    name: "tl-setup-from-config",
    tag: TAG, config: { ...TL_CFG, storage_dir: "/media/sf_timelapse/Grow_tent_cam_5m" }, hass: () => tlHass({ noStatus: true }),
    run: async (d) => {
      await ctl(d, "Set up Grow");
      await d.settle(2000);
    },
    result: (d) => ({ calls: d.hass.calls, ws: d.hass.ws, note: d.texts(".tl-note") }),
  },
  {
    name: "tl-setup-daily-untitled",
    tag: TAG, config: { type: "custom:spider-timelapse-card", camera: "camera.side_cam", interval: 86400, daily_at: "07:00" },
    hass: () => tlHass({ noStatus: true }),
    run: async (d) => { await ctl(d, "Set up Side Cam"); },
  },
  {
    name: "tl-not-set-up",
    tag: TAG, config: { type: "custom:spider-timelapse-card" }, hass: () => tlHass({ noStatus: true }),
    run: async () => {},
    result: (d) => ({ ws: d.hass.ws, note: d.texts(".tl-note") }),
  },
  {
    name: "tl-legacy-entity",
    tag: TAG, config: { type: "custom:spider-timelapse-card", entity: "sensor.sf_timelapse_veg_side_cam_1d" },
    hass: () => tlHass({ noStatus: true }),
    run: async (d) => { await ctl(d, "Start capture"); },
    result: (d) => ({ calls: d.hass.calls, ws: d.hass.ws, head: d.texts(".tl-head > span:first-child"), sub: d.texts(".tl-sub") }),
  },
  {
    name: "tl-legacy-bare-sensor",
    tag: TAG, config: { type: "custom:spider-timelapse-card" }, hass: () => tlHass({ noStatus: true, legacy: true }),
    run: async () => {},
    result: (d) => ({ ws: d.hass.ws, head: d.texts(".tl-head > span:first-child"), sub: d.texts(".tl-sub") }),
  },
  {
    name: "tl-overlay-render-grouped",
    tag: TAG, config: TL_CFG,
    hass: () => tlHass({ attrs: { overlay: true, overlay_fields: ["temp", "ppfd", "day", "timestamp"], overlay_color: "#ffcc00", overlay_font: 15, overlay_orient: "h" } }),
    run: async () => {},
    result: (d) => overlayBoxes(d),
  },
  {
    name: "tl-overlay-render-ungrouped",
    tag: TAG, config: TL_CFG,
    hass: () => tlHass({ attrs: {
      overlay: true, overlay_grouped: false, overlay_labels: false,
      overlay_fields: ["timestamp", "temp", "humidity", "co2", "day"], overlay_pos: { temp: [80, 12.5], humidity: [3, 50] },
    } }),
    run: async () => {},
    result: (d) => overlayBoxes(d),
  },
  {
    name: "tl-overlay-burned-hidden",
    tag: TAG, config: TL_CFG, hass: () => tlHass({ attrs: { overlay: true, overlay_burn: true } }),
    run: async () => {},
    result: (d) => overlayBoxes(d),
  },
  {
    name: "tl-overlay-editing-preview",
    tag: TAG, config: TL_CFG,
    hass: () => tlHass({ attrs: { overlay: true, overlay_fields: ["temp", "humidity", "co2", "ppfd", "timestamp"] } }),
    run: async (d) => { await gear(d); },
    result: (d) => overlayBoxes(d),
  },
  {
    name: "tl-header-waiting",
    tag: TAG, config: TL_CFG, hass: () => tlHass({ sessions: [], statusSession: "", attrs: { frame_count: 0 } }),
    run: async () => {},
    result: (d) => ({ empty: d.texts(".tl-empty"), sub: d.texts(".tl-sub"), controls: d.texts(".tl-controls .tl-ctl") }),
  },
  {
    name: "tl-header-countdown",
    tag: TAG, config: TL_CFG,
    // The fake clock runs on across scenarios: next capture 5 min after mount; clock time and seconds masked.
    hass: () => tlHass({ sessions: [], statusSession: "", attrs: { frame_count: 0, next_capture: new Date(Date.now() + 300000).toISOString() } }),
    run: async (d) => { await d.settle(3000); },
    result: (d) => ({
      empty: d.texts(".tl-empty").map((t) => t.replace(/ at \d{1,2}:\d{2}( [AP]M)? · /, " at <time> · ").replace(/ \d+s$/, " <s>s")),
    }),
  },
  {
    name: "tl-header-idle-no-frames",
    tag: TAG, config: TL_CFG,
    hass: () => tlHass({ sessions: [], statusSession: "", attrs: { capturing: false, frame_count: 0, interval_s: 7200, label: "Bench" } }),
    run: async () => {},
    result: (d) => ({ head: d.texts(".tl-head > span:first-child"), empty: d.texts(".tl-empty"), sub: d.texts(".tl-sub") }),
  },
  {
    name: "tl-play-and-pause",
    tag: TAG, config: { ...TL_CFG, fps: 4 }, hass: () => tlHass(),
    run: async (d) => {
      await d.click(d.root.querySelector(".tl-btn")!);
      await d.settle(600);
      await d.click(d.root.querySelector(".tl-btn")!);
    },
    result: (d) => ({ ws: d.hass.ws, count: d.texts(".tl-count"), time: d.texts(".tl-time"), btn: d.texts(".tl-btn") }),
  },
  {
    name: "tl-scrub",
    tag: TAG, config: TL_CFG, hass: () => tlHass(),
    run: async (d) => {
      await d.change(d.root.querySelector(".tl-scrub input")!, "0", ["input"]);
    },
    result: (d) => ({ count: d.texts(".tl-count"), time: d.texts(".tl-time"), img: d.root.querySelector(".tl-stage img")?.getAttribute("src") }),
  },
  {
    // The tent card's Time-lapse tab embeds this card for <panel>_main; a later
    // hass update re-renders the tent without re-fetching or resetting the player.
    name: "tl-embedded-in-tent",
    tag: "spider-farmer-card", config: { type: "custom:spider-farmer-card", panel: "dp1" },
    hass: () => makeHass({
      states: [
        ...panelStates({ timelapse_tab: "1", tl_cam: "camera.tent_cam" }),
        st("sensor.sf_timelapse_dp1_main", "capturing", {
          tl_id: "dp1_main", name: "Grow-Time-lapse_tent_cam_5m", label: "Grow Time-lapse", camera: "camera.tent_cam",
          capturing: true, interval_s: 300, frame_count: 3, session: "20261118-060000",
        }),
      ],
      ...panelRegistry(), wsReply: tlReply(),
    }),
    run: async (d) => {
      await d.tab("Time-lapse");
      await d.settle(100);
      const inner = () => d.root.querySelector("spider-timelapse-card")!.shadowRoot!;
      await d.click(inner().querySelector(".tl-btn")!); // play
      await d.settle(300);
      await d.setHass(d.hass.with({ "sensor.sf_dp1_humidity": st("sensor.sf_dp1_humidity", "59.0", { unit_of_measurement: "%" }) }));
      await d.settle(100);
    },
    result: (d) => {
      const inner = d.root.querySelector("spider-timelapse-card")!.shadowRoot!;
      const t = (sel: string) => [...inner.querySelectorAll(sel)].map((e) => (e.textContent ?? "").replace(/\s+/g, " ").trim());
      return { ws: d.hass.ws, calls: d.hass.calls, head: t(".tl-head > span:first-child"), sub: t(".tl-sub"), btn: t(".tl-btn") };
    },
  },
];

export default scenarios;

// <spider-timelapse-card> + editor: idempotent setConfig (tent embedding),
// `.config=` compatibility, polling only while visible, timers stop on
// disconnect, in-card confirm, error toast + rollback, render skipping, German.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mount, unmountAll, type CardEl } from "../../harness/driver";
import { st } from "../../harness/fake-hass";
import { SESSION, TL_CFG, TL_ID, TL_SENSOR, tlHass } from "../../harness/fixtures-timelapse";

beforeAll(async () => {
  await import("../../../src/index");
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  vi.setSystemTime(new Date("2026-11-20T12:00:00Z"));
});
afterEach(() => {
  unmountAll();
  vi.useRealTimers();
});

const wsTypes = (ws: Record<string, unknown>[]) => ws.map((m) => `${String(m.type).replace("sf/timelapse/", "")}:${String(m.tl_id ?? "")}`);

function setVisibility(state: "hidden" | "visible"): void {
  Object.defineProperty(document, "visibilityState", { value: state, configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
}

describe("spider-timelapse-card", () => {
  it("setConfig with an equal config keeps playback; another instance starts over", async () => {
    const d = await mount("spider-timelapse-card", { ...TL_CFG, fps: 4 }, tlHass());
    expect(wsTypes(d.hass.ws)).toEqual([`sessions:${TL_ID}`, `frames:${TL_ID}`]);
    await d.click(d.root.querySelector(".tl-btn")!);
    await d.settle(300);
    const count = d.texts(".tl-count");
    d.el.setConfig({ ...TL_CFG, fps: 4 });
    await d.settle();
    expect(d.texts(".tl-btn")).toEqual(["⏸"]);
    expect(d.texts(".tl-count")).toEqual(count);
    expect(d.hass.ws).toHaveLength(2);

    d.el.setConfig({ ...TL_CFG, camera: "camera.side_cam", fps: 4 });
    await d.settle();
    expect(d.texts(".tl-btn")).toEqual([]); // no status sensor for grow_side_cam_5m yet
    expect(wsTypes(d.hass.ws).slice(2)).toEqual(["sessions:grow_side_cam_5m", "frames:grow_side_cam_5m"]);
  });

  it("accepts a `.config=` assignment like setConfig", async () => {
    const el = document.createElement("spider-timelapse-card") as CardEl & { config: Record<string, unknown> };
    el.config = { type: "custom:spider-timelapse-card", camera: "camera.tent_cam", title: "Grow", interval: 300 };
    expect(el.config.tl_id).toBe(TL_ID);
    el.hass = tlHass();
    document.body.appendChild(el);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector(".tl-head span")!.textContent).toBe("Grow");
  });

  it("polls every 20 s only while visible and stops when removed", async () => {
    const d = await mount("spider-timelapse-card", TL_CFG, tlHass());
    const n0 = d.hass.ws.length;
    await vi.advanceTimersByTimeAsync(20000);
    expect(d.hass.ws.length).toBe(n0 + 2);
    setVisibility("hidden");
    await vi.advanceTimersByTimeAsync(60000);
    expect(d.hass.ws.length).toBe(n0 + 2);
    setVisibility("visible");
    await vi.advanceTimersByTimeAsync(0);
    expect(d.hass.ws.length).toBe(n0 + 4); // fresh urls at once when it becomes visible
    d.el.remove();
    await vi.advanceTimersByTimeAsync(120000);
    expect(d.hass.ws.length).toBe(n0 + 4);
  });

  it("scrubbing while paused sends nothing", async () => {
    const d = await mount("spider-timelapse-card", TL_CFG, tlHass());
    const n0 = d.hass.ws.length;
    const range = d.root.querySelector(".tl-scrub input") as HTMLInputElement;
    for (const v of ["0", "1", "2", "0"]) await d.change(range, v, ["input"]);
    expect(d.hass.ws.length).toBe(n0);
    expect(d.texts(".tl-count")).toEqual(["1/3"]);
  });

  it("asks in the card before deleting all images", async () => {
    const d = await mount("spider-timelapse-card", TL_CFG, tlHass());
    await d.click(d.find(".tl-ctl", "Delete all images"));
    expect(d.texts(".sf-confirm-msg")).toEqual([
      "Delete ALL 3 image(s) and exported videos for Grow? This cannot be undone.",
    ]);
    await d.click(d.root.querySelector(".sf-confirm-cancel")!);
    expect(d.hass.calls).toEqual([]);
    expect(d.texts(".tl-count")).toEqual(["3/3"]);
  });

  it("a failed Apply in ⚙ raises a toast and reopens the panel with the edits", async () => {
    const h = tlHass({ attrs: { overlay: true } });
    h.failNext.set("sf.timelapse_configure", "Unauthorized");
    const d = await mount("spider-timelapse-card", TL_CFG, h);
    const toasts: string[] = [];
    document.addEventListener("hass-notification", (e) => toasts.push((e as CustomEvent<{ message: string }>).detail.message));
    await d.click(d.root.querySelector(".tl-gear")!);
    await d.click(d.find(".tl-chip", "Day"));
    await d.click(d.find(".tl-ctl", "Apply"));
    await d.settle();
    expect(toasts).toEqual(["Failed to call service sf/timelapse_configure. Unauthorized"]);
    expect(d.all(".tl-settings")).toHaveLength(1);
    expect(d.texts(".tl-chip.on")).toContain("Day");
  });

  it("skips hass updates that touched nothing it shows", async () => {
    const d = await mount("spider-timelapse-card", TL_CFG, tlHass());
    const spy = vi.spyOn(d.el as unknown as { render: () => unknown }, "render");
    await d.setHass(d.hass.with({ "sensor.sf_dp2_humidity": st("sensor.sf_dp2_humidity", "62") }));
    expect(spy).not.toHaveBeenCalled();
    await d.setHass(d.hass.with({ [TL_SENSOR]: st(TL_SENSOR, "idle", { tl_id: TL_ID, capturing: false, interval_s: 300, frame_count: 4, session: SESSION }) }));
    expect(spy).toHaveBeenCalled();
    expect(d.texts(".tl-controls .tl-ctl")[0]).toBe("Start capture");
  });

  it("finds its sensor again when it appears later", async () => {
    const d = await mount("spider-timelapse-card", TL_CFG, tlHass({ noStatus: true }));
    expect(d.texts(".tl-ctl")).toEqual(["Set up Grow"]);
    await d.setHass(d.hass.with({ "sensor.sf_timelapse_x": st("sensor.sf_timelapse_x", "idle", { tl_id: TL_ID, interval_s: 300 }) }));
    expect(d.texts(".tl-controls .tl-ctl")).toEqual(["Start capture", "Export MP4", "Delete all images"]);
  });

  it("speaks German, keyboard-opens ⚙ and labels the player", async () => {
    const d = await mount("spider-timelapse-card", TL_CFG, tlHass({ attrs: { overlay: true } }, "de"));
    expect(d.texts(".tl-sub")[0]).toMatch(/^● nimmt auf · 5 min · 3 Bilder · 3\.0 MB$/);
    const gear = d.root.querySelector(".tl-gear")!;
    expect(gear.getAttribute("aria-label")).toBe("Einstellungen");
    gear.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await d.settle();
    expect(gear.getAttribute("aria-expanded")).toBe("true");
    expect(d.texts(".tl-chip")).toEqual(["Zeitstempel", "Tag", "Temp", "Luftfeuchte", "VPD", "CO2", "PPFD"]);
    expect(d.root.querySelector(".tl-btn")!.getAttribute("aria-label")).toBe("Abspielen");
    expect(d.root.querySelector(".tl-scrub input")!.getAttribute("aria-label")).toBe("Bild");
    expect(d.texts(".tl-ov")[0]).toContain("rF 58.2%");
  });
});

describe("spider-timelapse-card-editor", () => {
  async function editor(config: Record<string, unknown>) {
    const el = document.createElement("spider-timelapse-card-editor") as HTMLElement & {
      hass: unknown; setConfig(c: Record<string, unknown>): void; updateComplete: Promise<boolean>;
    };
    el.setConfig(config);
    el.hass = tlHass();
    document.body.appendChild(el);
    await el.updateComplete;
    const events: Record<string, unknown>[] = [];
    el.addEventListener("config-changed", (e) => events.push((e as CustomEvent<{ config: Record<string, unknown> }>).detail.config));
    return { el, root: el.shadowRoot!, events };
  }

  it("derives tl_id and the default folder from title, camera and interval", async () => {
    const { el, root, events } = await editor({ type: "custom:spider-timelapse-card" });
    root.querySelector("ha-entity-picker")!.dispatchEvent(new CustomEvent("value-changed", { detail: { value: "camera.tent_cam" } }));
    await el.updateComplete;
    const title = root.querySelector("input[type=text]") as HTMLInputElement;
    expect(title.placeholder).toBe("Tent Cam");
    title.value = "Grow Bench";
    title.dispatchEvent(new Event("change"));
    await el.updateComplete;
    const iv = root.querySelector("select") as HTMLSelectElement;
    iv.value = "86400";
    iv.dispatchEvent(new Event("change"));
    await el.updateComplete;
    expect(events).toEqual([
      { type: "custom:spider-timelapse-card", camera: "camera.tent_cam", tl_id: "tent_cam_5m", storage_dir: "/media/sf_timelapse/tent_cam_5m" },
      { type: "custom:spider-timelapse-card", camera: "camera.tent_cam", tl_id: "grow_bench_tent_cam_5m", storage_dir: "/media/sf_timelapse/Grow-Bench_tent_cam_5m", title: "Grow Bench" },
      { type: "custom:spider-timelapse-card", camera: "camera.tent_cam", tl_id: "grow_bench_tent_cam_1d", storage_dir: "/media/sf_timelapse/Grow-Bench_tent_cam_1d", title: "Grow Bench", interval: 86400 },
    ]);
    expect(root.querySelector("input[type=time]")).toBeTruthy();
  });

  it("keeps a typed folder and a chosen preset", async () => {
    const { el, root, events } = await editor({ ...TL_CFG, storage_dir: "/share/my_lapse" });
    const folder = () => root.querySelectorAll("select")[1] as HTMLSelectElement;
    // (happy-dom does not apply <option selected> to .value, so read the attribute)
    const shown = () => folder().querySelector("option[selected]")?.getAttribute("value");
    expect(shown()).toBe("__custom__");
    const custom = root.querySelectorAll("input[type=text]")[1] as HTMLInputElement;
    expect(custom.value).toBe("/share/my_lapse");
    custom.value = "/media/other";
    custom.dispatchEvent(new Event("change"));
    await el.updateComplete;
    expect(events.at(-1)).toMatchObject({ storage_dir: "/media/other", tl_id: TL_ID });
    folder().value = "/share/sf_timelapse";
    folder().dispatchEvent(new Event("change"));
    await el.updateComplete;
    expect(events.at(-1)).toMatchObject({ storage_dir: "/share/sf_timelapse" });
    expect(shown()).toBe("/share/sf_timelapse");
    expect(root.querySelectorAll("input[type=text]")).toHaveLength(1);
    // HA hands the config back: the preset stays selected.
    (el as unknown as { setConfig(c: unknown): void }).setConfig(events.at(-1));
    await el.updateComplete;
    expect(shown()).toBe("/share/sf_timelapse");
    // Back to the default folder: it follows title changes again.
    folder().value = "/media/sf_timelapse/Grow_tent_cam_5m";
    folder().dispatchEvent(new Event("change"));
    const title = root.querySelector("input[type=text]") as HTMLInputElement;
    title.value = "Veg";
    title.dispatchEvent(new Event("change"));
    await el.updateComplete;
    expect(events.at(-1)).toMatchObject({ storage_dir: "/media/sf_timelapse/Veg_tent_cam_5m", tl_id: "veg_tent_cam_5m" });
  });
});

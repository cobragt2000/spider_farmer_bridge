// <spider-light-card> + editor: render skipping, error toast + restored edits,
// German UI, accessibility, editor config.
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { mount, unmountAll } from "../../harness/driver";
import { makeHass, st } from "../../harness/fake-hass";
import { seHass, seStates } from "../../harness/fixtures-light";

beforeAll(async () => {
  await import("../../../src/index");
});
afterEach(() => unmountAll());

const cfg = { type: "custom:spider-light-card", light: "se1" };

describe("spider-light-card", () => {
  it("skips a hass update that touched nothing it rendered", async () => {
    const d = await mount("spider-light-card", cfg, seHass());
    const spy = vi.spyOn(d.el as unknown as { render: () => unknown }, "render");
    await d.setHass(d.hass.with({ "light.kitchen": st("light.kitchen", "off") }));
    expect(spy).not.toHaveBeenCalled();
    await d.setHass(d.hass.with({ "light.sf_se1_light": st("light.sf_se1_light", "on", { brightness: 128 }) }));
    expect(spy).toHaveBeenCalled();
    expect(d.texts(".gval")).toEqual(["50%"]);
  });

  it("a failed Apply raises a toast and puts the edits back", async () => {
    const h = seHass({ mode: "Automatic" });
    h.failNext.set("sf.set_se_schedule", "Device control is disabled");
    const d = await mount("spider-light-card", cfg, h);
    const toasts: string[] = [];
    document.addEventListener("hass-notification", (e) => toasts.push((e as CustomEvent<{ message: string }>).detail.message));
    await d.change(d.root.querySelector(".sl-live.bri input")!, "40");
    await d.click(d.find(".add", "+ Add period"));
    await d.apply();
    await d.settle();
    expect(h.calls.map((c) => c[1])).toEqual(["turn_on", "set_se_schedule"]);
    expect(toasts).toEqual(["Failed to call service sf/set_se_schedule. Device control is disabled"]);
    expect(d.texts(".period-name")).toEqual(["Period 1", "Period 2", "Period 3"]);
    expect(d.texts(".gval")).toEqual(["40%"]);
    expect((d.root.querySelector(".save-btn") as HTMLButtonElement).disabled).toBe(false);
  });

  it("does not restore a failed Apply over newer edits", async () => {
    const h = seHass();
    let reject: (e: unknown) => void = () => {};
    h.callService = () => new Promise((_, rej) => { reject = rej; });
    const d = await mount("spider-light-card", cfg, h);
    await d.click(d.find(".mode", "Automatic"));
    await d.apply();
    expect(d.texts(".mode.active")).toEqual(["Manual"]);
    await d.change(d.root.querySelector(".sl-live.bri input")!, "20");
    reject({ message: "nope" });
    await d.settle();
    expect(d.texts(".mode.active")).toEqual(["Manual"]);
    expect(d.texts(".gval")).toEqual(["20%"]);
  });

  it("speaks German and labels its controls", async () => {
    const d = await mount("spider-light-card", cfg, seHass({ mode: "Automatic" }, "de"));
    expect(d.texts(".header .title")).toEqual(["Spider Light"]);
    expect(d.texts(".mode")).toEqual(["Manuell", "Automatisch"]);
    expect(d.texts(".section-label")).toEqual(["Zeitplan"]);
    expect(d.texts(".period-name")).toEqual(["Abschnitt 1", "Abschnitt 2"]);
    expect(d.texts(".save-btn")).toEqual(["Übernehmen"]);
    expect(d.root.querySelector(".power")!.getAttribute("aria-label")).toBe("Licht umschalten");
    expect(d.root.querySelector(".power")!.getAttribute("aria-pressed")).toBe("true");
    expect(d.root.querySelector(".mode.active")!.getAttribute("aria-pressed")).toBe("true");
    const days = [...d.all(".period")[0].querySelectorAll(".day")].map((b) => b.getAttribute("aria-pressed"));
    expect(days).toEqual(["false", "true", "true", "true", "true", "true", "false"]);
    const input = d.root.querySelector(".sl-live.bri input") as HTMLInputElement;
    expect(input.getAttribute("aria-label")).toBe("Helligkeit");
    input.value = "40";
    input.dispatchEvent(new Event("input"));
    expect(d.root.querySelector(".sl-live.bri .sl-bub")!.textContent).toBe("40%");
  });
});

describe("spider-light-card-editor", () => {
  async function editor(config: Record<string, unknown>, language = "en") {
    const el = document.createElement("spider-light-card-editor") as HTMLElement & {
      hass: unknown; setConfig(c: Record<string, unknown>): void; updateComplete: Promise<boolean>;
    };
    el.setConfig(config);
    el.hass = seHass({ second: true }, language);
    document.body.appendChild(el);
    await el.updateComplete;
    const events: Record<string, unknown>[] = [];
    el.addEventListener("config-changed", (e) => events.push((e as CustomEvent<{ config: Record<string, unknown> }>).detail.config));
    return { el, root: el.shadowRoot!, events };
  }

  it("lists SE lights by device name and emits config changes", async () => {
    const { el, root, events } = await editor({ type: "custom:spider-light-card", title: "Old" });
    const sel = root.querySelector("select")!;
    expect([...sel.options].map((o) => [o.value, o.textContent?.trim()])).toEqual([
      ["", "Auto (first found)"], ["se1", "SF SE5000 7B21"], ["se2", "Veg light"],
    ]);
    sel.value = "se2";
    sel.dispatchEvent(new Event("change"));
    const title = root.querySelector("input[type=text]") as HTMLInputElement;
    title.value = "";
    title.dispatchEvent(new Event("change"));
    const color = root.querySelector("input[type=color]") as HTMLInputElement;
    color.value = "#00ff00";
    color.dispatchEvent(new Event("change"));
    await el.updateComplete;
    expect(events).toEqual([
      { type: "custom:spider-light-card", title: "Old", light: "se2" },
      { type: "custom:spider-light-card", title: "", light: "se2" },
      { type: "custom:spider-light-card", title: "", light: "se2", accent: "#00ff00" },
    ]);
  });

  it("names a light without a device in the user's language", async () => {
    const el = document.createElement("spider-light-card-editor") as HTMLElement & {
      hass: unknown; setConfig(c: Record<string, unknown>): void; updateComplete: Promise<boolean>;
    };
    el.setConfig({ type: "custom:spider-light-card" });
    el.hass = makeHass({ states: seStates({ second: true }), language: "de" });
    document.body.appendChild(el);
    await el.updateComplete;
    const opts = [...el.shadowRoot!.querySelectorAll("option")].map((o) => o.textContent?.trim());
    expect(opts).toEqual(["Auto (erstes gefundenes)", "SF SE5000 7B21", "SE-Licht (se2)"]);
  });
});

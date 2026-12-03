// Audit: the config YAML the card editors emit.
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { Driver } from "../harness/driver";
import { seHass } from "../harness/fixtures-light";
import { load, only } from "./_mount";

beforeAll(load);
afterEach(() => { document.body.innerHTML = ""; });

const events = new WeakMap<Driver, unknown[]>();
const listen = (d: Driver) => {
  const out: unknown[] = [];
  events.set(d, out);
  d.el.addEventListener("config-changed", (e) => out.push((e as CustomEvent<{ config: unknown }>).detail.config));
};

describe("spider-light-card-editor", () => {
  // AUDIT-K16: clearing a select ("Auto (first found)") or the title keeps the key with an
  // empty value ("light: ''", "title: ''") rather than deleting it, so each edit emits a
  // full config-changed event.
  it("AUDIT-K16 emits an empty value (not a deleted key) when a field is cleared", async () => {
    const rew = await only("spider-light-card-editor",
      { type: "custom:spider-light-card", title: "Old", light: "se1" }, () => seHass({ second: true }),
      async (d) => {
        listen(d);
        const sel = d.root.querySelector("select") as HTMLSelectElement;
        await d.change(sel, "", ["change"]);
        const title = d.root.querySelector("input[type=text]") as HTMLInputElement;
        await d.change(title, "", ["change"]);
      }, (d) => events.get(d) ?? []);
    expect(rew).toEqual([
      { type: "custom:spider-light-card", title: "Old", light: "" },
      { type: "custom:spider-light-card", title: "", light: "" },
    ]);
  });
});

// Entity ids are built only in core/ids.ts (and parsed in core/discovery.ts).
import { describe, expect, it } from "vitest";
import { read, rel, sourceFiles } from "./src-scan";

const DOMAINS = "sensor|binary_sensor|switch|number|select|text|light|fan|button";
// "sensor.sf_…" or `switch.sf_${…}` in a string/template literal (regex literals are fine).
const ID_LITERAL = new RegExp(`["'\`](?:${DOMAINS})\\.sf_`, "g");
const ALLOWED = new Set(["core/ids.ts", "core/discovery.ts"]);

describe("entity id construction", () => {
  it("happens only in core/ids.ts", () => {
    const bad: string[] = [];
    for (const f of sourceFiles()) {
      if (ALLOWED.has(rel(f))) continue;
      const src = read(f);
      for (const m of src.matchAll(ID_LITERAL)) {
        bad.push(`${rel(f)}:${src.slice(0, m.index).split("\n").length}`);
      }
    }
    expect(bad).toEqual([]);
  });
});

// Tile ordering helpers: applyOrder, unifiedOrder, moveId and orderDirty.
import { describe, expect, it } from "vitest";
import { applyOrder, moveId, orderDirty, unifiedOrder } from "../../../src/cards/tent/tabs/overview/order";
import type { TileItem } from "../../../src/cards/tent/api";

const id = (x: string) => x;
const item = (i: string, full = false): TileItem => ({ id: i, tpl: i, ...(full ? { full } : {}) });

describe("applyOrder", () => {
  const cases: [string[], string[]][] = [
    [["a", "b", "c"], []],
    [["a", "b", "c"], ["c", "a"]],
    [["a", "b", "c", "d"], ["x", "d", "b"]],
    [["a"], ["a", "b"]],
    [[], ["a"]],
    [["a", "b", "c"], ["c", "c", "b"]],
  ];
  for (const [items, order] of cases) {
    it(`${items.join()} by ${order.join()}`, () => {
      expect(applyOrder(items, id, order)).toMatchSnapshot();
    });
  }
});

describe("unifiedOrder", () => {
  const items = [item("quickrow:devices", true), item("quickrow:ac5", true), item("temperature"), item("energy"), item("light:light_1")];
  const cases: string[][] = [
    [],
    ["energy", "temperature"],
    ["light:light_1", "quickrow:ac5", "temperature"],
    ["quickrow:devices", "quickrow:ac5", "energy"],
  ];
  for (const saved of cases) {
    it(`saved ${saved.join() || "(none)"}`, () => {
      expect(unifiedOrder(items, saved).map((t) => t.id)).toMatchSnapshot();
    });
  }
});

describe("moveId (reorderMove)", () => {
  const list = ["a", "b", "c", "d"];
  const cases: [string, string][] = [["a", "c"], ["d", "a"], ["b", "b"], ["x", "a"], ["c", "d"]];
  for (const [drag, target] of cases) {
    it(`${drag} -> ${target}`, () => {
      expect(moveId(list, drag, target) ?? list).toMatchSnapshot();
    });
  }
});

describe("orderDirty (reorderDirty)", () => {
  const o = (params: string[]) => ({ params, devices: [], outlets: [], all: [] as string[] });
  const cases: [ReturnType<typeof o> | null, ReturnType<typeof o> | null, Record<string, boolean> | null, Record<string, boolean>][] = [
    [o(["a", "b"]), o(["a", "b"]), {}, {}],
    [o(["b", "a"]), o(["a", "b"]), {}, {}],
    [o(["a"]), o(["a"]), { x: true }, {}],
    [o(["a"]), o(["a"]), { x: true, y: true }, { y: true, x: true }],
    [o(["a"]), o(["a"]), { x: false }, {}],
    [null, o(["a"]), {}, { x: true }],
    [o(["a"]), o(["a"]), null, { x: true }],
  ];
  cases.forEach(([draft, base, hd, hidden], i) => {
    it(`case ${i}`, () => {
      expect(orderDirty(draft, base, hd, hidden)).toMatchSnapshot();
    });
  });
});

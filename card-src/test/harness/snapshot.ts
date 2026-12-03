// Self-owned snapshot regression: write the value as the expected snapshot when it is missing or
// UPDATE_SNAPSHOTS=1, otherwise assert the value still equals it. The snapshots are the card's own
// output, captured once; nothing is compared against another implementation.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect } from "vitest";

const DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../snapshot/__snapshots__");

export function snapshotPath(name: string): string {
  return resolve(DIR, `${name}.json`);
}

/** Record the value (missing file or UPDATE_SNAPSHOTS=1) or assert it matches the stored snapshot. */
export function snapshot(name: string, value: unknown): void {
  const p = snapshotPath(name);
  const json = JSON.stringify(value, null, 1);
  if (!existsSync(p) || process.env.UPDATE_SNAPSHOTS === "1") {
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, json + "\n");
    return;
  }
  expect(JSON.parse(json)).toEqual(JSON.parse(readFileSync(p, "utf8")));
}

// A snapshot scenario: DOM-level steps run against the card, whose output is captured as the
// expected snapshot (snapshot/__snapshots__/<name>.json) and checked on later runs.
import type { Driver } from "../harness/driver";
import type { FakeHass } from "../harness/fake-hass";

export interface Scenario {
  /** Snapshot file name: test/snapshot/__snapshots__/<name>.json */
  name: string;
  tag: string;
  config: Record<string, unknown>;
  hass: () => FakeHass;
  run: (d: Driver) => Promise<void>;
  /** What is snapshotted (default: the recorded service calls). */
  result?: (d: Driver) => unknown;
  /** Not exercised yet: the scenario is skipped. */
  pending?: boolean;
}

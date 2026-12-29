import { describe, expect, it } from "bun:test";
import {
  FAULT_POINTS,
  type FaultPointName,
  faultPoint,
  installFaultHandler,
} from "@acharapakha/factory-platform/fault-hook";

// One process per test file: the handler can be installed once, so this file walks the
// lifecycle in order, from no handler to an installed one to a refused second install.

describe("fault hook", () => {
  // Why: production never installs a handler, so every point must do nothing, whatever it is passed.
  it("with no handler installed, every point is a no-op", () => {
    for (const name of FAULT_POINTS) expect(faultPoint(name)).toBe(undefined);
  });

  // Why: test composition observes every point through the one installed handler; a second install
  // would let later code replace or stack handlers, so it is refused.
  it("an installed handler receives each point reached; a second install throws", () => {
    const reached: FaultPointName[] = [];
    installFaultHandler((name) => reached.push(name));
    for (const name of FAULT_POINTS) faultPoint(name);
    expect(reached).toStrictEqual([...FAULT_POINTS]);
    expect(() => installFaultHandler(() => undefined)).toThrow(/already installed/);
    faultPoint("commit-turn.before-commit");
    expect(reached.length).toBe(FAULT_POINTS.length + 1);
  });
});

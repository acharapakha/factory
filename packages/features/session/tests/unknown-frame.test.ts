import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { ApplicationFailure } from "@temporalio/workflow";
import { fixture, Lab } from "./harness.ts";

const lab = new Lab();
before(() => lab.open());
after(() => lab.env.teardown());

// Why: "another provider" would send the owner in the wrong direction, and every new attempt would meet the same line.
for (const [reason, line] of [
  ["unknown_frame_system_mystery", "system_mystery"],
  ["unknown_frame", "unnamed"],
] as const)
  test(`a line of the program that nobody knows ends the run at once and names it: ${line}`, async () => {
    const f = fixture();
    let turns = 0;
    f.fakes["session.runTurn.v1"] = async () => {
      turns += 1;
      const loss = { kind: "runtime_error", errorClass: "adapter_incompatible", submissionPhase: "unknown", reason };
      throw ApplicationFailure.nonRetryable("lost", "turn_lost", loss);
    };
    await assert.rejects(lab.run(f), (error: unknown) => {
      let cause = error;
      while (cause instanceof Error && cause.cause) cause = cause.cause;
      assert.ok(cause instanceof ApplicationFailure, String(cause));
      assert.deepEqual([cause.type, cause.details], ["unknown_frame", [line]]);
      return true;
    });
    assert.equal(turns, 1);
    assert.equal(f.transitions.at(-1)?.toState, "failed");
    assert.ok(f.releases.length);
  });

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { ApplicationFailure } from "@temporalio/workflow";
import { fixture, Lab } from "./harness.ts";

const lab = new Lab();
before(() => lab.open());
after(() => lab.env.teardown());

// Why: "another provider" would send the owner in the wrong direction, and every new attempt would meet the same thing.
for (const [reason, submissionPhase, type, detail] of [
  ["unknown_frame_system_mystery", "unknown", "unknown_frame", "system_mystery"],
  ["unknown_frame", "unknown", "unknown_frame", "unnamed"],
  ["hook_ran", "unknown", "program_mismatch", "hook_ran"],
  ["program_version_unknown", "before_input", "program_mismatch", "program_version_unknown"],
] as const)
  test(`a program that doesn't fit ends the run at once and says why: ${type}, ${detail}`, async () => {
    const f = fixture();
    let turns = 0;
    f.fakes["session.runTurn.v1"] = async () => {
      turns += 1;
      const loss = { kind: "runtime_error", errorClass: "adapter_incompatible", submissionPhase, reason };
      throw ApplicationFailure.nonRetryable("lost", "turn_lost", loss);
    };
    await assert.rejects(lab.run(f), (error: unknown) => {
      let cause = error;
      while (cause instanceof Error && cause.cause) cause = cause.cause;
      assert.ok(cause instanceof ApplicationFailure, String(cause));
      assert.deepEqual([cause.type, cause.details], [type, [detail]]);
      return true;
    });
    assert.equal(turns, 1);
    assert.equal(f.transitions.at(-1)?.toState, "failed");
    assert.ok(f.releases.length);
  });

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { ApplicationFailure } from "@temporalio/workflow";
import { completion, endedWith, fixture, Lab } from "./harness.ts";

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
    f.fakes["session.readJournal.v1"] = async ({ projectId, runId, logicalTurn, fence }) => {
      const loss = { kind: "runtime_error", errorClass: "adapter_incompatible", submissionPhase, reason } as const;
      const { journalRef: journalId, journalDigest: digest } = completion({ logicalTurn, fence });
      const turn = { projectId, runId, logicalTurn, fence, batchId: "batch", journalId, digest };
      return { variant: "found", ...turn, phase: "lost", loss };
    };
    await assert.rejects(lab.run(f), (error: unknown) => {
      let cause = error;
      while (cause instanceof Error && cause.cause) cause = cause.cause;
      assert.ok(cause instanceof ApplicationFailure, String(cause));
      assert.deepEqual([cause.type, cause.details], [type, [detail, { safe: true }]]);
      return true;
    });
    assert.equal(turns, 1);
    // Only a loss that its journal also puts before the input used nothing. Otherwise a missing report matters.
    const unused = submissionPhase === "before_input";
    assert.equal(f.abandonments[0]?.event, unused ? "nothing_presented" : "failover_fresh_session");
    assert.equal(f.abandonments[0]?.notLaunched, unused || undefined);
    assert.equal(f.transitions.at(-1)?.toState, "failed");
    assert.ok(f.releases.length);
    const { events } = await lab.handle(f).fetchHistory();
    assert.ok(
      !events?.some((e) => e.activityTaskScheduledEventAttributes?.activityType?.name === "context.recordSummary.v1"),
    );
  });

// A stalled agent gets fresh attempts, but the owner still needs the last journal's reason.
for (const [reason, message] of [
  ["progress_silent", /no activity/],
  ["progress_loop", /same failing call/],
] as const)
  test(`${reason} exhausts the configured recoveries and ends the run with its own reason`, async () => {
    const f = fixture();
    f.snapshot.values["run.max_recoveries"] = 2;
    const loss = {
      kind: "runtime_error",
      errorClass: "transient",
      submissionPhase: "unknown",
      reason,
    } as const;
    f.fakes["session.runTurn.v1"] = async (input) => {
      f.executions.push(input);
      throw ApplicationFailure.nonRetryable("lost", "turn_lost", loss);
    };
    f.fakes["session.readJournal.v1"] = async ({ projectId, runId, logicalTurn }) => {
      const last = f.executions.at(-1);
      assert.ok(last);
      const { fence, batchId } = last;
      const { journalRef: journalId, journalDigest: digest } = completion(last);
      return {
        variant: "found",
        projectId,
        runId,
        logicalTurn,
        fence,
        batchId,
        journalId,
        digest,
        phase: "lost",
        loss,
      };
    };
    await assert.rejects(lab.run(f), endedWith(reason, message, true));
    assert.equal(new Set(f.executions.map((e) => e.fence.attemptId)).size, 3);
    assert.equal(f.executions.length, 3);
    assert.equal(f.transitions.at(-1)?.toState, "failed");
  });

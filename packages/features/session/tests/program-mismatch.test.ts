import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { ApplicationFailure } from "@temporalio/workflow";
import { completion, endedWith, fixture, Lab } from "./harness.ts";

const lab = new Lab();

describe("program mismatch", () => {
  beforeAll(() => lab.open());

  afterAll(() => lab.env.teardown());

  // Why: "another provider" would send the owner in the wrong direction, and every new attempt would meet the same thing.
  for (const [reason, submissionPhase, type, detail] of [
    ["unknown_frame_system_mystery", "unknown", "unknown_frame", "system_mystery"],
    ["unknown_frame", "unknown", "unknown_frame", "unnamed"],
    ["hook_ran", "unknown", "program_mismatch", "hook_ran"],
    ["program_version_unknown", "before_input", "program_mismatch", "program_version_unknown"],
  ] as const)
    it(`a program that doesn't fit ends the run at once and says why: ${type}, ${detail}`, async () => {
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
      await expect(lab.run(f)).rejects.toThrow(
        expect.toSatisfy((error: unknown) => {
          let cause = error;
          while (cause instanceof Error && cause.cause) cause = cause.cause;
          if (!(cause instanceof ApplicationFailure)) expect.unreachable(String(cause));
          expect([cause.type, cause.details]).toStrictEqual([type, [detail, { safe: true }]]);
          return true;
        }),
      );
      if (turns !== 1) expect.unreachable();
      // Only a loss that its journal also puts before the input used nothing. Otherwise a missing report matters.
      const unused = submissionPhase === "before_input";
      expect(f.abandonments[0]?.event).toBe(unused ? "nothing_presented" : "failover_fresh_session");
      expect(f.abandonments[0]?.notLaunched).toBe(unused || undefined);
      if (f.transitions.at(-1)?.toState !== "failed") expect.unreachable();
      if (!f.releases.length) expect.unreachable();
      const { events } = await lab.handle(f).fetchHistory();
      if (
        events?.some((e) => e.activityTaskScheduledEventAttributes?.activityType?.name === "context.recordSummary.v1")
      )
        expect.unreachable();
    });

  // An agent that is stuck gets fresh attempts, but the owner still needs the last journal's reason.
  for (const [reason, message] of [
    ["progress_silent", /no activity/],
    ["progress_loop", /same failing call/],
    ["protected_path", /rule for protected files/],
  ] as const)
    it(`${reason} exhausts the configured recoveries and ends the run with its own reason`, async () => {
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
        if (!last) expect.unreachable();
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
      await expect(lab.run(f)).rejects.toSatisfy(endedWith(reason, message, true));
      if (new Set(f.executions.map((e) => e.fence.attemptId)).size !== 3) expect.unreachable();
      if (f.executions.length !== 3) expect.unreachable();
      // The log names the run and the reason of every lost turn.
      const lines = f.warnings.filter(([line]) => line === "A turn was lost");
      expect(lines).toHaveLength(3);
      for (const [, facts] of lines) expect(facts).toMatchObject({ runId: f.start.runId, reason });
      if (f.transitions.at(-1)?.toState !== "failed") expect.unreachable();
    });
});

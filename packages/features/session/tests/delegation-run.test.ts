import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import * as wire from "@acharapakha/factory-contracts";
import { ApplicationFailure } from "@temporalio/workflow";
import { completion, endedWith, fixture, Lab } from "./harness.ts";

const lab = new Lab();

describe("delegation run", () => {
  beforeAll(() => lab.open());

  afterAll(() => lab.env.teardown());

  // Why: RunWorkflow must forward delegation selectors to assembly and end an out-of-scope helper safely
  // without retrying so the parent workflow can record out_of_scope and move on to the closing run.
  it("RunWorkflow forwards delegation selectors and ends an out-of-scope helper safely without retry", async () => {
    const parentRunId = "parent-run";
    if (!wire.validateRunId(parentRunId)) expect.unreachable();
    const delegation = { variant: "helper", parentRunId, partIndex: 0 } as const;

    const ok = fixture();
    const seen: wire.AssemblyRequest["delegation"][] = [];
    const assemble = ok.fakes["session.recordAssembly.v1"];
    ok.fakes["session.recordAssembly.v1"] = (request) => {
      seen.push(request.delegation);
      if (!assemble) expect.unreachable();
      return assemble(request);
    };
    ok.start.delegation = delegation;
    const done = await lab.run(ok);
    if (done.result.variant !== "completed") expect.unreachable();
    expect(seen).toStrictEqual([delegation]);

    const bad = fixture();
    bad.start.delegation = delegation;
    let attempts = 0;
    bad.fakes["session.runTurn.v1"] = async () => {
      attempts += 1;
      throw ApplicationFailure.nonRetryable("lost", "turn_lost", {
        kind: "runtime_error",
        errorClass: "fatal",
        submissionPhase: "unknown",
        reason: "out_of_scope",
      });
    };
    bad.fakes["session.readJournal.v1"] = async ({ projectId, runId, logicalTurn, fence }) => {
      const loss = {
        kind: "runtime_error",
        errorClass: "fatal",
        submissionPhase: "unknown",
        reason: "out_of_scope",
      } as const;
      const { journalRef: journalId, journalDigest: digest } = completion({ logicalTurn, fence });
      return {
        variant: "found",
        projectId,
        runId,
        logicalTurn,
        fence,
        batchId: "batch",
        journalId,
        digest,
        phase: "lost",
        loss,
      };
    };
    await expect(lab.run(bad)).rejects.toThrow(
      expect.toSatisfy((error: unknown) => {
        let cause: unknown = error;
        while (cause instanceof Error && cause.cause) cause = cause.cause;
        if (!(cause instanceof ApplicationFailure)) expect.unreachable(String(cause));
        expect([cause.type, cause.details]).toStrictEqual(["out_of_scope", [null, { safe: true }]]);
        return true;
      }),
    );
    if (attempts !== 1) expect.unreachable();
    if (bad.transitions.at(-1)?.toState !== "failed") expect.unreachable();
    if (!bad.releases.some((r) => r.reason === "ended")) expect.unreachable();
  });

  // Both a deadline and the parent's refusal of a successor can leave the stage running.
  for (const causeRef of ["helper_time_over", "unfinishable"]) {
    it(`a helper cancelled for ${causeRef} cannot leave its slot to the next part`, async () => {
      const f = fixture();
      const parentRunId = "writer";
      if (!wire.validateRunId(parentRunId)) expect.unreachable();
      f.start.delegation = { variant: "helper", parentRunId, partIndex: 0 };
      const admit = f.fakes["scheduling.admit.v1"];
      if (!admit) expect.unreachable();
      f.fakes["scheduling.admit.v1"] = async (input) => {
        if (f.releases.length)
          await lab
            .handle(f)
            .signal("session.runCommand.v1", { kind: "cancel", projectId: f.start.projectId, causeRef });
        return admit(input);
      };
      const release = f.fakes["scheduling.release.v1"];
      if (!release) expect.unreachable();
      f.fakes["scheduling.release.v1"] = async (input) => {
        if (input.reason === "wait") return release(input);
        throw ApplicationFailure.nonRetryable("slot still held", "invalid_request");
      };
      await expect(lab.run(f)).rejects.toSatisfy(endedWith("run_end_unproven", /./));
    });
  }

  for (const role of ["writer", "helper", "recovered writer"])
    it(`a completed ${role} cannot hand off while its slot is still held`, async () => {
      const f = fixture();
      const parentRunId = "writer";
      if (!wire.validateRunId(parentRunId)) expect.unreachable();
      if (role === "helper") f.start.delegation = { variant: "helper", parentRunId, partIndex: 0 };
      else {
        const prepare = f.fakes["session.prepareCommit.v1"];
        if (!prepare) expect.unreachable();
        f.fakes["session.prepareCommit.v1"] = async (input) => ({
          ...(await prepare(input)),
          stagedRequestIds: [{ logicalTurn: input.logicalTurn, publicationSlot: 1 }],
        });
      }
      if (role === "recovered writer") {
        const command = (kind: "stop" | "resume") =>
          lab.handle(f).signal("session.runCommand.v1", {
            kind,
            projectId: f.start.projectId,
            commandKey: crypto.randomUUID(),
          });
        f.hooks.committing = async () => {
          await command("stop");
          throw ApplicationFailure.nonRetryable("lost reply", "attempt_superseded");
        };
        f.hooks.transition = async ({ toState }) => {
          if (toState === "stopped") await command("resume");
        };
        f.fakes["session.abandonTurn.v1"] = async ({ logicalTurn }) => ({
          variant: "already_committed",
          logicalTurn,
          checkpointId: "checkpoint",
        });
      }
      const release = f.fakes["scheduling.release.v1"];
      if (!release) expect.unreachable();
      f.fakes["scheduling.release.v1"] = async (input) => {
        if (input.reason === "wait") return release(input);
        return { variant: "stale_generation", currentGeneration: 2 };
      };
      await expect(lab.run(f)).rejects.toSatisfy(endedWith("run_end_unproven", /./));
    });

  // Why: ordinary runs must keep their recovery path on out_of_scope losses so recorded histories stay compatible,
  // and a non-retryable bindBatch refusal (e.g. missing helper report provenance) must end the run without looping.
  it("ordinary run recovers from out_of_scope loss, and closing run ends clearly on bindBatch refusal", async () => {
    const ordinary = fixture();
    let attempts = 0;
    let lost: wire.TurnExecution | undefined;
    const runTurn = ordinary.fakes["session.runTurn.v1"];
    ordinary.fakes["session.runTurn.v1"] = async (input) => {
      attempts += 1;
      if (attempts === 1) {
        lost = input;
        throw ApplicationFailure.nonRetryable("lost", "turn_lost", {
          kind: "runtime_error",
          errorClass: "transient",
          submissionPhase: "unknown",
          reason: "out_of_scope",
        });
      }
      if (!runTurn) expect.unreachable();
      return runTurn(input);
    };
    ordinary.fakes["session.readJournal.v1"] = async ({ projectId, runId, logicalTurn }) => {
      if (!lost) expect.unreachable();
      const { journalRef: journalId, journalDigest: digest } = completion(lost);
      return {
        variant: "found",
        projectId,
        runId,
        logicalTurn,
        fence: lost.fence,
        batchId: lost.batchId,
        journalId,
        digest,
        phase: "lost",
        loss: {
          kind: "runtime_error",
          errorClass: "transient",
          submissionPhase: "unknown",
          reason: "out_of_scope",
        },
      };
    };
    const recovered = await lab.run(ordinary);
    if (recovered.result.variant !== "completed") expect.unreachable();
    if (attempts !== 2) expect.unreachable();

    const closing = fixture();
    const parentRunId = "parent-run";
    if (!wire.validateRunId(parentRunId)) expect.unreachable();
    closing.start.delegation = { variant: "closing", parentRunId };
    let bindCalls = 0;
    closing.fakes["messaging.bindBatch.v1"] = async () => {
      bindCalls += 1;
      throw ApplicationFailure.nonRetryable("Missing helper report checkpoint for part 0", "invalid_request");
    };
    await expect(lab.run(closing)).rejects.toThrow(
      expect.toSatisfy((error: unknown) => {
        let cause: unknown = error;
        while (cause instanceof Error && cause.cause) cause = cause.cause;
        if (!(cause instanceof ApplicationFailure)) expect.unreachable(String(cause));
        // The run names the refusal as its own reason, so its item can stand still for it.
        expect(cause.type).toBe("task_text_unusable");
        expect(cause.message).toBe("The text of the task was refused before its agent began");
        return true;
      }),
    );
    if (bindCalls !== 1) expect.unreachable();
    if (!closing.releases.some((r) => r.reason === "ended")) expect.unreachable();
  });
});

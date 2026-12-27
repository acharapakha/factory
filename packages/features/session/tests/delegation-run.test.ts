import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import * as wire from "@acharapakha/factory-contracts";
import { ApplicationFailure } from "@temporalio/workflow";
import { completion, endedWith, fixture, Lab } from "./harness.ts";

const lab = new Lab();
before(() => lab.open());
after(() => lab.env.teardown());

// Why: RunWorkflow must forward delegation selectors to assembly and end an out-of-scope helper safely
// without retrying so the parent workflow can record out_of_scope and move on to the closing run.
test("RunWorkflow forwards delegation selectors and ends an out-of-scope helper safely without retry", async () => {
  const parentRunId = "parent-run";
  assert.ok(wire.validateRunId(parentRunId));
  const delegation = { variant: "helper", parentRunId, partIndex: 0 } as const;

  const ok = fixture();
  const seen: wire.AssemblyRequest["delegation"][] = [];
  const assemble = ok.fakes["session.recordAssembly.v1"];
  ok.fakes["session.recordAssembly.v1"] = (request) => {
    seen.push(request.delegation);
    assert.ok(assemble);
    return assemble(request);
  };
  ok.start.delegation = delegation;
  const done = await lab.run(ok);
  assert.equal(done.result.variant, "completed");
  assert.deepEqual(seen, [delegation]);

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
  await assert.rejects(lab.run(bad), (error: unknown) => {
    let cause: unknown = error;
    while (cause instanceof Error && cause.cause) cause = cause.cause;
    assert.ok(cause instanceof ApplicationFailure, String(cause));
    assert.deepEqual([cause.type, cause.details], ["out_of_scope", [null, { safe: true }]]);
    return true;
  });
  assert.equal(attempts, 1);
  assert.equal(bad.transitions.at(-1)?.toState, "failed");
  assert.ok(bad.releases.some((r) => r.reason === "ended"));
});

// Both a deadline and the parent's refusal of a successor can leave the stage running.
for (const causeRef of ["helper_time_over", "unfinishable"]) {
  test(`a helper cancelled for ${causeRef} cannot leave its slot to the next part`, async () => {
    const f = fixture();
    const parentRunId = "writer";
    assert.ok(wire.validateRunId(parentRunId));
    f.start.delegation = { variant: "helper", parentRunId, partIndex: 0 };
    const admit = f.fakes["scheduling.admit.v1"];
    assert.ok(admit);
    f.fakes["scheduling.admit.v1"] = async (input) => {
      if (f.releases.length)
        await lab.handle(f).signal("session.runCommand.v1", { kind: "cancel", projectId: f.start.projectId, causeRef });
      return admit(input);
    };
    const release = f.fakes["scheduling.release.v1"];
    assert.ok(release);
    f.fakes["scheduling.release.v1"] = async (input) => {
      if (input.reason === "wait") return release(input);
      throw ApplicationFailure.nonRetryable("slot still held", "invalid_request");
    };
    await assert.rejects(lab.run(f), endedWith("run_end_unproven", /./));
  });
}

for (const role of ["writer", "helper"])
  test(`a completed ${role} cannot hand off while its slot is still held`, async () => {
    const f = fixture();
    const parentRunId = "writer";
    assert.ok(wire.validateRunId(parentRunId));
    if (role === "helper") f.start.delegation = { variant: "helper", parentRunId, partIndex: 0 };
    else {
      const prepare = f.fakes["session.prepareCommit.v1"];
      assert.ok(prepare);
      f.fakes["session.prepareCommit.v1"] = async (input) => ({
        ...(await prepare(input)),
        stagedRequestIds: [{ logicalTurn: input.logicalTurn, publicationSlot: 1 }],
      });
    }
    const release = f.fakes["scheduling.release.v1"];
    assert.ok(release);
    f.fakes["scheduling.release.v1"] = async (input) => {
      if (input.reason !== "ended") return release(input);
      return { variant: "stale_generation", currentGeneration: 2 };
    };
    await assert.rejects(lab.run(f), endedWith("run_end_unproven", /./));
  });

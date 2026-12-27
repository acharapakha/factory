import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import * as wire from "@acharapakha/factory-contracts";
import { ApplicationFailure } from "@temporalio/workflow";
import { completion, fixture, Lab } from "./harness.ts";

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

import assert from "node:assert/strict";
import { test } from "node:test";
import { validateAutomaticReturnRequest } from "@acharapakha/factory-contracts";
import { TestWorkflowEnvironment } from "@temporalio/testing";
import { Worker } from "@temporalio/worker";
import { contractChecked } from "./contract-checks.ts";
import { bundle } from "./harness.ts";
import { requestReturn } from "./test-workflows.ts";

// Why: a lost answer may hide a committed return. Retry the same request within one bounded call.
test("the CI return gets two attempts of 90 seconds within three minutes", async (t) => {
  const request = {
    projectId: "proj-1",
    itemId: "item-1",
    traversalId: "trv-1",
    stageId: "ship",
    requestId: "req-1",
    approvalId: "approval-1",
    operationId: "operation-1",
    dispatchAttemptId: "attempt-1",
  };
  assert.ok(validateAutomaticReturnRequest(request));
  const env = await TestWorkflowEnvironment.createTimeSkipping();
  t.after(() => env.teardown());
  const taskQueue = "return-ci";
  const attempts: unknown[] = [];
  const worker = await Worker.create({
    connection: env.nativeConnection,
    taskQueue,
    workflowBundle: await bundle(),
    activities: contractChecked({
      "gate.returnCi.v1": async (input) => {
        attempts.push(input);
        if (attempts.length === 1) throw new Error("lost answer");
        return { variant: "returned", ref: "return-1", number: 1 };
      },
    }),
  });
  await worker.runUntil(async () => {
    const handle = await env.client.workflow.start(requestReturn, {
      workflowId: "wi/item-1",
      taskQueue,
      args: [request],
      workflowRunTimeout: "5m",
    });
    assert.deepEqual(await handle.result(), { answer: { variant: "returned", ref: "return-1", number: 1 }, count: 1 });
    assert.deepEqual(attempts, [request, request]);
    const history = await handle.fetchHistory();
    const scheduled = history.events?.find(
      (event) => event.activityTaskScheduledEventAttributes,
    )?.activityTaskScheduledEventAttributes;
    assert.equal(Number(scheduled?.startToCloseTimeout?.seconds), 90);
    assert.equal(Number(scheduled?.scheduleToCloseTimeout?.seconds), 180);
    assert.equal(scheduled?.retryPolicy?.maximumAttempts, 2);
  });
});

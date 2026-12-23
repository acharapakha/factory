import assert from "node:assert/strict";
import { test } from "node:test";
import type { RunTransitionRequest } from "@acharapakha/factory-contracts";
import { acceptCommand, type CommandRequest, submitIntake } from "@acharapakha/factory-platform-db";
import { openProject } from "@acharapakha/factory-testkit/live-run";
import { interruption } from "../src/bindings/activities.ts";
import { ticketSource } from "./whole-path/intake-start.ts";

// Why: this decides which event ends a run. A stop taken for a cancel ends work that the owner only wanted to pause,
// and a cause that nobody stored would let a workflow's mistake end a run.
test("only a stored command or an item of this project interrupts a run", async (t) => {
  const { context, projectId, openAsClient } = await openProject(t);
  const owner = await openAsClient();
  const request = (commandId: string, operationName: string, target: string): CommandRequest => ({
    commandId,
    operationName,
    target,
    preconditions: {},
    payload: {},
    originalSchemaId: `urn:factory:test:${operationName}:1`,
    causation: { variant: "root", correlationId: commandId },
    servingBuild: "test",
  });
  const { ticket, workType, build } = await ticketSource(projectId);
  const { connectorInstanceId, id: sourceObjectId, identifier, objective } = ticket;
  const { resultingRef } = await submitIntake(
    owner,
    request("start", "SubmitIntake", identifier),
    { connectorInstanceId, sourceObjectId, ticket: { identifier, objective }, workType },
    build,
    () => ({ code: "invalid_request", recovery: { variant: "none" } }),
  );
  const itemId = String(resultingRef?.id);
  const keys: string[] = [];
  for (const operation of ["StopWork", "CancelWork", "RetryWork"])
    await acceptCommand(owner, request(operation, operation, itemId), (commandKey) => {
      keys.push(commandKey);
      return {
        contract: "urn:factory:pipeline:OwnerCommand:1",
        payload: { variant: "cancel", commandKey, projectId, itemId, reasonRef: "owner_cancelled" },
      };
    });
  const why = async (named: Pick<RunTransitionRequest, "commandKey" | "causeRef">) =>
    (await interruption(context, named))?.type;

  const [stop, cancel, other] = keys;
  assert.ok(stop && cancel && other);
  assert.equal(await why({ commandKey: stop }), "stop_authorized");
  assert.equal(await why({ commandKey: cancel }), "run_cancelled");
  assert.equal(await why({ commandKey: other }), undefined);
  assert.equal(await why({ commandKey: `${cancel}-unknown` }), undefined);

  for (const causeRef of ["unfinishable", "workflow_failed", itemId, `${itemId.replace("item-", "task-")}-1`])
    assert.equal(await why({ causeRef }), "run_cancelled", causeRef);
  for (const causeRef of [`item-${"0".repeat(64)}`, `task-${"0".repeat(64)}-1`, `${itemId}x`, "successor"])
    assert.equal(await why({ causeRef }), undefined, causeRef);
  assert.equal(await why({}), undefined);
});

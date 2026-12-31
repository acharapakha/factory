import { expect, test } from "bun:test";
import { validateItemId, validateProjectId } from "@acharapakha/factory-contracts";
import { ok } from "@acharapakha/factory-contracts/kernel";
import { ItemStartStore } from "@acharapakha/factory-platform-db/started-service-store";
import {
  type CommandRequest,
  readItem,
  readItemIntake,
  recordAdmission,
  recordItemTransition,
  resolveTakenOverWork,
  submitIntake,
  takeOverWork,
} from "../src/index.ts";

const projectId = "9fc052c5-e856-44c8-956c-934033361f4d";
const itemId = "original";
const baseRevision = "a".repeat(40);
const labels = { untrusted: true, sensitive: false, uSources: ["ticket"], sSources: [] };
const ticket = { identifier: "T-1", objective: { text: "Ticket objective", labels } };

function command(operationName: string, commandId: string, payload: CommandRequest["payload"] = {}): CommandRequest {
  return {
    operationName,
    commandId,
    target: itemId,
    originalSchemaId: `urn:factory:work:${operationName}:1`,
    causation: { variant: "root", correlationId: commandId },
    servingBuild: "test",
    preconditions: {},
    payload,
  };
}

async function takenOver(roundBase?: string) {
  if (!validateProjectId(projectId)) throw new Error("Invalid fixture project");
  const { context, owner, actor } = await new ItemStartStore(projectId).open({ verifiedOwnerChannel: true });
  if (!validateItemId(itemId)) throw new Error("Invalid fixture item");
  const started = await submitIntake(
    owner,
    command("SubmitIntake", "start"),
    {
      connectorInstanceId: "tracker",
      sourceObjectId: "ticket",
      ticket,
      workType: "reviewed",
    },
    () =>
      ok({
        kind: "start",
        itemId,
        projectId,
        stagePlans: { implement: { tasks: [{ taskId: "old-writer" }] }, ship: { tasks: [], gates: ["ship_gate"] } },
      }),
    () => expect.unreachable(),
  );
  if (!started.resultingRef) expect.unreachable();
  await recordAdmission(context, started.resultingRef.provenanceRef, {
    variant: "admitted",
    repository: "repo",
    baseRevision,
  });
  const fact = {
    eventId: "failed",
    contexts: [{ kind: "item", id: itemId }],
    labels,
    provenance: {
      provenanceId: "failed",
      sourceKind: "factory_control",
      producer: actor,
      parentRefs: [],
      observedAt: "2026-12-30T08:00:00.000Z",
      labels,
    },
    servingBuild: "test",
    causation: { variant: "root", correlationId: "start" },
  } satisfies Parameters<typeof recordItemTransition>[3];
  if (roundBase) {
    await recordItemTransition(
      context,
      {
        projectId,
        itemId,
        workflowId: `wi/${itemId}`,
        effectSeq: 1,
        fromState: "received",
        toState: "running",
        causation: fact.causation,
      },
      {
        expectedRevision: 0,
        workType: "reviewed",
        enter: { stageId: "implement", traversalId: "round" },
        round: { traversalId: "round", baseRevision: roundBase, reason: "target_changed" },
      },
      { ...fact, eventId: "running" },
    );
  }
  await recordItemTransition(
    context,
    {
      projectId,
      itemId,
      workflowId: `wi/${itemId}`,
      effectSeq: roundBase ? 2 : 1,
      fromState: roundBase ? "running" : "received",
      toState: "failed",
      reasonRef: "journal_unread",
      causation: fact.causation,
    },
    { expectedRevision: roundBase ? 1 : 0, workType: "reviewed" },
    fact,
  );
  expect((await takeOverWork(owner, command("TakeOverWork", "take"))).disposition).toBe("applied");
  return { context, owner };
}

test("an owner can queue exactly one continuation with the returned snapshot", async () => {
  const { context, owner } = await takenOver();
  const change = {
    repository: "repo",
    baseRevision,
    headRevision: "b".repeat(40),
    journalId: `returned-${"9".repeat(64)}`,
  };
  const request = command("ReturnWork", "return", change);
  await expect(async () => resolveTakenOverWork(context, request)).toThrow("Verified owner required");
  const first = await resolveTakenOverWork(owner, request);
  const resumed = first.resultingRef?.id;
  expect(first.disposition).toBe("applied");
  if (!resumed) expect.unreachable();
  expect(resumed).not.toBe(itemId);
  expect(await readItemIntake(owner, resumed)).toMatchObject({ ticket: { ...ticket, returned: change }, tryNumber: 2 });
  expect(await readItem(owner, itemId)).toMatchObject({ takeoverResolution: resumed });
  expect(await resolveTakenOverWork(owner, request)).toEqual(first);
  expect(await resolveTakenOverWork(owner, command("ReturnWork", "again", change))).toMatchObject({
    disposition: "declined",
    decline: { recovery: { recoveryRef: "return_requires_takeover" } },
  });
});

test("a return after a new round uses that round's base", async () => {
  const roundBase = "c".repeat(40);
  const { owner } = await takenOver(roundBase);
  const returned = {
    repository: "repo",
    baseRevision: roundBase,
    headRevision: "b".repeat(40),
    journalId: `returned-${"9".repeat(64)}`,
  };
  expect(
    await resolveTakenOverWork(owner, command("ReturnWork", "old-base", { ...returned, baseRevision })),
  ).toMatchObject({
    disposition: "declined",
    decline: { recovery: { recoveryRef: "return_missing_start" } },
  });
  const result = await resolveTakenOverWork(owner, command("ReturnWork", "round-base", returned));
  if (!result.resultingRef) expect.unreachable();
  expect(await readItemIntake(owner, result.resultingRef.id)).toMatchObject({ ticket: { returned } });
});

test("manual completion resolves the takeover without another intake", async () => {
  const { owner } = await takenOver();
  expect(await resolveTakenOverWork(owner, command("ReturnWork", "done", "done"))).toMatchObject({
    disposition: "applied",
    resultingRef: { id: itemId },
  });
  expect(await readItem(owner, itemId)).toMatchObject({ takeoverResolution: "done" });
});

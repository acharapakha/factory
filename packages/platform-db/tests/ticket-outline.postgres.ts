import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type Labels,
  type TransitionRecordRequest,
  validateItemId,
  validateTransitionRecordRequest,
} from "@acharapakha/factory-contracts";
import { digest, digestBytes } from "@acharapakha/factory-contracts/digest";
import {
  acceptCommand,
  type ProjectContext,
  readItem,
  readLedger,
  readStageOutputs,
  recordActivity,
  recordItemTransition,
  relayOnce,
  StorageRefusal,
  TransactionError,
} from "../src/index.ts";
import { clean, now, openProject, untrusted } from "./live-run.ts";

async function readAllLedger(ctx: ProjectContext) {
  const all = [];
  let after = 0;
  for (;;) {
    const rows = await readLedger(ctx, after, 50);
    if (!rows.length) return all;
    all.push(...rows);
    after = rows.at(-1)?.position ?? after;
  }
}

async function rebuildFromLedger(ctx: ProjectContext) {
  type Item = NonNullable<Awaited<ReturnType<typeof readItem>>>;
  type Output = Awaited<ReturnType<typeof readStageOutputs>>[number];
  const items = new Map<string, Item>();
  const stages = new Map<string, Output[]>();
  const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  let after = 0;
  for (;;) {
    const rows = await readLedger(ctx, after, 2);
    if (!rows.length) break;
    for (const { body, eventId, position } of rows) {
      after = position;
      if (body.variant !== "fact" || body.factType !== "item.transition") continue;
      const request = body.data?.value;
      assert.ok(validateTransitionRecordRequest(request));
      const delta = JSON.parse(body.statement) as Parameters<typeof recordItemTransition>[2];
      const previous = items.get(request.itemId);
      const links = [...(previous?.links ?? []), ...(delta.links ?? [])];
      const parent = links.find((l) => l.kind === "spawned");
      const depth = parent ? Number(items.get(parent.sourceItemId)?.depth) + 1 : 0;
      const revision = (previous?.revision ?? 0) + 1;
      if (request.stageEvidence) {
        const { traversalId, outputs } = request.stageEvidence;
        const recorded = stages.get(request.itemId) ?? [];
        for (const output of outputs)
          recorded.push({ ...output, traversalId, headRevision: delta.headRevision ?? null });
        stages.set(request.itemId, recorded);
      }
      const route = previous?.route ?? [];
      const enter = delta.enter ?? request.enteredStage;
      if (enter) {
        const traversalSeq = (route.at(-1)?.traversalSeq ?? 0) + 1;
        const cut = route.findIndex((r) => r.stageId === enter.stageId);
        if (cut !== -1) route.length = cut;
        route.push({ ...enter, traversalSeq });
      }
      const edges = previous?.edges ?? [];
      if (delta.edge) {
        const edge = edges.find((e) => e.edgeId === delta.edge?.edgeId);
        if (edge) {
          edge.count++;
          edge.revision = revision;
          edge.cap = delta.edge.cap ?? null;
        } else edges.push({ edgeId: delta.edge.edgeId, cap: delta.edge.cap ?? null, count: 1, revision });
      }
      items.set(request.itemId, {
        status: request.toState,
        workType: delta.workType ?? previous?.workType ?? null,
        cohort: delta.cohort ?? previous?.cohort ?? { variant: "stable" },
        manifestId: delta.manifestId ?? previous?.manifestId ?? null,
        route,
        depth,
        revision,
        factRef: eventId,
        edges,
        links,
        endReason: request.reasonRef ?? previous?.endReason ?? null,
        ciWaitUntil: request.ciWaitUntil ?? null,
      });
    }
  }
  const rebuilt = new Map<string, { item: Item; outputs: Output[] }>();
  for (const [id, item] of items) {
    item.links.sort((a, b) => compare(a.sourceItemId, b.sourceItemId) || compare(a.kind, b.kind));
    item.edges.sort((a, b) => compare(a.edgeId, b.edgeId));
    const latest = new Map<string, Output>();
    for (const step of item.route)
      for (const output of stages.get(id) ?? [])
        if (output.traversalId === step.traversalId) latest.set(output.outputId, output);
    rebuilt.set(id, { item, outputs: [...latest.values()].sort((a, b) => compare(a.outputId, b.outputId)) });
  }
  return rebuilt;
}

const causation = { variant: "root", correlationId: "corr" } as const;
const cancelKey = "0b0f6c1e-0c7c-5d1c-9d53-3d1f5a4a7c11";
function item(id: string) {
  assert.ok(validateItemId(id));
  return id;
}

// Why: closing after the delivery observation window must keep the single delivery outline and leave transition replay intact.
test("delivery then closure stores one linked ticket outline and rebuilds the item from the ledger", async (t) => {
  const project = await openProject(t);
  const { context: ctx, projectId, actor } = project;
  const itemId = "item-deliver";
  assert.ok(validateItemId(itemId));
  const labels: Labels = untrusted("tracker");
  const fact = (eventId: string, provenanceId = `prov-${eventId}`) => ({
    eventId,
    contexts: [{ kind: "item", id: itemId }] as const,
    labels,
    causation,
    servingBuild: "worker",
    provenance: {
      provenanceId,
      sourceKind: "factory_control",
      producer: actor,
      parentRefs: [],
      observedAt: now,
      labels,
    },
  });
  const base = { projectId, itemId, workflowId: `wi/${itemId}`, causation } as const;

  await recordItemTransition(
    ctx,
    { ...base, effectSeq: 1, fromState: "received", toState: "triaging" },
    { expectedRevision: 0, workType: "ticket" },
    fact("t-1"),
  );
  await recordItemTransition(
    ctx,
    { ...base, effectSeq: 2, fromState: "triaging", toState: "ready" },
    { expectedRevision: 1 },
    fact("t-2"),
  );
  await recordItemTransition(
    ctx,
    { ...base, effectSeq: 3, fromState: "ready", toState: "running" },
    { expectedRevision: 2, enter: { stageId: "implement", traversalId: "impl-1" } },
    fact("t-3"),
  );
  const outputRef = "ship-proof";
  await recordActivity(
    ctx,
    { workflowId: "artifact-ship", effectSeq: 1, operation: "save", input: {} },
    async (ops) => ({
      result: true,
      artifacts: [
        {
          artifactId: outputRef,
          contexts: [{ kind: "item", id: itemId }],
          aggregate: { kind: "item", id: itemId },
          labelCursor: await ops.labelCursor(),
          labels,
          provenance: {
            provenanceId: "prov-artifact",
            sourceKind: "factory_control",
            producer: actor,
            parentRefs: [],
            observedAt: now,
            labels,
          },
          inputs: [],
          digest: digestBytes(Buffer.from("proof")),
          size: 5,
          mediaKind: "report",
          storageRef: "proof",
        },
      ],
    }),
  );
  const shipStage = { stageId: "ship", traversalId: "ship-1" };
  await recordItemTransition(
    ctx,
    { ...base, effectSeq: 4, fromState: "running", toState: "running" },
    { expectedRevision: 3, enter: shipStage },
    fact("t-4"),
  );

  const deliverRequest: TransitionRecordRequest = {
    ...base,
    effectSeq: 5,
    fromState: "running",
    toState: "delivered",
    expectedRevision: 4,
    stageEvidence: {
      projectId,
      itemId,
      ...shipStage,
      assessmentRef: "assessed",
      acceptedRevisionRef: "accepted-1",
      outputs: [{ outputId: "bundle", outputRef }],
      checkpoints: [],
    },
  };
  const deliver = () =>
    recordItemTransition(
      ctx,
      deliverRequest,
      { expectedRevision: 4, headRevision: "head-1" },
      fact("delivered-1", "prov-delivered-1"),
    );
  const deliveredReceipt = await deliver();
  assert.deepEqual(await deliver(), deliveredReceipt);

  await recordItemTransition(
    ctx,
    { ...base, effectSeq: 6, fromState: "delivered", toState: "closed", expectedRevision: 5 },
    { expectedRevision: 5 },
    fact("closed-1", "prov-closed-1"),
  );

  const expectedOutlineId = `outline-${digest(["item.outline", projectId, itemId]).slice(7)}`;
  const rows = await readAllLedger(ctx);
  assert.deepEqual(
    rows.map((r) => [r.eventId, r.body.variant === "fact" ? r.body.factType : r.body.variant]),
    [
      ["t-1", "item.transition"],
      ["t-2", "item.transition"],
      ["t-3", "item.transition"],
      ["t-4", "item.transition"],
      ["delivered-1", "item.transition"],
      [expectedOutlineId, "item.outline"],
      ["closed-1", "item.transition"],
    ],
  );
  const outlineRow = rows.find((r) => r.eventId === expectedOutlineId);
  assert.deepEqual(outlineRow?.body, {
    variant: "fact",
    factType: "item.outline",
    subjectId: itemId,
    statement: "Delivered. Stage: ship.",
    evidence: [],
  });

  const [linkRow] = await project.asOwner(
    `select e.input_kind, e.input_id, e.source_ref, p.record, n.labels
     from public.content_nodes n
     join public.entry_inputs e on (e.project_id,e.output_kind,e.output_id,e.output_version)=(n.project_id,n.kind,n.id,n.version)
     join public.provenance_records p on (p.project_id,p.provenance_id)=(n.project_id,n.provenance_id)
     where n.project_id=$1 and n.kind='ledger' and n.id=$2`,
    [projectId, expectedOutlineId],
  );
  assert.deepEqual(
    [linkRow?.input_kind, linkRow?.input_id, linkRow?.source_ref],
    ["ledger", "delivered-1", "prov-delivered-1"],
  );
  assert.deepEqual(linkRow?.labels, labels);
  assert.deepEqual(linkRow?.record, {
    provenanceId: expectedOutlineId,
    sourceKind: "factory_control",
    producer: actor,
    parentRefs: ["prov-delivered-1"],
    observedAt: now,
    labels,
  });

  const [evidenceRow] = await project.asOwner("select public.item_evidence($1, 5000) as evidence", [itemId]);
  assert.ok(evidenceRow && typeof evidenceRow.evidence === "object" && evidenceRow.evidence !== null);
  assert.ok("entries" in evidenceRow.evidence && Array.isArray(evidenceRow.evidence.entries));
  const outlineIds = evidenceRow.evidence.entries.flatMap((entry: unknown) => {
    if (!entry || typeof entry !== "object" || !("id" in entry) || !("body" in entry)) return [];
    const { id, body } = entry;
    return typeof id === "string" &&
      body &&
      typeof body === "object" &&
      "factType" in body &&
      body.factType === "item.outline"
      ? [id]
      : [];
  });
  assert.deepEqual(outlineIds, [expectedOutlineId]);

  // Another outcome under the same deterministic outline ID conflicts and rolls back.
  await assert.rejects(
    recordItemTransition(
      ctx,
      { ...base, effectSeq: 7, fromState: "closed", toState: "failed", reasonRef: "workflow_failed" },
      { expectedRevision: 6 },
      fact("contradict-1"),
    ),
    (err: unknown) => err instanceof StorageRefusal && err.code === "IDEMPOTENCY_CONFLICT",
  );
  assert.equal((await readItem(ctx, itemId))?.status, "closed");

  const rebuilt = (await rebuildFromLedger(ctx)).get(itemId);
  assert.deepEqual(rebuilt?.item, await readItem(ctx, itemId));
  assert.deepEqual(rebuilt?.outputs, await readStageOutputs(ctx, itemId));
});

// Why: failed, cancelled and lost-workflow items must commit their outline atomically with the transition or roll back together.
test("failure, cancellation, lost workflow and rollback keep outlines atomic with item state", async (t) => {
  const project = await openProject(t);
  const { context: ctx, projectId, actor } = project;
  const makeFact = (itemId: string, eventId: string) => ({
    eventId,
    contexts: [{ kind: "item", id: itemId }] as const,
    labels: clean,
    causation,
    servingBuild: "worker",
    provenance: {
      provenanceId: eventId,
      sourceKind: "factory_control",
      producer: actor,
      parentRefs: [],
      observedAt: now,
      labels: clean,
    },
  });
  const move = (
    itemId: string,
    effectSeq: number,
    change: Pick<TransitionRecordRequest, "fromState" | "toState"> & Partial<TransitionRecordRequest>,
    eventId = `${itemId}-${effectSeq}`,
  ) => {
    assert.ok(validateItemId(itemId));
    return recordItemTransition(
      ctx,
      {
        projectId,
        itemId,
        workflowId: `wi/${itemId}`,
        effectSeq,
        ...(change.commandKey === undefined ? { causation } : {}),
        ...change,
      },
      {},
      makeFact(itemId, eventId),
    );
  };
  const outlinesFor = async (itemId: string) =>
    (await readAllLedger(ctx)).flatMap((r) =>
      r.body.variant === "fact" && r.body.factType === "item.outline" && r.body.subjectId === itemId
        ? [r.body.statement]
        : [],
    );

  // Rollback of a broken delivery leaves no outline behind, so the item's later failure commits cleanly.
  await move("item-rollback", 1, {
    fromState: "received",
    toState: "running",
    enteredStage: { stageId: "implement", traversalId: "impl-rb" },
  });
  await assert.rejects(
    move("item-rollback", 2, {
      fromState: "running",
      toState: "delivered",
      stageEvidence: {
        projectId,
        itemId: item("item-rollback"),
        stageId: "implement",
        traversalId: "impl-rb",
        assessmentRef: "missing",
        outputs: [{ outputId: "bundle", outputRef: "absent-artifact" }],
        checkpoints: [],
      },
    }),
    (err: unknown) => err instanceof TransactionError && err.code === "rejected",
  );
  assert.equal((await readItem(ctx, "item-rollback"))?.status, "running");
  assert.deepEqual(await outlinesFor("item-rollback"), []);

  await move("item-rollback", 3, { fromState: "running", toState: "failed", reasonRef: "no_change_summary" });
  assert.deepEqual(await outlinesFor("item-rollback"), ["Failed. Stage: implement. Reason: no_change_summary."]);

  // Failure before any stage omits Stage, and cancellation after stopping records the stage and cancel reason.
  await move("item-early", 1, { fromState: "received", toState: "failed", reasonRef: "workflow_failed" });
  assert.deepEqual(await outlinesFor("item-early"), ["Failed. Reason: workflow_failed."]);

  await move("item-cancel", 1, {
    fromState: "received",
    toState: "running",
    enteredStage: { stageId: "review", traversalId: "rev-1" },
  });
  await move("item-cancel", 2, { fromState: "running", toState: "stopping", commandKey: cancelKey });
  assert.deepEqual(await outlinesFor("item-cancel"), []);
  await move("item-cancel", 3, {
    fromState: "stopping",
    toState: "cancelled",
    reasonRef: "owner_cancelled",
    commandKey: cancelKey,
  });
  assert.deepEqual(await outlinesFor("item-cancel"), ["Cancelled. Stage: review. Reason: owner_cancelled."]);

  // Lost workflow: an active item fails with workflow_gone and its outline; a delivered item closes keeping its one outline.
  await move("item-lost", 1, {
    fromState: "received",
    toState: "running",
    enteredStage: { stageId: "ship", traversalId: "ship-lost" },
  });
  await move("item-lost-ok", 1, {
    fromState: "received",
    toState: "running",
    enteredStage: { stageId: "ship", traversalId: "ship-ok" },
  });
  await move("item-lost-ok", 2, {
    fromState: "running",
    toState: "delivered",
    stageEvidence: {
      projectId,
      itemId: item("item-lost-ok"),
      stageId: "ship",
      traversalId: "ship-ok",
      assessmentRef: "assessed-ok",
      acceptedRevisionRef: "accepted-ok",
      outputs: [],
      checkpoints: [],
    },
  });

  const client = await project.openAsClient();
  for (const [commandId, target] of [
    ["cancel-lost", "item-lost"],
    ["cancel-lost-ok", "item-lost-ok"],
  ] as const) {
    const accepted = await acceptCommand(
      client,
      {
        commandId,
        operationName: "CancelWork",
        target,
        preconditions: {},
        payload: {},
        originalSchemaId: "urn:factory:work:CancelWork:1",
        causation,
        servingBuild: "worker",
      },
      (commandKey) => ({
        contract: "urn:factory:pipeline:OwnerCommand:1",
        payload: { variant: "cancel", commandKey, projectId, itemId: target, reasonRef: "owner_cancelled" },
      }),
    );
    assert.equal(accepted.disposition, "accepted");
    const relayed = await relayOnce(ctx, {
      check: async () => "absent",
      dispatch: async () => "target_not_found",
      inspect: async () => ({ state: "closed", runs: [] }),
      publishWake: async () => {},
    });
    assert.equal(relayed?.state, "delivered");
  }

  assert.deepEqual(
    [(await readItem(ctx, "item-lost"))?.status, (await readItem(ctx, "item-lost"))?.endReason],
    ["failed", "workflow_gone"],
  );
  assert.deepEqual(await outlinesFor("item-lost"), ["Failed. Stage: ship. Reason: workflow_gone."]);
  assert.equal((await readItem(ctx, "item-lost-ok"))?.status, "closed");
  assert.deepEqual(await outlinesFor("item-lost-ok"), ["Delivered. Stage: ship."]);

  const rebuilt = await rebuildFromLedger(ctx);
  for (const id of ["item-rollback", "item-early", "item-cancel", "item-lost", "item-lost-ok"]) {
    assert.deepEqual(rebuilt.get(id)?.item, await readItem(ctx, id));
  }
});

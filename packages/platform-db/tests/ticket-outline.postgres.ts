import { afterEach, describe, expect, it } from "bun:test";
import { type Labels, type TransitionRecordRequest, validateItemId } from "@acharapakha/factory-contracts";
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
} from "../src/index.ts";
import { clean, closeLiveProjects, now, openProject, untrusted } from "./live-run.ts";
import { rebuildFromLedger } from "./rebuild-items.ts";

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

const causation = { variant: "root", correlationId: "corr" } as const;
const cancelKey = ["0b0f6c1e", "0c7c-5d1c-9d53-3d1f5a4a7c11"].join("-");
function item(id: string) {
  if (!validateItemId(id)) expect.unreachable();
  return id;
}

describe("ticket outline", () => {
  afterEach(closeLiveProjects);

  // Why: closing after the delivery observation window must keep the single delivery outline and leave transition replay intact.
  it("delivery then closure stores one linked ticket outline and rebuilds the item from the ledger", async () => {
    const project = await openProject();
    const { context: ctx, projectId, actor } = project;
    const itemId = "item-deliver";
    if (!validateItemId(itemId)) expect.unreachable();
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
    expect(await deliver()).toStrictEqual(deliveredReceipt);

    await recordItemTransition(
      ctx,
      { ...base, effectSeq: 6, fromState: "delivered", toState: "closed", expectedRevision: 5 },
      { expectedRevision: 5 },
      fact("closed-1", "prov-closed-1"),
    );

    const expectedOutlineId = `outline-${digest(["item.outline", projectId, itemId]).slice(7)}`;
    const rows = await readAllLedger(ctx);
    expect(rows.map((r) => [r.eventId, r.body.variant === "fact" ? r.body.factType : r.body.variant])).toStrictEqual([
      ["t-1", "item.transition"],
      ["t-2", "item.transition"],
      ["t-3", "item.transition"],
      ["t-4", "item.transition"],
      ["delivered-1", "item.transition"],
      [expectedOutlineId, "item.outline"],
      ["closed-1", "item.transition"],
    ]);
    const outlineRow = rows.find((r) => r.eventId === expectedOutlineId);
    expect(outlineRow?.body).toStrictEqual({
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
    expect([linkRow?.input_kind, linkRow?.input_id, linkRow?.source_ref]).toStrictEqual([
      "ledger",
      "delivered-1",
      "prov-delivered-1",
    ]);
    expect(linkRow?.labels).toStrictEqual(labels);
    expect(linkRow?.record).toStrictEqual({
      provenanceId: expectedOutlineId,
      sourceKind: "factory_control",
      producer: actor,
      parentRefs: ["prov-delivered-1"],
      observedAt: now,
      labels,
    });

    const [evidenceRow] = await project.asOwner("select public.item_evidence($1, 5000) as evidence", [itemId]);
    if (!(evidenceRow && typeof evidenceRow.evidence === "object" && evidenceRow.evidence !== null))
      expect.unreachable();
    if (!("entries" in evidenceRow.evidence && Array.isArray(evidenceRow.evidence.entries))) expect.unreachable();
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
    expect(outlineIds).toStrictEqual([expectedOutlineId]);

    const rebuilt = (await rebuildFromLedger(ctx)).get(itemId);
    expect(rebuilt?.item).toStrictEqual(await readItem(ctx, itemId));
    expect<unknown>(rebuilt?.outputs).toStrictEqual(await readStageOutputs(ctx, itemId));
  });

  // Why: failed, cancelled and lost-workflow items must commit their outline atomically with the transition or roll back together.
  it("failure, cancellation, lost workflow and rollback keep outlines atomic with item state", async () => {
    const project = await openProject();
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
      if (!validateItemId(itemId)) expect.unreachable();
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

    // Reserve the outline ID with the initial transition so a valid delivery reaches a conflicting append.
    const rollbackItem = item("item-rollback");
    const stage = { stageId: "implement", traversalId: "impl-rb" };
    const occupiedId = `outline-${digest(["item.outline", projectId, rollbackItem]).slice(7)}`;
    await move(
      rollbackItem,
      1,
      {
        fromState: "received",
        toState: "running",
        enteredStage: stage,
      },
      occupiedId,
    );
    const before = await readAllLedger(ctx);
    const running = await readItem(ctx, rollbackItem);
    if (running?.status !== "running") expect.unreachable();
    await expect(
      move(rollbackItem, 2, {
        fromState: "running",
        toState: "delivered",
        stageEvidence: {
          projectId,
          itemId: rollbackItem,
          ...stage,
          assessmentRef: "assessed",
          acceptedRevisionRef: "accepted",
          outputs: [],
          checkpoints: [],
        },
      }),
    ).rejects.toThrow(
      expect.toSatisfy((err: unknown) => err instanceof StorageRefusal && err.code === "IDEMPOTENCY_CONFLICT"),
    );
    expect(await readItem(ctx, rollbackItem)).toStrictEqual(running);
    expect(await readAllLedger(ctx)).toStrictEqual(before);
    const rolledBack = await project.asOwner("select id from public.ledger_entries where project_id=$1 and id=$2", [
      projectId,
      `${rollbackItem}-2`,
    ]);
    expect(rolledBack).toStrictEqual([]);

    // The detailed reason stays in the item and transition. Only fixed codes reach the outline.
    await move("item-ci", 1, { fromState: "received", toState: "failed", reasonRef: "ci_failed:check-name:more" });
    await move("item-early", 1, { fromState: "received", toState: "failed", reasonRef: "unlisted_reason" });
    expect(await outlinesFor("item-ci")).toStrictEqual(["Failed. Reason: ci_failed."]);
    expect(await outlinesFor("item-early")).toStrictEqual(["Failed. Reason: other."]);
    if ((await readItem(ctx, "item-ci"))?.endReason !== "ci_failed:check-name:more") expect.unreachable();
    if ((await readItem(ctx, "item-early"))?.endReason !== "unlisted_reason") expect.unreachable();

    for (const reasonRef of [
      "direction_declined",
      "brief_withheld",
      "report_withheld",
      "invalid_brief",
      "invalid_report",
      "invalid_bug_result",
      "bug_result_withheld",
      "triage_duplicate",
      "triage_feature_request",
      "triage_insufficient_information",
      "triage_non_bug",
      "triage_systemic_cause",
      "reproduction_refused",
      "bug_shipping_unavailable",
      "runtime_revoked",
    ]) {
      const id = `item-${reasonRef}`;
      await move(id, 1, { fromState: "received", toState: "failed", reasonRef });
      expect(await outlinesFor(id)).toStrictEqual([`Failed. Reason: ${reasonRef}.`]);
    }

    await move("item-cancel", 1, {
      fromState: "received",
      toState: "running",
      enteredStage: { stageId: "review", traversalId: "rev-1" },
    });
    await move("item-cancel", 2, { fromState: "running", toState: "stopping", commandKey: cancelKey });
    expect(await outlinesFor("item-cancel")).toStrictEqual([]);
    await move("item-cancel", 3, {
      fromState: "stopping",
      toState: "cancelled",
      reasonRef: "owner_cancelled",
      commandKey: cancelKey,
    });
    expect(await outlinesFor("item-cancel")).toStrictEqual(["Cancelled. Stage: review. Reason: owner_cancelled."]);

    // Lost workflow: an active item is cancelled with workflow_gone and its outline; a delivered item closes keeping its one outline.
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
      if (accepted.disposition !== "accepted") expect.unreachable();
      const relayed = await relayOnce(ctx, {
        check: async () => "absent",
        dispatch: async () => "target_not_found",
        decideItemEnd: () => "cancelled",
        inspect: async () => ({ state: "closed", runs: [] }),
        publishWake: async () => {},
      });
      if (relayed?.state !== "delivered") expect.unreachable();
    }

    expect([(await readItem(ctx, "item-lost"))?.status, (await readItem(ctx, "item-lost"))?.endReason]).toStrictEqual([
      "cancelled",
      "workflow_gone",
    ]);
    expect(await outlinesFor("item-lost")).toStrictEqual(["Cancelled. Stage: ship. Reason: workflow_gone."]);
    if ((await readItem(ctx, "item-lost-ok"))?.status !== "closed") expect.unreachable();
    expect(await outlinesFor("item-lost-ok")).toStrictEqual(["Delivered. Stage: ship."]);

    const rebuilt = await rebuildFromLedger(ctx);
    for (const id of ["item-rollback", "item-ci", "item-early", "item-cancel", "item-lost", "item-lost-ok"]) {
      expect(rebuilt.get(id)?.item).toStrictEqual(await readItem(ctx, id));
    }
  });
});

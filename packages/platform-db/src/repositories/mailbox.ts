import * as C from "@acharapakha/factory-contracts";
import type { Result } from "@acharapakha/factory-contracts/kernel";
import type { ProjectContext } from "../bindings.ts";
import * as sql from "../statements/channel.ts";
import { lockFence, shareTurn } from "../statements/runs.ts";
import type { Tx } from "../transaction.ts";
import { repository } from "./activity.ts";
import { saveDelivery } from "./channel.ts";
import { invalid, superseded } from "./refusal.ts";
import { assertFence, key, reserved } from "./runs.ts";

type StagedEnd = "fresh_rehydration" | "regenerated_turn" | "failover_new_run" | "stop_or_cancel";
interface MailboxRules {
  deliveryTransition(
    state: { tag: C.Delivery["state"]; delivery: C.Delivery },
    event: { type: "processing_interrupted"; batchId: string; presentedFence: C.Fence },
  ): Result<{ state: { tag: "posted" } | { tag: C.Delivery["state"]; delivery: C.Delivery } }, unknown>;
  stagedMessageTransition(
    state: { tag: C.StagedRequest["state"]; request: C.StagedRequest },
    event: { type: StagedEnd; dispositionRef: string },
  ): Result<{ state: { tag: "allocated" } | { tag: C.StagedRequest["state"]; request: C.StagedRequest } }, unknown>;
}
const ends: Record<C.TurnAbandonEvent, StagedEnd> = {
  fresh_rehydration: "fresh_rehydration",
  failover_fresh_session: "failover_new_run",
  stop_or_cancel: "stop_or_cancel",
  nothing_presented: "regenerated_turn",
};

// Session only abandons its turn. Messaging owns these rows, so its next scan settles them.
async function settleAbandoned(tx: Tx, assignmentId: string, channel: MailboxRules) {
  const abandoned = await tx.query(sql.abandonedSlots, assignmentId);
  for (const { request, reason } of abandoned) {
    if (request.state !== "staged") continue;
    const next = channel.stagedMessageTransition(
      { tag: request.state, request },
      { type: ends[reason], dispositionRef: reason },
    );
    if (!next.ok || next.value.state.tag !== "abandoned") throw new Error("Invalid staged request");
    const { logicalTurn, publicationSlot } = request.requestIdentity;
    await tx.query(sql.finish, ...key(logicalTurn), publicationSlot, JSON.stringify(next.value.state.request));
  }
  for (const { delivery, logicalTurn } of await tx.query(sql.interrupted, assignmentId)) {
    const { batchId, presentedFence } = delivery;
    if (!batchId || !presentedFence) throw new Error("Invalid delivery");
    const next = channel.deliveryTransition(
      { tag: delivery.state, delivery },
      { type: "processing_interrupted", batchId, presentedFence },
    );
    if (!next.ok || next.value.state.tag !== "pending") throw new Error("Invalid delivery");
    await saveDelivery(tx, logicalTurn, next.value.state.delivery);
  }
  return abandoned.map((row) => row.request.requestIdentity);
}

export async function scanMailbox(
  ctx: ProjectContext,
  input: C.MailboxScanRequest,
  channel: MailboxRules,
): Promise<C.MailboxScanDisposition> {
  const request = structuredClone(input);
  if (!C.validateMailboxScanRequest(request)) invalid("mailbox scan");
  if (request.variant === "repair") invalid("repair scans are not supported yet");
  return repository(ctx).run(async (tx) => {
    let assignmentId: string | undefined;
    if (request.variant === "turn_start") {
      await reserved(tx, ctx.projectId, request.logicalTurn, request.fence, { shared: true });
      assignmentId = request.logicalTurn.assignmentId;
    } else {
      const [run] = await tx.query(lockFence, request.runId);
      if (request.projectId !== ctx.projectId || !run?.ended) invalid("the run has not ended");
      assignmentId = (await tx.query(sql.assignment, request.runId))[0];
    }
    const abandonedStagedRequests = assignmentId ? await settleAbandoned(tx, assignmentId, channel) : [];
    const mail = assignmentId ? await tx.query(sql.mail, assignmentId, null) : [];
    const pendingDeliveryIds = mail
      .filter(({ delivery }) => request.variant === "turn_start" || delivery.resolvedRunId === request.runId)
      .map(({ delivery }) => delivery.deliveryId);
    return { pendingDeliveryIds, wakeupsReissued: 0, abandonedStagedRequests };
  });
}

/** The turn's bound mail in presentation order, its staged requests and the mail that still waits. */
export async function readMailbox(ctx: ProjectContext, input: C.BatchRequest) {
  const request = structuredClone(input);
  if (!C.validateBatchRequest(request)) invalid("mailbox read");
  const { logicalTurn, fence } = request;
  return repository(ctx).run(async (tx) => {
    await reserved(tx, ctx.projectId, logicalTurn, fence, { shared: true, sealed: true });
    const [binding] = await tx.query(sql.binding, ...key(logicalTurn));
    const order = binding?.batch.variant === "bound" ? binding.batch.deliveryIds : [];
    const mail = await tx.query(sql.mail, logicalTurn.assignmentId, logicalTurn.logicalTurnSeq);
    return {
      pending: mail.filter(({ delivery }) => delivery.state === "pending"),
      bound: order.map(
        (id) =>
          mail.find(({ delivery }) => delivery.deliveryId === id && delivery.state !== "pending") ??
          invalid("a bound delivery is missing"),
      ),
      staged: (await tx.query(sql.slots, ...key(logicalTurn))).map((row) => row.request),
    };
  });
}

/**
 * What the named attempt was given to run, for a live attempt of the same run that looks for its journal, or
 * `undefined` when it held the turn and was never given a batch.
 */
export async function readTurnOrigin(
  ctx: ProjectContext,
  input: C.JournalRequest,
): Promise<Pick<C.TurnExecution, "batchId" | "turnContentDigest"> | undefined> {
  const request = structuredClone(input);
  const { logicalTurn, originalAttemptId, fence } = request;
  if (!C.validateJournalRequest(request) || request.runId !== fence.runId) invalid("journal request");
  if (request.projectId !== ctx.projectId || logicalTurn.projectId !== ctx.projectId) invalid("journal request");
  return repository(ctx).run(async (tx) => {
    await assertFence(tx, fence);
    const [row] = await tx.query(shareTurn, ...key(logicalTurn));
    if (!row?.lineage.some(({ runId, attemptId }) => runId === fence.runId && attemptId === originalAttemptId))
      superseded("the attempt never held this turn");
    const [bound] = await tx.query(sql.binding, ...key(logicalTurn));
    if (!bound) return undefined;
    if (bound.batch.variant !== "objective_only" || !bound.objectiveDigest) invalid("the turn has no stored objective");
    return { batchId: bound.batch.batchId, turnContentDigest: bound.objectiveDigest };
  });
}

/** No redirect, hold or bounce exists yet. Refuse before any statement could meet the one-delivery key. */
export async function redirectDelivery(_ctx: ProjectContext, _request: C.RedirectRequest): Promise<never> {
  return invalid("redirects are not supported yet");
}

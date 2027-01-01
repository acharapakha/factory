import {
  type BatchRequest,
  type ItemId,
  validateAnswerAsk,
  validateBatchRequest,
  validateCommandId,
  validateItemId,
  validateSubmitSteer,
  type WriterTalk,
} from "@acharapakha/factory-contracts";
import { digestBytes } from "@acharapakha/factory-contracts/digest";
import type { ProjectContext } from "../bindings.ts";
import * as sql from "../statements/remarks.ts";
import { shareFence } from "../statements/runs.ts";
import { clock } from "../statements/step-up.ts";
import { lockAsk, questions, selectOption } from "../statements/talk.ts";
import type { Tx } from "../transaction.ts";
import { repository } from "./activity.ts";
import { currentWriter } from "./channel.ts";
import { appendQuote, checkedQuote } from "./citing.ts";
import { labelCursor } from "./evidence.ts";
import { enqueueIntent } from "./outbox.ts";
import { type CommandRequest, type Disposed, disposeCommand } from "./receipts.ts";
import { invalid } from "./refusal.ts";
import { reserved } from "./runs.ts";
import { addressedTo, fitsRemark, readConversation, thread } from "./talk.ts";

export async function writerTalk(ctx: ProjectContext, itemId: ItemId): Promise<WriterTalk | undefined> {
  const talk = await readConversation(ctx, itemId);
  if (!talk) return undefined;
  const { revision, runId } = talk;
  const entries = talk.entries
    .filter((r) => r.kind === "remark")
    .map(({ id, runId, text, state }) => ({ id, runId, text, state }));
  return { itemId, revision, entries, ...(runId && { runId }) };
}

/** The authenticated runner reports model activity for the currently presented invocation. */
export function checkWriterRemarks(ctx: ProjectContext, input: BatchRequest, reached: boolean) {
  const request = structuredClone(input);
  if (!validateBatchRequest(request)) invalid("turn");
  const { logicalTurn, fence } = request;
  const { assignmentId, logicalTurnSeq } = logicalTurn;
  return repository(ctx).run(async (tx) => {
    await reserved(tx, ctx.projectId, logicalTurn, fence, { shared: true, running: true });
    if (reached) await tx.query(sql.markReached, fence.runId, assignmentId, logicalTurnSeq);
    const [waiting] = await tx.query(sql.directWaiting, fence.runId, assignmentId);
    return waiting === true && (await currentWriter(tx, fence.runId, assignmentId));
  });
}

/** Post and checkpoint both hold the project label lock before checking what the other committed. */
export function postRemark(ctx: ProjectContext, input: CommandRequest) {
  const { actor, owner, ownerChannel: channel } = repository(ctx);
  const request = structuredClone(input);
  const { payload, preconditions, target: itemId, commandId } = request;
  if (
    !validateCommandId(commandId) ||
    !validateItemId(itemId) ||
    !owner ||
    !channel ||
    request.operationName !== "SubmitSteer" ||
    !validateSubmitSteer(payload) ||
    payload.variant !== "direct" ||
    payload.target.variant !== "run" ||
    payload.supersedes !== undefined ||
    !payload.text.trim() ||
    !payload.text.isWellFormed() ||
    payload.text.includes("\0") ||
    !preconditions ||
    typeof preconditions !== "object" ||
    !("expectedRevision" in preconditions)
  )
    invalid("Invalid remark");
  const {
    text,
    target: { runId },
  } = payload;

  return disposeCommand(ctx, request, async (tx, id) => {
    await tx.query(shareFence, runId);
    const cursor = await labelCursor(tx);
    const [writer, ...others] = await tx.query(sql.writer, itemId);
    if (!writer || others.length || writer.runId !== runId)
      return {
        variant: "declined",
        decline: { code: "attempt_superseded", recovery: { variant: "ref", recoveryRef: "writer_finished" } },
      };
    const prior = await thread(tx, itemId, actor);
    if (preconditions.expectedRevision !== prior.revision)
      return { variant: "declined", decline: { code: "stale_revision", recovery: { variant: "none" } } };
    if (!fitsRemark(prior, text))
      return {
        variant: "declined",
        decline: { code: "invalid_request", recovery: { variant: "ref", recoveryRef: "conversation_full" } },
      };
    const posted = await cite(ctx, tx, request, id, writer, text, prior.reviewedThrough + 1, cursor);
    await wakeWriter(tx, ctx.projectId, writer, id);
    return posted;
  });
}

function wakeWriter(
  tx: Tx,
  projectId: string,
  { runId, assignmentId }: { runId: string; assignmentId: string },
  id: string,
) {
  return enqueueIntent(tx, projectId, {
    kind: "dispatch",
    dedupeKey: id,
    target: runId,
    contract: "urn:factory:session:MailboxWakeup:1",
    payload: { projectId, recipientAssignmentId: assignmentId, eventId: id },
  });
}

async function cite(
  ctx: ProjectContext,
  tx: Tx,
  { target: itemId, commandId }: CommandRequest,
  id: string,
  writer: { runId: string; assignmentId: string },
  text: string,
  sequence: number,
  cursor: number,
): Promise<Disposed> {
  const { actor, ownerChannel: channel } = repository(ctx);
  if (!channel || !validateCommandId(commandId) || !validateItemId(itemId)) invalid("Invalid citation");
  const { projectId } = ctx;
  const receivedAt = new Date().toISOString();
  const labels = { untrusted: false, sensitive: false, uSources: [], sSources: [] };
  const digest = digestBytes(Buffer.from(text));
  const quote = checkedQuote(
    {
      citation: {
        citationId: id,
        projectId,
        kind: "owner_verbatim",
        channel,
        text,
        textDigest: digest,
        itemId,
        commandId,
        receivedAt,
        actor,
        labels,
        provenanceRef: id,
      },
      provenance: {
        provenanceId: id,
        sourceKind: "owner_verbatim",
        producer: actor,
        parentRefs: [],
        observedAt: receivedAt,
        labels,
      },
    },
    { actor, ownerChannel: channel, projectId },
  );
  await appendQuote(tx, quote, cursor);
  await tx.query(sql.post, projectId, id, itemId, sequence, writer.runId, writer.assignmentId);
  return {
    variant: "applied",
    resultingRef: {
      projectId,
      kind: "citation",
      id,
      digest,
      schemaId: "urn:factory:evidence:Citation:1",
      labels,
      provenanceRef: id,
    },
  };
}

function declined(
  code: "invalid_request" | "attempt_superseded" | "unroutable" | "stale_revision",
  reason: string,
): Disposed {
  return { variant: "declined", decline: { code, recovery: { variant: "ref", recoveryRef: reason } } };
}

export function answerAsk(ctx: ProjectContext, input: CommandRequest) {
  const request = structuredClone(input);
  const { actor, owner, ownerChannel } = repository(ctx);
  const { payload, preconditions, target: itemId } = request;
  if (
    !owner ||
    !ownerChannel ||
    request.operationName !== "AnswerAsk" ||
    !validateItemId(itemId) ||
    !validateAnswerAsk(payload) ||
    payload.choice.variant !== "option" ||
    payload.askId !== payload.replyTo ||
    !preconditions ||
    typeof preconditions !== "object" ||
    !("expectedRevision" in preconditions)
  )
    invalid("Invalid answer");
  const {
    askId,
    choice: { optionId },
  } = payload;
  return disposeCommand(ctx, request, async (tx, id) => {
    const question = (await tx.query(questions, itemId)).find((q) => q.id === askId);
    if (!question || !addressedTo(question.respondentId, actor)) return declined("unroutable", "unknown_question");
    const { runId } = question;
    await tx.query(shareFence, runId);
    const cursor = await labelCursor(tx);
    const [q] = await tx.query(lockAsk, itemId, askId);
    if (!q || q.runId !== runId || !addressedTo(q.respondent, actor)) return declined("unroutable", "unknown_question");
    if (q.revision !== preconditions.expectedRevision) return declined("stale_revision", "question_changed");
    if (q.answer) return declined("stale_revision", "question_answered");
    if (q.cancel === "owner_timeout") return declined("stale_revision", "question_expired");
    const [writer, ...others] = await tx.query(sql.writer, itemId);
    if (q.cancel || !writer || others.length || writer.runId !== runId || writer.assignmentId !== q.assignmentId)
      return declined("attempt_superseded", "question_replaced");
    const prior = await thread(tx, itemId, actor);
    if (!question.options.some((_, i) => optionId === `o${i + 1}`))
      return declined("invalid_request", "unknown_option");
    const [now] = await tx.query(clock);
    if (!now || now >= q.until) return declined("stale_revision", "question_expired");
    const answer = await cite(ctx, tx, request, id, writer, optionId, prior.reviewedThrough + 1, cursor);
    await tx.query(selectOption, askId, id, optionId);
    await wakeWriter(tx, ctx.projectId, writer, id);
    return answer;
  });
}

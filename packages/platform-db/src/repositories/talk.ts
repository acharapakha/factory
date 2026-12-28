import {
  type ActorRef,
  type ItemId,
  type ResolveWaitRequest,
  validateResolveWaitRequest,
  type WaitDisposition,
} from "@acharapakha/factory-contracts";
import type { ProjectContext } from "../bindings.ts";
import { sequence } from "../statements/channel.ts";
import { item } from "../statements/items.ts";
import { remarks, writer } from "../statements/remarks.ts";
import { clock } from "../statements/step-up.ts";
import { closeAsk, lockAsk, proposal, questions, shorten } from "../statements/talk.ts";
import { principalKey, type Tx } from "../transaction.ts";
import { repository } from "./activity.ts";
import { invalid } from "./refusal.ts";

/** Read on one snapshot or under the publication lock. Other channel traffic also advances the sequence. */
export async function thread(tx: Tx, itemId: string, actor: ActorRef | string) {
  const [reviewedThrough] = await tx.query(sequence, itemId);
  if (reviewedThrough === undefined) throw new Error("Missing message sequence");
  const owner = await tx.query(remarks, itemId);
  const posted = await tx.query(questions, itemId);
  for (const question of posted) {
    if (typeof actor === "string" ? question.respondentId !== actor : !addressedTo(question.respondentId, actor))
      invalid("Wrong respondent");
    if (question.answerId !== null && !owner.some((r) => r.id === question.answerId && r.sequence > question.sequence))
      throw new Error("Missing answer");
  }
  const entries = [...owner, ...posted].sort((a, b) => a.sequence - b.sequence);
  let previous = 0;
  for (const entry of entries) {
    if (entry.sequence <= previous || entry.sequence > reviewedThrough)
      throw new Error("Invalid conversation sequence");
    previous = entry.sequence;
  }
  return { entries, reviewedThrough, revision: String(reviewedThrough) };
}

export function addressedTo(respondent: string, actor: ActorRef) {
  return /^grant-[a-f0-9]{64}$/.test(respondent)
    ? respondent === `grant-${principalKey(actor)}`
    : respondent === actor.actorId;
}

export function readConversation(ctx: ProjectContext, itemId: ItemId) {
  const { actor, owner, ownerChannel, chatOf, snapshot } = repository(ctx);
  const reader = owner && ownerChannel ? actor : chatOf;
  if (!reader) invalid("Owner login required");
  return snapshot(async (tx) => {
    if (!(await tx.query(item, itemId))[0]) return undefined;
    const writers = await tx.query(writer, itemId);
    return {
      itemId,
      pipelineId: itemId,
      ...(writers.length === 1 && writers[0] && { runId: writers[0].runId }),
      ...(await thread(tx, itemId, reader)),
    };
  });
}

// Keep one place and enough bytes for the longest choice while the owner is deciding.
export function fitsRemark({ entries }: Awaited<ReturnType<typeof thread>>, text: string, extra = 0) {
  let count = entries.length + 1 + extra;
  let bytes = Buffer.byteLength(text);
  for (const entry of entries) {
    bytes += Buffer.byteLength(entry.text);
    if (entry.kind !== "question") continue;
    const sizes = entry.options.map((label) => Buffer.byteLength(label));
    for (const size of sizes) bytes += size;
    if (entry.state === "open") {
      count++;
      bytes += Math.max(0, ...sizes);
    }
  }
  return count <= 32 && bytes <= 65536;
}

// Both competing resolutions take this row before reading the database clock. Observing again after
// losing the activity result returns the recorded resolution even if the run has since moved on.
export async function resolveOwnerWait(ctx: ProjectContext, input: ResolveWaitRequest): Promise<WaitDisposition> {
  const { projectId, itemId, assignmentId, questionMessageId: askId, operation } = structuredClone(input);
  if (!validateResolveWaitRequest(input) || projectId !== ctx.projectId || operation.variant === "spawn_resolved")
    invalid("Invalid wait");
  return repository(ctx).run<WaitDisposition>(async (tx) => {
    const [q] = await tx.query(lockAsk, itemId, askId);
    if (!q || q.assignmentId !== assignmentId) invalid("Unknown question");
    if (q.answer) return { variant: "answered", askId, answerMessageId: q.answer };
    const cancelled = { variant: "cancelled", askId, reason: "assignment_cancelled" } as const;
    const expired = { variant: "timed_out", askId, triggerId: "owner_timeout", noAnswerMessageId: askId } as const;
    if (q.cancel) return q.cancel === "owner_timeout" ? expired : cancelled;
    if (operation.variant === "cancel") {
      await tx.query(closeAsk, askId, "assignment_cancelled", q.runId);
      return cancelled;
    }
    const [now] = await tx.query(clock);
    if (!now) invalid("Missing database time");
    const limit = operation.variant === "observe" && operation.notAfter ? Date.parse(operation.notAfter) : q.until;
    if (limit < q.until) q.until = (await tx.query(shorten, askId, new Date(limit).toISOString()))[0] ?? q.until;
    if (q.until > now) return { variant: "open", askId, target: { variant: "human", reminderRef: `owner-${q.until}` } };
    const [input] = await tx.query(proposal, askId);
    if (!input?.recommendedOptionId) invalid("Missing recommendation");
    await tx.query(closeAsk, askId, "owner_timeout", input.recommendedOptionId);
    return expired;
  });
}

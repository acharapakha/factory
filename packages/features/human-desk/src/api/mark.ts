// Whether the change behind an approval is critical, as the gate stored it. Nothing here judges anew.
import { type ApprovalMark, validateCriticalMark } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import type { Reads } from "@acharapakha/factory-platform-db";
import type { StoredApproval } from "./card.ts";

export type Mark = Pick<ApprovalMark, "state" | "mark">;

/** An older answer must not clear a later pass, even if the writer produced exactly the same change. */
export async function agentReview(
  read: Reads,
  { bundle, waiter, state }: Pick<StoredApproval, "bundle" | "waiter" | "state">,
  known?: NonNullable<Awaited<ReturnType<Reads["item"]>>>,
) {
  const item = known ?? (await read.item(waiter.itemId));
  const stage = item?.route.at(-2);
  const [named, ...others] = bundle?.items.filter(({ ref }) => ref.kind === "agent_review") ?? [];
  if (stage?.stageId !== "review") return named || item?.workType === "ticket_with_review" ? "stale" : "none";
  if (!named) return "missing";
  const run = await read.review(waiter.itemId);
  const answer = run?.answer;
  if (
    others.length ||
    !answer ||
    run.phase !== "completed" ||
    run.traversalId !== stage.traversalId ||
    named.ref.provenanceRef !== stage.traversalId ||
    named.ref.id !== run.runId ||
    state.scope.steps.some((step) => step.artifactRevision !== answer.headRevision) ||
    !bundle?.items.some((entry) => entry.variant === "diff" && entry.digest === answer.diffDigest) ||
    digest({ ...answer }) !== named.digest
  )
    return "stale";
  return answer.answer;
}

/** Only the mark that the approval's own evidence names counts. Without one the answer is `unknown`. */
export async function markOf(
  read: Reads,
  { state, bundle, waiter }: Pick<StoredApproval, "state" | "bundle" | "waiter">,
  answer?: Awaited<ReturnType<typeof agentReview>>,
): Promise<Mark> {
  const [record] = await read.shipRecords("assessment", state.scope.approvalId);
  const mark = typeof record === "object" && record !== null && "mark" in record ? record.mark : undefined;
  if (!validateCriticalMark(mark)) return { state: "unknown" };
  const { hits } = mark;
  const stored = digest({ hits: hits.map((hit) => ({ ...hit })) });
  const named = bundle?.items.filter(({ ref }) => ref.kind === "critical_mark") ?? [];
  if (named.length !== 1 || named[0]?.digest !== stored) return { state: "unknown" };
  // An older empty mark can predate the rule for owner input. It cannot authorize a program.
  if (!hits.length) {
    if ((await read.ownerInput(waiter.itemId)).length) return { state: "unknown" };
    const review = answer ?? (await agentReview(read, { state, bundle, waiter }));
    if (review !== "none" && review !== "approve") return { state: "unknown" };
  }
  return { state: hits.length > 0 ? "critical" : "not_critical", mark };
}

/** Why the change is critical, in words. `quoted` keeps text from the change from passing for a line of the card. */
export function hitLines({ mark }: Mark, quoted: (text: string) => string): string[] {
  return (mark?.hits ?? []).flatMap(({ rule, reason, subjects, subjectCount }) => [
    rule === "changed_after_red_check" ? reason : `  ${rule}: ${reason}`,
    ...subjects.map((subject) => `    ${quoted(subject)}`),
    ...(subjectCount > subjects.length ? [`    and ${subjectCount - subjects.length} more`] : []),
  ]);
}

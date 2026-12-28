// Whether the change behind an approval is critical, as the gate stored it. Nothing here judges anew.
import { isDeepStrictEqual } from "node:util";
import { type ApprovalMark, validateCriticalMark } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { criticalKind } from "@acharapakha/factory-domain/policy";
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
  // A nonempty mark can also predate owner input. Ignore only delivery state, as at approval opening.
  const input = (await read.ownerInput(waiter.itemId)).map(({ runId, sequence, state, ...entry }) => entry);
  const facts = record && typeof record === "object" && "facts" in record ? record.facts : null;
  const bound = facts && typeof facts === "object" && "ownerInput" in facts ? facts.ownerInput : [];
  const has = (rule: string) => hits.some((hit) => hit.rule === rule);
  if (!isDeepStrictEqual(input, bound) || (input.length && !has("owner_answer") && !has("open_finding")))
    return { state: "unknown" };
  if (!has("open_question") && (await read.openQuestions(waiter.itemId)).length) return { state: "unknown" };
  const review = answer ?? (await agentReview(read, { state, bundle, waiter }));
  if (
    review === "stale" ||
    (review === "missing" && !has("missing_review") && !has("review_objection")) ||
    (review === "ask_owner" && !has("review_objection"))
  )
    return { state: "unknown" };
  return { state: hits.length > 0 ? "critical" : "not_critical", mark };
}

/**
 * One line, with no words from the ticket or conversation. `programs`: whether programs may approve in this project,
 * `open`: whether one could decide this approval.
 */
export function ownerLine({ mark }: Mark, live: readonly string[], programs: boolean, open: boolean): string {
  if (!mark && !live.length) return "You decide because the factory cannot verify the reasons for this approval.";
  const decisions = new Set<string>();
  for (const rule of [...(mark?.hits.map((hit) => hit.rule) ?? []), ...live]) {
    if (criticalKind(rule) === "check") continue;
    switch (rule) {
      case "taken_back":
        decisions.add("whether to reverse an earlier refusal or withdrawal");
        break;
      case "sent_back":
        decisions.add("whether your instructions were met");
        break;
      case "open_question":
        decisions.add("how to answer the agent’s open question in factory talk");
        break;
      case "private_text":
        decisions.add("whether to publish private text");
        break;
      default:
        decisions.add(`how to resolve ${rule}`);
    }
  }
  if (decisions.size) return `You decide ${[...decisions].join(" and ")}.`;
  if (open) return "Nothing here needs you";
  return programs
    ? "You decide because the reasons below may leave something out."
    : "No open decision was found. It waits for your approval because no program may approve in this project.";
}

/** Why the change is critical, in words. `quoted` keeps text from the change from passing for a line of the card. */
export function hitLines({ mark }: Mark, quoted: (text: string) => string): string[] {
  return (mark?.hits ?? []).flatMap(({ rule, reason, subjects, subjectCount }) => [
    `  ${criticalKind(rule)} ${rule}: ${reason}`,
    ...subjects.map((subject) => `    ${quoted(subject)}`),
    ...(subjectCount > subjects.length ? [`    and ${subjectCount - subjects.length} more`] : []),
  ]);
}

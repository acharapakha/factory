// Whether the change behind an approval is critical, as the gate stored it. Nothing here judges anew.
import { isDeepStrictEqual } from "node:util";
import { type ApprovalMark, validateCriticalMark } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { callsCritical, criticalKind, ruleOf } from "@acharapakha/factory-domain/policy";
import type { Reads } from "@acharapakha/factory-platform-db";
import type { StoredApproval } from "./card.ts";

export type Mark = Pick<ApprovalMark, "state" | "mark">;

/**
 * An older answer must not clear a later pass, even if the writer produced exactly the same change. `given`: the
 * approval was given already, so its review counts also if the reviewer's runtime was withdrawn since.
 */
export async function agentReview(
  read: Reads,
  { bundle, waiter, state }: Pick<StoredApproval, "bundle" | "waiter" | "state">,
  known?: NonNullable<Awaited<ReturnType<Reads["item"]>>>,
  given = false,
) {
  const item = known ?? (await read.item(waiter.itemId));
  const stage = item?.route.at(-2);
  const [named, ...others] = bundle?.items.filter(({ ref }) => ref.kind === "agent_review") ?? [];
  if (stage?.stageId !== "review") return named || item?.workType === "ticket_with_review" ? "stale" : "none";
  if (!named) return "missing";
  const run = await read.review(waiter.itemId, given);
  const answer = run?.answer;
  const other = run?.other;
  const covered = run?.coveredHead ?? answer?.headRevision;
  const proof = bundle?.items.find((entry) => entry.ref.kind === "review_after_clean_join");
  const direct =
    answer &&
    state.scope.steps.every((step) => step.artifactRevision === covered) &&
    bundle?.items.some((entry) => entry.variant === "diff" && entry.digest === answer.diffDigest);
  const [assessment] = proof ? await read.shipRecords("assessment", state.scope.approvalId) : [];
  const original = fields(fields(assessment).reviewProof);
  const joined =
    proof &&
    answer &&
    run &&
    proof.ref.provenanceRef === run.runId &&
    original.headRevision === covered &&
    original.diffDigest === answer.diffDigest &&
    Array.isArray(original.proofs) &&
    fields(original.proofs[0]).joined === proof.ref.id &&
    covered &&
    digest({ headRevision: covered, diffDigest: answer.diffDigest, proofs: original.proofs }) === proof.digest &&
    state.scope.steps.every((step) => step.artifactRevision === proof.ref.id) &&
    (await read.changeSummary(waiter.itemId, covered))?.diffDigest === answer.diffDigest;
  if (
    others.length ||
    !answer ||
    run.phase !== "completed" ||
    run.traversalId !== stage.traversalId ||
    named.ref.provenanceRef !== stage.traversalId ||
    named.ref.id !== run.runId ||
    (!direct && !joined) ||
    digest(other ? [{ ...answer }, { ...other, answer: other.answer && { ...other.answer } }] : { ...answer }) !==
      named.digest
  )
    return "stale";
  return answer.answer;
}

const fields = (value: unknown): Readonly<Partial<Record<string, unknown>>> =>
  typeof value === "object" && value !== null ? { ...value } : {};

/** The stored mark that the approval's own evidence names, with the facts of its assessment. What came later isn't in it. */
export async function storedMark(read: Reads, { state, bundle }: Pick<StoredApproval, "state" | "bundle">) {
  const [record] = await read.shipRecords("assessment", state.scope.approvalId);
  const { mark, facts } = fields(record);
  if (!validateCriticalMark(mark)) return null;
  const named = bundle?.items.filter(({ ref }) => ref.kind === "critical_mark") ?? [];
  if (named.length !== 1 || named[0]?.digest !== digest({ hits: mark.hits.map((hit) => ({ ...hit })) })) return null;
  const { ownerInput = [], projectPaths } = fields(facts);
  const texts = (value: unknown): value is string[] =>
    Array.isArray(value) && value.every((entry) => typeof entry === "string");
  // Without the full list the mark is older than the rules for programs, and its reasons can hide one of the owner's.
  return { mark, ownerInput, projectPaths: texts(projectPaths) ? projectPaths : null };
}

/** Only a mark that still fits what the owner and the reviewer said counts. Without one the answer is `unknown`. */
export async function markOf(
  read: Reads,
  { state, bundle, waiter }: Pick<StoredApproval, "state" | "bundle" | "waiter">,
  answer?: Awaited<ReturnType<typeof agentReview>>,
): Promise<Mark> {
  const stored = await storedMark(read, { state, bundle });
  if (!stored) return { state: "unknown" };
  const { mark, ownerInput: bound } = stored;
  const { hits } = mark;
  // A nonempty mark can also predate owner input. Ignore only delivery state, as at approval opening.
  const input = (await read.ownerInput(waiter.itemId)).map(({ runId, sequence, state, ...entry }) => entry);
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
  return { state: callsCritical(hits) ? "critical" : "not_critical", mark };
}

/**
 * One line, with no words from the ticket or conversation. `rules` are the reasons known now, also those of a mark that
 * no longer fits. `published`: the change is public already, so only its merge is left to decide. `complete`: whether
 * they are all, so that a program could answer. `programs`: whether one may, now.
 */
export function ownerLine(
  rules: readonly string[],
  { known, complete, programs, published }: Readonly<Record<"known" | "complete" | "programs" | "published", boolean>>,
): string {
  const decisions = new Set<string>();
  for (const rule of rules) {
    if (criticalKind(rule) === "check") continue;
    switch (rule) {
      case "taken_back":
        decisions.add("whether to reverse an earlier refusal or withdrawal");
        break;
      case "earlier_answer_unknown":
        decisions.add("whether to go on although the factory cannot tell if you refused this change before");
        break;
      case "sent_back":
        decisions.add("whether your instructions were met");
        break;
      case "look_again":
        decisions.add("on this version, because you asked to see it yourself");
        break;
      case "open_question":
        decisions.add("how to answer the agent’s open question in factory talk");
        break;
      case "private_text":
        decisions.add(
          published ? "whether to merge a published change with private text" : "whether to publish private text",
        );
        break;
      default:
        decisions.add(`how to resolve ${rule}`);
    }
  }
  if (decisions.size) return `You decide ${[...decisions].join(" and ")}.`;
  if (!known) return "You decide because the factory cannot verify the reasons for this approval.";
  if (!complete) return "You decide because the reasons below may leave something out.";
  if (programs) return "Nothing here needs you";
  return "No open decision was found. It waits for your approval because no program may approve here now.";
}

/** The mark as the card shows it now. The stored one stays as the gate wrote it. `asking`: whether a question is open. */
export const shownMark = ({ state, mark }: Mark, asking: boolean): Mark => ({
  state,
  ...(mark && {
    mark: {
      hits: mark.hits.map((hit) => {
        const rule = ruleOf(hit);
        const closed = rule === "open_question" && !asking;
        return { ...hit, rule, ...(closed && { reason: "The agent had asked a question. It is closed now." }) };
      }),
    },
  }),
});

/** Why the change needs an answer, in words. `quoted` keeps text from the change from passing for a line of the card. */
export function hitLines({ mark }: Mark, quoted: (text: string) => string): string[] {
  return (mark?.hits ?? []).flatMap(({ rule, reason, subjects, subjectCount }) => [
    `  ${criticalKind(rule)} ${rule}: ${reason}`,
    ...subjects.map((subject) => `    ${quoted(subject)}`),
    ...(subjectCount > subjects.length ? [`    and ${subjectCount - subjects.length} more`] : []),
  ]);
}

import { randomUUID } from "node:crypto";
import type { ProjectContext } from "@acharapakha/factory-platform-db";
import { approvalStands } from "./authority.ts";
import { type Probes, readProbe, recover, settle } from "./probe.ts";
import { move, Refusal, receipt, required } from "./records.ts";
import { recoveryStore } from "./store.ts";
import type { BrokerOperation, BrokerTransaction, Observation } from "./types.ts";

export interface PushAnswer {
  readonly answer: "accept" | "by-hand";
  /** The commit that the owner was shown. */
  readonly commit: string;
}

export interface FoundPush {
  readonly repository: string;
  readonly branch: string;
  readonly commit: string;
  readonly planned: string;
  /** Whether it is the approved commit and its approval was never taken back. */
  readonly acceptable: boolean;
}

const commitOf = ({ observation }: Observation) => observation?.evidence.headSha ?? null;

/** The commit that was seen last. Only a proven absence takes it back. The archive reads the observations the same way. */
function seenLast(op: BrokerOperation, stepId: string) {
  const last = op.observations.findLast(
    ({ stepId: of, result }) =>
      of === stepId && "variant" in result && (result.variant !== "absent" || result.authoritative),
  );
  return last && "variant" in last.result && last.result.variant !== "absent" ? commitOf(last) : null;
}

/** The push that waits for an answer. One that is still under way belongs to the ordinary check. */
function waiting(op: BrokerOperation) {
  const stepId = op.steps.find(({ action }) => action === "git_push")?.facts.stepId;
  if (stepId === undefined) return null;
  const state = receipt(op, stepId);
  if (!state.attempts || !(state.tag === "proposed" || state.tag === "denied" || state.tag === "needs_owner"))
    return null;
  const commit = seenLast(op, stepId);
  return commit === null ? null : { stepId, state, commit };
}

/** Only the approved commit can be accepted. A denied push had a rule against it, whatever became of its approval. */
const isApproved = async (
  tx: BrokerTransaction,
  op: BrokerOperation,
  { state, commit }: NonNullable<ReturnType<typeof waiting>>,
) => state.tag !== "denied" && commit === op.source.headRevision && (await approvalStands(tx, op));

/** Where the operation of an ended item stands, and the found push that waits for its owner, if one does. */
export function readRecovery(
  context: ProjectContext,
  operationId: string,
): Promise<{ state: string; found: FoundPush | null }> {
  return recoveryStore(context).transaction(operationId, async (tx) => {
    const op = required(tx.operation, "unknown_operation");
    const state = [op.plan.tag, ...op.plan.steps.map((s) => s.receipt.tag)].join(" ");
    const push = waiting(op);
    if (!push) return { state, found: null };
    const { repo, branch, headRevision: planned } = op.source;
    const { commit } = push;
    const acceptable = await isApproved(tx, op, push);
    return { state, found: { repository: `${repo.owner}/${repo.name}`, branch, commit, planned, acceptable } };
  });
}

/**
 * Records the owner's answer about a found push of an ended item, then goes on as `recoverShipment` does. The branch is
 * read again first. Only a commit whose approval still stands can be accepted, and nothing is ever sent.
 */
export function answerFoundPush(
  deps: Probes & { context: ProjectContext },
  operationId: string,
  { answer, commit }: PushAnswer,
) {
  return recoveryStore(deps.context).transaction(operationId, async (tx) => {
    const op = required(tx.operation, "unknown_operation");
    const owner = tx.verifiedOwner;
    if (!owner) throw new Refusal("owner_required");
    if (op.pushAnswer) {
      const same = op.pushAnswer.answer === answer && op.pushAnswer.commit === commit;
      return same ? recover(deps, tx) : "already_answered";
    }
    const found = waiting(op);
    if (!found) return "nothing_to_answer";
    if (found.commit !== commit) return "changed";
    const accepted = answer === "accept";
    if (accepted && !(await isApproved(tx, op, found))) return "not_approved";

    const { stepId, state } = found;
    const { observation, type } = await readProbe(deps, op, stepId, state);
    if (!("variant" in observation.result)) return "unreadable";
    // The branch can be back at the commit it had before. That proves the push absent, and it isn't the named commit either.
    if (accepted ? type !== "probe_present_matching" : ![commit, null].includes(commitOf(observation)))
      return "changed";

    const decisionRef = randomUUID();
    if (state.tag !== "needs_owner") move(op, stepId, { type: "found_after_release" });
    // A push that was found may have used the approval, so its use is never given back.
    else if (state.invocation === "reserved") await settle(tx, op, stepId, true);
    move(
      op,
      stepId,
      accepted ? { type: "owner_adopt", decisionRef } : { type: "owner_abandon", decisionRef, handled: "by_hand" },
    );
    const at = new Date(deps.clock.now()).toISOString();
    op.pushAnswer = { answer, commit, owner, at, decisionRef, evidenceRef: observation.ref };
    return recover(deps, tx);
  });
}

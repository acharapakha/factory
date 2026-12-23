import {
  type EffectProposal,
  type StepDispatchRequest,
  validateDigest,
  validateEffectProposal,
  validateId,
  validateOperationState,
  validateStepScopeFacts,
} from "@acharapakha/factory-contracts";
import type { Decision } from "@acharapakha/factory-domain/policy";
import { effectTransaction, type ProjectContext, type Reads, StorageError } from "@acharapakha/factory-platform-db";
import { Refusal } from "./records.ts";
import type { PullRequestText } from "./request-text.ts";
import type { BrokerAccess, BrokerOperation, BrokerStore, ShipSource } from "./types.ts";

/** What the app knows beyond storage. Both run inside the operation's transaction and read storage only through `read`. */
export interface BrokerResolver {
  resolve(proposal: EffectProposal, read: Reads, recorded?: PullRequestText): Promise<ShipSource>;
  access(request: StepDispatchRequest, decision: Decision, read: Reads): Promise<BrokerAccess>;
}

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// Only this feature writes these bodies, and storage compares one with its own columns before use.
function isOperation(body: unknown): body is BrokerOperation {
  if (!record(body)) return false;
  const { operationId, proposal, plan, source, bindingDigest, steps, attempts, observations } = body;
  return (
    validateId(operationId) &&
    validateEffectProposal(proposal) &&
    record(plan) &&
    validateOperationState(plan.tag) &&
    record(source) &&
    validateDigest(bindingDigest) &&
    Array.isArray(steps) &&
    steps.every((s) => record(s) && validateStepScopeFacts(s.facts)) &&
    Array.isArray(attempts) &&
    Array.isArray(observations)
  );
}
function decode(body: unknown): BrokerOperation {
  if (!isOperation(body)) throw new Refusal("invalid_stored_operation");
  return body;
}

/** Binds the broker's store to the project's database. A final storage error becomes a refusal that ends the retries. */
export function brokerStore(context: ProjectContext, resolver: BrokerResolver): BrokerStore {
  return {
    async transaction(operationId, work) {
      try {
        return await effectTransaction(context, operationId, decode, (draft) => {
          const { read } = draft;
          const lock = draft.lockApproval;
          // Work changes the draft and the locked approval in place, so both keep their identity.
          return work(
            Object.assign(draft, {
              resolve: (proposal: EffectProposal, recorded?: PullRequestText) =>
                resolver.resolve(proposal, read, recorded),
              access: (request: StepDispatchRequest, decision: Decision) => resolver.access(request, decision, read),
              // Nothing receives a notification yet, so none is stored. The approval keeps its cause and time.
              lockApproval: async (approvalId: string) => {
                const grant = await lock(approvalId);
                return grant && Object.assign(grant, { notifications: [] });
              },
            }),
          );
        });
      } catch (error) {
        if (error instanceof StorageError && error.final) throw new Refusal(error.code);
        throw error;
      }
    },
  };
}

/** What the ship gate needs from a stored operation, read from the broker's private body. */
export function readShipment(body: unknown) {
  const { attempts, observations, plan, source, proposal, approvalId } = decode(body);
  const mergeStep = proposal.steps.find((s) => s.actionContract === "merge");
  const proved = (stepId: string) => plan.steps.find((s) => s.stepKey === stepId)?.receipt.tag === "verified";
  const last = attempts.findLast((a) => a.request.stepId === mergeStep?.stepId);
  const before = proposal.steps.filter((s) => s !== mergeStep);
  const proof = observations.findLast((o) => o.stepId === mergeStep?.stepId);
  const seen = proof?.observation;
  const merge =
    seen?.variant === "present_matching" && seen.evidence.probe === "pr_merged_at_sha" ? seen.evidence : null;
  return {
    /** The merge was refused after everything before it had been proved. */
    mergeDenied: last?.answer?.receiptState === "denied" && before.every((s) => proved(s.stepId)),
    completion:
      mergeStep && approvalId && proof && proved(mergeStep.stepId) && merge
        ? {
            evidenceRef: proof.ref,
            stepId: mergeStep.stepId,
            approvalId,
            headRevision: source.headRevision,
            baseBranch: source.baseBranch,
            mergedRevision: merge.mergeCommitSha,
            firstParent: merge.firstParentSha,
          }
        : null,
  };
}

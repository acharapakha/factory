import { isDeepStrictEqual } from "node:util";
import { ActivityContractError, type EffectProposal, type ProposalReceipt } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { planOperation } from "@acharapakha/factory-domain/effects";
import { fingerprint, inspect, sourceProblem } from "./facts.ts";
import type { BrokerDependencies } from "./types.ts";

export async function propose(deps: BrokerDependencies, proposal: EffectProposal): Promise<ProposalReceipt> {
  const { operationKey, scope, commandId, ...intent } = proposal;
  const operationId = digest([scope.projectId, operationKey]);
  return deps.store.transaction(operationId, async (tx) => {
    const prior = tx.operation;
    const planned = planOperation(
      { ...intent, operationKey, steps: proposal.steps.map((s) => ({ stepKey: s.stepId, dependsOn: s.dependsOn })) },
      prior?.plan ?? null,
    );
    if (!planned.ok) throw new Error(planned.error.problem);
    if (prior && !isDeepStrictEqual({ ...prior.proposal, commandId }, proposal))
      throw new Error("idempotency_conflict");
    await tx.claim(proposal);
    if (planned.value.tag !== "planned") throw new Error("operation_already_started");
    const resolved = await tx.resolve(proposal);
    const problem = sourceProblem(deps, resolved);
    if (problem) throw new ActivityContractError("invalid_request", "effect.propose.v1", [problem]);
    const { mirror, ...source } = resolved;
    const steps = await Promise.all(proposal.steps.map((s) => inspect(deps, proposal, s, resolved)));
    const bindingDigest = fingerprint([
      source,
      steps.map((s) => [
        s.action,
        s.facts.targetRef,
        s.facts.audience,
        s.facts.finalRepresentationDigest,
        s.action === "update_pr" && s.live?.pr_state.status === "known"
          ? s.live.pr_state.pr.representationDigest
          : null,
      ]),
    ]);
    tx.operation = {
      operationId,
      proposal,
      plan: planned.value,
      source,
      bindingDigest,
      steps,
      attempts: prior?.attempts ?? [],
      observations: prior?.observations ?? [],
    };
    // The gate allocates the approval ID after assessment. This receipt never permits dispatch.
    return { proposalId: operationId, operationId, disposition: "allowed", permittedNextSteps: ["assess_gate"] };
  });
}

import { isDeepStrictEqual } from "node:util";
import type { EffectProposal, ProposalReceipt } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { planOperation } from "@acharapakha/factory-domain/effects";
import { host_unreadable } from "@acharapakha/factory-ports/code-host";
import { operationKind } from "../stored-operation.ts";
import { bindingOf, inspect, sourceProblem } from "./facts.ts";
import { Refusal, required } from "./records.ts";
import type { BrokerDependencies } from "./types.ts";

/** Unknown facts would stand in the approval, and void it as soon as they are known. */
function notNow(): never {
  throw new host_unreadable("The code host can't be read now");
}

export async function propose(deps: BrokerDependencies, input: EffectProposal): Promise<ProposalReceipt> {
  const { operationKey, scope, commandId, ...intent } = input;
  const operationId = digest([scope.projectId, operationKey]);
  return deps.store.transaction(operationId, async (tx) => {
    const prior = tx.operation;
    const planned = planOperation(
      { ...intent, operationKey, steps: input.steps.map((s) => ({ stepKey: s.stepId, dependsOn: s.dependsOn })) },
      prior?.plan ?? null,
    );
    if (!planned.ok) throw new Refusal(planned.error.problem);
    const byId = new Map(input.steps.map((s) => [s.stepId, s]));
    if (planned.value.steps.length !== input.steps.length) throw new Refusal("idempotency_conflict");
    const proposal = {
      ...input,
      steps: planned.value.steps.map((s) => required(byId.get(s.stepKey), "idempotency_conflict")),
    };
    if (prior && !isDeepStrictEqual({ ...prior.proposal, commandId }, proposal))
      throw new Refusal("idempotency_conflict");
    const kind = operationKind(proposal);
    if (!kind) throw new Refusal("invalid_step_contract");
    await tx.claim(proposal);
    if (planned.value.tag !== "planned") throw new Refusal("operation_already_started");
    const resolved = await tx.resolve(proposal);
    const problem = sourceProblem(deps, resolved);
    if (problem) throw new Refusal(problem);
    const { mirror, ...source } = resolved;
    if (kind === "merge" && (source.openPr === null || source.expectedOldRevision !== source.headRevision))
      throw new Refusal("invalid_target");
    const steps = await Promise.all(
      proposal.steps.map((s) => inspect(deps, proposal, s, resolved, source.openPr, notNow)),
    );
    if (source.openPr !== null) {
      for (const { live } of steps) {
        const state = live?.pr_state;
        if (state?.status !== "known") throw new Refusal("unknown_pr");
        const { pr } = state;
        // The gate checks the live base branch. A refreshed base SHA on the pull request must reach that check.
        if (
          pr.prNumber !== source.openPr ||
          pr.state !== "open" ||
          pr.merged !== false ||
          pr.draft !== false ||
          pr.headRef !== source.branch ||
          pr.headSha !== source.expectedOldRevision ||
          pr.baseRef !== source.baseBranch ||
          pr.representationDigest !== source.expectedPreviousRepresentationDigest
        )
          throw new Refusal("pr_representation_changed");
      }
    }
    tx.operation = {
      operationId,
      proposal,
      plan: planned.value,
      source,
      bindingDigest: bindingOf(source, steps),
      ...(kind === "merge" && source.openPr !== null && { verifiedPrNumber: source.openPr }),
      ...(prior?.viaQueue !== undefined && { viaQueue: prior.viaQueue }),
      ...(prior?.redSince && { redSince: prior.redSince }),
      ...(prior?.failedChecks && { failedChecks: prior.failedChecks }),
      steps,
      attempts: prior?.attempts ?? [],
      observations: prior?.observations ?? [],
    };
    // The gate allocates the approval ID after assessment. This receipt never permits dispatch.
    return { proposalId: operationId, operationId, disposition: "allowed", permittedNextSteps: ["assess_gate"] };
  });
}

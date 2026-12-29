import { isDeepStrictEqual } from "node:util";
import {
  type Digest,
  validateApprovalScope,
  validateDigest,
  validateGateAssessment,
} from "@acharapakha/factory-contracts";
import { verifyApprovalScopeDigest } from "@acharapakha/factory-contracts/digest";
import { type StoredApproval, validBundle } from "../statements/approvals.ts";
import type { Reads } from "./reads.ts";

const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** The original decision is immutable. A joined operation has its own assessed scope and evidence. */
export async function carriedApproval(
  read: Pick<Reads, "shipRecords">,
  original: StoredApproval,
  effect: NonNullable<Awaited<ReturnType<Reads["effect"]>>>,
  stepScopeDigest: Digest | undefined,
) {
  const {
    proposal: { scope, operationKey },
    bindingDigest,
    body,
  } = effect;
  const pinned = record(body) ? body.carriedAssessmentId : undefined;
  if (pinned === undefined && stepScopeDigest === undefined) return null;
  const { scope: approved } = original.state;
  if (original.waiter.itemId !== scope.itemId || original.waiter.kind !== "item") return null;
  const [origin] = await read.shipRecords("assessment", approved.approvalId);
  if (
    !record(origin) ||
    !validateDigest(origin.unchanged) ||
    origin.bindingDigest !== original.bindingDigest ||
    !isDeepStrictEqual(origin.approvalScope, approved) ||
    !validBundle(original.bundle, approved, scope.projectId)
  )
    return null;
  const records = await read.shipRecords("assessment", operationKey);
  for (const entry of records) {
    if (
      !record(entry) ||
      !record(entry.carried) ||
      entry.carried.scopeDigest !== approved.scopeDigest ||
      entry.unchanged !== origin.unchanged ||
      entry.bindingDigest !== bindingDigest
    )
      continue;
    const { assessment, approvalScope, bundle, carried } = entry;
    if (
      !validateGateAssessment(assessment) ||
      !validateApprovalScope(approvalScope) ||
      (pinned !== undefined
        ? assessment.assessmentId !== pinned
        : !approvalScope.steps.some((step) => step.stepScopeDigest === stepScopeDigest)) ||
      assessment.approvalId !== approved.approvalId ||
      assessment.previousApprovalId !== approved.approvalId ||
      approvalScope.approvalId !== approved.approvalId ||
      assessment.operationKey !== operationKey ||
      !isDeepStrictEqual(assessment.scope, scope) ||
      assessment.scopeDigest !== approvalScope.scopeDigest ||
      !verifyApprovalScopeDigest(approvalScope) ||
      approvalScope.policyRevision !== approved.policyRevision ||
      !validBundle(bundle, approvalScope, scope.projectId) ||
      bundle.operationKey !== operationKey ||
      !Array.isArray(carried.proofs) ||
      !carried.proofs.length
    )
      continue;
    const joins = await read.shipRecords("joined", original.waiter.itemId);
    let head = assessment.headRevision;
    for (const proof of carried.proofs) {
      if (
        !record(proof) ||
        proof.joined !== head ||
        typeof proof.approved !== "string" ||
        !joins.some(
          (body) =>
            record(body) &&
            record(body.joined) &&
            record(body.request) &&
            record(body.result) &&
            body.result.variant === "joined" &&
            body.result.headRevision === head &&
            body.result.baseRevision === proof.target &&
            body.request.itemId === original.waiter.itemId &&
            body.request.traversalId === scope.traversalId &&
            body.joined.headRevision === head &&
            body.joined.baseRevision === proof.target &&
            isDeepStrictEqual(body.joined.proof, proof),
        )
      )
        return null;
      head = proof.approved;
    }
    if (
      carried.proofs[0].target !== assessment.baseRevision ||
      approved.steps.some((s) => s.artifactRevision !== head) ||
      approvalScope.steps.some((s) => s.artifactRevision !== assessment.headRevision)
    )
      return null;
    return { assessment, scope: approvalScope, bindingDigest, bundle, republish: carried.republish === true };
  }
  return null;
}

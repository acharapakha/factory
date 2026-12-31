import {
  type ApprovalEvidenceBundle,
  type ApprovalScope,
  type ApprovalStepScope,
  type CriticalMark,
  type GateAssessment,
  type GateAssessmentInput,
  type GateVerdict,
  validateContract,
} from "@acharapakha/factory-contracts";
import { approvalScopeDigest, stepScopeDigest } from "@acharapakha/factory-contracts/digest";
import { assessGate } from "@acharapakha/factory-domain/decisions";
import { criticalKind, mayPublish } from "@acharapakha/factory-domain/policy";
import { type Bound, bind, type GateHost, unknownLabels } from "./bind.ts";
import { fingerprint, recordId } from "./identity.ts";
import { markEvidence, markOf } from "./mark.ts";
import type { AssessmentRecord, ShipSnapshot, ShipStore } from "./types.ts";

function review(bound: Bound, assessment: GateAssessment, mark: CriticalMark, approvalId?: string) {
  const { assessmentId, scope } = assessment;
  const { bundle, steps, actor, settingsId, policyVersion } = bound;
  const evidence: ApprovalEvidenceBundle = {
    ...bundle,
    items: [
      ...bundle.items,
      {
        variant: "other",
        digest: fingerprint(assessment),
        ref: {
          projectId: scope.projectId,
          kind: "gate_assessment",
          id: recordId([assessmentId, "review"]),
          labels: bundle.labels,
          schemaId: "urn:factory:ship:GateAssessment:1",
          provenanceRef: assessmentId,
        },
      },
      markEvidence(mark, assessment, bundle.labels),
    ],
  };
  const evidenceDigest = fingerprint(evidence);
  const approval: Omit<ApprovalScope, "scopeDigest"> = {
    approvalId: approvalId ?? recordId([assessmentId, "approval"]),
    kind: "gate",
    riskTier: "T3",
    actorRef: actor,
    approverEligibilityRef: settingsId,
    policyRevision: policyVersion,
    evidenceDigest,
    evidenceRefs: [...new Set(evidence.items.map((item) => item.ref.id))],
    steps: steps.map(({ observedAt, checks, branchHead, headIncludesBase, ...planned }) => {
      const step: Omit<ApprovalStepScope, "stepScopeDigest"> = { ...planned, evidenceDigest, maximumInvocations: 1 };
      return { ...step, stepScopeDigest: stepScopeDigest(step) };
    }),
  };
  return { bundle: evidence, approvalScope: { ...approval, scopeDigest: approvalScopeDigest(approval) } };
}

async function commit(store: ShipStore, record: AssessmentRecord) {
  if (!validateContract("urn:factory:ship:GateAssessment:1", record.assessment).ok)
    throw new Error("Invalid gate assessment");
  await store.recordAssessment(record);
}

function envelope(input: GateAssessmentInput, inputs: unknown) {
  const inputDigest = fingerprint({ input, inputs });
  const assessmentId = recordId([input.operationKey, input.gateKind, inputDigest]);
  return { ...input, assessmentId, inputDigest };
}

// The wire verdict carries only a reason code. Keep the name of the unresolved source in the record.
async function unavailable(store: ShipStore, input: GateAssessmentInput, source: string): Promise<GateVerdict> {
  const deploy = input.gateKind === "deploy";
  const reasonCode = deploy ? "unsupported_gate_kind" : "inputs_unbound";
  const subjects = deploy ? [] : [source];
  const core = envelope(input, source);
  const questions: GateAssessment["questions"] = [];
  for (const question of ["reversibility", "risk", "toggle"] as const) {
    questions.push({ question, answer: "undetermined", basis: "not_judged", findingIds: [] });
  }
  await commit(store, {
    assessment: {
      ...core,
      verdict: "failed",
      ci: "missing",
      questions,
      labels: unknownLabels(core.assessmentId),
      findings: [
        {
          findingId: "f-1",
          rule: deploy ? "B1" : "binding",
          code: reasonCode,
          effect: "blocks",
          subjects,
          subjectCount: subjects.length,
          evidenceRefs: [],
        },
      ],
    },
  });
  return { variant: "failed", assessmentRef: core.assessmentId, reasonCode };
}

// A clean tree replaces the revisions and the diff. All other authority and evidence must still agree.
function unchangedInputs(data: ShipSnapshot, bound: Bound, mark: CriticalMark) {
  const { source, operation, settings, policy, declaredScope, mayReturn } = data;
  if (!operation?.unchanged) return;
  const { repo, repository, branch, baseBranch, mergeMethod, requiredChecks, openPr, textVisibility, destinations } =
    source;
  const { headRevision, branch: observed, ci, evidenceRefs, ...facts } = bound.facts;
  return fingerprint({
    broker: operation.unchanged,
    repo,
    repository,
    branch,
    baseBranch,
    mergeMethod,
    checks: requiredChecks ?? null,
    openPr,
    textVisibility,
    destinations: [destinations.push, destinations.pr, destinations.merge].map(({ checkedAt, ...fixed }) => fixed),
    settings,
    policy,
    declaredScope,
    mayReturn,
    actor: bound.actor,
    facts,
    mark,
    critical: bound.critical,
    labels: bound.bundle.labels,
    evidence: bound.bundle.items.filter(
      (item) => item.variant !== "diff" && item.ref.kind !== "review_after_clean_join",
    ),
  });
}

function carry(data: ShipSnapshot, bound: Bound, mark: CriticalMark, unchanged: string | undefined) {
  const prior = data.operation?.previous;
  if (!prior || prior.unchanged !== unchanged || bound.facts.review === "joined") return;
  const { scope, proofs } = prior;
  // A published PR must be updated before the merge can run. The publication rule alone
  // authorizes this update, leaving the original merge use unspent.
  const republish = scope.steps.length === 1 && scope.steps[0]?.action === "merge" && bound.steps.length === 2;
  if (republish) {
    if (
      data.source.openPr === null ||
      !mayPublish(
        mark.hits,
        bound.bundle.labels,
        bound.steps.map((s) => s.action),
      ).allowed
    )
      return;
  } else if (
    prior.prDigest !== data.source.prDigest ||
    scope.steps.length !== bound.steps.length ||
    scope.steps.some((step, index) => {
      const current = bound.steps[index];
      return (
        !current ||
        current.stepId !== step.stepId ||
        current.action !== step.action ||
        current.audience !== step.audience ||
        current.targetRef.system !== step.targetRef.system ||
        current.targetRef.object !== step.targetRef.object ||
        (step.action === "git_push" && current.targetRef.revision !== step.targetRef.revision)
      );
    })
  )
    return;
  return { scopeDigest: scope.scopeDigest, proofs, republish };
}

export async function assess(store: ShipStore, host: GateHost, input: GateAssessmentInput): Promise<GateVerdict> {
  if (input.gateKind !== "ship") return unavailable(store, input, "gateKind");
  const data = await store.readGate(input);
  const bound = await bind(input, data, host);
  if (typeof bound === "string") return unavailable(store, input, bound);
  if (!data) return unavailable(store, input, "operation");
  const { facts, baseRevision, policyVersion, bindingDigest } = bound;
  const assessment = assessGate(facts);
  if (bound.diagnosis && assessment.verdict !== "failed") return unavailable(store, input, "operationState");
  const mark = markOf(bound.critical, assessment.findings, bound.bundle.labels, facts.ownerInput);
  const unchanged = unchangedInputs(data, bound, mark);
  const carried = carry(data, bound, mark, unchanged);
  const reviewProof = data.reviewer?.original;
  const context = { ...(unchanged && { unchanged }), ...(carried && { carried }), ...(reviewProof && { reviewProof }) };
  const recorded: GateAssessment = {
    ...envelope(input, { ...bound, ...context }),
    baseRevision,
    headRevision: facts.headRevision,
    policyVersion,
    labels: facts.labels,
    questions: assessment.questions,
    findings: assessment.findings,
    ci: assessment.ci,
    verdict: assessment.verdict,
  };
  const assessmentRef = recorded.assessmentId;
  if (assessment.verdict === "failed") {
    await commit(store, { assessment: recorded, facts, bindingDigest });
    return { variant: "failed", assessmentRef, reasonCode: assessment.reasonCode };
  }
  const { bundle, approvalScope } = review(bound, recorded, mark, carried ? input.previousApprovalId : undefined);
  await commit(store, {
    assessment: { ...recorded, approvalId: approvalScope.approvalId, scopeDigest: approvalScope.scopeDigest },
    ...context,
    review: recorded,
    facts,
    bindingDigest,
    bundle,
    approvalScope,
    mark,
    ...(data.mayReturn && { mayReturn: true }),
  });
  const secondLook =
    data.canReviewAgain &&
    facts.review === "ask_owner" &&
    !facts.reviewReasons?.includes("instructions_in_data") &&
    !data.reviewer?.run?.refusal &&
    bundle.items.some(({ ref }) => ref.kind === "agent_review") &&
    mark.hits.every(({ rule }) => criticalKind(rule) === "check");
  return {
    variant: "owner_required",
    ...(secondLook && { secondLook: true }),
    ...(mark.hits.some(({ rule }) => rule === "look_again") && { ownerLook: true }),
    assessmentRef,
    reasons: assessment.reasons,
    approvalScope,
    ...(facts.review === "joined" && { reviewAfterJoin: true }),
  };
}

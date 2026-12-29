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
import { criticalKind } from "@acharapakha/factory-domain/policy";
import { type Bound, bind, type GateHost, unknownLabels } from "./bind.ts";
import { fingerprint, recordId } from "./identity.ts";
import { markEvidence, markOf } from "./mark.ts";
import type { AssessmentRecord, ShipStore } from "./types.ts";

function review(bound: Bound, assessment: GateAssessment, mark: CriticalMark) {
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
    approvalId: recordId([assessmentId, "approval"]),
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

export async function assess(store: ShipStore, host: GateHost, input: GateAssessmentInput): Promise<GateVerdict> {
  if (input.gateKind !== "ship") return unavailable(store, input, "gateKind");
  const data = await store.readGate(input);
  const bound = await bind(input, data, host);
  if (typeof bound === "string") return unavailable(store, input, bound);
  const { facts, baseRevision, policyVersion, bindingDigest } = bound;
  const finding = assessGate(facts);
  if (bound.diagnosis && finding.verdict !== "failed") return unavailable(store, input, "operationState");
  const assessment: GateAssessment = {
    ...envelope(input, bound),
    baseRevision,
    headRevision: facts.headRevision,
    policyVersion,
    labels: facts.labels,
    questions: finding.questions,
    findings: finding.findings,
    ci: finding.ci,
    verdict: finding.verdict,
  };
  const assessmentRef = assessment.assessmentId;
  if (finding.verdict === "failed") {
    await commit(store, { assessment, facts, bindingDigest });
    return { variant: "failed", assessmentRef, reasonCode: finding.reasonCode };
  }
  const mark = markOf(bound.critical, assessment.findings, bound.bundle.labels, facts.ownerInput);
  const { bundle, approvalScope } = review(bound, assessment, mark);
  await commit(store, {
    assessment: { ...assessment, approvalId: approvalScope.approvalId, scopeDigest: approvalScope.scopeDigest },
    review: assessment,
    facts,
    bindingDigest,
    bundle,
    approvalScope,
    mark,
    ...(data?.mayReturn && { mayReturn: true }),
  });
  const secondLook =
    data?.canReviewAgain &&
    facts.review === "ask_owner" &&
    !facts.reviewReasons?.includes("instructions_in_data") &&
    !data.reviewer?.run?.refusal &&
    bundle.items.some(({ ref }) => ref.kind === "agent_review") &&
    mark.hits.every(({ rule }) => criticalKind(rule) === "check");
  return {
    variant: "owner_required",
    ...(secondLook && { secondLook: true }),
    assessmentRef,
    reasons: finding.reasons,
    approvalScope,
    ...(facts.review === "joined" && { reviewAfterJoin: true }),
  };
}

import type { GateAssessment, GateOwnerReason, GateReasonCode, Id } from "@acharapakha/factory-contracts";
import { validateId } from "@acharapakha/factory-contracts";
import type {
  BlockingRuleId,
  GateContractAmendment,
  GateFacts,
  GateFinding,
  GatePathJustification,
  GateQuestionResult,
  GateRuleFinding,
  MissingEvidence,
  OwnerRuleId,
} from "./types.ts";

const SUBJECT_LIMIT = 50;
type BlockingReasonCode = Exclude<GateReasonCode, "inputs_unbound">;

function normalizeCi(status: unknown): GateAssessment["ci"] {
  switch (status) {
    case "green":
    case "red":
    case "running":
    case "deferred":
    case "missing":
      return status;
    default:
      return "missing";
  }
}

function validIds(...lists: (readonly (Id | undefined)[] | undefined)[]): Id[] {
  const out: Id[] = [];
  const seen = new Set<string>();
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const ref of list) {
      if (typeof ref === "string" && validateId(ref) && !seen.has(ref)) {
        seen.add(ref);
        out.push(ref);
      }
    }
  }
  return out;
}

/** Deduplicate subjects in first-seen order; represent an empty string as `<empty>` so schema minLength 1 holds while failing closed. */
function distinctSubjects(raw: readonly string[]): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const normalized = typeof item === "string" && item.length > 0 ? item : "<empty>";
    if (!seen.has(normalized)) {
      seen.add(normalized);
      out.push(normalized);
    }
  }
  return out;
}

function isTainted(facts: GateFacts): boolean {
  const labels = facts.labels;
  if (typeof labels !== "object" || labels === null) return true;
  if (labels.untrusted !== false) return true;
  return Array.isArray(labels.uSources) && labels.uSources.length > 0;
}

function branchHeadMoved(facts: GateFacts): boolean {
  if (facts.branch?.status !== "observed") return false;
  if (facts.branch.headIncludesBase === false) return true;
  const expectation = facts.branch.expectation;
  if (typeof expectation !== "object" || expectation === null) return true;
  if (expectation.kind === "at_head") {
    return (
      typeof facts.headRevision !== "string" ||
      facts.headRevision.length === 0 ||
      facts.branch.branchHead !== facts.headRevision
    );
  }
  if (expectation.kind === "before_push") {
    if (expectation.expectedOldRevision === null) {
      return facts.branch.branchHead !== null;
    }
    return (
      typeof expectation.expectedOldRevision !== "string" ||
      expectation.expectedOldRevision.length === 0 ||
      facts.branch.branchHead !== expectation.expectedOldRevision
    );
  }
  return true;
}

function validationFailed(facts: GateFacts): boolean {
  if (facts.validation?.status !== "present") return false;
  if (facts.validation.passed !== true) return true;
  return (
    typeof facts.headRevision !== "string" ||
    facts.headRevision.length === 0 ||
    facts.validation.headRevision !== facts.headRevision
  );
}

function isApprovedAmendment(amendment: GateContractAmendment): boolean {
  if (typeof amendment !== "object" || amendment === null) return false;
  if (typeof amendment.authorActorId !== "string" || !validateId(amendment.authorActorId)) return false;
  if (typeof amendment.approverActorId !== "string" || !validateId(amendment.approverActorId)) return false;
  if (amendment.approverActorId === amendment.authorActorId) return false;
  return amendment.approverRole === "owner" || amendment.approverRole === "validator";
}

function isPlainRepoPath(path: unknown): path is string {
  if (
    typeof path !== "string" ||
    path.length === 0 ||
    !path.isWellFormed() ||
    path.includes("\\") ||
    path.includes("\u0000") ||
    path.includes("*") ||
    path.includes("?")
  ) {
    return false;
  }
  const segments = path.split("/");
  return segments.every((segment) => segment !== "" && segment !== "." && segment !== "..");
}

function unamendedContractPaths(facts: GateFacts): { readonly subjects: string[]; readonly refs: Id[] } {
  if (facts.scope?.status !== "present") return { subjects: [], refs: [] };
  const contractSet = new Set(Array.isArray(facts.scope.contractTests) ? facts.scope.contractTests : []);
  if (contractSet.size === 0) return { subjects: [], refs: [] };

  const amendedPaths = new Set<string>();
  const amendmentRefs: (Id | undefined)[] = [];
  if (Array.isArray(facts.amendments)) {
    for (const amendment of facts.amendments) {
      if (!isApprovedAmendment(amendment) || !Array.isArray(amendment.paths)) continue;
      amendmentRefs.push(amendment.evidenceRef);
      for (const path of amendment.paths) {
        if (isPlainRepoPath(path)) amendedPaths.add(path);
      }
    }
  }

  const hits: string[] = [];
  if (Array.isArray(facts.changedPaths)) {
    for (const path of facts.changedPaths) {
      if (contractSet.has(path) && (!isPlainRepoPath(path) || !amendedPaths.has(path))) {
        hits.push(path);
      }
    }
  }
  return {
    subjects: distinctSubjects(hits),
    refs: validIds(facts.evidenceRefs, facts.scope.evidenceRefs, amendmentRefs),
  };
}

function partitionOutOfScope(facts: GateFacts): {
  readonly unjustified: string[];
  readonly justified: string[];
  readonly justificationRefs: Id[];
} {
  if (facts.scope?.status !== "present" || !Array.isArray(facts.scope.outOfScopePaths)) {
    return { unjustified: [], justified: [], justificationRefs: [] };
  }
  const hasHead = typeof facts.headRevision === "string" && facts.headRevision.length > 0;
  const justifications: readonly GatePathJustification[] = Array.isArray(facts.justifications)
    ? facts.justifications
    : [];

  const unjustifiedRaw: string[] = [];
  const justifiedRaw: string[] = [];
  const usedRefs: (Id | undefined)[] = [];

  for (const path of facts.scope.outOfScopePaths) {
    const matches =
      hasHead && isPlainRepoPath(path)
        ? justifications.filter(
            (j) =>
              typeof j === "object" &&
              j !== null &&
              j.path === path &&
              j.headRevision === facts.headRevision &&
              typeof j.reason === "string" &&
              j.reason.trim().length > 0,
          )
        : [];
    if (matches.length > 0) {
      justifiedRaw.push(path);
      for (const match of matches) usedRefs.push(match.evidenceRef);
    } else {
      unjustifiedRaw.push(path);
    }
  }

  return {
    unjustified: distinctSubjects(unjustifiedRaw),
    justified: distinctSubjects(justifiedRaw),
    justificationRefs: validIds(facts.evidenceRefs, facts.scope.evidenceRefs, usedRefs),
  };
}

export function assessGate(facts: GateFacts): GateFinding {
  const ci = normalizeCi(facts.ci?.status);
  const sharedEvidence = validIds(facts.evidenceRefs);
  const findings: GateRuleFinding[] = [];
  const ownerReasons: GateOwnerReason[] = [];
  const seenOwnerReasons = new Set<GateOwnerReason>();
  let firstBlockingCode: BlockingReasonCode | undefined;

  const addBlock = (
    rule: BlockingRuleId,
    code: BlockingReasonCode,
    subjects: readonly string[],
    evidenceRefs: Id[],
  ): void => {
    findings.push({
      findingId: `f-${findings.length + 1}`,
      rule,
      effect: "blocks",
      code,
      subjects: subjects.slice(0, SUBJECT_LIMIT),
      subjectCount: subjects.length,
      evidenceRefs,
    });
    if (firstBlockingCode === undefined) {
      firstBlockingCode = code;
    }
  };

  const addOwner = (
    rule: OwnerRuleId,
    code: GateOwnerReason,
    subjects: readonly string[],
    evidenceRefs: Id[],
  ): GateRuleFinding => {
    const finding: GateRuleFinding = {
      findingId: `f-${findings.length + 1}`,
      rule,
      effect: "asks_owner",
      code,
      subjects: subjects.slice(0, SUBJECT_LIMIT),
      subjectCount: subjects.length,
      evidenceRefs,
    };
    findings.push(finding);
    if (!seenOwnerReasons.has(code)) {
      seenOwnerReasons.add(code);
      ownerReasons.push(code);
    }
    return finding;
  };

  // Blocking rules in table priority order: B1, B2, B7, B3, B4, B5, B6.
  if (facts.gateKind !== "ship") {
    addBlock("B1", "unsupported_gate_kind", [], sharedEvidence);
  }
  if (facts.mergePolicy !== "ship_gate" && facts.mergePolicy !== "human_only") {
    addBlock("B2", "merge_forbidden", [], sharedEvidence);
  }
  if (branchHeadMoved(facts)) {
    addBlock(
      "B7",
      "head_moved",
      [],
      validIds(sharedEvidence, facts.branch?.status === "observed" ? facts.branch.evidenceRefs : undefined),
    );
  }
  if (ci === "red") {
    addBlock("B3", "ci_failed", [], validIds(facts.ci?.evidenceRefs, sharedEvidence));
  }
  if (validationFailed(facts)) {
    addBlock(
      "B4",
      "validation_failed",
      [],
      validIds(facts.validation?.status === "present" ? facts.validation.evidenceRefs : undefined, sharedEvidence),
    );
  }
  const unamended = unamendedContractPaths(facts);
  if (unamended.subjects.length > 0) {
    addBlock("B5", "contract_unamended", unamended.subjects, unamended.refs);
  }
  const outOfScope = partitionOutOfScope(facts);
  if (outOfScope.unjustified.length > 0) {
    addBlock(
      "B6",
      "out_of_scope",
      outOfScope.unjustified,
      validIds(sharedEvidence, facts.scope?.status === "present" ? facts.scope.evidenceRefs : undefined),
    );
  }

  // Owner-review rules in table order: O1..O8.
  if (facts.policy !== "two_way_auto" || facts.mergePolicy === "human_only") {
    addOwner("O1", "policy_always_ask", [], sharedEvidence);
  }
  if (facts.policy === "two_way_auto") {
    addOwner("O2", "auto_ship_unavailable", [], sharedEvidence);
  }
  if (isTainted(facts)) {
    addOwner("O3", "tainted_change", [], validIds(sharedEvidence, facts.labels?.uSources));
  }

  const protectedSubjects = distinctSubjects(facts.protectedPaths);
  const o4 =
    protectedSubjects.length > 0 ? addOwner("O4", "protected_path", protectedSubjects, sharedEvidence) : undefined;

  const oneWaySubjects = distinctSubjects(facts.oneWayPaths);
  const o5 = oneWaySubjects.length > 0 ? addOwner("O5", "one_way_door", oneWaySubjects, sharedEvidence) : undefined;

  if (facts.steers?.status === "present" && Array.isArray(facts.steers.steers)) {
    const unresolvedIds: string[] = [];
    const steerCitations: (Id | undefined)[] = [];
    for (const steer of facts.steers.steers) {
      if (steer.state !== "satisfied" && steer.state !== "superseded") {
        unresolvedIds.push(steer.steerId);
        steerCitations.push(steer.citationRef);
      }
    }
    const subjects = distinctSubjects(unresolvedIds);
    if (subjects.length > 0) {
      addOwner("O6", "steer_unresolved", subjects, validIds(facts.steers.evidenceRefs, steerCitations));
    }
  }

  const missingEvidence: MissingEvidence[] = [];
  const missingRefs: (readonly Id[] | undefined)[] = [];
  if (facts.validation?.status !== "present") {
    missingEvidence.push("validation_report");
    missingRefs.push(facts.validation?.evidenceRefs);
  }
  if (facts.scope?.status !== "present") {
    missingEvidence.push("declared_scope");
    missingRefs.push(facts.scope?.evidenceRefs);
  }
  if (facts.steers?.status !== "present") {
    missingEvidence.push("steer_list");
    missingRefs.push(facts.steers?.evidenceRefs);
  }
  if (facts.branch?.status !== "observed") {
    missingEvidence.push("branch_state");
    missingRefs.push(facts.branch?.evidenceRefs);
  }
  if (ci === "missing") {
    missingEvidence.push("ci_result");
    missingRefs.push(facts.ci?.evidenceRefs);
  } else if (ci === "running") {
    missingEvidence.push("ci_running");
    missingRefs.push(facts.ci?.evidenceRefs);
  }
  if (missingEvidence.length > 0) {
    addOwner("O7", "evidence_missing", missingEvidence, validIds(...missingRefs));
  }

  if (outOfScope.justified.length > 0) {
    addOwner("O8", "out_of_scope_justified", outOfScope.justified, outOfScope.justificationRefs);
  }

  const reversibility: GateQuestionResult =
    o5 !== undefined
      ? { question: "reversibility", answer: "one_way", basis: "fact", findingIds: [o5.findingId] }
      : { question: "reversibility", answer: "undetermined", basis: "not_judged", findingIds: [] };
  const risk: GateQuestionResult =
    o4 !== undefined
      ? { question: "risk", answer: "high", basis: "fact", findingIds: [o4.findingId] }
      : { question: "risk", answer: "undetermined", basis: "not_judged", findingIds: [] };
  const toggle: GateQuestionResult = {
    question: "toggle",
    answer: "undetermined",
    basis: "not_judged",
    findingIds: [],
  };
  const questions: [GateQuestionResult, GateQuestionResult, GateQuestionResult] = [reversibility, risk, toggle];

  if (firstBlockingCode !== undefined) {
    return {
      verdict: "failed",
      reasonCode: firstBlockingCode,
      questions,
      findings,
      ci,
    };
  }

  const firstReason = ownerReasons[0] ?? "policy_always_ask";
  return {
    verdict: "owner_required",
    reasons: [firstReason, ...ownerReasons.slice(1)],
    questions,
    findings,
    ci,
  };
}

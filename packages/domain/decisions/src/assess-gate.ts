import type { GateOwnerReason, GateReasonCode, Id } from "@acharapakha/factory-contracts";
import { bindGateFacts, collectIds } from "./bind-facts.ts";
import type {
  BlockingRuleId,
  BoundGateFacts,
  GateFacts,
  GateFinding,
  GateQuestionResult,
  GateRuleFinding,
  MissingEvidence,
  OwnerRuleId,
} from "./types.ts";

const SUBJECT_LIMIT = 50;

function isPlainRepoPath(path: string): boolean {
  return (
    path.isWellFormed() &&
    !path.includes("\\") &&
    !path.includes("\u0000") &&
    path.split("/").every((segment) => segment !== "" && segment !== "." && segment !== "..")
  );
}

function branchHeadMoved(facts: BoundGateFacts): boolean {
  if (facts.branch.status !== "observed") return false;
  if (facts.branch.headIncludesBase === false && !facts.branch.queueTestsAdvancedBase) return true;
  const { expectation, branchHead } = facts.branch;
  return expectation.kind === "before_push"
    ? branchHead !== expectation.expectedOldRevision
    : branchHead !== facts.headRevision;
}

function unamendedContractPaths(
  facts: BoundGateFacts,
  unreadable: ReadonlySet<string>,
): { readonly subjects: string[]; readonly refs: Id[] } {
  if (facts.contractTests.length === 0) return { subjects: [], refs: [] };
  const amendedPaths = new Set<string>();
  const amendmentRefs: (Id | undefined)[] = [];
  for (const amendment of facts.amendments) {
    if (
      amendment.approverActorId === undefined ||
      amendment.approverActorId === amendment.authorActorId ||
      (amendment.approverRole !== "owner" && amendment.approverRole !== "validator")
    ) {
      continue;
    }
    amendmentRefs.push(amendment.evidenceRef);
    for (const path of amendment.paths) {
      if (isPlainRepoPath(path) && !unreadable.has(path)) amendedPaths.add(path);
    }
  }
  const subjects = facts.contractTests.filter(
    (path) => unreadable.has(path) || !isPlainRepoPath(path) || !amendedPaths.has(path),
  );
  return { subjects, refs: collectIds(facts.evidenceRefs, facts.scope.evidenceRefs, amendmentRefs) };
}

function partitionOutOfScope(
  facts: BoundGateFacts,
  unreadable: ReadonlySet<string>,
): { readonly unjustified: string[]; readonly justified: string[]; readonly justificationRefs: Id[] } {
  if (facts.outOfScopePaths.length === 0) return { unjustified: [], justified: [], justificationRefs: [] };
  const unjustified: string[] = [];
  const justified: string[] = [];
  const usedRefs: (Id | undefined)[] = [];

  for (const path of facts.outOfScopePaths) {
    const matches =
      !unreadable.has(path) && isPlainRepoPath(path)
        ? facts.justifications.filter(
            (j) => j.path === path && j.headRevision === facts.headRevision && j.reason.trim().length > 0,
          )
        : [];
    if (matches.length > 0) {
      justified.push(path);
      for (const match of matches) usedRefs.push(match.evidenceRef);
    } else {
      unjustified.push(path);
    }
  }
  return {
    unjustified,
    justified,
    justificationRefs: collectIds(facts.evidenceRefs, facts.scope.evidenceRefs, usedRefs),
  };
}

function shipQuestions(o4?: GateRuleFinding, o5?: GateRuleFinding): GateFinding["questions"] {
  const reversibility: GateQuestionResult = o5
    ? { question: "reversibility", answer: "one_way", basis: "fact", findingIds: [o5.findingId] }
    : { question: "reversibility", answer: "undetermined", basis: "not_judged", findingIds: [] };
  const risk: GateQuestionResult = o4
    ? { question: "risk", answer: "high", basis: "fact", findingIds: [o4.findingId] }
    : { question: "risk", answer: "undetermined", basis: "not_judged", findingIds: [] };
  return [reversibility, risk, { question: "toggle", answer: "undetermined", basis: "not_judged", findingIds: [] }];
}

export function assessBoundGate(facts: BoundGateFacts): GateFinding {
  const findings: GateRuleFinding[] = [];
  const ownerReasons: GateOwnerReason[] = [];
  const seenOwnerReasons = new Set<GateOwnerReason>();
  const unreadable = new Set(facts.unreadablePaths);
  let firstBlockingCode: GateReasonCode | undefined;

  const pushFinding = (
    rule: BlockingRuleId | OwnerRuleId,
    effect: "blocks" | "asks_owner",
    code: string,
    subjects: readonly string[],
    evidenceRefs: Id[],
  ): GateRuleFinding => {
    const finding: GateRuleFinding = {
      findingId: `f-${findings.length + 1}`,
      rule,
      effect,
      code,
      subjects: subjects.slice(0, SUBJECT_LIMIT),
      subjectCount: subjects.length,
      evidenceRefs,
    };
    findings.push(finding);
    return finding;
  };

  const addBlock = (rule: BlockingRuleId, code: GateReasonCode, subjects: readonly string[], refs: Id[]): void => {
    pushFinding(rule, "blocks", code, subjects, refs);
    if (firstBlockingCode === undefined) firstBlockingCode = code;
  };

  const addOwner = (
    rule: OwnerRuleId,
    code: GateOwnerReason,
    subjects: readonly string[],
    refs: Id[],
  ): GateRuleFinding => {
    if (!seenOwnerReasons.has(code)) {
      seenOwnerReasons.add(code);
      ownerReasons.push(code);
    }
    return pushFinding(rule, "asks_owner", code, subjects, refs);
  };

  const topRefs = collectIds(facts.evidenceRefs);

  // Blocking rules in table priority order: B1, B2, B7, B3, B4, B5, B6.
  if (facts.gateKind !== "ship") addBlock("B1", "unsupported_gate_kind", [], topRefs);
  if (facts.mergePolicy === "forbidden") addBlock("B2", "merge_forbidden", [], topRefs);
  if (branchHeadMoved(facts))
    addBlock("B7", "head_moved", [], collectIds(facts.evidenceRefs, facts.branch.evidenceRefs));
  if (facts.ci.status === "red") addBlock("B3", "ci_failed", [], collectIds(facts.ci.evidenceRefs, facts.evidenceRefs));
  if (
    facts.validation.status === "present" &&
    (!facts.validation.passed || facts.validation.headRevision !== facts.headRevision)
  ) {
    addBlock("B4", "validation_failed", [], collectIds(facts.validation.evidenceRefs, facts.evidenceRefs));
  }
  const unamended = unamendedContractPaths(facts, unreadable);
  if (unamended.subjects.length > 0) addBlock("B5", "contract_unamended", unamended.subjects, unamended.refs);
  const outOfScope = partitionOutOfScope(facts, unreadable);
  if (outOfScope.unjustified.length > 0) {
    addBlock("B6", "out_of_scope", outOfScope.unjustified, collectIds(facts.evidenceRefs, facts.scope.evidenceRefs));
  }

  // Owner-review rules in table order: O1..O9.
  if (facts.policy !== "two_way_auto" || facts.mergePolicy === "human_only") {
    addOwner("O1", "policy_always_ask", [], topRefs);
  }
  if (facts.policy === "two_way_auto") addOwner("O2", "auto_ship_unavailable", [], topRefs);
  if (facts.labels.untrusted)
    addOwner("O3", "tainted_change", [], collectIds(facts.evidenceRefs, facts.labels.uSources));
  const o4 =
    facts.protectedPaths.length > 0 ? addOwner("O4", "protected_path", facts.protectedPaths, topRefs) : undefined;
  const o5 = facts.oneWayPaths.length > 0 ? addOwner("O5", "one_way_door", facts.oneWayPaths, topRefs) : undefined;

  if (facts.steers.status === "present") {
    const unresolved = facts.steers.steers.filter((s) => s.state !== "satisfied" && s.state !== "superseded");
    const subjects = [...new Set(unresolved.map((s) => s.steerId))];
    if (subjects.length > 0) {
      addOwner(
        "O6",
        "steer_unresolved",
        subjects,
        collectIds(
          facts.steers.evidenceRefs,
          unresolved.map((s) => s.citationRef),
        ),
      );
    }
  }

  const missing: MissingEvidence[] = [];
  const missingRefs: (readonly Id[])[] = [];
  const addMissing = (name: MissingEvidence, refs: readonly Id[]): void => {
    missing.push(name);
    missingRefs.push(refs);
  };
  if (facts.validation.status !== "present") addMissing("validation_report", facts.validation.evidenceRefs);
  if (facts.scope.status !== "present") addMissing("declared_scope", facts.scope.evidenceRefs);
  if (facts.steers.status !== "present") addMissing("steer_list", facts.steers.evidenceRefs);
  if (facts.branch.status !== "observed" || facts.branch.headIncludesBase === undefined) {
    addMissing("branch_state", facts.branch.evidenceRefs);
  }
  if (facts.ci.status === "missing") addMissing("ci_result", facts.ci.evidenceRefs);
  else if (facts.ci.status === "running") addMissing("ci_running", facts.ci.evidenceRefs);
  if (missing.length > 0) addOwner("O7", "evidence_missing", missing, collectIds(...missingRefs));

  if (outOfScope.justified.length > 0) {
    addOwner("O8", "out_of_scope_justified", outOfScope.justified, outOfScope.justificationRefs);
  }

  if (facts.review === "ask_owner") addOwner("O9", "unfavourable", [...new Set(facts.reviewReasons)], topRefs);
  else if (facts.review && facts.review !== "approve" && facts.review !== "unanswered")
    addOwner("O9", "abstention", [facts.review], topRefs);
  // One review can object, be refused or be joined with a newer target while the other gave no answer.
  if (facts.review === "unanswered" || facts.reviewsUnanswered.length > 0)
    addOwner("O9", "abstention", ["unanswered", ...facts.reviewsUnanswered], topRefs);

  const questions = shipQuestions(o4, o5);
  if (firstBlockingCode !== undefined) {
    return { verdict: "failed", reasonCode: firstBlockingCode, questions, findings, ci: facts.ci.status };
  }
  const firstReason = ownerReasons[0] ?? "policy_always_ask";
  return {
    verdict: "owner_required",
    reasons: [firstReason, ...ownerReasons.slice(1)],
    questions,
    findings,
    ci: facts.ci.status,
  };
}

export function assessGate(facts: GateFacts): GateFinding {
  const bound = bindGateFacts(facts);
  if (!bound.ok) {
    return {
      verdict: "failed",
      reasonCode: "inputs_unbound",
      questions: shipQuestions(),
      findings: [
        {
          findingId: "f-1",
          rule: "binding",
          effect: "blocks",
          code: "inputs_unbound",
          subjects: bound.unboundInputs.slice(0, SUBJECT_LIMIT),
          subjectCount: bound.unboundInputs.length,
          evidenceRefs: collectIds(bound.evidenceRefs),
        },
      ],
      ci: "missing",
    };
  }
  return assessBoundGate(bound.facts);
}

// Cross-field rules of the ship family and pipeline approval resolution. Pure functions over a value
// that has already passed its schema check; `checkRules` in rules.ts runs them on every object inside
// a value.

import type { AcceptedRevision } from "../generated/types/security/AcceptedRevision.ts";
import type { GateAssessmentInput } from "../generated/types/ship/GateAssessmentInput.ts";
import type { GateVerdict } from "../generated/types/ship/GateVerdict.ts";
import { canonicalJson, type JsonValue } from "./canonical.ts";
import type { RuleViolation } from "./rules.ts";

/** The rules this file adds, by the names findings and the catalogue use. */
export const SHIP_RULES = [
  "gate-scope",
  "gate-approval-bound",
  "gate-question-answer",
  "gate-verdict-findings",
  "approval-void-cause",
  "accepted-revision-labels",
  "step-checks-evidence",
  "merge-step-bound",
] as const;

type ShipRule = (typeof SHIP_RULES)[number];
type Node = Readonly<Record<string, unknown>>;
type Violation = RuleViolation & { readonly rule: ShipRule };

function isRecord(value: unknown): value is Node {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const QUESTION_ANSWERS: Readonly<Record<string, ReadonlySet<string>>> = {
  reversibility: new Set(["one_way", "two_way", "undetermined"]),
  risk: new Set(["high", "low", "undetermined"]),
  toggle: new Set(["toggled", "not_toggled", "undetermined"]),
};

const REQUIRED_QUESTIONS = ["reversibility", "risk", "toggle"] as const;

const PASSING_ANSWERS: Readonly<Record<(typeof REQUIRED_QUESTIONS)[number], ReadonlySet<string>>> = {
  reversibility: new Set(["two_way"]),
  risk: new Set(["low"]),
  toggle: new Set(["toggled", "not_toggled"]),
};

const SUPPORTED_GATE_KINDS: ReadonlySet<string> = new Set(["ship"]);

/** A ship gate input or assessment names both its itemId and traversalId in scope. */
function gateScope(node: Node, path: string): Violation[] {
  if (node.gateKind !== "ship" || !isRecord(node.scope)) return [];
  const missing: string[] = [];
  if (typeof node.scope.itemId !== "string") missing.push("itemId");
  if (typeof node.scope.traversalId !== "string") missing.push("traversalId");
  if (missing.length === 0) return [];
  return [
    {
      rule: "gate-scope",
      path: `${path}/scope`,
      what: `ship gate scope is missing ${missing.join(" and ")}`,
    },
  ];
}

/** An owner_required gate verdict carries a T3 gate ApprovalScope with no time expiry. */
function gateApprovalBound(node: Node, path: string): Violation[] {
  if (node.variant !== "owner_required" || !isRecord(node.approvalScope)) return [];
  const { kind, expiresAt, riskTier } = node.approvalScope;
  if (kind !== "gate") {
    return [
      {
        rule: "gate-approval-bound",
        path: `${path}/approvalScope`,
        what: `owner_required verdict carries approvalScope of kind ${String(kind)}, not gate`,
      },
    ];
  }
  if (expiresAt !== undefined) {
    return [
      {
        rule: "gate-approval-bound",
        path: `${path}/approvalScope`,
        what: "owner_required verdict carries an approvalScope with expiresAt",
      },
    ];
  }
  if (riskTier !== "T3") {
    return [
      {
        rule: "gate-approval-bound",
        path: `${path}/approvalScope`,
        what: `owner_required verdict carries an approvalScope with riskTier ${String(riskTier)}, not T3`,
      },
    ];
  }
  return [];
}

/** Each gate question uses an answer from its own domain, and not_judged pairs only with undetermined. */
function gateQuestionAnswer(node: Node, path: string): Violation[] {
  const { question, answer, basis } = node;
  if (typeof question !== "string" || typeof answer !== "string" || typeof basis !== "string") return [];
  const allowed = QUESTION_ANSWERS[question];
  if (allowed === undefined) return [];
  const out: Violation[] = [];
  if (!allowed.has(answer)) {
    out.push({
      rule: "gate-question-answer",
      path,
      what: `answer ${answer} does not belong to question ${question}`,
    });
  }
  if (basis === "not_judged" && answer !== "undetermined") {
    out.push({
      rule: "gate-question-answer",
      path,
      what: `basis not_judged cannot pair with answer ${answer}`,
    });
  }
  return out;
}

interface VerdictRule {
  readonly blocks: "required" | "forbidden";
  readonly asksOwner: "required" | "allowed" | "forbidden";
  readonly allowedCi: ReadonlySet<string>;
  readonly revisions: "both_required" | "unbound_may_omit";
  readonly allowUntrusted: boolean;
  readonly requirePassingQuestions: boolean;
}

/** One verdict table: for each verdict, the findings, CI states, revisions, labels and questions it may carry. */
const VERDICT_TABLE: Readonly<Record<string, VerdictRule>> = {
  passed: {
    blocks: "forbidden",
    asksOwner: "forbidden",
    allowedCi: new Set(["green", "deferred"]),
    revisions: "both_required",
    allowUntrusted: false,
    requirePassingQuestions: true,
  },
  owner_required: {
    blocks: "forbidden",
    asksOwner: "required",
    allowedCi: new Set(["green", "deferred", "running", "missing"]),
    revisions: "both_required",
    allowUntrusted: true,
    requirePassingQuestions: false,
  },
  failed: {
    blocks: "required",
    asksOwner: "allowed",
    allowedCi: new Set(["green", "deferred", "running", "missing", "red"]),
    revisions: "unbound_may_omit",
    allowUntrusted: true,
    requirePassingQuestions: false,
  },
};

/**
 * Checks a GateAssessment against VERDICT_TABLE: findings, CI state, revisions and labels must all
 * agree with the verdict. inputs_unbound must be an explicit blocking finding, never inferred from
 * missing revisions.
 */
function gateVerdictFindings(node: Node, path: string): Violation[] {
  if (typeof node.assessmentId !== "string" || typeof node.verdict !== "string" || !Array.isArray(node.findings)) {
    return [];
  }
  const spec = VERDICT_TABLE[node.verdict];
  if (spec === undefined) return [];

  let blocks = 0;
  let asksOwner = 0;
  let explicitInputsUnbound = false;
  let explicitUnsupportedGateKind = false;
  let hasOneWayDoorFinding = false;
  for (const item of node.findings) {
    if (!isRecord(item)) continue;
    if (item.code === "one_way_door") hasOneWayDoorFinding = true;
    if (item.effect === "blocks") {
      blocks += 1;
      if (item.code === "inputs_unbound") explicitInputsUnbound = true;
      if (item.code === "unsupported_gate_kind") explicitUnsupportedGateKind = true;
    } else if (item.effect === "asks_owner") {
      asksOwner += 1;
    }
  }

  const out: Violation[] = [];
  const push = (what: string): void => {
    out.push({ rule: "gate-verdict-findings", path, what });
  };

  if (typeof node.gateKind === "string" && !SUPPORTED_GATE_KINDS.has(node.gateKind)) {
    if (node.verdict !== "failed") {
      push(`unsupported gateKind ${node.gateKind} must end as failed with unsupported_gate_kind`);
    } else if (!explicitUnsupportedGateKind) {
      push(`failed assessment for unsupported gateKind ${node.gateKind} has no unsupported_gate_kind blocking finding`);
    }
  }

  if (spec.blocks === "required" && blocks === 0) {
    push(`${node.verdict} assessment has no blocking finding`);
  }
  if (spec.blocks === "forbidden" && blocks > 0) {
    push(`${node.verdict} assessment carries a blocking finding`);
  }
  if (spec.asksOwner === "required" && asksOwner === 0) {
    push(`${node.verdict} assessment has no asks_owner finding`);
  }
  if (spec.asksOwner === "forbidden" && asksOwner > 0) {
    push(`${node.verdict} assessment carries an asks_owner finding`);
  }
  if (typeof node.ci === "string" && !spec.allowedCi.has(node.ci)) {
    push(`${node.verdict} assessment cannot carry ci state ${node.ci}`);
  }
  const bothRevisions = typeof node.baseRevision === "string" && typeof node.headRevision === "string";
  if (
    !bothRevisions &&
    !(spec.revisions === "unbound_may_omit" && (explicitInputsUnbound || explicitUnsupportedGateKind))
  ) {
    push(`${node.verdict} assessment omits baseRevision or headRevision without an inputs_unbound finding`);
  }
  if (!spec.allowUntrusted && isRecord(node.labels) && node.labels.untrusted === true) {
    push(`${node.verdict} assessment cannot carry an untrusted label`);
  }

  const questionItems = Array.isArray(node.questions) ? node.questions : [];
  const seen = new Map<string, string[]>();
  for (const item of questionItems) {
    if (!isRecord(item) || typeof item.question !== "string" || typeof item.answer !== "string") continue;
    const list = seen.get(item.question) ?? [];
    list.push(item.answer);
    seen.set(item.question, list);
  }
  const hasOneWayAnswer = (seen.get("reversibility") ?? []).includes("one_way");
  if (node.triviallyRevertible === true && (hasOneWayDoorFinding || hasOneWayAnswer)) {
    push("triviallyRevertible cannot be true when a one-way path is present");
  }

  if (spec.requirePassingQuestions) {
    for (const q of REQUIRED_QUESTIONS) {
      const answers = seen.get(q) ?? [];
      if (answers.length === 0) {
        push(`${node.verdict} assessment is missing an answer for ${q}`);
      } else if (answers.length > 1) {
        push(`${node.verdict} assessment answers ${q} ${answers.length} times, not once`);
      } else {
        const answer = answers[0] ?? "";
        if (!PASSING_ANSWERS[q].has(answer)) {
          push(`${node.verdict} assessment requires ${q} to be ${[...PASSING_ANSWERS[q]].join(" or ")}, got ${answer}`);
        } else if (q === "toggle" && answer === "not_toggled" && node.triviallyRevertible !== true) {
          push(`${node.verdict} assessment with toggle not_toggled requires triviallyRevertible: true`);
        }
      }
    }
  }
  return out;
}

const PIPELINE_APPROVAL_RESOLVED_ID = "urn:factory:pipeline:PipelineApprovalResolved:1";

const SESSION_APPROVAL_RESOLVED_ID = "urn:factory:session:SessionApprovalResolved:1";

// Only pipeline and session resolutions require a cause. Release approvals have no such field.
function approvalVoidCause(node: Node, path: string, schemaId: string | undefined): Violation[] {
  if (
    typeof node.approvalId !== "string" ||
    (schemaId !== SESSION_APPROVAL_RESOLVED_ID && typeof node.scopeDigest !== "string") ||
    typeof node.state !== "string" ||
    node.steps !== undefined
  ) {
    return [];
  }
  if (node.state !== "voided" && node.voidCause !== undefined) {
    return [
      {
        rule: "approval-void-cause",
        path,
        what: `approval resolution in state ${node.state} carries voidCause`,
      },
    ];
  }
  if (
    (schemaId === PIPELINE_APPROVAL_RESOLVED_ID || schemaId === SESSION_APPROVAL_RESOLVED_ID) &&
    node.state === "voided" &&
    node.voidCause === undefined
  ) {
    return [
      {
        rule: "approval-void-cause",
        path,
        what: "voided approval resolution has no voidCause",
      },
    ];
  }
  return [];
}

const LABEL_PAIRS = [
  ["sensitive", "sSources"],
  ["untrusted", "uSources"],
] as const;

/** The labels (with sources) that `inner` sets and `outer` lacks, as "untrusted", "uSources prov-1", …. */
function droppedLabels(outer: Node, inner: Node): string[] {
  const lost: string[] = [];
  for (const [flag, sources] of LABEL_PAIRS) {
    if (inner[flag] === true && outer[flag] !== true) lost.push(flag);
    const have = new Set(Array.isArray(outer[sources]) ? outer[sources] : []);
    const want = Array.isArray(inner[sources]) ? inner[sources] : [];
    for (const source of want) if (!have.has(source)) lost.push(`${sources} ${String(source)}`);
  }
  return lost;
}

/**
 * An AcceptedRevision never clears labels: snapshotLabels must retain every flag and source of
 * changeSetLabels, and empty parents (unknown ancestry) must mark snapshotLabels untrusted and
 * sensitive. Parent label joins across multiple records are checked by checkAcceptedRevisionLabels.
 */
function acceptedRevisionLabels(node: Node, path: string): Violation[] {
  const { changeSetLabels, snapshotLabels, parents } = node;
  if (!isRecord(changeSetLabels) || !isRecord(snapshotLabels) || !Array.isArray(parents)) return [];
  const out: Violation[] = [];
  const lost = droppedLabels(snapshotLabels, changeSetLabels);
  if (lost.length > 0) {
    out.push({
      rule: "accepted-revision-labels",
      path,
      what: `snapshotLabels drops changeSetLabels's ${lost.join(", ")}`,
    });
  }
  if (parents.length === 0 && (snapshotLabels.untrusted !== true || snapshotLabels.sensitive !== true)) {
    out.push({
      rule: "accepted-revision-labels",
      path,
      what: "parentless accepted revision has unknown ancestry and must set untrusted and sensitive on snapshotLabels",
    });
  }
  return out;
}

/**
 * Checks an AcceptedRevision against its stored parent records: conflicting records for the same
 * reference are refused in every order, every parent must share its child's target system and
 * object, snapshotLabels must keep the join of every parent's snapshotLabels and its own
 * changeSetLabels, and unknown ancestry (no parents or a parent missing from `parents`) counts as
 * untrusted and sensitive.
 */
export function checkAcceptedRevisionLabels(
  revision: AcceptedRevision,
  parents: readonly AcceptedRevision[],
): Violation[] {
  const out = acceptedRevisionLabels(revision as unknown as Node, "");
  const byRef = new Map<string, AcceptedRevision>();
  const conflictingRefs = new Set<string>();
  for (const p of parents) {
    const existing = byRef.get(p.revisionRef);
    if (existing === undefined) {
      byRef.set(p.revisionRef, p);
    } else if (canonicalJson(existing as unknown as JsonValue) !== canonicalJson(p as unknown as JsonValue)) {
      conflictingRefs.add(p.revisionRef);
    }
  }
  for (const ref of conflictingRefs) {
    out.push({
      rule: "accepted-revision-labels",
      path: "",
      what: `conflicting parent records supplied for ${ref}`,
    });
  }
  const snap = revision.snapshotLabels as unknown as Node;
  for (const parentRef of revision.parents) {
    if (conflictingRefs.has(parentRef)) continue;
    const parent = byRef.get(parentRef);
    if (parent === undefined) {
      if (snap.untrusted !== true || snap.sensitive !== true) {
        out.push({
          rule: "accepted-revision-labels",
          path: "",
          what: `unknown parent ${parentRef} counts as unknown ancestry and requires untrusted and sensitive on snapshotLabels`,
        });
      }
      continue;
    }
    if (parent.target.system !== revision.target.system || parent.target.object !== revision.target.object) {
      out.push({
        rule: "accepted-revision-labels",
        path: "",
        what: `parent ${parentRef} target ${parent.target.system}/${parent.target.object} does not match child target ${revision.target.system}/${revision.target.object}`,
      });
    }
    const lost = droppedLabels(snap, parent.snapshotLabels as unknown as Node);
    if (lost.length > 0) {
      out.push({
        rule: "accepted-revision-labels",
        path: "",
        what: `snapshotLabels drops parent ${parentRef}'s ${lost.join(", ")}`,
      });
    }
  }
  return out;
}

const PUBLICATION_PLAN_ID = "urn:factory:ship:PublicationPlan:1";

function isMergeStep(step: Node): boolean {
  // Actions are open strings, so any connector's merge counts, not a fixed list.
  return typeof step.action === "string" && /(^|[._])merge$/.test(step.action);
}

function checkMergeStep(step: Node, path: string): Violation[] {
  if (!isMergeStep(step) || !isRecord(step.targetRef) || !Array.isArray(step.conditions)) return [];
  const out: Violation[] = [];
  const push = (what: string): void => {
    out.push({ rule: "merge-step-bound", path, what });
  };
  const baseRevision =
    typeof step.targetRef.revision === "string" && step.targetRef.revision.length > 0
      ? step.targetRef.revision
      : undefined;
  const headRevision =
    typeof step.artifactRevision === "string" && step.artifactRevision.length > 0 ? step.artifactRevision : undefined;
  if (baseRevision === undefined) push("merge step has no targetRef.revision");
  if (headRevision === undefined) push("merge step has no artifactRevision");

  let baseCount = 0;
  let ciCount = 0;
  for (const cond of step.conditions) {
    if (!isRecord(cond) || typeof cond.variant !== "string") continue;
    const params = isRecord(cond.parameters) ? cond.parameters : undefined;
    if (cond.variant === "base_precondition") {
      baseCount += 1;
      if (baseRevision !== undefined && params?.base !== baseRevision) {
        push(
          `merge step base_precondition base ${String(params?.base)} does not match targetRef.revision ${baseRevision}`,
        );
      }
    } else if (cond.variant === "ci_green") {
      ciCount += 1;
      if (headRevision !== undefined && params?.head !== headRevision) {
        push(`merge step ci_green head ${String(params?.head)} does not match artifactRevision ${headRevision}`);
      }
    }
  }
  if (baseCount === 0) push("merge step has no base_precondition condition");
  if (ciCount === 0) push("merge step has no ci_green condition");
  return out;
}

/**
 * Every merge step in StepScopeFacts or in an ApprovalScope must carry targetRef.revision,
 * artifactRevision, a base_precondition matching targetRef.revision, and a ci_green condition
 * matching artifactRevision. A publication plan has no merge step.
 */
function mergeStepBound(node: Node, path: string, schemaId?: string): Violation[] {
  if (schemaId === PUBLICATION_PLAN_ID && isRecord(node.proposal) && Array.isArray(node.proposal.steps)) {
    const actions = node.proposal.steps.map((step: unknown) =>
      isRecord(step) && isRecord(step.destination) ? step.destination.effectClass : undefined,
    );
    const [push, pr] = actions;
    if (
      node.proposal.effectClass !== "open_pr" ||
      actions.length !== 2 ||
      push !== "git_push" ||
      (pr !== "open_pr" && pr !== "update_pr")
    )
      return [
        {
          rule: "merge-step-bound",
          path: `${path}/proposal`,
          what: "a publication is exactly a push and its pull request, never a merge",
        },
      ];
  }
  if (typeof node.mergeStepId === "string" && isRecord(node.proposal) && Array.isArray(node.proposal.steps)) {
    const merges = node.proposal.steps.filter(
      (step: unknown) => isRecord(step) && isRecord(step.destination) && step.destination.effectClass === "merge",
    );
    if (merges.length !== 1 || !isRecord(merges[0]) || merges[0].stepId !== node.mergeStepId)
      return [
        {
          rule: "merge-step-bound",
          path: `${path}/mergeStepId`,
          what: "mergeStepId must name the proposal's merge step",
        },
      ];
  }
  // StepScopeFacts
  if (
    typeof node.stepId === "string" &&
    typeof node.action === "string" &&
    typeof node.observedAt === "string" &&
    isRecord(node.targetRef) &&
    Array.isArray(node.conditions)
  ) {
    return checkMergeStep(node, path);
  }
  // ApprovalScope
  if ((node.kind === "action" || node.kind === "gate") && Array.isArray(node.steps) && node.scopeDigest !== undefined) {
    const out: Violation[] = [];
    let commonHead: string | undefined;
    node.steps.forEach((step: unknown, i) => {
      if (!isRecord(step)) return;
      out.push(...checkMergeStep(step, `${path}/steps/${i}`));
      if (node.kind === "gate") {
        const rev =
          typeof step.artifactRevision === "string" && step.artifactRevision.length > 0
            ? step.artifactRevision
            : undefined;
        if (rev === undefined) {
          if (!isMergeStep(step)) {
            out.push({
              rule: "merge-step-bound",
              path: `${path}/steps/${i}`,
              what: `ship step ${String(step.stepId)} has no artifactRevision`,
            });
          }
        } else if (commonHead === undefined) {
          commonHead = rev;
        } else if (rev !== commonHead) {
          out.push({
            rule: "merge-step-bound",
            path: `${path}/steps/${i}/artifactRevision`,
            what: `ship step ${String(step.stepId)} artifactRevision ${rev} does not match head revision ${commonHead}`,
          });
        }
      }
    });
    return out;
  }
  return [];
}

/**
 * Checks a GateVerdict against the GateAssessmentInput that requested it: an unsupported gateKind
 * must end as failed with unsupported_gate_kind, an owner_required verdict may grant only steps
 * whose operationKey equals the requested operationKey, and its approvalId must never reuse
 * input.previousApprovalId.
 */
export function checkGateVerdict(input: GateAssessmentInput, verdict: GateVerdict): Violation[] {
  if (!SUPPORTED_GATE_KINDS.has(input.gateKind)) {
    if (verdict.variant !== "failed" || verdict.reasonCode !== "unsupported_gate_kind") {
      return [
        {
          rule: "gate-approval-bound",
          path: verdict.variant === "failed" ? "/reasonCode" : "",
          what: `unsupported gateKind ${input.gateKind} must fail with unsupported_gate_kind`,
        },
      ];
    }
    return [];
  }
  if (verdict.variant !== "owner_required") return [];
  const out: Violation[] = [];
  verdict.approvalScope.steps.forEach((step, i) => {
    if (step.operationKey !== input.operationKey) {
      out.push({
        rule: "gate-approval-bound",
        path: `/approvalScope/steps/${i}/operationKey`,
        what: `step ${step.stepId} grants operationKey ${step.operationKey}, not requested ${input.operationKey}`,
      });
    }
  });
  if (input.previousApprovalId !== undefined && verdict.approvalScope.approvalId === input.previousApprovalId) {
    out.push({
      rule: "gate-approval-bound",
      path: "/approvalScope/approvalId",
      what: `approvalId ${verdict.approvalScope.approvalId} reuses previousApprovalId`,
    });
  }
  return out;
}

/** A green CI check observation in StepScopeFacts must carry an evidenceRef. */
function stepChecksEvidence(node: Node, path: string): Violation[] {
  if (typeof node.stepId !== "string" || typeof node.observedAt !== "string" || !isRecord(node.checks)) return [];
  if (node.checks.status === "green" && typeof node.checks.evidenceRef !== "string") {
    return [
      {
        rule: "step-checks-evidence",
        path: `${path}/checks`,
        what: "green checks observation has no evidenceRef",
      },
    ];
  }
  return [];
}

/** Every ship and pipeline approval rule over one object node. */
export function shipRules(node: Node, path: string, schemaId?: string): Violation[] {
  return [
    ...gateScope(node, path),
    ...gateApprovalBound(node, path),
    ...gateQuestionAnswer(node, path),
    ...gateVerdictFindings(node, path),
    ...approvalVoidCause(node, path, schemaId),
    ...acceptedRevisionLabels(node, path),
    ...stepChecksEvidence(node, path),
    ...mergeStepBound(node, path, schemaId),
  ];
}

// Cross-field rules of the ship family and pipeline approval resolution. Pure functions over a value
// that has already passed its schema check; `checkRules` in rules.ts runs them on every object inside
// a value.

import type { AcceptedRevision } from "../generated/types/security/AcceptedRevision.ts";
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
}

/** One verdict table: for each verdict, the findings, CI states, revisions and labels it may carry. */
const VERDICT_TABLE: Readonly<Record<string, VerdictRule>> = {
  passed: {
    blocks: "forbidden",
    asksOwner: "forbidden",
    allowedCi: new Set(["green", "deferred"]),
    revisions: "both_required",
    allowUntrusted: false,
  },
  owner_required: {
    blocks: "forbidden",
    asksOwner: "required",
    allowedCi: new Set(["green", "deferred", "running", "missing"]),
    revisions: "both_required",
    allowUntrusted: true,
  },
  failed: {
    blocks: "required",
    asksOwner: "allowed",
    allowedCi: new Set(["green", "deferred", "running", "missing", "red"]),
    revisions: "unbound_may_omit",
    allowUntrusted: true,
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
  for (const item of node.findings) {
    if (!isRecord(item)) continue;
    if (item.effect === "blocks") {
      blocks += 1;
      if (item.code === "inputs_unbound") explicitInputsUnbound = true;
    } else if (item.effect === "asks_owner") {
      asksOwner += 1;
    }
  }

  const out: Violation[] = [];
  const push = (what: string): void => {
    out.push({ rule: "gate-verdict-findings", path, what });
  };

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
  if (!bothRevisions && !(spec.revisions === "unbound_may_omit" && explicitInputsUnbound)) {
    push(`${node.verdict} assessment omits baseRevision or headRevision without an inputs_unbound finding`);
  }
  if (!spec.allowUntrusted && isRecord(node.labels) && node.labels.untrusted === true) {
    push(`${node.verdict} assessment cannot carry an untrusted label`);
  }
  return out;
}

const PIPELINE_APPROVAL_RESOLVED_ID = "urn:factory:pipeline:PipelineApprovalResolved:1";

/**
 * A pipeline approval resolution carries voidCause if and only if state is voided. The missing-cause
 * check applies only to PipelineApprovalResolved, because releases.ApprovalResolved and
 * human-desk.ApprovalRef share the same fields and have no voidCause.
 */
function approvalVoidCause(node: Node, path: string, schemaId: string | undefined): Violation[] {
  if (
    typeof node.approvalId !== "string" ||
    typeof node.scopeDigest !== "string" ||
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
    path === "" &&
    schemaId === PIPELINE_APPROVAL_RESOLVED_ID &&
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
 * Checks an AcceptedRevision against its stored parent records: snapshotLabels must keep the join
 * of every parent's snapshotLabels and its own changeSetLabels, and unknown ancestry (no parents
 * or a parent missing from `parents`) counts as untrusted and sensitive.
 */
export function checkAcceptedRevisionLabels(
  revision: AcceptedRevision,
  parents: readonly AcceptedRevision[],
): Violation[] {
  const out = acceptedRevisionLabels(revision as unknown as Node, "");
  const byRef = new Map(parents.map((p) => [p.revisionRef, p]));
  const snap = revision.snapshotLabels as unknown as Node;
  for (const parentRef of revision.parents) {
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
  ];
}

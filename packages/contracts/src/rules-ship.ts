// Cross-field rules of the ship family and pipeline approval resolution. Pure functions over a value
// that has already passed its schema check; `checkRules` in rules.ts runs them on every object inside
// a value.

import type { RuleViolation } from "./rules.ts";

/** The rules this file adds, by the names findings and the catalogue use. */
export const SHIP_RULES = [
  "gate-scope",
  "gate-approval-bound",
  "gate-question-answer",
  "gate-verdict-findings",
  "approval-void-cause",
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

/** An owner_required gate verdict carries a gate ApprovalScope with no time expiry. */
function gateApprovalBound(node: Node, path: string): Violation[] {
  if (node.variant !== "owner_required" || !isRecord(node.approvalScope)) return [];
  const { kind, expiresAt } = node.approvalScope;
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

/**
 * A failed assessment has at least one blocking finding or is inputs_unbound (baseRevision and
 * headRevision absent); an owner_required assessment has at least one asks_owner finding and no
 * blocking finding.
 */
function gateVerdictFindings(node: Node, path: string): Violation[] {
  if (typeof node.assessmentId !== "string" || typeof node.verdict !== "string" || !Array.isArray(node.findings)) {
    return [];
  }
  let blocks = 0;
  let asksOwner = 0;
  for (const item of node.findings) {
    if (!isRecord(item)) continue;
    if (item.effect === "blocks") blocks += 1;
    else if (item.effect === "asks_owner") asksOwner += 1;
  }
  if (node.verdict === "failed") {
    const inputsUnbound = node.baseRevision === undefined && node.headRevision === undefined;
    if (blocks === 0 && !inputsUnbound) {
      return [
        {
          rule: "gate-verdict-findings",
          path,
          what: "failed assessment has no blocking finding and is not inputs_unbound",
        },
      ];
    }
    return [];
  }
  if (node.verdict === "owner_required") {
    if (blocks > 0) {
      return [
        {
          rule: "gate-verdict-findings",
          path,
          what: "owner_required assessment carries a blocking finding",
        },
      ];
    }
    if (asksOwner === 0) {
      return [
        {
          rule: "gate-verdict-findings",
          path,
          what: "owner_required assessment has no asks_owner finding",
        },
      ];
    }
  }
  return [];
}

/** A pipeline approval resolution carries voidCause if and only if state is voided. */
function approvalVoidCause(node: Node, path: string): Violation[] {
  if (
    typeof node.approvalId !== "string" ||
    typeof node.scopeDigest !== "string" ||
    typeof node.state !== "string" ||
    node.steps !== undefined
  ) {
    return [];
  }
  if (node.state === "voided" && node.voidCause === undefined) {
    return [
      {
        rule: "approval-void-cause",
        path,
        what: "voided approval resolution has no voidCause",
      },
    ];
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
  return [];
}

/** Every ship and pipeline approval rule over one object node. */
export function shipRules(node: Node, path: string): Violation[] {
  return [
    ...gateScope(node, path),
    ...gateApprovalBound(node, path),
    ...gateQuestionAnswer(node, path),
    ...gateVerdictFindings(node, path),
    ...approvalVoidCause(node, path),
  ];
}

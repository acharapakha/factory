import type { Transition } from "@acharapakha/factory-kernel";
import { err, ok } from "@acharapakha/factory-kernel";
import { GATE_ASSESSMENT_INITIAL, gateAssessmentStep } from "./machines/gate_assessment.generated.ts";
import type {
  GateAssessmentEffect,
  GateAssessmentEvent,
  GateAssessmentState,
  GateFinding,
  InvalidTransition,
} from "./types.ts";

export function startGateAssessment(): GateAssessmentState {
  return { tag: GATE_ASSESSMENT_INITIAL };
}

function nonEmptySubjects(items: readonly string[]): readonly [string, ...string[]] {
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (typeof item === "string" && item.length > 0 && !seen.has(item)) {
      seen.add(item);
      unique.push(item);
    }
  }
  const first = unique[0];
  return first !== undefined ? [first, ...unique.slice(1)] : ["inputs_unbound"];
}

const BLOCKING_REASON_CODES: ReadonlySet<string> = new Set([
  "unsupported_gate_kind",
  "merge_forbidden",
  "head_moved",
  "ci_failed",
  "validation_failed",
  "contract_unamended",
  "out_of_scope",
]);

function validFinding(finding: GateFinding): boolean {
  if (typeof finding !== "object" || finding === null || !Array.isArray(finding.findings)) return false;
  const hasBlocking = finding.findings.some((f) => f.effect === "blocks");
  const hasOwner = finding.findings.some((f) => f.effect === "asks_owner");
  if (finding.verdict === "failed") {
    return hasBlocking && typeof finding.reasonCode === "string" && BLOCKING_REASON_CODES.has(finding.reasonCode);
  }
  if (finding.verdict === "owner_required") {
    return !hasBlocking && hasOwner && Array.isArray(finding.reasons) && finding.reasons.length > 0;
  }
  return false;
}

export const gateAssessmentTransition: Transition<
  GateAssessmentState,
  GateAssessmentEvent,
  GateAssessmentEffect,
  InvalidTransition
> = (state, event) => {
  const reject = () => err({ rejected: "invalid_transition" as const, state, event });
  if (event.type === "rules_applied" && !validFinding(event.finding)) return reject();
  if (
    event.type === "inputs_loaded" &&
    (typeof event.binding !== "object" || event.binding === null || typeof event.binding.bound !== "boolean")
  ) {
    return reject();
  }

  const edge = gateAssessmentStep(state.tag, event.type, (guard) => {
    if (guard === "inputs_bound") {
      return (
        event.type === "inputs_loaded" &&
        event.binding.bound &&
        typeof event.binding.facts === "object" &&
        event.binding.facts !== null
      );
    }
    return event.type === "rules_applied" && event.finding.verdict === "failed";
  });
  if (edge === null) return reject();

  switch (edge.id) {
    case "loading.inputs_loaded.ruling": {
      if (event.type !== "inputs_loaded" || !event.binding.bound) return reject();
      const { facts } = event.binding;
      return ok({
        state: { tag: "ruling", facts },
        effects: [{ kind: "apply_rules", facts }],
      });
    }
    case "loading.inputs_loaded.failed": {
      if (event.type !== "inputs_loaded") return reject();
      const unboundInputs = nonEmptySubjects(event.binding.bound ? ["facts"] : event.binding.unboundInputs);
      return ok({
        state: { tag: "failed", reasonCode: "inputs_unbound", unboundInputs },
        effects: [{ kind: "record_unbound", reasonCode: "inputs_unbound", unboundInputs }],
      });
    }
    case "ruling.rules_applied.failed": {
      if (event.type !== "rules_applied" || event.finding.verdict !== "failed") return reject();
      const { finding } = event;
      return ok({
        state: { tag: "failed", reasonCode: finding.reasonCode, finding },
        effects: [{ kind: "record_failed", reasonCode: finding.reasonCode, finding }],
      });
    }
    case "ruling.rules_applied.owner_required": {
      if (event.type !== "rules_applied" || event.finding.verdict !== "owner_required") return reject();
      const { finding } = event;
      return ok({
        state: { tag: "owner_required", finding },
        effects: [{ kind: "record_owner_required", reasons: finding.reasons, finding }],
      });
    }
  }
};

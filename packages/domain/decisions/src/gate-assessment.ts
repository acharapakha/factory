import type { Transition } from "@acharapakha/factory-contracts/kernel";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import { assessBoundGate } from "./assess-gate.ts";
import { bindGateFacts } from "./bind-facts.ts";
import { GATE_ASSESSMENT_INITIAL, gateAssessmentStep } from "./machines/gate_assessment.generated.ts";
import type { GateAssessmentEffect, GateAssessmentEvent, GateAssessmentState, InvalidTransition } from "./types.ts";

export function startGateAssessment(): GateAssessmentState {
  return { tag: GATE_ASSESSMENT_INITIAL };
}

function nonEmptySubjects(items: readonly string[]): readonly [string, ...string[]] {
  if (!Array.isArray(items)) return Object.freeze(["inputs_unbound"] as const);
  const unique: string[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < items.length; i += 1) {
    if (!(i in items)) continue;
    const item = items[i];
    if (typeof item === "string" && item.length > 0 && !seen.has(item)) {
      seen.add(item);
      unique.push(item);
    }
  }
  const first = unique[0];
  return Object.freeze(first !== undefined ? ([first, ...unique.slice(1)] as const) : (["inputs_unbound"] as const));
}

export const gateAssessmentTransition: Transition<
  GateAssessmentState,
  GateAssessmentEvent,
  GateAssessmentEffect,
  InvalidTransition
> = (state, event) => {
  const reject = () => err({ rejected: "invalid_transition" as const, state, event });
  if (
    event.type === "inputs_loaded" &&
    (typeof event.binding !== "object" || event.binding === null || typeof event.binding.bound !== "boolean")
  ) {
    return reject();
  }

  const bound =
    state.tag === "loading" && event.type === "inputs_loaded" && event.binding.bound
      ? bindGateFacts(event.binding.facts)
      : undefined;
  const finding = state.tag === "ruling" && event.type === "rules_applied" ? assessBoundGate(state.facts) : undefined;

  const edge = gateAssessmentStep(state.tag, event.type, (guard) =>
    guard === "inputs_bound" ? bound?.ok === true : finding?.verdict === "failed",
  );
  if (edge === null) return reject();

  switch (edge.id) {
    case "loading.inputs_loaded.ruling": {
      if (bound === undefined || !bound.ok) return reject();
      return ok({
        state: { tag: "ruling", facts: bound.facts },
        effects: [{ kind: "apply_rules", facts: bound.facts }],
      });
    }
    case "loading.inputs_loaded.failed": {
      if (event.type !== "inputs_loaded") return reject();
      const unboundInputs = event.binding.bound
        ? bound !== undefined && !bound.ok
          ? bound.unboundInputs
          : Object.freeze(["facts"] as const)
        : nonEmptySubjects(event.binding.unboundInputs);
      return ok({
        state: { tag: "failed", reasonCode: "inputs_unbound", unboundInputs },
        effects: [{ kind: "record_unbound", reasonCode: "inputs_unbound", unboundInputs }],
      });
    }
    case "ruling.rules_applied.failed": {
      if (finding === undefined || finding.verdict !== "failed") return reject();
      return ok({
        state: { tag: "failed", reasonCode: finding.reasonCode, finding },
        effects: [{ kind: "record_failed", reasonCode: finding.reasonCode, finding }],
      });
    }
    case "ruling.rules_applied.owner_required": {
      if (finding === undefined || finding.verdict !== "owner_required") return reject();
      return ok({
        state: { tag: "owner_required", finding },
        effects: [{ kind: "record_owner_required", reasons: finding.reasons, finding }],
      });
    }
  }
};

// generated from machines/decision_backend.machine.json by `sim gen`; do not edit

export const DECISION_BACKEND_STATES = [
  "precheck",
  "decided",
  "evaluating_local",
  "checking_taint_advisory",
  "checking_hosted",
  "abstained_or_escalated",
  "checking_hosted_reach",
  "evaluating_hosted",
] as const;
export const DECISION_BACKEND_FINAL = [
  "decided",
  "abstained_or_escalated",
] as const;
export const DECISION_BACKEND_EVENTS = [
  "precheck_done",
  "local_result",
  "hosted_config",
  "reach_checked",
  "hosted_result",
  "taint_checked",
] as const;
export const DECISION_BACKEND_GUARDS = [
  "deterministic_rule_fires",
  "confident_and_no_quorum",
  "hosted_disabled",
  "outside_and_U_and_S",
  "agree_or_confident",
  "tainted_integrity_gate",
] as const;

export type DecisionBackendTag = (typeof DECISION_BACKEND_STATES)[number];
export type DecisionBackendEventType = (typeof DECISION_BACKEND_EVENTS)[number];
export type DecisionBackendGuard = (typeof DECISION_BACKEND_GUARDS)[number];
export type DecisionBackendTransitionId =
  | "precheck.precheck_done.decided"
  | "precheck.precheck_done.evaluating_local"
  | "evaluating_local.local_result.checking_taint_advisory"
  | "evaluating_local.local_result.checking_hosted"
  | "checking_hosted.hosted_config.abstained_or_escalated"
  | "checking_hosted.hosted_config.checking_hosted_reach"
  | "checking_hosted_reach.reach_checked.abstained_or_escalated"
  | "checking_hosted_reach.reach_checked.evaluating_hosted"
  | "evaluating_hosted.hosted_result.checking_taint_advisory"
  | "evaluating_hosted.hosted_result.abstained_or_escalated"
  | "checking_taint_advisory.taint_checked.abstained_or_escalated"
  | "checking_taint_advisory.taint_checked.decided";

export const DECISION_BACKEND_INITIAL = "precheck" satisfies DecisionBackendTag;

/** The state a transition id leaves. */
export type FromOf<Id> = Id extends `${infer F}.${string}.${string}` ? F : never;
/** The event a transition id fires on. */
export type EventOf<Id> = Id extends `${string}.${infer E}.${string}` ? E : never;
/** The state a transition id enters. */
export type ToOf<Id> = Id extends `${string}.${string}.${infer T}.when_${string}`
  ? T
  : Id extends `${string}.${string}.${infer T}`
    ? T
    : never;

/**
 * The transition that fires for `type` in state `tag`, or null when the state does not accept it.
 * Transitions are tried in file order; the first whose guard is true fires; an unguarded one always fires.
 */
export function decisionBackendStep(
  tag: DecisionBackendTag,
  type: DecisionBackendEventType,
  guard: (g: DecisionBackendGuard) => boolean,
): { id: DecisionBackendTransitionId; to: DecisionBackendTag } | null {
  switch (tag) {
    case "precheck":
      if (type === "precheck_done") {
        if (guard("deterministic_rule_fires")) return { id: "precheck.precheck_done.decided", to: "decided" };
        return { id: "precheck.precheck_done.evaluating_local", to: "evaluating_local" };
      }
      return null;
    case "evaluating_local":
      if (type === "local_result") {
        if (guard("confident_and_no_quorum")) return { id: "evaluating_local.local_result.checking_taint_advisory", to: "checking_taint_advisory" };
        return { id: "evaluating_local.local_result.checking_hosted", to: "checking_hosted" };
      }
      return null;
    case "checking_hosted":
      if (type === "hosted_config") {
        if (guard("hosted_disabled")) return { id: "checking_hosted.hosted_config.abstained_or_escalated", to: "abstained_or_escalated" };
        return { id: "checking_hosted.hosted_config.checking_hosted_reach", to: "checking_hosted_reach" };
      }
      return null;
    case "checking_hosted_reach":
      if (type === "reach_checked") {
        if (guard("outside_and_U_and_S")) return { id: "checking_hosted_reach.reach_checked.abstained_or_escalated", to: "abstained_or_escalated" };
        return { id: "checking_hosted_reach.reach_checked.evaluating_hosted", to: "evaluating_hosted" };
      }
      return null;
    case "evaluating_hosted":
      if (type === "hosted_result") {
        if (guard("agree_or_confident")) return { id: "evaluating_hosted.hosted_result.checking_taint_advisory", to: "checking_taint_advisory" };
        return { id: "evaluating_hosted.hosted_result.abstained_or_escalated", to: "abstained_or_escalated" };
      }
      return null;
    case "checking_taint_advisory":
      if (type === "taint_checked") {
        if (guard("tainted_integrity_gate")) return { id: "checking_taint_advisory.taint_checked.abstained_or_escalated", to: "abstained_or_escalated" };
        return { id: "checking_taint_advisory.taint_checked.decided", to: "decided" };
      }
      return null;
    default:
      return null;
  }
}

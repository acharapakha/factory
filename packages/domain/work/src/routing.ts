// Routing after a traversal exits: which edges leave the stage on its outcome, which one is taken, and
// how per-edge counters, caps, owner extensions and the transition limit bound the route. Pure: the
// counters and extensions are workflow state passed in, and the updated counters come back.

import type { Id, RequestIdentity } from "@acharapakha/factory-contracts";
import { err, ok, type Result } from "@acharapakha/factory-contracts/kernel";
import type { PlanRejection } from "./effects.ts";
import type { StageState } from "./stage-traversal.ts";
import type { ValidWorkType } from "./work-type.ts";

const findingDispositions = [
  "not_ready",
  "local_fix",
  "systemic_redesign",
  "rejected",
  // The owner wants something changed in the work and said what. A rejection ends it instead.
  "sent_back",
  "review_after_join",
  "second_look",
  "ship_condition_unmet",
  "still_active",
  "cleared_false_positive",
] as const;

export type FindingDisposition = (typeof findingDispositions)[number];

export type ShipOperationDisposition = "complete" | "superseded_by_route" | "refused" | "abandoned" | "needs_owner";
export type RemediationDisposition = "closed" | "cleared_false_positive" | "still_active";

export interface TraversalSignals {
  readonly findings: readonly { readonly findingId: Id; readonly kind: FindingDisposition }[];
  readonly shipOperation?: ShipOperationDisposition;
  readonly remediation?: RemediationDisposition;
}

export type RoutingOutcome = FindingDisposition | "passed" | "escalated";

export type RoutingReason =
  | FindingDisposition
  | "clean_pass"
  | "conflicting_findings"
  | "owner_clearance_required"
  | `plan_rejected_${PlanRejection}`
  | "remediation_closed"
  | "remediation_unresolved"
  | "ship_refused"
  | "ship_unresolved"
  | "ship_verified"
  | "task_failed_after_retries"
  | "unclassified_finding";

export interface ResolvedRoutingOutcome {
  readonly outcome: RoutingOutcome;
  readonly reason: RoutingReason;
}

function conflictingFindings(): ResolvedRoutingOutcome {
  return { outcome: "escalated", reason: "conflicting_findings" };
}

/** Resolves verdicts before route selects an edge. Incomplete or contradictory evidence escalates. */
export function resolveRoutingOutcome(
  exited: Extract<StageState, { tag: "exited" }>,
  signals: TraversalSignals,
): ResolvedRoutingOutcome {
  const byFinding = new Map<Id, FindingDisposition>();
  const kinds = new Set<FindingDisposition>();
  for (const { findingId, kind } of signals.findings) {
    if (!findingDispositions.includes(kind)) {
      return { outcome: "escalated", reason: "unclassified_finding" };
    }
    const previous = byFinding.get(findingId);
    if (previous !== undefined && previous !== kind) return conflictingFindings();
    byFinding.set(findingId, kind);
    kinds.add(kind);
  }
  if (exited.findings.some((id) => !byFinding.has(id))) {
    return { outcome: "escalated", reason: "unclassified_finding" };
  }

  if (exited.outcome.variant === "failed") {
    const { reason } = exited.outcome;
    return {
      outcome: "escalated",
      reason: reason === "task_failed_after_retries" ? reason : `plan_rejected_${reason}`,
    };
  }

  switch (signals.shipOperation) {
    case "complete":
      return kinds.size > 0 ? conflictingFindings() : { outcome: "passed", reason: "ship_verified" };
    case "superseded_by_route":
      return { outcome: "ship_condition_unmet", reason: "ship_condition_unmet" };
    case "refused":
      return { outcome: "rejected", reason: "ship_refused" };
    case undefined:
      break;
    default:
      return { outcome: "escalated", reason: "ship_unresolved" };
  }

  switch (signals.remediation) {
    case "still_active":
      return { outcome: "still_active", reason: "still_active" };
    case "closed":
      return kinds.size > 0 ? conflictingFindings() : { outcome: "passed", reason: "remediation_closed" };
    case "cleared_false_positive":
      if (signals.findings.some(({ kind }) => kind !== "cleared_false_positive")) return conflictingFindings();
      return { outcome: "cleared_false_positive", reason: "cleared_false_positive" };
    case undefined:
      break;
    default:
      return { outcome: "escalated", reason: "remediation_unresolved" };
  }

  if (kinds.size === 2 && kinds.has("local_fix") && kinds.has("systemic_redesign")) {
    return { outcome: "systemic_redesign", reason: "systemic_redesign" };
  }
  if (kinds.size > 1) return conflictingFindings();
  for (const kind of kinds) {
    // Only an owner-authenticated remediation clearance may end an incident as a false positive.
    if (kind === "cleared_false_positive") {
      return { outcome: "escalated", reason: "owner_clearance_required" };
    }
    return { outcome: kind, reason: kind };
  }
  return { outcome: "passed", reason: "clean_pass" };
}

/** An edge of a work definition: a route out of a stage on an exit outcome. */
export type WorkEdge = ValidWorkType["definition"]["edges"][number];

/** How many times this item has taken each edge, by `edgeId`. An absent edge has been taken zero times. */
export type EdgeCounters = Readonly<Record<string, number>>;

/** A recorded owner override: the edge's cap is raised by `extraTraversals` for this item; counts stay. */
export interface EdgeExtension {
  readonly edgeId: string;
  readonly extraTraversals: number;
  readonly citationRef: Id;
}

/** Who picked the edge taken: it was the only candidate, the chooser picked it, or a cap forced it. */
export type ChosenBy = "only_edge" | "chooser" | "on_cap";

/** A route taken: what the transition record needs, with the counters after this edge is counted. */
export interface EdgeTaken {
  readonly from: string;
  readonly edge: WorkEdge;
  readonly chosenBy: ChosenBy;
  /** The edges whose cap was reached on the way to `edge`, in order; empty when none was. */
  readonly capped: readonly string[];
  readonly counters: EdgeCounters;
}

export interface RouteInput {
  readonly def: ValidWorkType;
  readonly stageId: string;
  readonly outcome: string;
  readonly counters: EdgeCounters;
  readonly extensions: readonly EdgeExtension[];
  /** The chooser's answer, when the outcome has more than one candidate edge. */
  readonly chosenEdgeId?: string;
}

export type RouteDecision =
  | ({ readonly decision: "take" } & EdgeTaken)
  | { readonly decision: "choose"; readonly candidates: readonly WorkEdge[] }
  | { readonly decision: "escalate"; readonly reason: "no_route" | "max_transitions" };

/** The chooser answered with an edge that was not offered. */
export interface NotACandidate {
  readonly rejected: "not_a_candidate";
  readonly edgeId: string;
}

/** The edges leaving `stageId` on `outcome`, in the definition's order. */
export function candidateEdges(def: ValidWorkType, stageId: string, outcome: string): readonly WorkEdge[] {
  return def.definition.edges.filter((e) => e.from === stageId && e.onOutcome === outcome);
}

/** Routes an exited traversal: none escalates, one is taken, several go to the chooser first. */
export function route(input: RouteInput): Result<RouteDecision, NotACandidate> {
  const candidates = candidateEdges(input.def, input.stageId, input.outcome);
  const [only] = candidates;
  if (only === undefined) return ok({ decision: "escalate", reason: "no_route" });
  let picked = only;
  if (candidates.length > 1) {
    if (input.chosenEdgeId === undefined) return ok({ decision: "choose", candidates });
    const chosen = candidates.find((e) => e.edgeId === input.chosenEdgeId);
    if (chosen === undefined) return err({ rejected: "not_a_candidate", edgeId: input.chosenEdgeId });
    picked = chosen;
  }
  const taken = take(input, picked, candidates.length > 1 ? "chooser" : "only_edge");
  if (pastTransitionLimit(input.def, input.counters, taken.edge)) {
    return ok({ decision: "escalate", reason: "max_transitions" });
  }
  return ok({ decision: "take", ...taken });
}

/** One spawn intent of an ask: `ladderStep` is 0 outside the research ladder, else the ladder's step. */
export interface SpawnIntent {
  readonly requestIdentity: RequestIdentity;
  readonly ladderStep: number;
}

/** What an ask asks to spawn: a linked item of a type, or a detour task for a role inside the stage. */
export type SpawnTarget =
  { readonly variant: "spawn"; readonly typeId: string } | { readonly variant: "task"; readonly role: string };

export interface SpawnInput {
  readonly def: ValidWorkType;
  readonly stageId: string;
  readonly target: SpawnTarget;
  readonly intent: SpawnIntent;
  readonly counters: EdgeCounters;
  readonly extensions: readonly EdgeExtension[];
  /** Past step 1 of a laddered ask: the step-1 decision, whose edge the later step takes uncounted. */
  readonly firstStep?: SpawnTaken;
}

/** A spawn on an ask, bound to its edge; `counted` is false for a later step of a laddered ask. */
export interface SpawnTaken extends EdgeTaken {
  readonly decision: "take";
  readonly intent: SpawnIntent;
  readonly counted: boolean;
}

/** A spawn taken, or an escalation when its cap redirects it onto a stage edge past the transition limit. */
export type SpawnDecision = SpawnTaken | { readonly decision: "escalate"; readonly reason: "max_transitions" };

/** The ask maps to no edge of the stage. */
export interface NoEdgeForSpawn {
  readonly rejected: "no_edge_for_spawn";
}

/**
 * Binds a spawn on an ask to the stage's edge for its target and counts it like any route. The two
 * spawns of a laddered ask (steps 1 and 3) are distinct intents, and the edge is counted once, at step 1:
 * the later step takes the edge step 1 took (its on-cap edge, if step 1 met the cap) without counting.
 * Counting each intent once on a replay is the caller's: spawn intents are unique by their key.
 */
export function spawnOnAsk(input: SpawnInput): Result<SpawnDecision, NoEdgeForSpawn> {
  const bound = input.def.definition.edges.find((e) => e.from === input.stageId && sameTarget(e.to, input.target));
  if (bound === undefined) return err({ rejected: "no_edge_for_spawn" });
  if (input.intent.ladderStep > 1) {
    const first = input.firstStep;
    if (first === undefined) {
      throw new Error(`ladder step ${input.intent.ladderStep} needs the step-1 decision of its ask`);
    }
    return ok({ ...first, counters: input.counters, intent: input.intent, counted: false });
  }
  const taken = take(input, bound, "only_edge");
  if (pastTransitionLimit(input.def, input.counters, taken.edge)) {
    return ok({ decision: "escalate", reason: "max_transitions" });
  }
  return ok({ decision: "take", ...taken, intent: input.intent, counted: true });
}

function sameTarget(to: WorkEdge["to"], target: SpawnTarget): boolean {
  if (to.variant === "spawn" && target.variant === "spawn") return to.typeId === target.typeId;
  if (to.variant === "task" && target.variant === "task") return to.role === target.role;
  return false;
}

/**
 * Counts `edge`, or, when that would take it past its cap (raised by extensions), follows its on-cap
 * chain to the first edge below its cap and counts that one. A capped edge keeps its count, so an
 * owner extension of N buys exactly N more traversals; `capped` records the hit.
 */
function take(
  input: {
    readonly def: ValidWorkType;
    readonly stageId: string;
    readonly counters: EdgeCounters;
    readonly extensions: readonly EdgeExtension[];
  },
  edge: WorkEdge,
  chosenBy: ChosenBy,
): EdgeTaken {
  const capped: string[] = [];
  let at = edge;
  while (at.cap !== undefined && count(input.counters, at.edgeId) >= at.cap + extra(input.extensions, at.edgeId)) {
    capped.push(at.edgeId);
    const next = input.def.definition.edges.find((e) => e.edgeId === at.onCap);
    if (next === undefined || capped.includes(next.edgeId)) {
      throw new Error(
        `edge ${at.edgeId} is at its cap and its on-cap chain is invalid; work-type validation rejects this`,
      );
    }
    at = next;
  }
  return {
    from: input.stageId,
    edge: at,
    chosenBy: capped.length > 0 ? "on_cap" : chosenBy,
    capped,
    counters: { ...input.counters, [at.edgeId]: count(input.counters, at.edgeId) + 1 },
  };
}

/** Own counts only: an edge named like an inherited property (`constructor`) starts at zero too. */
function count(counters: EdgeCounters, edgeId: string): number {
  return Object.hasOwn(counters, edgeId) ? (counters[edgeId] ?? 0) : 0;
}

function extra(extensions: readonly EdgeExtension[], edgeId: string): number {
  let sum = 0;
  for (const extension of extensions) {
    if (extension.edgeId !== edgeId) continue;
    const { extraTraversals } = extension;
    // Checked one by one: NaN or Infinity would remove the cap, and a negative number would lower it.
    if (!Number.isSafeInteger(extraTraversals) || extraTraversals < 1) {
      throw new Error(`extension of edge ${edgeId} is not a positive safe integer: ${extraTraversals}`);
    }
    sum += extraTraversals;
  }
  return sum;
}

/** Taking `edge` would be a stage-to-stage transition past `limits.maxTransitions`. */
function pastTransitionLimit(def: ValidWorkType, counters: EdgeCounters, edge: WorkEdge): boolean {
  if (edge.to.variant !== "stage") return false;
  const taken = def.definition.edges
    .filter((e) => e.to.variant === "stage")
    .reduce((sum, e) => sum + count(counters, e.edgeId), 0);
  return taken >= def.definition.limits.maxTransitions;
}

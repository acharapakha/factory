// Candidate ordering and readiness from normalized queue and local factory facts. Pure.

import { type Id, type TicketList, validateId } from "@acharapakha/factory-contracts";
import { err, ok, type Result } from "@acharapakha/factory-contracts/kernel";

export type CandidatePriority = TicketList["tickets"][number]["priority"];
export type DependencyState = TicketList["tickets"][number]["dependsOn"][number]["state"];

export interface CandidateDependency {
  readonly key: Id;
  readonly sourceId?: Id;
  readonly state: DependencyState;
}

/** Normalized facts about one candidate from the work source, without tracker-specific types. */
export interface QueueCandidate {
  readonly key: Id;
  readonly sourceId?: Id;
  readonly state: "unstarted" | "started";
  readonly priority: CandidatePriority;
  readonly createdAtMs: number;
  readonly dependsOn: readonly CandidateDependency[];
}

/**
 * What this factory knows locally about its latest try for a candidate or predecessor key:
 * - `"working"`: an open try, including undispatched intake, paused work, observation or uncertain delivery.
 * - `"unconfirmed_done"`: local delivery is proved, waiting for tracker Done confirmation.
 * - `"failed"`: the latest try ended without a proved merge and has not been reconciled by the owner.
 * - `"completed"`: delivery is proved and confirmed (or reconciled by the owner).
 */
export type LocalCandidateState = "working" | "unconfirmed_done" | "failed" | "completed";

export type CandidateState = "eligible" | "blocked" | "working" | "ended_try";

export type CandidateBlockerReason =
  "open" | "cancelled" | "unknown" | "local_working" | "local_unconfirmed_done" | "local_failed_try";

export interface CandidateBlocker {
  readonly key: Id;
  readonly reason: CandidateBlockerReason;
}

export interface EvaluatedCandidate {
  readonly key: Id;
  readonly priority: CandidatePriority;
  readonly createdAtMs: number;
  readonly state: CandidateState;
  readonly blockers: readonly CandidateBlocker[];
  /** Keys of this candidate's open dependency cycle in queue order, or empty when it lies on no cycle. */
  readonly cycle: readonly Id[];
}

export interface ReadinessInput {
  readonly candidates: readonly QueueCandidate[];
  readonly local?: ReadonlyMap<Id, LocalCandidateState>;
}

export type ReadinessRejection =
  | { readonly rejected: "duplicate_candidate"; readonly key: Id }
  | {
      readonly rejected: "invalid_candidate";
      readonly key: string;
      readonly field: "key" | "state" | "priority" | "createdAtMs" | "dependsOn";
    };

const PRIORITIES = new Map<CandidatePriority, number>([
  ["urgent", 0],
  ["high", 1],
  ["medium", 2],
  ["low", 3],
  ["none", 4],
]);
const CANDIDATE_STATES = new Set<QueueCandidate["state"]>(["unstarted", "started"]);
const DEPENDENCY_STATES = new Set<DependencyState>(["open", "closed", "cancelled", "unknown"]);

const compareKey = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const compareCandidates = (a: QueueCandidate, b: QueueCandidate): number =>
  (PRIORITIES.get(a.priority) ?? 4) - (PRIORITIES.get(b.priority) ?? 4) ||
  a.createdAtMs - b.createdAtMs ||
  compareKey(a.key, b.key);

/** Source IDs name the issue. A supplied key alias must agree with the source ID's fact. */
function localCandidateState(
  { key, sourceId }: Pick<QueueCandidate, "key" | "sourceId">,
  local?: ReadonlyMap<Id, LocalCandidateState>,
): LocalCandidateState | "conflict" | undefined {
  const alias = local?.get(key);
  const canonical = sourceId === undefined ? undefined : local?.get(sourceId);
  return canonical !== undefined && alias !== undefined && canonical !== alias ? "conflict" : (canonical ?? alias);
}

function blockerReason(
  dep: CandidateDependency,
  local: ReadonlyMap<Id, LocalCandidateState> | undefined,
): CandidateBlockerReason | undefined {
  const own = localCandidateState(dep, local);
  if (own === "conflict") return "unknown";
  const state = queueDependencyState(dep.state, own === "working");
  if (state !== "closed") return state === "open" && own === "working" ? "local_working" : state;
  if (own === "unconfirmed_done") return "local_unconfirmed_done";
  if (own === "failed") return "local_failed_try";
  return undefined;
}

export const queueDependencyState = (state: DependencyState, working: boolean): DependencyState =>
  state === "closed" && working ? "open" : state;

export const dependenciesClosed = (deps: readonly CandidateDependency[]) =>
  deps.every(({ state }) => state === "closed");

function allBefore(start: Id, blockersByKey: ReadonlyMap<Id, readonly CandidateBlocker[]>): ReadonlySet<Id> {
  const found = new Set<Id>();
  const todo: Id[] = [start];
  for (let key = todo.pop(); key !== undefined; key = todo.pop()) {
    for (const { key: before, reason } of blockersByKey.get(key) ?? []) {
      if ((reason === "open" || reason === "local_working") && blockersByKey.has(before) && !found.has(before)) {
        found.add(before);
        todo.push(before);
      }
    }
  }
  return found;
}

export function assessCandidate(candidate: QueueCandidate, local?: ReadonlyMap<Id, LocalCandidateState>) {
  const blockers = candidate.dependsOn.flatMap((dep): CandidateBlocker[] => {
    const reason = blockerReason(dep, local);
    return reason === undefined ? [] : [{ key: dep.key, reason }];
  });
  const own = localCandidateState(candidate, local);
  const state: CandidateState =
    own === "conflict"
      ? "blocked"
      : own === "working"
        ? "working"
        : own !== undefined
          ? "ended_try"
          : candidate.state === "started"
            ? "working"
            : blockers.length === 0
              ? "eligible"
              : "blocked";
  return { state, blockers };
}

/** Orders candidates by priority (none last), creation time and key. */
export function orderCandidates<T extends QueueCandidate>(candidates: readonly T[]): Result<T[], ReadinessRejection> {
  const seen = new Set<Id>();
  for (const candidate of candidates) {
    if (!validateId(candidate.key)) {
      return err({ rejected: "invalid_candidate", key: candidate.key, field: "key" });
    }
    if (seen.has(candidate.key)) return err({ rejected: "duplicate_candidate", key: candidate.key });
    seen.add(candidate.key);
    if (!CANDIDATE_STATES.has(candidate.state)) {
      return err({ rejected: "invalid_candidate", key: candidate.key, field: "state" });
    }
    if (!PRIORITIES.has(candidate.priority)) {
      return err({ rejected: "invalid_candidate", key: candidate.key, field: "priority" });
    }
    if (!Number.isFinite(candidate.createdAtMs)) {
      return err({ rejected: "invalid_candidate", key: candidate.key, field: "createdAtMs" });
    }
    if (
      !Array.isArray(candidate.dependsOn) ||
      !candidate.dependsOn.every((dep) => validateId(dep.key) && DEPENDENCY_STATES.has(dep.state))
    ) {
      return err({ rejected: "invalid_candidate", key: candidate.key, field: "dependsOn" });
    }
  }

  return ok(candidates.toSorted(compareCandidates));
}

export function evaluateReadiness(input: ReadinessInput): Result<EvaluatedCandidate[], ReadinessRejection> {
  const sorted = orderCandidates(input.candidates);
  if (!sorted.ok) return sorted;
  const ordered = sorted.value.map((candidate) => ({ ...candidate, ...assessCandidate(candidate, input.local) }));
  const blockersByKey = new Map(ordered.map(({ key, blockers }) => [key, blockers]));
  const before = new Map<Id, ReadonlySet<Id>>(
    ordered.map((candidate) => [candidate.key, allBefore(candidate.key, blockersByKey)]),
  );

  const evaluated = ordered.map((candidate): EvaluatedCandidate => {
    const cycle = before.get(candidate.key)?.has(candidate.key)
      ? ordered
          .map((other) => other.key)
          .filter((other) => before.get(candidate.key)?.has(other) && before.get(other)?.has(candidate.key))
      : [];
    return {
      key: candidate.key,
      priority: candidate.priority,
      createdAtMs: candidate.createdAtMs,
      state: candidate.state,
      blockers: candidate.blockers,
      cycle,
    };
  });

  return ok(evaluated);
}

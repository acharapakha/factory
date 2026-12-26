// Candidate ordering and readiness from normalized queue and local factory facts. Pure.

import { type Id, type TicketList, validateId } from "@acharapakha/factory-contracts";
import { err, ok, type Result } from "@acharapakha/factory-contracts/kernel";

export type CandidatePriority = TicketList["tickets"][number]["priority"];
export type DependencyState = TicketList["tickets"][number]["dependsOn"][number]["state"];

export interface CandidateDependency {
  readonly key: Id;
  readonly state: DependencyState;
}

/** Normalized facts about one candidate from the work source, without tracker-specific types. */
export interface QueueCandidate {
  readonly key: Id;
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

export type ReadySelection =
  | { readonly variant: "selected"; readonly key: Id }
  | { readonly variant: "none"; readonly reason: "stale_queue" | "incomplete_queue" | "no_eligible_candidate" };

export interface ReadinessInput {
  readonly candidates: readonly QueueCandidate[];
  readonly complete: boolean;
  readonly current: boolean;
  readonly local?: ReadonlyMap<Id, LocalCandidateState>;
}

export interface ReadinessAssessment {
  readonly candidates: readonly EvaluatedCandidate[];
  readonly selection: ReadySelection;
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

function blockerReason(
  dep: CandidateDependency,
  local: ReadonlyMap<Id, LocalCandidateState> | undefined,
): CandidateBlockerReason | undefined {
  const own = local?.get(dep.key);
  if (own === "working") return "local_working";
  if (dep.state !== "closed") return dep.state;
  if (own === "unconfirmed_done") return "local_unconfirmed_done";
  if (own === "failed") return "local_failed_try";
  return undefined;
}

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

function candidateState(
  candidate: QueueCandidate,
  blockers: readonly CandidateBlocker[],
  local: ReadonlyMap<Id, LocalCandidateState> | undefined,
): CandidateState {
  const own = local?.get(candidate.key);
  if (own === "working") return "working";
  if (own !== undefined) return "ended_try";
  if (candidate.state === "started") return "working";
  return blockers.length === 0 ? "eligible" : "blocked";
}

/** Orders candidates by priority (none last), creation time and key, derives each state and selects the next eligible key. */
export function evaluateReadiness(input: ReadinessInput): Result<ReadinessAssessment, ReadinessRejection> {
  const seen = new Set<Id>();
  for (const candidate of input.candidates) {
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

  const ordered = input.candidates.toSorted(compareCandidates);
  const blockersByKey = new Map<Id, readonly CandidateBlocker[]>(
    ordered.map((candidate) => [
      candidate.key,
      candidate.dependsOn.flatMap((dep): CandidateBlocker[] => {
        const reason = blockerReason(dep, input.local);
        return reason === undefined ? [] : [{ key: dep.key, reason }];
      }),
    ]),
  );
  const before = new Map<Id, ReadonlySet<Id>>(
    ordered.map((candidate) => [candidate.key, allBefore(candidate.key, blockersByKey)]),
  );

  const evaluated = ordered.map((candidate): EvaluatedCandidate => {
    const blockers = blockersByKey.get(candidate.key) ?? [];
    const cycle = before.get(candidate.key)?.has(candidate.key)
      ? ordered
          .map((other) => other.key)
          .filter((other) => before.get(candidate.key)?.has(other) && before.get(other)?.has(candidate.key))
      : [];
    return {
      key: candidate.key,
      priority: candidate.priority,
      createdAtMs: candidate.createdAtMs,
      state: candidateState(candidate, blockers, input.local),
      blockers,
      cycle,
    };
  });

  const firstEligible = evaluated.find((candidate) => candidate.state === "eligible");
  const selection: ReadySelection = !input.current
    ? { variant: "none", reason: "stale_queue" }
    : !input.complete
      ? { variant: "none", reason: "incomplete_queue" }
      : firstEligible !== undefined
        ? { variant: "selected", key: firstEligible.key }
        : { variant: "none", reason: "no_eligible_candidate" };

  return ok({ candidates: evaluated, selection });
}

import {
  type CheckInOccurrence,
  type Id,
  type Instant,
  type LogicalTurn,
  type SettingsValues,
  type TurnSeq,
  validateAssignmentId,
  validateId,
  validateItemId,
  validateLogicalTurn,
  validateProjectId,
} from "@acharapakha/factory-contracts";
import { err, ok, type Result } from "@acharapakha/factory-contracts/kernel";
import { parseWireInstant } from "./next-profile.ts";
import { sameTurn } from "./types.ts";

/** The host turn supplies this later, from a trusted check on completed work. */
export interface FailureObservation {
  readonly logicalTurn: LogicalTurn;
  readonly checkId: Id;
  readonly failureClass: Id;
  readonly targetId: Id;
  readonly resultRef: Id;
}

/** Durable source order for one assignment. Active describes the interval following the observation. */
export type CheckInObservation = {
  readonly sequence: number;
  readonly at: Instant;
  readonly active: boolean;
} & Pick<CheckInOccurrence, "settingsRevision" | "evidenceCutRef"> &
  (
    | ({ readonly kind: "boundary" } & Pick<LogicalTurn, "projectId" | "assignmentId">)
    | {
        readonly kind: "work_turn";
        readonly logicalTurn: LogicalTurn;
        readonly traversalId: Id;
        readonly failure?: FailureObservation;
        readonly failures?: readonly FailureObservation[];
      }
  );

type Scope = Readonly<Pick<CheckInOccurrence, "itemId"> & Pick<LogicalTurn, "projectId" | "assignmentId">>;
type Signature = Readonly<Pick<FailureObservation, "checkId" | "failureClass" | "targetId">>;

export interface CheckInCounters {
  readonly scope: Scope;
  readonly last?: { readonly sequence: number; readonly atMs: number; readonly active: boolean };
  readonly lastWorkTurn?: TurnSeq;
  readonly workTurns: number;
  readonly time?: {
    readonly start: number;
    readonly elapsedMs: number;
    readonly fired: boolean;
    readonly limitMs: number;
  };
  readonly streaks?: readonly (Signature & { readonly traversalId: Id; readonly count: number })[];
}

export interface CheckInUpdate {
  readonly counters: CheckInCounters;
  readonly occurrences: readonly CheckInOccurrence[];
  /** Absolute workflow time, in milliseconds since the Unix epoch. */
  readonly activeDeadlineMs?: number;
}

export function createCheckInCounters(scope: Scope): CheckInCounters {
  const { projectId, itemId, assignmentId } = scope;
  return { scope: { projectId, itemId, assignmentId }, workTurns: 0 };
}

const positiveInteger = (value: number): boolean => Number.isSafeInteger(value) && value > 0;
const MINUTE_MS = 60_000;

function update(counters: CheckInCounters, occurrences: readonly CheckInOccurrence[]): CheckInUpdate {
  const { last, time } = counters;
  return last?.active && time !== undefined && !time.fired
    ? { counters, occurrences, activeDeadlineMs: last.atMs + (time.limitMs - time.elapsedMs) }
    : { counters, occurrences };
}

function failures(turn: Extract<CheckInObservation, { kind: "work_turn" }>) {
  return turn.failure === undefined ? (turn.failures ?? []) : [turn.failure];
}

function validWork(scope: Scope, turn: Extract<CheckInObservation, { kind: "work_turn" }>): boolean {
  const { logicalTurn, traversalId } = turn;
  return (
    validateLogicalTurn(logicalTurn) &&
    scope.projectId === logicalTurn.projectId &&
    scope.assignmentId === logicalTurn.assignmentId &&
    validateId(traversalId) &&
    (turn.failures === undefined ||
      (turn.failure === undefined && Array.isArray(turn.failures) && turn.failures.length <= 32)) &&
    failures(turn).every(
      (failure) =>
        failure != null &&
        validateLogicalTurn(failure.logicalTurn) &&
        sameTurn(logicalTurn, failure.logicalTurn) &&
        validateId(failure.checkId) &&
        validateId(failure.failureClass) &&
        validateId(failure.targetId) &&
        validateId(failure.resultRef),
    )
  );
}

/** Evaluate one boundary. The caller persists these counters and hands off occurrences in the returned order. */
export function checkInDue(
  counters: CheckInCounters,
  observation: CheckInObservation,
  settings: SettingsValues["check_in.triggers"],
): Result<CheckInUpdate, "invalid_observation" | "invalid_settings"> {
  const { every_turns, every_minutes, same_failure_repeats } = settings;
  const limitMs = every_minutes * MINUTE_MS;
  if (
    !positiveInteger(every_turns) ||
    !positiveInteger(every_minutes) ||
    !positiveInteger(limitMs) ||
    !positiveInteger(same_failure_repeats)
  )
    return err("invalid_settings");

  const { scope, last, lastWorkTurn } = counters;
  const { sequence, at, active, settingsRevision, evidenceCutRef } = observation;
  const atMs = parseWireInstant(at);
  if (
    !validateProjectId(scope.projectId) ||
    !validateItemId(scope.itemId) ||
    !validateAssignmentId(scope.assignmentId) ||
    !Number.isSafeInteger(sequence) ||
    sequence < 0 ||
    atMs === null ||
    typeof active !== "boolean" ||
    !validateId(settingsRevision) ||
    !validateId(evidenceCutRef) ||
    (observation.kind === "boundary"
      ? observation.projectId !== scope.projectId || observation.assignmentId !== scope.assignmentId
      : observation.kind !== "work_turn" || !validWork(scope, observation))
  ) {
    return err("invalid_observation");
  }
  if (
    (last !== undefined && sequence <= last.sequence) ||
    (observation.kind === "work_turn" &&
      lastWorkTurn !== undefined &&
      observation.logicalTurn.logicalTurnSeq <= lastWorkTurn)
  ) {
    // The existing timer remains authoritative when an old observation is replayed with different settings.
    return ok(update(counters, []));
  }
  if ((last !== undefined && atMs < last.atMs) || !Number.isSafeInteger(atMs + limitMs)) {
    return err("invalid_observation");
  }

  const occurrences: CheckInOccurrence[] = [];
  const turn = observation.kind === "work_turn" ? observation : undefined;
  const workTurn = turn?.logicalTurn.logicalTurnSeq ?? lastWorkTurn;
  function emit(trigger: CheckInOccurrence["trigger"], key: number, traversalId = turn?.traversalId): void {
    occurrences.push({
      ...scope,
      ...(traversalId === undefined ? {} : { traversalId }),
      trigger,
      sourceId: `${trigger}.${key}`,
      settingsRevision,
      evidenceCutRef,
    });
  }

  let workTurns = counters.workTurns + (turn === undefined ? 0 : 1);
  if (workTurn !== undefined && workTurns >= every_turns) {
    emit("every_turns", workTurn);
    workTurns = 0;
  }

  let time = counters.time;
  if (time === undefined && active) time = { start: sequence, elapsedMs: 0, fired: false, limitMs };
  if (time !== undefined && !time.fired) {
    const elapsedMs = time.elapsedMs + (last?.active ? atMs - last.atMs : 0);
    const fired = elapsedMs >= limitMs;
    if (fired) emit("every_minutes", time.start);
    time = { ...time, elapsedMs, fired, limitMs };
  }
  if (!active && time?.fired) time = undefined;

  let streaks = counters.streaks ?? [];
  if (turn) {
    const current: (typeof streaks)[number][] = [];
    for (const { checkId, failureClass, targetId } of failures(turn)) {
      const matches = (s: Signature) =>
        s.checkId === checkId && s.failureClass === failureClass && s.targetId === targetId;
      if (current.some(matches)) continue;
      const prior = streaks.find((s) => s.traversalId === turn.traversalId && matches(s));
      current.push({ traversalId: turn.traversalId, checkId, failureClass, targetId, count: (prior?.count ?? 0) + 1 });
    }
    streaks = current;
  }
  const repeated = streaks.find((s) => s.count >= same_failure_repeats);
  if (workTurn !== undefined && repeated) {
    emit("same_failure_repeats", workTurn, repeated.traversalId);
    streaks = streaks.filter((s) => s.count < same_failure_repeats);
  }

  return ok(
    update(
      {
        scope,
        last: { sequence, atMs, active },
        workTurns,
        ...(workTurn === undefined ? {} : { lastWorkTurn: workTurn }),
        ...(time === undefined ? {} : { time }),
        ...(streaks.length ? { streaks } : {}),
      },
      occurrences,
    ),
  );
}

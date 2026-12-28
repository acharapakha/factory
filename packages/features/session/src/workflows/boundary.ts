import type {
  CheckInGateSignal,
  CheckInOccurrence,
  CommittedTurn,
  LogicalTurn,
  RunCommandSignal,
  RunFence,
  RunStart,
  SettingsSnapshotResult,
  SpawnResolvedSignal,
  SuccessorStartedSignal,
} from "@acharapakha/factory-contracts";
import type { AllSignals } from "@acharapakha/factory-contracts/temporal";
import {
  type CheckInCounters,
  checkInDue,
  createCheckInCounters,
  parseWireInstant,
  type RunState,
} from "@acharapakha/factory-domain/runs";
import { defineQuery, patched, setHandler, workflowInfo } from "@temporalio/workflow";
import { receiveSignal, signalExternal } from "./generated/calls.ts";
import { closed, type declaredCalls, id, requireValid } from "./io.ts";

const isRunId = (value: unknown): value is RunStart["runId"] => id(value);
const isAssignmentId = (value: unknown): value is RunStart["assignmentId"] => id(value);
type Gate = Extract<CheckInGateSignal, { variant: "offer" }>;
type Command = RunCommandSignal | RunFence | SuccessorStartedSignal;
export interface Pending {
  commands: Command[];
  seen: string[];
  mailbox: boolean;
  dirty: boolean;
  spawns: SpawnResolvedSignal[];
  gates: CheckInGateSignal[];
  due: { key?: string; triggerId?: string; offer?: Gate }[];
  collection?: string;
  advice: string[];
  counters: CheckInCounters;
  deadline?: number;
  asks: string[];
}

// Earlier histories carried the head offer and the failure streaks separately.
export type LegacyPending = Omit<Pending, "due"> & {
  due: (string | null)[];
  offer?: Gate;
  streaks: NonNullable<CheckInCounters["streaks"]>;
};
export function initial(start: RunStart, carried?: Pending | LegacyPending): Pending {
  if (carried) {
    if (!("streaks" in carried)) return carried;
    const { streaks, due, offer, ...rest } = carried;
    return {
      ...rest,
      mailbox: true,
      counters: { ...rest.counters, streaks },
      due: due.map((triggerId) =>
        triggerId ? { triggerId, ...(offer?.triggerId === triggerId ? { offer } : {}) } : {},
      ),
    };
  }
  return {
    commands: [],
    seen: [],
    mailbox: true,
    dirty: false,
    spawns: [],
    gates: [],
    due: [],
    advice: [],
    counters: createCheckInCounters(start),
    asks: [],
  };
}

export function handlers(start: RunStart, p: Pending, state: () => RunState, interrupt: () => void) {
  const { projectId, assignmentId, runId } = start;
  function once(key: string) {
    if (p.seen.includes(key)) return false;
    p.seen.push(key);
    return true;
  }
  function enqueue(input: Command) {
    p.commands.push(input);
    if (!("kind" in input && input.kind === "resume") && !("successorRunId" in input)) interrupt();
  }
  setHandler(defineQuery<RunState["tag"]>("runState"), () => state().tag);
  function scoped(raw: unknown): raw is Record<string, unknown> {
    return !!raw && typeof raw === "object" && "projectId" in raw && raw.projectId === projectId;
  }
  const assigned = (raw: unknown): raw is Record<string, unknown> => scoped(raw) && raw.assignmentId === assignmentId;
  setHandler(receiveSignal("session.runCommand.v1"), (i) => {
    if (!scoped(i) || !closed(i, "projectId", "commandKey", "causeRef", "kind", "reason")) return;
    const { kind, commandKey, causeRef } = i;
    if (kind !== "stop" && kind !== "cancel" && kind !== "resume") return;
    if (i.reason !== undefined && !id(i.reason)) return;
    if (
      typeof commandKey === "string" &&
      /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(commandKey) &&
      causeRef === undefined
    ) {
      if (once(`command/${commandKey}`)) enqueue({ projectId, kind, commandKey });
    } else if (kind === "cancel" && commandKey === undefined && id(causeRef) && once(`cancel/${causeRef}`))
      enqueue({ projectId, kind, causeRef });
  });
  setHandler(receiveSignal("session.runFenced.v1"), (i) => {
    if (!scoped(i) || !closed(i, "projectId", "reason", "causeRef")) return;
    const { reason, causeRef } = i;
    if (reason !== "contained" && reason !== "revoked" && reason !== "binding_removed") return;
    if (causeRef === undefined) enqueue({ projectId, reason });
    else if (id(causeRef) && once(`fence/${causeRef}`)) enqueue({ projectId, reason, causeRef });
  });
  setHandler(receiveSignal("session.successorStarted.v1"), (i) => {
    if (
      assigned(i) &&
      closed(i, "projectId", "assignmentId", "runId", "successorRunId") &&
      i.runId === runId &&
      isRunId(i.successorRunId) &&
      i.successorRunId !== runId
    )
      enqueue({ projectId, assignmentId, runId, successorRunId: i.successorRunId });
  });
  setHandler(receiveSignal("session.mailboxReady.v1"), (i) => {
    if (
      scoped(i) &&
      closed(i, "projectId", "recipientAssignmentId", "eventId") &&
      i.recipientAssignmentId === assignmentId &&
      (i.eventId === undefined || id(i.eventId))
    )
      p.mailbox = true;
  });
  setHandler(receiveSignal("session.snapshotActivated.v1"), (i) => {
    if (scoped(i) && id(i.eventId)) p.dirty = true;
  });
  setHandler(receiveSignal("session.checkInGate.v1"), (i) => {
    if (!assigned(i) || !id(i.triggerId)) return;
    const { variant, triggerId, offerRef, collectUntil, advice } = i;
    const base = { projectId, assignmentId, triggerId };
    if (
      !closed(
        i,
        ...Object.keys(base),
        "variant",
        ...(variant === "offer" ? ["offerRef", "collectUntil"] : variant === "release" ? ["advice"] : []),
      )
    )
      return;
    if (
      variant === "offer" &&
      id(offerRef) &&
      typeof collectUntil === "string" &&
      parseWireInstant(collectUntil) !== null &&
      once(`offer/${triggerId}`)
    )
      p.gates.push({ ...base, variant, offerRef, collectUntil });
    if (variant === "withdraw" && once(`withdraw/${triggerId}`)) p.gates.push({ ...base, variant });
    if (variant === "release") {
      if (advice === undefined && once(`release/${triggerId}`)) p.gates.push({ ...base, variant });
      if (
        advice &&
        typeof advice === "object" &&
        closed(advice, "switchApproach") &&
        "switchApproach" in advice &&
        typeof advice.switchApproach === "boolean" &&
        once(`release/${triggerId}`)
      )
        p.gates.push({ ...base, variant, advice: { switchApproach: advice.switchApproach } });
    }
  });
  setHandler(receiveSignal("session.spawnResolved.v1"), (i) => {
    if (!scoped(i) || !closed(i, "projectId", "assignmentId", "ladderStep", "askId", "decisionRef")) return;
    const { askId, ladderStep, decisionRef, assignmentId } = i;
    if (!id(askId) || !id(decisionRef) || (assignmentId !== undefined && !isAssignmentId(assignmentId))) return;
    if (
      (ladderStep === 0 || ladderStep === 1 || ladderStep === 2 || ladderStep === 3) &&
      once(`spawn/${askId}/${ladderStep}`)
    )
      p.spawns.push({ projectId, askId, decisionRef, ladderStep, ...(assignmentId ? { assignmentId } : {}) });
  });
  return enqueue;
}

export function boundary(
  start: RunStart,
  p: Pending,
  io: ReturnType<typeof declaredCalls>,
  count: () => number,
  askUntil: () => string | undefined,
) {
  const { projectId, itemId, assignmentId, runId, traversalId } = start;
  const parent = workflowInfo().parent?.workflowId ?? `wi/${itemId}`;
  async function handoff(i: CheckInOccurrence) {
    requireValid(
      i.projectId === projectId &&
        i.itemId === itemId &&
        (!i.runId || i.runId === runId) &&
        (!i.assignmentId || i.assignmentId === assignmentId),
    );
    const key = JSON.stringify([i.trigger, i.sourceId, i.traversalId, i.assignmentId]);
    if (p.due.some((d) => d.key === key)) return;
    p.due.push(i.triggerId ? { key, triggerId: i.triggerId } : { key });
    count();
    await signalExternal("pipeline.checkInDue.v1", parent, i);
    if (i.triggerId) {
      const source =
        i.trigger === "no_answer"
          ? { askId: i.sourceId }
          : i.trigger === "wait_cycle"
            ? { denialEvidenceId: i.sourceId }
            : {};
      await io.assess({ projectId, itemId, runId, triggerId: i.triggerId, trigger: i.trigger, ...source });
    }
  }
  async function observe(settings: SettingsSnapshotResult, active: boolean, turn?: CommittedTurn) {
    const settingsRevision = settings.snapshotRef.id;
    const base = {
      sequence: count(),
      at: new Date().toISOString(),
      active,
      settingsRevision,
      evidenceCutRef: turn?.checkpointId ?? settingsRevision,
    };
    const update = checkInDue(
      p.counters,
      turn
        ? { ...base, kind: "work_turn", logicalTurn: turn.logicalTurn, traversalId, failures: turn.failureObservations }
        : { ...base, kind: "boundary", projectId, assignmentId },
      settings.values["check_in.triggers"],
    );
    requireValid(update.ok);
    const occurrences = [...(turn?.checkIns ?? []), ...update.value.occurrences];
    p.counters = update.value.counters;
    delete p.deadline;
    if (update.value.activeDeadlineMs !== undefined) p.deadline = update.value.activeDeadlineMs;
    for (const occurrence of occurrences) await handoff(occurrence);
  }
  async function close(logicalTurn: LogicalTurn) {
    if (!p.collection) return;
    const triggerId = p.collection;
    delete p.collection;
    const due = p.due.find((d) => d.triggerId === triggerId);
    if (due) delete due.offer;
    count();
    await signalExternal("pipeline.checkInTurnClosed.v1", parent, {
      triggerId,
      logicalTurn,
    } satisfies AllSignals["pipeline.checkInTurnClosed.v1"]);
  }
  async function gates(eligible: boolean) {
    for (const i of p.gates.splice(0)) {
      const { triggerId } = i;
      const due =
        p.due.find((d) => d.triggerId === triggerId) ??
        (i.variant === "withdraw" ? undefined : p.due.find((d) => !d.triggerId));
      if (due) due.triggerId = triggerId;
      if (i.variant === "offer") {
        if (!p.seen.includes(`release/${triggerId}`) && !p.seen.includes(`withdraw/${triggerId}`)) {
          if (due) due.offer = i;
          else p.due.push({ triggerId, offer: i });
        }
        continue;
      }
      if (i.variant === "withdraw") {
        if (due) delete due.offer;
        else p.seen = p.seen.filter((key) => key !== `withdraw/${triggerId}`);
        p.advice = p.advice.filter((id) => id !== triggerId);
        continue;
      }
      if (due) p.due.splice(p.due.indexOf(due), 1);
      p.seen = p.seen.filter((key) => !["offer", "release", "withdraw"].some((k) => key === `${k}/${triggerId}`));
      if (i.advice) {
        if (eligible) {
          p.advice.push(triggerId);
          p.mailbox = true;
        }
        count();
        await signalExternal("pipeline.checkInAdviceAccepted.v1", parent, {
          projectId,
          assignmentId,
          triggerId,
          accepted: eligible,
        } satisfies AllSignals["pipeline.checkInAdviceAccepted.v1"]);
      }
    }
    const head = p.due[0];
    if (head?.offer && Date.parse(head.offer.collectUntil) <= Date.now()) delete head.offer;
  }

  const requested = (i: SpawnResolvedSignal) => p.seen.includes(`intent/${i.askId}/${i.ladderStep}`);
  const answerReady = () => p.mailbox || p.spawns.some(requested);
  async function waits(settings: SettingsSnapshotResult, cancel = false) {
    p.mailbox = false;
    let deadline: number | undefined;
    let expired = false;
    const notAfter = askUntil();
    for (const questionMessageId of [...p.asks]) {
      const request = { projectId, itemId, assignmentId, questionMessageId };
      const index = p.spawns.findIndex((i) => i.askId === questionMessageId && requested(i));
      const spawn = index < 0 ? undefined : p.spawns.splice(index, 1)[0];
      const operation = spawn
        ? ({
            variant: "spawn_resolved",
            ladderStep: spawn.ladderStep,
            decisionRef: spawn.decisionRef,
            ...(spawn.assignmentId ? { assignmentId: spawn.assignmentId } : {}),
          } as const)
        : ({ variant: "observe", ...(notAfter && { notAfter }) } as const);
      let answer = await io.resolveWait({ ...request, operation: cancel ? { variant: "cancel" } : operation });
      if (
        !cancel &&
        "target" in answer &&
        answer.target.variant === "agent" &&
        Date.parse(answer.target.deadline) <= Date.now()
      ) {
        answer = await io.resolveWait({ ...request, operation: { variant: "deadline" } });
      }
      if ("target" in answer) {
        requireValid(!cancel);
        if (
          answer.target.variant === "human" &&
          answer.target.reminderRef.startsWith("owner-") &&
          patched("owner-question-timer-v1")
        ) {
          // A worker can be down between observing the wait and setting the timer. Keep the original instant.
          const until = Number(answer.target.reminderRef.slice(6));
          requireValid(Number.isSafeInteger(until) && until > 0);
          const at = until > Date.now() ? until : Date.now() + 1000;
          deadline = Math.min(deadline ?? at, at);
        }
        if (answer.target.variant === "agent") {
          const target = parseWireInstant(answer.target.deadline);
          requireValid(target !== null);
          const at = target > Date.now() ? target : Date.now() + 1000;
          deadline = Math.min(deadline ?? at, at);
          const intent = answer.target.spawnIntent;
          const key = `intent/${questionMessageId}/${intent?.ladderStep}`;
          if (intent && !p.seen.includes(key)) {
            p.seen.push(key);
            count();
            await signalExternal("pipeline.spawnRequested.v1", parent, intent);
          }
        }
      } else {
        p.spawns = p.spawns.filter((i) => i.askId !== questionMessageId);
        p.seen = p.seen.filter(
          (key) => !key.startsWith(`intent/${questionMessageId}/`) && !key.startsWith(`spawn/${questionMessageId}/`),
        );
        p.asks = p.asks.filter((id) => id !== questionMessageId);
        if (answer.variant === "timed_out" && !cancel) {
          expired = true;
          // The recorded recommendation takes the place of an agent escalation.
          if (answer.triggerId === "owner_timeout" && patched("owner-question-fallback-v1")) continue;
          await handoff({
            projectId,
            itemId,
            assignmentId,
            runId,
            traversalId,
            trigger: "no_answer",
            sourceId: answer.askId,
            triggerId: answer.triggerId,
            settingsRevision: settings.snapshotRef.id,
            evidenceCutRef: answer.noAnswerMessageId,
          });
        }
      }
    }
    return { deadline, expired };
  }
  return { observe, gates, close, waits, answerReady };
}

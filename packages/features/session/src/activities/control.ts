import type {
  BindRunTokenRequest,
  Causation,
  RunTransitionRequest,
  TurnReservationRequest,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { joinLabels } from "@acharapakha/factory-domain/policy";
import {
  logicalTurnTransition,
  recoveryPlan,
  runFenceTransition,
  runTransition,
  type TurnOutcome,
} from "@acharapakha/factory-domain/runs";
import * as db from "@acharapakha/factory-platform-db";
import { refuse } from "./failures.ts";
import { type JournalFiles, journalIdOf, readSealed } from "./journal.ts";
import { eventFor, type Interruption, interrupts } from "./transitions.ts";

export interface ControlOptions {
  context: db.ProjectContext;
  files: JournalFiles;
  /** How long a run token opens the gateway. It must outlast the longest session of one attempt. */
  tokenLifetimeMs: number;
  /** The authenticated identity of this worker and its build, as recorded with each fact. */
  service: { instanceId: string; actorId: string; build: string };
  /**
   * What the stored command, cancel or fence named by the request asked for. `undefined`: nothing stored for this
   * run authorizes it.
   */
  interruption(request: RunTransitionRequest): Promise<Interruption | undefined>;
  now?(): Date;
}

const instant = (options: Pick<ControlOptions, "now">) => options.now?.() ?? new Date();
const runRules = { joinLabels, logicalTurnTransition, recoveryPlan, runFenceTransition, runTransition };
export const none = { untrusted: false, sensitive: false, uSources: [], sSources: [] };

export async function reserveTurn({ context, files }: ControlOptions, request: TurnReservationRequest) {
  const { adoption } = request;
  if (!adoption) return db.reserveTurn(context, request, runRules);
  // A finished turn would run again in the old session, and no session outlives its worker.
  if (adoption.variant !== "adopt_completed_journal")
    refuse("invalid_request", "A turn continues only from its completed journal");
  // The answer comes first: after the reservation the journal may be gone.
  const reserved = await db.readReservation(context, request);
  if (reserved) return reserved;
  const { turn } = adoption;
  // The attempt before this one may itself have adopted the journal, so the file is named after the writer.
  const { writer } = await db.readTurnSeal(context, { logicalTurn: turn, fence: request.fence });
  // Storage compares the digest, the batch and the prior fence with the request and the binding.
  const { record } = await readSealed(files, turn, journalIdOf(turn, writer));
  return db.reserveTurn(context, request, runRules, record);
}

export function bindRunToken(options: ControlOptions, request: BindRunTokenRequest) {
  const expires = new Date(instant(options).getTime() + options.tokenLifetimeMs);
  return db.bindRunToken(options.context, request, expires.toISOString());
}

function causation({ runId, causation, commandKey, causeRef }: RunTransitionRequest): Causation {
  if (causation) return causation;
  if (commandKey) return { variant: "request", requestId: commandKey, correlationId: runId };
  if (causeRef) return { variant: "event", eventId: causeRef, correlationId: runId };
  return refuse("invalid_request", "A transition needs one cause");
}

export async function recordTransition(options: ControlOptions, request: RunTransitionRequest) {
  const { context, service } = options;
  const { runId, workflowId, effectSeq, fromState, toState, causeRef } = request;
  // The receipt comes first: a repeated call may name facts that the run has left behind.
  const stored = await db.readRunTransition(context, request);
  if (stored) return stored;
  let interruption: Interruption | undefined;
  let committed: TurnOutcome | undefined;
  if (interrupts(request)) {
    interruption = causeRef === runId ? { type: "run_cancelled" } : await options.interruption(request);
    if (!interruption) refuse("invalid_request", "Nothing stored explains this interruption");
  } else if (toState === "completed" || (fromState === "in_turn" && causeRef)) {
    const turn = causeRef ? await db.readCommittedTurn(context, runId, causeRef) : undefined;
    if (!turn || causeRef !== (toState === "completed" ? turn.resultRef : turn.checkpointId))
      refuse("invalid_request", "No committed turn of this run has this reference");
    committed = turn.turnOutcome;
  }
  const eventId = `transition-${digest({ workflowId, effectSeq }).slice(7)}`;
  return db.recordRunTransition(
    context,
    request,
    (from, reserved) => {
      const event = eventFor(from, toState, { reserved, committed, interruption });
      // Storage accepts a call without an event only when the state stays as it is.
      return event ? { event } : {};
    },
    runRules,
    {
      eventId,
      contexts: [{ kind: "run", id: runId }],
      labels: none,
      provenance: {
        provenanceId: eventId,
        sourceKind: "control",
        producer: { kind: "service", instanceId: service.instanceId, actorId: service.actorId },
        parentRefs: [],
        observedAt: instant(options).toISOString(),
        labels: none,
      },
      causation: causation(request),
      servingBuild: service.build,
    },
  );
}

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
  if (adoption?.variant !== "adopt_completed_journal") return db.reserveTurn(context, request, runRules);
  const { turn, priorFence, journalDigest } = adoption;
  const { record } = await readSealed(files, turn, journalIdOf(turn, priorFence));
  if (record.digest !== journalDigest) refuse("IDEMPOTENCY_CONFLICT", "The sealed journal has another digest");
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
  const { runId, workflowId, effectSeq, toState, causeRef } = request;
  let interruption: Interruption | undefined;
  if (interrupts(request))
    interruption = causeRef === runId ? { type: "run_cancelled" } : await options.interruption(request);
  // Read before the transaction. On a repeated call the run may have moved on, and then nothing below is used.
  const run = await db.readRunState(context, runId);
  const committed =
    causeRef && run?.state.tag === "in_turn" && !interruption
      ? (await db.readTurn(context, { logicalTurn: run.state.turn, checkpointId: causeRef })).turnOutcome
      : undefined;
  const eventId = `transition-${digest({ workflowId, effectSeq }).slice(7)}`;
  return db.recordRunTransition(
    context,
    request,
    (from, reserved) => {
      const event = eventFor(from, toState, { reserved, committed, interruption });
      if (event) return { event };
      return from.tag === toState ? {} : refuse("invalid_request", `No stored fact explains ${from.tag} to ${toState}`);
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

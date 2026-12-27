// The stand-ins for what RunWorkflow calls, on the control queue and on its host's. They keep the run, its fence,
// sessions and turns in the world, so a call of an old attempt or about another run's turn is refused.

import { readFileSync } from "node:fs";
import type { CheckInOccurrence, Digest, LogicalTurn, SettingsSnapshotResult } from "@acharapakha/factory-contracts";
import {
  validateAssignmentId,
  validateItemId,
  validateLogicalTurn,
  validateSettingsSnapshotResult,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { ApplicationFailure } from "@temporalio/workflow";
import { AT, type StandIn } from "./item-stand-ins.ts";
import { commit, type RunRow, sameFence, type World } from "./world.ts";

export const PROVIDER = "claude";
export const PROFILE = "profile-1";
const ACCOUNT = "account-1";
export const HOST = "host-1";
const SLOT = "slot-1";

/** Every setting has a value in a snapshot, so the contract's own example stands in for one. */
function settingsOf(projectId: World["projectId"]): SettingsSnapshotResult {
  const example = new URL(
    "../../../../packages/contracts/fixtures/valid/settings/SettingsSnapshotResult/machine.json",
    import.meta.url,
  );
  const { value }: { value: unknown } = JSON.parse(readFileSync(example, "utf8"));
  if (!validateSettingsSnapshotResult(value)) throw new Error("the example snapshot is not valid");
  const { snapshotRef, layerRevisionRefs, effectiveScope } = value;
  return {
    ...value,
    layerRevisionRefs: layerRevisionRefs.map((ref) => ({ ...ref, projectId })),
    snapshotRef: { ...snapshotRef, projectId },
    effectiveScope: { ...effectiveScope, projectId, machineId: HOST },
  };
}

export const snapshot: StandIn<"settings.snapshot.v1"> = (world: World) => {
  const settings = settingsOf(world.projectId);
  return async ({ scope, expectedSnapshotRef }) => {
    world.item(scope.itemId);
    if (expectedSnapshotRef !== undefined) {
      world.must(expectedSnapshotRef.id === settings.snapshotRef.id, `snapshot ${expectedSnapshotRef.id} is not known`);
    }
    return settings;
  };
};

export const resolveRuntime: StandIn<"releases.resolveRuntime.v1"> =
  (world: World) =>
  async ({ itemId, itemManifestRef, traversalId, trigger }) => {
    const { manifestId } = world.item(itemId);
    world.must(manifestId === itemManifestRef, `item ${itemId} has manifest ${manifestId}, not ${itemManifestRef}`);
    const runtimeManifestRef = "runtime-1";
    let selectionRevision = 0;
    if (trigger.variant === "provision_session") {
      world.traversal({ itemId, traversalId });
      const { assignmentId, sessionId } = trigger;
      selectionRevision = 1;
      // A session that is resumed is selected again under its old ID.
      world.sessions.set(sessionId, {
        ...world.sessions.get(sessionId),
        assignmentId,
        runtimeManifestRef,
        selectionRevision,
      });
    } else {
      world.traversals.set(traversalId, itemId);
    }
    return {
      variant: "resolved",
      stageRuntimeRef: `stage-runtime-${traversalId}`,
      runtimeManifestRef,
      compatibilityEvidenceRef: "compat-1",
      selectionRevision,
    };
  };

/**
 * The first thing stored about a run. The request does not say which item, traversal and assignment the run is for,
 * so the row stands alone until `chooseProfile` names them.
 */
export const fenceAttempt: StandIn<"session.fenceAttempt.v1"> = (world: World) => async (input) => {
  const { runId } = input;
  const run = world.runs.get(runId);
  if (input.variant !== "new_attempt") {
    const { fence } = world.known(run, `run ${runId}`);
    return raise(world, runId, fence.attemptId, fence.generation + 1, input.variant === "stop");
  }
  return raise(world, runId, input.attemptId, (run?.fence.generation ?? 0) + 1, false);
};

function raise(
  world: World,
  runId: RunRow["fence"]["runId"],
  attemptId: RunRow["fence"]["attemptId"],
  generation: number,
  stopped: boolean,
) {
  const fence = { runId, attemptId, generation };
  const row = world.runs.get(runId);
  if (row) Object.assign(row, { fence, stopped });
  else world.runs.set(runId, { runId, fence, stopped, state: "requested", transitions: new Map() });
  return fence;
}

export const chooseProfile: StandIn<"scheduling.chooseProfile.v1"> = (world: World) => async (input) => {
  const { itemId, traversalId, assignmentId, fence, runtimeManifestRef, selectionRevision } = input;
  const run = world.live(fence);
  world.traversal(input);
  const selected = [...world.sessions.values()].some(
    (session) =>
      session.assignmentId === assignmentId &&
      session.runtimeManifestRef === runtimeManifestRef &&
      session.selectionRevision === selectionRevision,
  );
  world.must(selected, `runtime ${runtimeManifestRef} was not selected for ${assignmentId}`);
  run.work ??= { itemId, traversalId, assignmentId };
  world.must(
    run.work.itemId === itemId && run.work.traversalId === traversalId && run.work.assignmentId === assignmentId,
    `run ${run.runId} works on ${run.work.assignmentId}, not ${assignmentId}`,
  );
  if (world.providerGone && world.count("session.runTurn.v1") > 0)
    return { variant: "no_eligible_profile", skipped: [] };
  return { variant: "selected", profileId: PROFILE, provider: PROVIDER, providerAccountRef: ACCOUNT, skipped: [] };
};

/** The run that works on the assignment, under its live fence. */
function runOf(world: World, fence: RunRow["fence"], assignmentId: string): RunRow {
  const run = world.live(fence);
  world.must(run.work?.assignmentId === assignmentId, `run ${run.runId} does not work on ${assignmentId}`);
  return run;
}

export const admit: StandIn<"scheduling.admit.v1"> = (world) => admitProfile(world, PROFILE);

export const admitProfile =
  (world: World, expected: string): ReturnType<typeof admit> =>
  async ({ requestId, fence, assignmentId, profileId }) => {
    runOf(world, fence, assignmentId);
    world.must(profileId === expected, `profile ${profileId} was not chosen`);
    if (world.slot !== null && world.slot !== requestId) return { variant: "unavailable", reason: "no_slot" };
    world.slot = requestId;
    return { variant: "granted", reservationIds: [SLOT], generation: 1, hostId: HOST };
  };

export const release: StandIn<"scheduling.release.v1"> =
  (world: World) =>
  async ({ requestId, runId }) => {
    world.known(world.runs.get(runId), `run ${runId}`);
    world.must(world.slot === requestId, `the slot is held by ${world.slot}, not ${requestId}`);
    world.slot = null;
    return { variant: "released" };
  };

export const recordAssembly: StandIn<"session.recordAssembly.v1"> = (world: World) => async (input) => {
  const { projectId, assignmentId, sessionId, fence, provider, runtimeManifestRef, selectionRevision } = input;
  runOf(world, fence, assignmentId);
  const session = world.session(sessionId);
  world.must(
    session.assignmentId === assignmentId &&
      session.runtimeManifestRef === runtimeManifestRef &&
      session.selectionRevision === selectionRevision,
    `session ${sessionId} was selected for something else`,
  );
  if (input.resumeFromDigest !== undefined) {
    world.must(session.assemblyDigest === input.resumeFromDigest, `session ${sessionId} has another assembly`);
  }
  session.assemblyDigest ??= digest({ sessionId, runtimeManifestRef });
  return {
    projectId,
    assignmentId,
    sessionId,
    ...fence,
    provider,
    assemblyDigest: session.assemblyDigest,
    launchContentDigest: digest({ launch: sessionId }),
    authorityCeilingRef: "ceiling-1",
  };
};

export const provision: StandIn<"session.provision.v1"> =
  (world: World) =>
  async ({ sessionId, runId, attemptId, generation, assemblyDigest }) => {
    world.live({ runId, attemptId, generation });
    const session = world.session(sessionId);
    world.must(session.assemblyDigest === assemblyDigest, `session ${sessionId} has another assembly`);
    world.must(!session.open, `session ${sessionId} is already open`);
    session.open = true;
    world.opened.push(sessionId);
    session.tokenHash = digest({ token: attemptId });
    session.tokenBound = false;
    return {
      variant: "ready",
      fence: { runId, attemptId, generation },
      sessionId,
      credentialProbe: "isolated",
      credentialIsolationEvidenceRef: "isolation-1",
      adapterVersion: "1.0.0",
      cliVersion: "1.0.0",
      cliDigest: digest("cli"),
      sandboxImageDigest: digest("image"),
      tokenHash: session.tokenHash,
      nativeResume: true,
    };
  };

export const bindRunToken: StandIn<"session.bindRunToken.v1"> =
  (world: World) =>
  async ({ fence, assemblyDigest, tokenHash }) => {
    world.live(fence);
    const session = [...world.sessions.values()].find((s) => s.assemblyDigest === assemblyDigest);
    world.must(session?.open === true && session.tokenHash === tokenHash, "the token is not of this assembly");
    session.tokenBound = true;
    return fence;
  };

export const recordTransition: StandIn<"session.recordTransition.v1"> = (world: World) => async (input) => {
  const run = world.known(world.runs.get(input.runId), `run ${input.runId}`);
  const revision = world.record(run, input);
  world.runStates.push({ runId: input.runId, state: input.toState });
  return { runId: input.runId, revision, recordedAt: AT };
};

export const reserveTurn: StandIn<"session.reserveTurn.v1"> =
  (world: World) =>
  async ({ projectId, assignmentId, fence, adoption }) => {
    runOf(world, fence, assignmentId);
    if (adoption) {
      const row = world.turn(adoption.turn);
      const { priorFence } = adoption;
      world.must(
        row.state === "reserved" && sameFence(row.fence, priorFence),
        `turn ${adoption.turn.logicalTurnSeq} was not reserved by ${priorFence.attemptId}`,
      );
      world.must(
        fence.runId === priorFence.runId &&
          fence.attemptId !== priorFence.attemptId &&
          fence.generation > priorFence.generation,
        `${fence.attemptId} is not a newer attempt of the run that held the turn`,
      );
      row.fence = fence;
      return row.turn;
    }
    const mine = world.turns.filter(({ turn }) => turn.assignmentId === assignmentId);
    world.must(!mine.some(({ state }) => state === "reserved"), `${assignmentId} already has a reserved turn`);
    const turn = { projectId, assignmentId, logicalTurnSeq: mine.length + 1 };
    if (!validateLogicalTurn(turn)) return world.refuse("the turn is not valid");
    world.turns.push({ turn, fence, state: "reserved", batchId: world.id("batch") });
    return turn;
  };

export const scanMailbox: StandIn<"messaging.scanMailbox.v1"> = (world: World) => async (input) => {
  if (input.variant === "turn_start") world.reserved(input.logicalTurn, input.fence);
  if (input.variant === "dead_run") world.known(world.runs.get(input.runId), `run ${input.runId}`);
  return { pendingDeliveryIds: [], wakeupsReissued: 0, abandonedStagedRequests: [] };
};

export const bindBatch: StandIn<"messaging.bindBatch.v1"> =
  (world: World) =>
  async ({ logicalTurn, fence, objectiveRef }) => {
    const row = world.reserved(logicalTurn, fence);
    const possiblySeen = row.objectiveRef !== undefined;
    row.objectiveRef ??= world.item(world.live(fence).work?.itemId).objectiveRef;
    if (objectiveRef !== undefined) {
      world.must(objectiveRef === row.objectiveRef, `objective ${objectiveRef} is not the item's`);
    }
    const { batchId } = row;
    return {
      variant: "objective_only",
      logicalTurn,
      batchId,
      objectiveRef: row.objectiveRef,
      possiblySeen,
      refused: [],
    };
  };

export const present: StandIn<"messaging.present.v1"> =
  (world: World) =>
  async ({ logicalTurn, fence, batchId }) => {
    const row = world.reserved(logicalTurn, fence);
    world.must(row.batchId === batchId, `batch ${batchId} is not of this turn`);
    const objectiveRef = world.known(row.objectiveRef, "the bound objective");
    row.contentDigest = digest({ batchId, objectiveRef });
    return {
      variant: "objective_only",
      batchId,
      objectiveRef,
      possiblySeen: false,
      turnContentDigest: row.contentDigest,
      stripped: false,
      refused: [],
    };
  };

/** The scripted model: it makes one commit in one turn, unless the host is to lose the turn first. */
export const runTurn: StandIn<"session.runTurn.v1"> =
  (world: World) =>
  async ({ logicalTurn, fence, batchId, objectiveRef, turnContentDigest }) => {
    const row = world.reserved(logicalTurn, fence);
    world.must(
      row.batchId === batchId && row.objectiveRef === objectiveRef && row.contentDigest === turnContentDigest,
      "the turn does not carry what was presented",
    );
    const bound = [...world.sessions.values()].some(
      (s) => s.assignmentId === logicalTurn.assignmentId && s.open && s.tokenBound,
    );
    world.must(bound, "the turn has no open session with a bound token");
    world.turnBegun.push(row);
    if (world.hold && world.count("session.runTurn.v1") === 1) {
      await world.hold.promise;
      throw ApplicationFailure.nonRetryable("the turn was stopped", "CANCELLED");
    }
    if (world.losses > 0) {
      world.losses -= 1;
      throw ApplicationFailure.nonRetryable("the host was lost", "turn_lost", {
        kind: "process_killed",
        errorClass: "transient",
        submissionPhase: "submitted",
        reason: "process_killed",
      });
    }
    const head = commit("a");
    row.journal = { ref: world.id("journal"), digest: digest({ journal: batchId }), head };
    row.outcome = world.checkIns > 0 ? "continue" : "result";
    if (row.outcome === "continue") world.checkIns -= 1;
    return {
      variant: "completed",
      logicalTurn,
      fence,
      journalRef: row.journal.ref,
      journalDigest: row.journal.digest,
      wipCommit: head,
      consumedDeliveryIds: [],
      stagedRequests: [],
      failureObservations: [],
      stopReason: "end",
      turnOutcome: row.outcome,
      usageRef: "usage-1",
    };
  };

export const readJournal: StandIn<"session.readJournal.v1"> =
  (world: World) =>
  async ({ projectId, runId, logicalTurn, originalAttemptId, fence }) => {
    world.live(fence);
    const row = world.turn(logicalTurn);
    world.must(row.fence.attemptId === originalAttemptId, `${originalAttemptId} did not hold the turn`);
    if (row.journal !== undefined) return world.refuse("no turn is lost after its journal was sealed on this path");
    // The turn that a test holds is ended by a stop, and the host writes down how.
    if (world.hold) {
      const loss = {
        kind: "runtime_error",
        errorClass: "fatal",
        submissionPhase: "unknown",
        reason: "stopped",
      } as const;
      const journal = { journalId: "journal-held", digest: digest("journal-held"), batchId: row.batchId };
      return { variant: "found", projectId, runId, logicalTurn, fence: row.fence, ...journal, phase: "lost", loss };
    }
    return { variant: "missing", projectId, runId, logicalTurn };
  };

/** The turn whose sealed journal the call names. */
function sealed(world: World, turn: LogicalTurn, fence: RunRow["fence"], journalRef: string, journalDigest?: Digest) {
  const row = world.reserved(turn, fence);
  world.must(
    row.journal?.ref === journalRef && (journalDigest === undefined || row.journal.digest === journalDigest),
    `journal ${journalRef} was not sealed for this turn`,
  );
  return row;
}

export const prepareCommit: StandIn<"session.prepareCommit.v1"> =
  (world: World) =>
  async ({ logicalTurn, fence, batchId, journalRef, journalDigest }) => {
    const row = sealed(world, logicalTurn, fence, journalRef, journalDigest);
    world.must(row.batchId === batchId, `batch ${batchId} is not of this turn`);
    row.checkpointId = world.id("checkpoint");
    return {
      logicalTurn,
      fence,
      batchId,
      journalRef,
      checkpointId: row.checkpointId,
      consumedDeliveryIds: [],
      stagedRequestIds: [],
      evidenceIds: [],
      outcomeRef: journalRef,
    };
  };

export const commitTurn: StandIn<"session.commitTurn.v1"> =
  (world: World) =>
  async ({ logicalTurn, fence, journalRef, checkpointId, outcomeRef }) => {
    const row = sealed(world, logicalTurn, fence, journalRef);
    world.must(row.checkpointId === checkpointId, `checkpoint ${checkpointId} was not prepared`);
    row.state = "committed";
    world.turnCommitted.push(row);
    return {
      logicalTurn,
      checkpointId,
      committedFence: fence,
      consumedDeliveryIds: [],
      postedMessageIds: [],
      evidenceIds: [],
      labels: { untrusted: true, sensitive: false, uSources: ["ev-1"], sSources: [] },
      outcomeRef,
      committedAt: AT,
    };
  };

export const readTurn: StandIn<"session.readTurn.v1"> =
  (world: World) =>
  async ({ logicalTurn, checkpointId }) => {
    const row = world.turn(logicalTurn);
    world.must(row.state === "committed" && row.checkpointId === checkpointId, `${checkpointId} was not committed`);
    const read = { logicalTurn, checkpointId, askIds: [], failureObservations: [] };
    if (row.outcome !== "continue") {
      return { ...read, turnOutcome: "result", checkIns: [], resultRef: `result-${checkpointId}` };
    }
    const run = world.live(row.fence);
    const { itemId, traversalId, assignmentId } = world.known(run.work, `the work of ${run.runId}`);
    const { projectId } = logicalTurn;
    if (!validateItemId(itemId) || !validateAssignmentId(assignmentId))
      return world.refuse("the run's IDs are not valid");
    const checkIn: CheckInOccurrence = {
      projectId,
      itemId,
      traversalId,
      assignmentId,
      runId: row.fence.runId,
      trigger: "forbidden_config_write",
      sourceId: checkpointId,
      settingsRevision: "settings-1",
      evidenceCutRef: checkpointId,
    };
    return { ...read, turnOutcome: "continue", checkIns: [checkIn] };
  };

export const abandonTurn: StandIn<"session.abandonTurn.v1"> =
  (world: World) =>
  async ({ logicalTurn, event, fence }) => {
    const row = world.turn(logicalTurn);
    world.must(sameFence(row.fence, fence), `${fence.attemptId} does not hold turn ${logicalTurn.logicalTurnSeq}`);
    if (row.state === "committed") return world.refuse("a committed turn is given up");
    row.state = "abandoned";
    return { variant: "abandoned", logicalTurn, event };
  };

export const recordSummary: StandIn<"context.recordSummary.v1"> =
  (world: World) =>
  async ({ runId }) => {
    world.known(world.runs.get(runId), `run ${runId}`);
    return { summaryId: `summary-${runId}` };
  };

/** Safe to repeat, and after a newer fence, so it checks only whose session it is. */
export const teardown: StandIn<"session.teardown.v1"> =
  (world: World) =>
  async ({ sessionId, assignmentId }) => {
    const session = world.session(sessionId);
    world.must(session.assignmentId === assignmentId, `session ${sessionId} is not of ${assignmentId}`);
    session.open = false;
    return { sessionId, disposition: "removed" };
  };

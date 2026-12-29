import { expect, onTestFinished } from "bun:test";
import { readFileSync } from "node:fs";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import type { RunCommandSignal, TurnExecution } from "@acharapakha/factory-contracts";
import * as wire from "@acharapakha/factory-contracts";
import {
  type AllActivities,
  activities,
  activityNames,
  CONTROL_QUEUE,
  hostQueue,
} from "@acharapakha/factory-contracts/temporal";
import type { RunInterval } from "@acharapakha/factory-features/session/workflows";
import { forReplay } from "@acharapakha/factory-testkit/replay";
import { temporalLog } from "@acharapakha/factory-testkit/temporal-log";
import { TestWorkflowEnvironment } from "@temporalio/testing";
import { bundleWorkflowCode, Worker, type WorkerOptions, type WorkflowBundleWithSourceMap } from "@temporalio/worker";
import { ApplicationFailure, CancelledFailure } from "@temporalio/workflow";

export const at = "2026-01-01T00:00:00.000Z";
const digest: wire.Digest = `sha256:${"a".repeat(64)}`;
export const turnContentDigest: wire.Digest = `sha256:${"b".repeat(64)}`;
const labels = { sensitive: false, untrusted: false, uSources: [], sSources: [] };
export const projectId = "p-1";
const account = { provider: "provider", providerAccountRef: "account" };
export const selected = { variant: "selected", ...account, profileId: "profile", skipped: [] } as const;

export function completion(
  { logicalTurn, fence }: Pick<wire.TurnExecution, "logicalTurn" | "fence">,
  turnOutcome: Extract<wire.TurnExecutionResult, { variant: "completed" }>["turnOutcome"] = "result",
) {
  return {
    variant: "completed",
    logicalTurn,
    fence,
    journalRef: "journal",
    journalDigest: digest,
    consumedDeliveryIds: [],
    stagedRequests: [],
    failureObservations: [],
    stopReason: "end",
    turnOutcome,
    usageRef: "usage",
  } satisfies wire.TurnExecutionResult;
}

export function fixture(runId: string = crypto.randomUUID(), project: string = projectId) {
  const scope = { projectId: project, itemId: "item", traversalId: "stage" };
  const start = {
    ...scope,
    assignmentId: "assignment",
    runId,
    provider: account.provider,
    profileId: selected.profileId,
    roleMode: "default",
    purpose: "standard",
    stageRuntime: {
      ...scope,
      itemManifestRef: "item-manifest",
      runtimeManifestRef: "runtime",
      selectionRevision: 1,
      settingsSnapshotRef: "snapshot",
      compatibilityEvidenceRef: "compat",
    },
  };
  if (!wire.validateRunStart(start)) expect.unreachable();
  const snapshot: unknown = JSON.parse(
    readFileSync(
      new URL("../../../contracts/fixtures/valid/settings/SettingsSnapshotResult/machine.json", import.meta.url),
      "utf8",
    ),
  ).value;
  if (!wire.validateSettingsSnapshotResult(snapshot)) expect.unreachable();
  for (const ref of [snapshot.snapshotRef, ...snapshot.layerRevisionRefs]) ref.projectId = start.projectId;
  snapshot.effectiveScope.projectId = start.projectId;
  snapshot.effectiveScope.machineId = "host";
  const intervals: RunInterval[] = [];
  const transitions: wire.RunTransitionRequest[] = [];
  const releases: wire.SlotRelease[] = [];
  const admissions: wire.TurnMeterRequest[] = [];
  const executions: wire.TurnExecution[] = [];
  const abandonments: wire.TurnAbandonRequest[] = [];
  const commits: wire.TurnCommit[] = [];
  const reports: wire.QuotaTurn[] = [];
  let objective = "work";
  let generation = 0,
    seq = 0,
    committing = false;
  let last: wire.Fence | undefined;
  let live = false;
  /** Control gives nothing to an attempt that was stopped or replaced. A test with a real control fences there. */
  const current = ({ fence }: { fence: wire.Fence }) => {
    if (last && (!live || fence.attemptId !== last.attemptId || fence.generation !== last.generation))
      throw ApplicationFailure.nonRetryable("The attempt is not live", "attempt_superseded");
  };
  let selectedFor: string | undefined;
  const activities = {
    "checkIn.assess.v1": async () => "continue",
    "settings.snapshot.v1": async () => snapshot,
    "releases.resolveRuntime.v1": async ({ trigger }) => {
      if (!(trigger.variant === "provision_session" && trigger.assignmentId === start.assignmentId))
        expect.unreachable();
      selectedFor = trigger.sessionId;
      return {
        variant: "resolved",
        stageRuntimeRef: "runtime",
        runtimeManifestRef: "resolved",
        compatibilityEvidenceRef: "compatible",
        selectionRevision: 2,
      };
    },
    "session.fenceAttempt.v1": async (i) => {
      const attemptId = i.variant === "new_attempt" ? i.attemptId : last?.attemptId;
      if (!attemptId) expect.unreachable();
      last = { runId: i.runId, attemptId, generation: ++generation };
      live = i.variant === "new_attempt";
      return last;
    },
    "session.workerStatus.v1": async (input) => ({ ...input, profiles: [] }),
    "usage.recordQuotaTurn.v1": async (turn) => ({ variant: "accepted", revision: reports.push(turn) }),
    "usage.observe.v1": async () => ({ variant: "accepted", revision: 1 }),
    "session.pollQuota.v1": async ({ provider, providerAccountRef }) => ({
      variant: "observed",
      provider,
      providerAccountRef,
      observedAt: at,
      origin: "rpc",
      windows: [],
      measurementQuality: "reported",
      evidenceRef: "poll",
    }),
    "scheduling.chooseProfile.v1": async (i) => {
      current(i);
      return { ...selected, skipped: [] };
    },
    "usage.quotaState.v1": async () => ({
      ...account,
      schemaVersion: 1,
      revision: 1,
      windows: [],
      observedAt: at,
      freshness: "fresh",
      availability: "available",
      reservation: "none",
      measurementQuality: "reported",
      evidenceRef: "quota",
    }),
    "scheduling.admit.v1": async (i) => {
      current(i);
      return { variant: "granted", reservationIds: ["slot"], generation: 1, hostId: "host" };
    },
    "scheduling.release.v1": async (i) => {
      releases.push(i);
      return { variant: "released" };
    },
    "session.recordAssembly.v1": async ({
      projectId,
      assignmentId,
      sessionId,
      fence,
      provider,
      runtimeManifestRef,
      selectionRevision,
    }) => {
      if (runtimeManifestRef !== "resolved") expect.unreachable();
      if (selectionRevision !== 2) expect.unreachable();
      expect<unknown>(sessionId, "the runtime was selected for another session").toBe(selectedFor);
      return {
        projectId,
        assignmentId,
        sessionId,
        ...fence,
        provider,
        assemblyDigest: digest,
        launchContentDigest: digest,
        authorityCeilingRef: "ceiling",
      };
    },
    "session.provision.v1": async ({ sessionId, runId, attemptId, generation }) => ({
      variant: "ready",
      fence: { runId, attemptId, generation },
      sessionId,
      credentialProbe: "isolated",
      credentialIsolationEvidenceRef: "proof",
      adapterVersion: "v1",
      cliVersion: "v1",
      cliDigest: digest,
      sandboxImageDigest: digest,
      tokenHash: digest,
      nativeResume: true,
    }),
    "session.bindRunToken.v1": async ({ fence }) => fence,
    "session.reserveTurn.v1": async ({ projectId, assignmentId, adoption }) => {
      if (adoption) return adoption.turn;
      const turn = { projectId, assignmentId, logicalTurnSeq: ++seq };
      if (!wire.validateLogicalTurn(turn)) expect.unreachable();
      return turn;
    },
    "messaging.scanMailbox.v1": async () => ({
      pendingDeliveryIds: [],
      wakeupsReissued: 0,
      abandonedStagedRequests: [],
    }),
    "messaging.bindBatch.v1": async ({ logicalTurn, objectiveRef }) => {
      objective = objectiveRef ?? "work";
      return {
        variant: "objective_only",
        logicalTurn,
        batchId: "batch",
        objectiveRef: objective,
        possiblySeen: false,
        refused: [],
      };
    },
    "messaging.present.v1": async ({ batchId }) => ({
      variant: "objective_only",
      batchId,
      objectiveRef: objective,
      possiblySeen: false,
      turnContentDigest,
      stripped: false,
      refused: [],
    }),
    "session.meterTurn.v1": async (request) => {
      admissions.push(request);
      return { logicalTurn: request.logicalTurn, fence: request.fence, decision: "allow" };
    },
    "session.runTurn.v1": async (i) => {
      executions.push(i);
      return completion(i);
    },
    "session.prepareCommit.v1": async ({ logicalTurn, fence, batchId, journalRef }) => ({
      logicalTurn,
      fence,
      batchId,
      journalRef,
      checkpointId: "checkpoint",
      consumedDeliveryIds: [],
      stagedRequestIds: [],
      evidenceIds: [],
      outcomeRef: journalRef,
    }),
    "session.commitTurn.v1": async (i) => {
      committing = true;
      try {
        commits.push(i);
        await hooks.committing?.();
        return {
          logicalTurn: i.logicalTurn,
          checkpointId: i.checkpointId,
          committedFence: i.fence,
          consumedDeliveryIds: [],
          postedMessageIds: [],
          evidenceIds: [],
          labels,
          outcomeRef: i.outcomeRef,
          committedAt: at,
        };
      } finally {
        committing = false;
      }
    },
    "session.abandonTurn.v1": async (i) => {
      if (committing !== false) expect.unreachable();
      abandonments.push(i);
      return { variant: "abandoned", logicalTurn: i.logicalTurn, event: i.event };
    },
    "session.readTurn.v1": async (i) => ({
      ...i,
      askIds: [],
      checkIns: [],
      failureObservations: [],
      turnOutcome: "result",
      resultRef: "result",
    }),
    "session.recordTransition.v1": async (i) => {
      transitions.push(i);
      await hooks.transition?.(i);
      return { runId: i.runId, revision: transitions.length, recordedAt: at };
    },
    "session.teardown.v1": async ({ sessionId }) => ({ sessionId, disposition: "removed" }),
    "context.recordSummary.v1": async () => ({ summaryId: "summary" }),
    "recovery.ingestJournal.v1": async (i) => ({ ...i, status: "complete", entries: [] }),
  } satisfies Partial<AllActivities>;
  const hooks: {
    dataConverter?: WorkerOptions["dataConverter"];
    committing?: () => Promise<void>;
    transition?: (i: wire.RunTransitionRequest) => Promise<void>;
  } = {};
  const fakes: { -readonly [N in keyof AllActivities]?: AllActivities[N] } = activities;
  return {
    start,
    snapshot,
    fakes,
    hooks,
    intervals,
    transitions,
    admissions,
    executions,
    commits,
    abandonments,
    releases,
    reports,
  };
}

function timingSink(intervals: RunInterval[]) {
  return {
    timing: {
      run: {
        fn(_info: unknown, interval: RunInterval) {
          intervals.push(structuredClone(interval));
        },
      },
    },
  };
}

export class Lab {
  env!: TestWorkflowEnvironment;
  bundle!: WorkflowBundleWithSourceMap;
  #replayed!: ReturnType<typeof forReplay>;
  async open() {
    this.env = await TestWorkflowEnvironment.createTimeSkipping();
    const workflowsPath = fileURLToPath(new URL("./test-workflows.ts", import.meta.url));
    this.bundle = await bundleWorkflowCode({
      logger: temporalLog,
      workflowsPath,
      workflowInterceptorModules: [workflowsPath],
      // Every worker parses the source map. Without the sources' text it is much smaller, and still names file and line.
      webpackConfigHook: (config) => ({ ...config, devtool: "inline-nosources-source-map" }),
    });
    this.#replayed = forReplay(this.bundle);
  }
  handle(f: ReturnType<typeof fixture>) {
    return this.env.client.workflow.getHandle(`run/${f.start.runId}`);
  }
  stopHost!: () => void;
  async run(
    f: {
      start: wire.RunStart;
      fakes: Partial<AllActivities>;
      intervals?: RunInterval[];
      hooks?: { dataConverter?: WorkerOptions["dataConverter"] };
      legacyChoice?: boolean;
      replayEachTask?: boolean;
      restartAt?: Promise<void>;
    },
    act?: () => Promise<void>,
    pollHost?: string,
  ) {
    const fakes = (site: "host" | "control") =>
      Object.fromEntries(
        activityNames.flatMap((name) => {
          const fn = f.fakes[name];
          if (!fn || activities[name].execution !== site) return [];
          // Older workers could send a mismatched selection. Exercise the workflow's own checks on those replies.
          if (f.legacyChoice && name === "scheduling.chooseProfile.v1") return [[name, fn]];
          return [[name, wire.implementActivity(name, fn).run]];
        }),
      );
    const options = { connection: this.env.nativeConnection };
    const intervals = f.intervals ?? [];
    const startControl = () =>
      Worker.create({
        ...options,
        activities: fakes("control"),
        sinks: timingSink(intervals),
        ...(f.hooks?.dataConverter && { dataConverter: f.hooks.dataConverter }),
        taskQueue: CONTROL_QUEUE,
        workflowBundle: this.bundle,
        ...(f.replayEachTask && { maxCachedWorkflows: 0 }),
      });
    const host = await Worker.create({ ...options, activities: fakes("host"), taskQueue: hostQueue("host") });
    const workflowId = `run/${f.start.runId}`;
    this.stopHost = () => host.shutdown();
    const poll = pollHost
      ? await Worker.create({ ...options, activities: fakes("host"), taskQueue: hostQueue(pollHost) })
      : undefined;
    const workers = [host, ...(poll ? [poll] : [])];
    const running = Promise.all(workers.map((w) => w.run()));
    try {
      const start = () =>
        this.env.client.workflow.start("session.RunWorkflow.v1", {
          taskQueue: CONTROL_QUEUE,
          workflowId,
          args: [f.start],
          workflowExecutionTimeout: f.start.runId.startsWith("busy-") ? "9 days" : "5 days",
        });
      const first = await startControl();
      const started = f.restartAt
        ? await first.runUntil(async () => {
            const handle = await start();
            await f.restartAt;
            return handle;
          })
        : undefined;
      const control = started ? await startControl() : first;
      return await control.runUntil(async () => {
        const handle = started ?? (await start());
        await act?.();
        const histories = [];
        let result: unknown;
        try {
          result = await handle.result();
        } finally {
          let runId: string | undefined = handle.firstExecutionRunId;
          while (runId) {
            const history = await this.env.client.workflow.getHandle(workflowId, runId).fetchHistory();
            histories.push(history);
            await Worker.runReplayHistory(
              { workflowBundle: this.#replayed, sinks: timingSink(intervals) },
              history,
              workflowId,
            );
            runId =
              history.events?.at(-1)?.workflowExecutionContinuedAsNewEventAttributes?.newExecutionRunId ?? undefined;
          }
        }
        if (!wire.validateRunOutcome(result)) expect.unreachable();
        return { result, histories };
      });
    } finally {
      for (const w of workers) if (w.getState() === "RUNNING") w.shutdown();
      await running;
    }
  }
}

export const lab = new Lab();

/** For a run that continues as new: the test server can stop skipping time after that. */
export async function ownLab() {
  const own = new Lab();
  await own.open();
  onTestFinished(() => own.env.teardown());
  return own;
}

export type Fixture = ReturnType<typeof fixture>;

export type History = Awaited<ReturnType<ReturnType<Lab["handle"]>["fetchHistory"]>>;

export const summarySchedules = ({ events }: History) =>
  (events ?? []).filter(
    (e) => e.activityTaskScheduledEventAttributes?.activityType?.name === "context.recordSummary.v1",
  );

export async function assertNoSummary(f: Fixture) {
  if (summarySchedules(await lab.handle(f).fetchHistory()).length !== 0) expect.unreachable();
}

export function command(f: Fixture, kind: RunCommandSignal["kind"]) {
  return lab.handle(f).signal("session.runCommand.v1", { kind, projectId, commandKey: crypto.randomUUID() });
}

export const states = (f: Fixture) => f.transitions.map((i) => i.toState);

export function keepWorking(f: Fixture, turnOutcome: "continue" | "approval_requested" = "continue") {
  f.fakes["session.runTurn.v1"] = async (i) => completion(i, turnOutcome);
  f.fakes["session.readTurn.v1"] = async (i) => ({
    ...i,
    turnOutcome,
    ...(turnOutcome === "approval_requested" ? { approvalId: "approval-1" } : {}),
    askIds: [],
    failureObservations: [],
    checkIns: [],
  });
}

export function readyProfile(profileId: string = selected.profileId, providerAccountRef = "account", pollQuota = true) {
  return {
    variant: "ready",
    profileId,
    provider: selected.provider,
    providerAccountRef,
    adapterVersion: "v1",
    cliVersion: "v1",
    pollQuota,
    cliDigest: turnContentDigest,
    configDigest: turnContentDigest,
  } as const;
}

export function pollable(f: Fixture) {
  f.fakes["session.workerStatus.v1"] = async (input) => ({ ...input, profiles: [readyProfile()] });
}

export function roleRun(f: Fixture) {
  const { provider, profileId, ...base } = f.start;
  let checks = 0;
  f.fakes["session.workerStatus.v1"] = async (input) => ({
    ...input,
    profiles: [{ ...readyProfile(profileId, "account", false), cliVersion: `v${++checks}` }],
  });
  return { start: { ...base, role: "lead" }, fakes: f.fakes };
}

export function askFirst(f: Fixture) {
  f.fakes["session.runTurn.v1"] = async (i) =>
    completion(i, i.logicalTurn.logicalTurnSeq === 1 ? "waiting_for" : "result");
  f.fakes["session.readTurn.v1"] = async (i) => ({
    ...i,
    turnOutcome: i.logicalTurn.logicalTurnSeq === 1 ? "waiting_for" : "result",
    askIds: i.logicalTurn.logicalTurnSeq === 1 ? ["ask"] : [],
    failureObservations: [],
    checkIns: [],
    ...(i.logicalTurn.logicalTurnSeq === 2 ? { resultRef: "result" } : {}),
  });
}

export function loseTurn(
  f: Fixture,
  sealed?: boolean,
  { beforeInput, finishAt = 1 }: { beforeInput?: boolean; finishAt?: number } = {},
) {
  let lost: TurnExecution | undefined;
  f.fakes["session.runTurn.v1"] = async (i) => {
    f.executions.push(i);
    if (lost) return completion(i, i.logicalTurn.logicalTurnSeq < finishAt ? "continue" : "result");
    lost = i;
    throw ApplicationFailure.nonRetryable("lost", "turn_lost", {
      kind: "process_killed",
      errorClass: "transient",
      submissionPhase: beforeInput ? "before_input" : "submitted",
      reason: "lost",
    });
  };
  f.fakes["session.readJournal.v1"] = async ({ projectId, runId, logicalTurn }) => {
    if (!lost) expect.unreachable();
    if (sealed === undefined) return { variant: "missing", projectId, runId, logicalTurn };
    const result = completion(lost);
    return {
      variant: "found",
      projectId,
      runId,
      logicalTurn,
      fence: lost.fence,
      batchId: lost.batchId,
      journalId: result.journalRef,
      digest: result.journalDigest,
      ...(sealed ? { phase: "completed", result } : { phase: "started", resumeRef: "native" }),
    };
  };
}

export function limitTurn(f: Fixture) {
  f.fakes["session.runTurn.v1"] = async (i) => {
    f.executions.push(i);
    return f.executions.length === 1
      ? { variant: "limit_hit", kind: "rate", logicalTurn: i.logicalTurn, fence: i.fence }
      : completion(i);
  };
  f.fakes["usage.observe.v1"] = async () => ({ variant: "accepted", revision: 1 });
}

/** The first turn works until a journal read or a teardown ends it on the host. `begun` runs while it works. */
export function endTurnByStop(f: Fixture, begun: () => Promise<void>, loss = "stopped") {
  const ended = Promise.withResolvers<void>();
  f.fakes["session.runTurn.v1"] = async (i) => {
    f.executions.push(i);
    if (f.executions.length > 1) return completion(i);
    await begun();
    await ended.promise;
    throw ApplicationFailure.nonRetryable("the turn was stopped", "CANCELLED");
  };
  const teardown = f.fakes["session.teardown.v1"];
  if (!teardown) expect.unreachable();
  f.fakes["session.teardown.v1"] = async (i) => {
    ended.resolve();
    return teardown(i);
  };
  f.fakes["session.readJournal.v1"] = async ({ projectId, runId, logicalTurn }) => {
    const [first] = f.executions;
    if (!first) expect.unreachable();
    ended.resolve();
    const { journalRef: journalId, journalDigest: digest } = completion(first);
    const { fence, batchId } = first;
    return {
      ...{ variant: "found", projectId, runId, logicalTurn, fence, batchId, journalId, digest, phase: "lost" },
      loss: { kind: "runtime_error", errorClass: "fatal", submissionPhase: "unknown", reason: loss },
    } as const;
  };
  return ended;
}

export function winner(f: Fixture, outcome: "continue" | "approval_requested" | "waiting_for" = "continue") {
  f.fakes["session.abandonTurn.v1"] = async ({ logicalTurn }) => ({
    variant: "already_committed",
    logicalTurn,
    checkpointId: "winner",
  });
  f.fakes["session.readTurn.v1"] = async (i) => ({
    ...i,
    checkIns: [],
    failureObservations: [],
    turnOutcome: i.checkpointId === "winner" ? outcome : "result",
    ...(i.checkpointId === "winner" && outcome === "approval_requested" ? { approvalId: "approval-1" } : {}),
    askIds: i.checkpointId === "winner" && outcome === "waiting_for" ? ["ask"] : [],
    ...(i.logicalTurn.logicalTurnSeq > 1 ? { resultRef: "result" } : {}),
  });
}

export function denyFirst(f: Fixture) {
  const present = f.fakes["messaging.present.v1"];
  if (!present) expect.unreachable();
  f.fakes["messaging.present.v1"] = async (i) =>
    i.logicalTurn.logicalTurnSeq === 1 ? { variant: "nothing_presented", batchId: i.batchId, refused: [] } : present(i);
}

export function nonNative(f: Fixture) {
  const provision = f.fakes["session.provision.v1"];
  if (!provision) expect.unreachable();
  f.fakes["session.provision.v1"] = async (i) => ({ ...(await provision(i)), nativeResume: false });
}

/** A turn that works until the run asks for its journal, which then says how the turn ended. Gives what was asked. */
export function cutOff(
  f: Fixture,
  journal: "shown" | "lost" | "started" | "missing" | "unreadable",
  ends: () => Promise<void>,
) {
  const read = Promise.withResolvers<void>();
  const asked: string[] = [];
  f.fakes["session.runTurn.v1"] = async (i) => {
    f.executions.push(i);
    if (f.executions.length > 1) return completion(i);
    await ends();
    // A run that never asks ends its turn all the same, so the test fails and doesn't hang.
    await Promise.race([read.promise, setTimeout(5_000, undefined, { ref: false })]);
    throw new CancelledFailure("cut off");
  };
  f.fakes["session.readJournal.v1"] = async ({ projectId, runId, logicalTurn, originalAttemptId, fence }) => {
    const [cut] = f.executions;
    if (!cut) expect.unreachable();
    asked.push(f.abandonments.length ? "after the turn was given up" : "while control answers for it");
    expect([originalAttemptId, fence]).toStrictEqual([cut.fence.attemptId, cut.fence]);
    read.resolve();
    if (journal === "unreadable") throw ApplicationFailure.nonRetryable("unreadable", "journal_unavailable");
    if (journal === "missing") return { variant: "missing", projectId, runId, logicalTurn };
    const { journalRef: journalId, journalDigest: digest } = completion(cut);
    const { batchId } = cut;
    const found = {
      variant: "found",
      projectId,
      runId,
      logicalTurn,
      fence: cut.fence,
      batchId,
      journalId,
      digest,
    } as const;
    if (journal === "started") return { ...found, phase: "started" };
    const reason = journal === "shown" ? "protected_value_shown" : "interrupted";
    const loss = { kind: "runtime_error", errorClass: "fatal", submissionPhase: "unknown", reason } as const;
    return { ...found, phase: "lost", loss };
  };
  return asked;
}

/** Every fence that was stored. */
export function fencesOf(f: Fixture) {
  const stored: string[] = [];
  const fence = f.fakes["session.fenceAttempt.v1"];
  f.fakes["session.fenceAttempt.v1"] = async (i) => {
    if (!fence) expect.unreachable();
    const next = await fence(i);
    stored.push(i.variant);
    return next;
  };
  return stored;
}

export const giveUp = (f: Fixture) =>
  lab.handle(f).signal("session.runCommand.v1", { kind: "cancel", projectId, causeRef: "stage_time_over" });

export function refuseHost(f: ReturnType<typeof fixture>) {
  f.fakes["session.provision.v1"] = async () => {
    throw ApplicationFailure.nonRetryable("host unavailable", "unavailable");
  };
}

export function gate(f: Fixture, triggerId: string, action: "offer" | "release" | "advice") {
  const base = { projectId, assignmentId: f.start.assignmentId, triggerId };
  return lab
    .handle(f)
    .signal(
      "session.checkInGate.v1",
      action === "offer"
        ? { ...base, variant: "offer", offerRef: `collect-${triggerId}`, collectUntil: "2099-01-01T00:00:00.000Z" }
        : { ...base, variant: "release", ...(action === "advice" ? { advice: { switchApproach: true } } : {}) },
    );
}

export function parent(count: number, on = lab) {
  return on.env.client.workflow.start("Inbox", { workflowId: "wi/item", taskQueue: "control", args: [count] });
}

/**
 * Waits for its messages. Do this while `lab.run` works: the inbox needs the run's worker. The server can give its first
 * task to a worker that just stopped, and offers it again only after ten seconds. By then the run can be over.
 */
export async function received(inbox: Awaited<ReturnType<typeof parent>>) {
  await inbox.result();
}

/** The run failed, and its first cause carries this code and message. */
/** How a run ended whose lost turn left no journal, so that it can't show that work may go on without it. */
export async function unproven(f: Fixture, during?: () => Promise<void>): Promise<unknown> {
  let details: unknown[] = [];
  await expect(lab.run(f, during)).rejects.toThrow(
    expect.toSatisfy((error) => {
      for (let e = error; e instanceof Error; e = e.cause)
        if (e instanceof ApplicationFailure && e.type === "run_end_unproven") details = e.details ?? [];
      return details.length === 1;
    }),
  );
  return details[0];
}

export function endedWith(type: string, message: RegExp, nonRetryable?: true) {
  return (error: unknown) => {
    if (!(error instanceof Error && error.name === "WorkflowFailedError")) expect.unreachable(String(error));
    let cause: unknown = error;
    while (cause instanceof Error && cause.cause) cause = cause.cause;
    if (!(cause instanceof ApplicationFailure)) expect.unreachable(String(cause));
    if (cause.type !== type) expect.unreachable();
    expect(cause.message).toMatch(message);
    if (nonRetryable) if (cause.nonRetryable !== true) expect.unreachable();
    return true;
  };
}

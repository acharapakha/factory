import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as wire from "@acharapakha/factory-contracts";
import {
  type AllActivities,
  activities,
  activityNames,
  CONTROL_QUEUE,
  hostQueue,
} from "@acharapakha/factory-contracts/temporal";
import type { RunInterval } from "@acharapakha/factory-features/session/workflows";
import { temporalLog } from "@acharapakha/factory-testkit/temporal-log";
import { TestWorkflowEnvironment } from "@temporalio/testing";
import { bundleWorkflowCode, Worker, type WorkerOptions, type WorkflowBundleWithSourceMap } from "@temporalio/worker";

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
  assert.ok(wire.validateRunStart(start));
  const snapshot: unknown = JSON.parse(
    readFileSync(
      new URL("../../../contracts/fixtures/valid/settings/SettingsSnapshotResult/machine.json", import.meta.url),
      "utf8",
    ),
  ).value;
  assert.ok(wire.validateSettingsSnapshotResult(snapshot));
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
  let selectedFor: string | undefined;
  const activities = {
    "checkIn.assess.v1": async () => "continue",
    "settings.snapshot.v1": async () => snapshot,
    "releases.resolveRuntime.v1": async ({ trigger }) => {
      assert.ok(trigger.variant === "provision_session" && trigger.assignmentId === start.assignmentId);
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
      assert.ok(attemptId);
      last = { runId: i.runId, attemptId, generation: ++generation };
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
    "scheduling.chooseProfile.v1": async () => ({ ...selected, skipped: [] }),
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
    "scheduling.admit.v1": async () => ({
      variant: "granted",
      reservationIds: ["slot"],
      generation: 1,
      hostId: "host",
    }),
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
      assert.equal(runtimeManifestRef, "resolved");
      assert.equal(selectionRevision, 2);
      assert.equal(sessionId, selectedFor, "the runtime was selected for another session");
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
      assert.ok(wire.validateLogicalTurn(turn));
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
      assert.equal(committing, false);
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

/**
 * The bundle with an empty source map, for a replay. A replay runs in the test's own thread, where each one that meets
 * an error keeps the parsed map for good. With the whole map, some 75 of them fill the 4 GiB that the parser can have.
 */
function forReplay({ code }: WorkflowBundleWithSourceMap) {
  const map = { version: 3, file: "replay.js", sources: [], names: [], mappings: "" };
  const at = code.lastIndexOf("\n//# sourceMappingURL=");
  assert.ok(at > 0, "the bundle has no inline source map");
  const inline = Buffer.from(JSON.stringify(map)).toString("base64");
  return { code: `${code.slice(0, at)}\n//# sourceMappingURL=data:application/json;charset=utf-8;base64,${inline}` };
}

export function timingSink(intervals: RunInterval[]) {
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
    const control = await Worker.create({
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
      return await control.runUntil(async () => {
        const handle = await this.env.client.workflow.start("session.RunWorkflow.v1", {
          taskQueue: CONTROL_QUEUE,
          workflowId,
          args: [f.start],
          workflowExecutionTimeout: f.start.runId.startsWith("busy-") ? "9 days" : "5 days",
        });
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
        assert.ok(wire.validateRunOutcome(result));
        return { result, histories };
      });
    } finally {
      for (const w of workers) if (w.getState() === "RUNNING") w.shutdown();
      await running;
    }
  }
}

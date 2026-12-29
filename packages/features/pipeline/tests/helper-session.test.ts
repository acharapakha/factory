import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { fileURLToPath } from "node:url";
import type { AssemblyRequest, DelegationProgress, Fence, RequestIdentity } from "@acharapakha/factory-contracts";
import { CONTROL_QUEUE, hostQueue } from "@acharapakha/factory-contracts/temporal";
import { aLogicalTurn, aTurnCommit } from "@acharapakha/factory-testkit";
import { contractChecked, type Fakes } from "./contract-checks.ts";
import { AT, DIGEST, Lab, PROJECT, resolved, SETTINGS, stage, task } from "./harness.ts";

let lab: Lab;

const exact = { provider: "codex", profileId: "default" };
const account = { provider: exact.provider, providerAccountRef: "account" };
const hostId = "host";
const head = "b".repeat(40);
const labels = { untrusted: false, sensitive: false, uSources: [], sSources: [] };

// The real parent and children share the worker's bundle. Only activities stand in for storage and the host.
function sessions(exhausted: boolean) {
  const snapshot = structuredClone(SETTINGS);
  for (const ref of [snapshot.snapshotRef, ...snapshot.layerRevisionRefs, snapshot.effectiveScope])
    ref.projectId = PROJECT;
  snapshot.effectiveScope.machineId = hostId;
  const assemblies: AssemblyRequest[] = [];
  const commits: (string | undefined)[] = [];
  let fence: Fence;
  let stagedRequests: RequestIdentity[] = [];
  let seq = 0;
  let journal = "";
  // The only place there is. A run that waits keeps it until it gives it back or has ended, as in storage.
  let place: string | undefined;
  const refused: string[] = [];
  const current = () => assemblies.at(-1)?.delegation;
  const objective = {
    variant: "objective_only" as const,
    batchId: "batch",
    objectiveRef: "work",
    possiblySeen: false,
    refused: [],
  };
  const control: Fakes = {
    "settings.snapshot.v1": async () => snapshot,
    "session.fenceAttempt.v1": async (i) => {
      fence =
        i.variant === "new_attempt"
          ? { runId: i.runId, attemptId: i.attemptId, generation: 1 }
          : { ...fence, generation: fence.generation + 1 };
      return fence;
    },
    "releases.resolveRuntime.v1": async () => resolved("runtime", 1),
    "scheduling.chooseProfile.v1": async () => ({ variant: "selected", ...exact, ...account, skipped: [] }),
    "usage.quotaState.v1": async () => ({
      ...account,
      schemaVersion: 1,
      revision: 1,
      windows: [],
      observedAt: AT,
      freshness: "fresh",
      availability: "available",
      reservation: "none",
      measurementQuality: "reported",
      evidenceRef: "quota",
    }),
    "scheduling.admit.v1": async ({ runId }) => {
      const part = current();
      if (assemblies.at(-1)?.fence.runId === runId && part?.variant === "helper") {
        if (exhausted) return { variant: "binding_exhausted", hostId, providerAccountRef: "account" };
        if (part.partIndex === 2) return { variant: "unavailable", reason: "no_slot" };
      }
      if (place !== undefined && place !== runId) {
        refused.push(runId);
        return { variant: "unavailable", reason: "no_slot" };
      }
      place = runId;
      return { variant: "granted", reservationIds: ["slot"], generation: 1, hostId };
    },
    "scheduling.release.v1": async ({ runId, reason }) => {
      if (place === runId && (reason === "ended" || reason === "interrupted")) place = undefined;
      return { variant: "released" };
    },
    "session.recordAssembly.v1": async (input) => {
      assemblies.push(input);
      const { projectId, assignmentId, sessionId, provider, fence } = input;
      return {
        projectId,
        assignmentId,
        sessionId,
        provider,
        ...fence,
        assemblyDigest: DIGEST,
        launchContentDigest: DIGEST,
        authorityCeilingRef: "ceiling",
      };
    },
    "session.bindRunToken.v1": async ({ fence }) => fence,
    "session.reserveTurn.v1": async ({ projectId, assignmentId }) =>
      aLogicalTurn({ projectId, assignmentId, logicalTurnSeq: ++seq }),
    "messaging.scanMailbox.v1": async () => ({
      pendingDeliveryIds: [],
      wakeupsReissued: 0,
      abandonedStagedRequests: [],
    }),
    "messaging.bindBatch.v1": async ({ logicalTurn }) => ({ ...objective, logicalTurn }),
    "messaging.present.v1": async () => ({ ...objective, turnContentDigest: DIGEST, stripped: false }),
    "session.meterTurn.v1": async ({ logicalTurn, fence }) => ({ logicalTurn, fence, decision: "allow" }),
    "session.prepareCommit.v1": async ({ logicalTurn, fence, batchId, journalRef }) =>
      aTurnCommit({
        logicalTurn,
        fence,
        batchId,
        journalRef,
        stagedRequestIds: stagedRequests,
        outcomeRef: journalRef,
      }),
    "session.commitTurn.v1": async (i) => ({
      logicalTurn: i.logicalTurn,
      checkpointId: i.checkpointId,
      committedFence: i.fence,
      consumedDeliveryIds: [],
      postedMessageIds: [],
      evidenceIds: [],
      labels,
      outcomeRef: i.outcomeRef,
      committedAt: AT,
    }),
    "usage.recordQuotaTurn.v1": async () => ({ variant: "accepted", revision: 1 }),
    "session.readTurn.v1": async (i) => ({
      ...i,
      askIds: [],
      checkIns: [],
      failureObservations: [],
      turnOutcome: "result",
      resultRef: journal,
    }),
    "session.recordTransition.v1": async ({ runId, effectSeq, toState }) => {
      if (place === runId && ["completed", "failed", "superseded", "cancelled"].includes(toState)) place = undefined;
      return { runId, revision: effectSeq, recordedAt: AT };
    },
    "context.recordSummary.v1": async () => ({ summaryId: "summary" }),
  };
  const host: Fakes = {
    "session.workerStatus.v1": async (input) => ({ ...input, profiles: [] }),
    "session.provision.v1": async ({ sessionId, runId, attemptId, generation }) => ({
      variant: "ready",
      fence: { runId, attemptId, generation },
      sessionId,
      credentialProbe: "isolated",
      credentialIsolationEvidenceRef: "proof",
      adapterVersion: "v1",
      cliVersion: "v1",
      cliDigest: DIGEST,
      sandboxImageDigest: DIGEST,
      tokenHash: DIGEST,
      nativeResume: true,
    }),
    "session.runTurn.v1": async ({ logicalTurn, fence }) => {
      const role = current();
      journal = `journal-${fence.runId}`;
      stagedRequests = assemblies.length === 1 ? [{ logicalTurn, publicationSlot: 1 }] : [];
      const wipCommit =
        role?.variant === "helper" && role.partIndex === 0
          ? head
          : role?.variant === "closing"
            ? commits.find(Boolean)
            : undefined;
      commits.push(wipCommit);
      return {
        variant: "completed",
        logicalTurn,
        fence,
        journalRef: journal,
        journalDigest: DIGEST,
        consumedDeliveryIds: [],
        stagedRequests,
        failureObservations: [],
        stopReason: "end",
        turnOutcome: "result",
        usageRef: "usage",
        ...(wipCommit && { wipCommit }),
      };
    },
    "session.teardown.v1": async ({ sessionId }) => ({ sessionId, disposition: "removed" }),
  };
  return { control, host, assemblies, commits, refused };
}

describe("helper session", () => {
  beforeAll(async () => {
    lab = await Lab.open(fileURLToPath(new URL("../../../../apps/worker/src/bindings/workflows.ts", import.meta.url)));
  });

  afterAll(() => lab.env.teardown());

  for (const exhausted of [false, true]) {
    it(
      exhausted
        ? "an exhausted helper fails its part without changing provider"
        : "one writer adopts the commit after a report and a timeout",
      async () => {
        const { control, host, assemblies, commits, refused } = sessions(exhausted);
        const worker = (taskQueue: string, activities: Fakes) =>
          lab.env.worker({
            taskQueue,
            activities: contractChecked(activities),
          });
        const controlWorker = worker(CONTROL_QUEUE, control);
        const hostWorker = worker(hostQueue(hostId), host);
        const parts: DelegationProgress["part"][] = [];
        const given = {
          helpers: () => true,
          stagePlans: { implement: { ...stage(task("writer")), timeLimitMs: 3600000 }, review: stage(task("review")) },
        };
        const count = exhausted ? 1 : 3;
        const pipeline: Fakes = {
          "pipeline.advanceDelegation.v1": async ({ round, part }) => {
            if (part) parts.push(part);
            else if (round) return { variant: "done" };
            if (parts.length === count) return { variant: "closing", ...exact };
            return { variant: "helper", ...exact, index: parts.length, count, timeLimitMs: 60000 };
          },
        };
        const run = () =>
          lab.item(given, pipeline, async (item) => {
            if ((await item.result()).item.tag !== "closed") expect.unreachable();
            // The last run is the review that lets this ticket have helpers.
            const all = await item.runStarts();
            const starts = all.slice(0, -1);
            expect(refused, "the run before still had the only place").toStrictEqual([]);
            if (all.at(-1)?.assignmentId !== "review") expect.unreachable();
            const parentRunId = starts[0]?.runId;
            const expected = [
              undefined,
              ...Array.from({ length: count }, (_, partIndex) => ({ variant: "helper", partIndex, parentRunId })),
              { variant: "closing", parentRunId },
            ];
            expect<unknown>(starts.map((s) => s.delegation)).toStrictEqual(expected);
            expect<unknown>(starts.map((s) => s.assignmentId)).toStrictEqual([
              "writer",
              ...Array.from({ length: count }, (_, i) => `helper-${parentRunId}-${i}`),
              "writer",
            ]);
            expect<unknown>(assemblies.slice(0, -1).map((a) => a.delegation)).toStrictEqual(expected);
            expect(assemblies.map((a) => a.fence.runId)).toStrictEqual(all.map((s) => s.runId));
            if (!starts.every((s) => !s.role && s.provider === exact.provider && s.profileId === exact.profileId))
              expect.unreachable();
            expect(parts.map((p) => p?.outcome)).toStrictEqual(exhausted ? ["failed"] : ["done", "done", "time_up"]);
            if (!exhausted) expect(commits.slice(0, -1)).toStrictEqual([undefined, head, undefined, head]);
            const client = lab.env.client.workflow;
            const history = await client.getHandle(`wi/${item.itemId}`).fetchHistory();
            const order = history.events?.flatMap((e) =>
              e.startChildWorkflowExecutionInitiatedEventAttributes
                ? ["start"]
                : e.childWorkflowExecutionCompletedEventAttributes
                  ? ["end"]
                  : [],
            );
            expect(order).toStrictEqual(all.flatMap(() => ["start", "end"]));
            for (const { runId } of starts) {
              const id = `run/${runId}`;
              const outcome: unknown = await client.getHandle(id).result();
              expect(outcome).toMatchObject(
                runId === parts.at(-1)?.runId
                  ? exhausted
                    ? { variant: "superseded", cause: "failover_decided" }
                    : { variant: "cancelled" }
                  : { variant: "completed", resultRef: `journal-${runId}` },
              );
            }
          });
        await controlWorker.runUntil(() => hostWorker.runUntil(run));
      },
    );
  }
});

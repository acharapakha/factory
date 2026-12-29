import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { aLogicalTurn, aTurnCommit, criticalFindings } from "@acharapakha/factory-testkit";
import { standInFor } from "@acharapakha/factory-testkit-processes";
import { criticalRefusal } from "../apps/cli/src/critical.ts";
import { readFrames } from "../packages/connectors/runtime-claude/src/frames.ts";
import { digest } from "../packages/contracts/src/digest.ts";
import type { AssemblyRequest, DelegationProgress, Fence, RequestIdentity } from "../packages/contracts/src/index.ts";
import { CONTROL_QUEUE, hostQueue } from "../packages/contracts/src/temporal.ts";
import { usageLines } from "../packages/contracts/src/words/usage-text.ts";
import {
  type DelegationEvent,
  type DelegationState,
  delegationDefaults,
  delegationTransition,
} from "../packages/domain/work/src/index.ts";
import { hitLines } from "../packages/features/human-desk/src/api/mark.ts";
import { ApplicationFailure, Context } from "../packages/features/node_modules/@temporalio/activity/lib/index.js";
import { readHelperResult } from "../packages/features/pipeline/src/activities/delegation.ts";
import { codeHost } from "../packages/features/pipeline/tests/code-host.ts";
import { contractChecked, type Fakes } from "../packages/features/pipeline/tests/contract-checks.ts";
import {
  AT,
  DIGEST,
  Lab,
  PROJECT,
  resolved,
  SETTINGS,
  SHIP,
  shipPlan,
  shippedType,
  stage,
  task,
} from "../packages/features/pipeline/tests/harness.ts";
import { checkPush } from "../packages/features/session/src/activities/host/push.ts";

let lab: Lab;

const cases = {
  replay: "losing the worker's replies after the request and second seal repeats no work",
  restart: "two helpers deliver one change despite worker deaths during helper two and closing",
  scope: "a foreign edit is discarded and a report without a commit reaches the writer",
  timeout: "the helper deadline ends a silent agent and the writer delivers the earlier work",
  cancel: "cancelling during helper two leaves the same host free for an ordinary ticket",
  limit: "asking for five helpers returns the limit and the writer delivers alone",
} as const;
type Scenario = keyof typeof cases;

const exact = { provider: "codex", profileId: "default" };
const account = { provider: exact.provider, providerAccountRef: "account" };
const hostId = "host";
const head = "1".repeat(40);
const farewell = "2".repeat(40);
const scopeLoss = {
  kind: "runtime_error",
  errorClass: "fatal",
  submissionPhase: "unknown",
  reason: "out_of_scope",
} as const;
const labels = { untrusted: false, sensitive: false, uSources: [], sSources: [] };

// The real parent and children share the worker's bundle. Only activities stand in for storage and the host.
function refusesCriticalApproval(review: "missing" | "objection") {
  const absent = review === "missing";
  const hits = criticalFindings({
    labels,
    findings: [
      {
        findingId: "review-finding",
        rule: "O9",
        effect: "asks_owner",
        code: absent ? "abstention" : "unfavourable",
        subjects: [],
        subjectCount: 0,
        evidenceRefs: [],
      },
    ],
    ownSources: [],
    ticketNamed: [],
    takenBack: false,
    sentBack: false,
    commands: [],
    answered: [],
    privatePaths: [],
  });
  const mark = { state: "critical", hits } as const;
  expect(criticalRefusal(mark)).toMatchObject({ status: "refused", code: "approval_critical" });
  expect(hitLines({ state: "critical", mark: { hits } }, JSON.stringify).join("\n")).toMatch(
    absent ? /missing_review:/ : /review_objection:/,
  );
}

function tokenLine(completedTurns: readonly string[]) {
  const frames = completedTurns.flatMap((session_id) =>
    readFrames(
      JSON.stringify({
        type: "result",
        session_id,
        subtype: "success",
        is_error: false,
        usage: { input_tokens: 10, cache_creation_input_tokens: 5, cache_read_input_tokens: 1000, output_tokens: 20 },
      }),
      session_id,
    ),
  );
  const totals = { new_input_tokens: 0, cached_input_tokens: 0, output_tokens: 0, turns: 0 };
  for (const frame of frames) {
    if (frame.kind !== "result") expect.unreachable();
    const { inputTokens, cachedTokens, outputTokens } = frame.usage;
    if (inputTokens === undefined || cachedTokens === undefined || outputTokens === undefined) expect.unreachable();
    totals.new_input_tokens += inputTokens - cachedTokens;
    totals.cached_input_tokens += cachedTokens;
    totals.output_tokens += outputTokens;
    totals.turns++;
  }
  return usageLines({ quantitiesByUnit: Object.entries(totals).map(([unit, quantity]) => ({ unit, quantity })) });
}

// The mirror needs empty scratch directories. All repository objects and command replies are in memory.
async function refuseForeignEdit() {
  const scratch = await mkdtemp(join(tmpdir(), "factory-helper-scope-"));
  const edited = "3".repeat(40);
  const oldBlob = "4".repeat(40);
  const newBlob = "5".repeat(40);
  const path = "greeting.txt";
  standInFor({
    git: ({ args }) => {
      const [command, argument] = args.slice(10);
      switch (command) {
        case "init":
        case "pack-objects":
        case "fsck":
        case "merge-base":
          return {};
        case "cat-file":
          if (argument === "-t") return { stdout: "commit\n" };
          if (argument === "commit") return { stdout: "Replace the greeting\n" };
          if (argument === "blob") return { stdout: "Unwanted greeting\n" };
          break;
        case "rev-list":
          return { stdout: `${edited} ${head}\n` };
        case "diff":
          return {
            stdout: args.includes("--raw")
              ? `:100644 100644 ${oldBlob} ${newBlob} M\0${path}\0` + `1\t1\t${path}\0`
              : "diff --git a/greeting.txt b/greeting.txt\n-Hello, world\n+Unwanted greeting\n",
          };
        case "hash-object":
          return { stdout: `${"6".repeat(40)}\n` };
        case "ls-tree":
          return { stdout: `100644 blob ${newBlob}\t${path}\0` };
      }
      return expect.unreachable(JSON.stringify(args));
    },
  });
  try {
    await mkdir(join(scratch, ".git", "objects"), { recursive: true });
    const checked = await checkPush(
      {
        projectId: PROJECT,
        store: {
          list: async () => ({ ok: true, value: [] }),
          get: async () => expect.unreachable("no stored secret was listed"),
        },
        activeValues: () => ({ provider: [], rotated: [], runToken: Buffer.from("helper-run-token-canary") }),
        scanner: { scan: async () => ({ ok: true, value: [] }) },
        quarantine: async () => expect.unreachable("the foreign edit has no protected value"),
        contain: async () => expect.unreachable("the foreign edit has no protected value"),
        stage: async () => expect.unreachable("the foreign edit must never be staged"),
      },
      {
        runPath: scratch,
        mirrorPath: join(scratch, "mirror"),
        repository: "example/greeting",
        baseRevision: head,
        headRevision: edited,
        sourceBranch: "factory/helper",
        branch: "factory/ticket",
        labels,
        diffRef: "diff-foreign",
        protectedPaths: [".github/workflows/**"],
        maskedPaths: [],
        amendedTests: [],
        contractTests: [],
        poc: [],
        scope: { startHead: head, allowedPaths: ["farewell.txt"] },
      },
    );
    expect(checked).toStrictEqual({ ok: false, error: { kind: "out_of_scope" } });
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

function sessions(scenario: Scenario, ordinary: boolean, slot: { holder?: string }) {
  const snapshot = structuredClone(SETTINGS);
  for (const ref of [snapshot.snapshotRef, ...snapshot.layerRevisionRefs, snapshot.effectiveScope])
    ref.projectId = PROJECT;
  snapshot.effectiveScope.machineId = hostId;
  const assemblies: AssemblyRequest[] = [];
  const turns: string[] = [];
  const reports = new Map<string, string>();
  const revisions = new Map<string, string>();
  const files = { "greeting.txt": "Hello", "farewell.txt": "Bye" };
  const snapshots = new Map<string, Readonly<typeof files>>();
  let closingHead: string | undefined;
  const second = Promise.withResolvers<void>();
  const closing = Promise.withResolvers<void>();
  const resumeSecond = Promise.withResolvers<void>();
  const resumeClosing = Promise.withResolvers<void>();
  let teardownCount = 0;
  let heartbeat: (() => void) | undefined;
  let fence: Fence;
  let stagedRequests: RequestIdentity[] = [];
  let seq = 0;
  let journal = "";
  // The only place there is. A run that waits keeps it until it gives it back or has ended, as in storage.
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
          ? {
              runId: i.runId,
              attemptId: i.attemptId,
              generation: (fence?.runId === i.runId ? fence.generation : 0) + 1,
            }
          : { ...fence, generation: fence.generation + 1 };
      return fence;
    },
    "releases.resolveRuntime.v1": async () => resolved("runtime", 1),
    "scheduling.chooseProfile.v1": async (request) =>
      "role" in request && request.role === "validator"
        ? { variant: "no_eligible_profile", skipped: [] }
        : { variant: "selected", ...exact, ...account, skipped: [] },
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
      if (slot.holder !== undefined && slot.holder !== runId) {
        refused.push(runId);
        return { variant: "unavailable", reason: "no_slot" };
      }
      slot.holder = runId;
      return { variant: "granted", reservationIds: ["slot"], generation: 1, hostId };
    },
    "scheduling.release.v1": async ({ runId, reason }) => {
      if (slot.holder === runId && (reason === "ended" || reason === "interrupted")) delete slot.holder;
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
      if (slot.holder === runId && ["completed", "failed", "superseded", "cancelled"].includes(toState))
        delete slot.holder;
      return { runId, revision: effectSeq, recordedAt: AT };
    },
    "session.abandonTurn.v1": async ({ logicalTurn, event }) => ({ variant: "abandoned", logicalTurn, event }),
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
      const { runId } = fence;
      const name =
        ordinary && turns.length === 0
          ? "ordinary"
          : role?.variant === "helper"
            ? `helper ${role.partIndex + 1}`
            : (role?.variant ?? (turns.length === 0 ? "writer" : "review"));
      turns.push(name);
      if (name === "helper 2") {
        expect(snapshots.get(head)?.["greeting.txt"]).toBe("Hello, world");
        const activity = Context.current();
        heartbeat = () => activity.heartbeat();
        second.resolve();
        if (scenario === "restart") await resumeSecond.promise;
        if (scenario === "cancel" || scenario === "timeout") await lab.env.skipUntil(activity.cancelled);
        if (scenario === "scope") {
          await refuseForeignEdit();
          throw ApplicationFailure.nonRetryable("Foreign edit", "turn_lost", scopeLoss);
        }
      }
      if (name === "closing") {
        closingHead = [...revisions.values()].at(-1);
        closing.resolve();
        if (scenario === "restart") await resumeClosing.promise;
      }
      journal = `journal-${runId}`;
      stagedRequests = name === "writer" ? [{ logicalTurn, publicationSlot: 1 }] : [];
      const wipCommit =
        name === "helper 1" || name === "alone" || name === "ordinary"
          ? head
          : name === "helper 2"
            ? farewell
            : undefined;
      if (wipCommit) {
        if (name === "helper 2") files["farewell.txt"] = "Goodbye";
        else files["greeting.txt"] = ordinary ? "Hello, moon" : "Hello, world";
        snapshots.set(wipCommit, { ...files });
        revisions.set(runId, wipCommit);
      }
      if (name === "helper 1") reports.set(runId, "Changed greeting.txt.");
      if (name === "helper 2") reports.set(runId, "Changed farewell.txt.");
      if (name === "helper 3") reports.set(runId, "The wording is clear.");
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
    "session.readJournal.v1": async ({ projectId, runId, logicalTurn, originalAttemptId, fence }) => ({
      variant: "found",
      projectId,
      runId,
      logicalTurn,
      fence: { ...fence, attemptId: originalAttemptId, generation: 1 },
      batchId: objective.batchId,
      journalId: `journal-${runId}`,
      digest: DIGEST,
      phase: "lost",
      loss: scenario === "scope" ? scopeLoss : { ...scopeLoss, reason: "stopped" },
    }),
    "session.teardown.v1": async ({ sessionId }) => {
      teardownCount++;
      return { sessionId, disposition: "removed" };
    },
  };
  return {
    control,
    host,
    assemblies,
    turns,
    reports,
    revisions,
    snapshots,
    refused,
    second,
    closing,
    resumeSecond,
    resumeClosing,
    closingHead: () => closingHead,
    heartbeat: () => heartbeat?.(),
    free: () => slot.holder === undefined,
    teardowns: () => teardownCount,
  };
}

const { entry } = shippedType("ticket-with-review");
const given = {
  workDefinition: entry.definition,
  stagePlans: {
    implement: { ...stage(task("writer")), timeLimitMs: 3600000 },
    review: stage(task("review")),
    ship: SHIP,
  },
};

function move(state: DelegationState, event: DelegationEvent) {
  const next = delegationTransition(state, event);
  if (!next.ok) expect.unreachable(JSON.stringify(next.error));
  return next.value.state;
}

function delegation(scenario: Scenario, session: ReturnType<typeof sessions>) {
  const paths = ["greeting.txt", "farewell.txt", "notes", "guide", "examples"];
  const count = scenario === "limit" ? 5 : scenario === "scope" ? 3 : 2;
  const lost = new Set<number>();
  const attempts = new Map<number, number>();
  const requests = new Map<number, DelegationProgress>();
  let state: DelegationState = { tag: "writing", helpers: 0, round: 0 };
  const readSaved = (): DelegationState => state;
  const remember = (key: number, next: DelegationState) => {
    state = next;
    if (scenario === "replay" && (key === -1 || key === 1)) {
      lost.add(key);
      throw new Error("The write committed but its reply was lost");
    }
  };
  const advance: NonNullable<Fakes["pipeline.advanceDelegation.v1"]> = async (input: DelegationProgress) => {
    if (input.alone || session.turns.at(-1) === "closing" || session.turns.at(-1) === "ordinary") {
      return { variant: "done" };
    }
    const key = input.part?.index ?? -1;
    const first = requests.get(key);
    if (first) expect(input).toStrictEqual(first);
    else requests.set(key, input);
    attempts.set(key, (attempts.get(key) ?? 0) + 1);
    if (state.tag === "writing") {
      const identity = {
        logicalTurn: aLogicalTurn({ projectId: PROJECT, assignmentId: input.assignmentId }),
        publicationSlot: 1,
      };
      const admitting = move(
        { ...state, helpers: input.helpers, round: input.round },
        {
          type: "request",
          round: input.round,
          identity,
          plan: { parts: paths.slice(0, count).map((path) => ({ objective: `Work on ${path}`, paths: [path] })) },
          head: { headRevision: "0".repeat(40) },
          facts: {
            settings: { ...delegationDefaults, enabled: true, helperTimeMs: 60_000 },
            stageId: "implement",
            workType: entry,
            role: "writer",
            depth: 0,
            remainingMs: input.remainingMs,
            spend: "available",
            providers: [exact.provider],
            writers: [exact.provider],
            writer: exact.provider,
            helper: exact.provider,
          },
        },
      );
      remember(key, move(admitting, { type: "decide" }));
    } else if (input.part && state.tag === "helping" && input.part.index === state.ends.length) {
      const { index, outcome, runId } = input.part;
      const end =
        outcome === "done"
          ? await readHelperResult(
              {
                runReport: async () => {
                  const report = session.reports.get(runId);
                  return report === undefined ? null : digest(report);
                },
                runResult: async () => digest(`journal-${runId}`),
              },
              runId,
              session.revisions.get(runId) ?? null,
            )
          : { outcome };
      remember(key, move(state, { type: "part_ended", index, round: state.round, end }));
    }
    const saved: DelegationState = readSaved();
    if (saved.tag === "alone") return { variant: "alone", ...exact };
    if (saved.tag === "closing") return { variant: "closing", ...exact };
    if (saved.tag !== "helping") expect.unreachable(JSON.stringify(saved));
    return { variant: "helper", ...exact, index: saved.ends.length, count, timeLimitMs: saved.decision.timeLimitMs };
  };
  return { advance, state: readSaved, lost, attempts };
}

describe("first ticket helpers", () => {
  beforeAll(async () => {
    lab = await Lab.open(fileURLToPath(new URL("../apps/worker/src/bindings/workflows.ts", import.meta.url)));
  });

  afterAll(() => lab.env.teardown());

  for (const [scenario, name] of Object.entries(cases) as [Scenario, string][]) {
    it(name, async () => {
      const slot: { holder?: string } = {};
      const run = async (ordinary = false) => {
        const session = sessions(scenario, ordinary, slot);
        const round = delegation(scenario, session);
        const { host, fakes } = codeHost(["green"]);
        const publication = Promise.withResolvers<void>();
        const assessed = Promise.withResolvers<void>();
        const both = scenario === "replay" || scenario === "restart";
        let published: string | undefined;
        let merged: string | undefined;
        const send = fakes["effect.dispatch.v1"];
        if (!send) expect.unreachable();
        const pipeline: Fakes = {
          ...fakes,
          "pipeline.advanceDelegation.v1": round.advance,
          "gate.planPublication.v1": async (request) => {
            if (host.sent.length) return { variant: "not_now" };
            const revision = session.closingHead() ?? [...session.revisions.values()].at(-1);
            if (!revision) expect.unreachable("publication needs an effective commit");
            host.head = Number(revision[0]);
            const { proposal } = shipPlan(request, String(host.head));
            return {
              variant: "planned",
              plan: {
                proposal: {
                  ...proposal,
                  operationKey: `publish-${host.head}`,
                  effectClass: "open_pr",
                  steps: proposal.steps.slice(0, 2),
                },
              },
            };
          },
          "gate.planShip.v1": async (request) => {
            const plan = shipPlan(request, String(host.head));
            return {
              ...plan,
              proposal: {
                ...plan.proposal,
                steps: plan.proposal.steps.slice(2).map((step) => ({ ...step, dependsOn: [] })),
              },
            };
          },
          "effect.dispatch.v1": async (request) => {
            const receipt = await send(request);
            if (receipt.receiptState === "observed") {
              if (request.stepId === "push") published = String(host.head).repeat(40);
              if (request.stepId === "merge") merged = published;
            }
            return receipt;
          },
          "approval.request.v1": async (request) => {
            if (request.variant !== "open") expect.unreachable();
            if (host.sent.length > 0) {
              expect(request.approvalScope.steps.find((step) => step.stepId === "merge")?.artifactRevision).toBe(
                published,
              );
            }
            const opened = await fakes["approval.request.v1"]?.(request);
            if (!opened) expect.unreachable();
            if (host.sent.length === 0) publication.resolve();
            else assessed.resolve();
            return opened;
          },
        };
        const worker = (taskQueue: string, activities: Fakes) =>
          lab.env.worker({ taskQueue, activities: contractChecked(activities) });
        const control = worker(CONTROL_QUEUE, session.control);
        const runner = worker(hostQueue(hostId), session.host);
        await control.runUntil(() =>
          runner.runUntil(() =>
            lab.item(
              {
                ...given,
                helpers: () => !ordinary,
                stagePlans: {
                  ...given.stagePlans,
                  review:
                    ordinary || scenario === "limit"
                      ? given.stagePlans.review
                      : stage({ taskId: task("review").taskId, role: "validator", roleMode: "default" }),
                },
              },
              pipeline,
              async (item) => {
                const replay = async () => {
                  const turnsBefore = [...session.turns];
                  const run = (await item.runStarts()).at(-1);
                  if (!run) expect.unreachable();
                  await lab.env.replay(`run/${run.runId}`);
                  await lab.env.replay(`wi/${item.itemId}`);
                  expect(session.turns).toStrictEqual(turnsBefore);
                };
                if (scenario === "restart") {
                  await session.second.promise;
                  await replay();
                  session.resumeSecond.resolve();
                  await session.closing.promise;
                  await replay();
                  session.resumeClosing.resolve();
                }
                if (scenario === "cancel" && !ordinary) {
                  await session.second.promise;
                  await item.command({ variant: "cancel" });
                  expect((await item.result()).item.tag).toBe("cancelled");
                  expect(host.sent).toStrictEqual([]);
                  expect(session.turns).toStrictEqual(["writer", "helper 1", "helper 2"]);
                } else {
                  if (scenario === "timeout") {
                    await session.second.promise;
                    // Keep the host activity alive while the helper's own deadline runs down.
                    for (let elapsed = 0; elapsed < 40_000; elapsed += 20_000) {
                      await lab.env.sleep(20_000);
                      session.heartbeat();
                    }
                    await lab.env.skipUntil(session.closing.promise);
                  }
                  const approve = async () => {
                    await lab.env.idle();
                    const { approval } = await item.state();
                    if (!approval) expect.unreachable(JSON.stringify(await item.state()));
                    const { approvalId, scopeDigest } = approval;
                    await item.resolveApproval("approved", { approvalId, scopeDigest });
                  };
                  await lab.env.skipUntil(publication.promise).catch(async (error: unknown) => {
                    throw new Error(
                      JSON.stringify({ result: await item.result(), turns: session.turns, state: round.state() }),
                      { cause: error },
                    );
                  });
                  await approve();
                  await lab.env.skipUntil(assessed.promise);
                  expect(host.sent.map((line) => line.split(" ").at(-1))).toStrictEqual(["push", "pr"]);
                  refusesCriticalApproval(ordinary || scenario === "limit" ? "objection" : "missing");
                  expect(merged).toBeUndefined();
                  await approve();
                  const result = await item.result();
                  expect(result.item.tag, JSON.stringify(result)).toBe("closed");
                  expect(host.sent.map((line) => line.split(" ").at(-1))).toStrictEqual(["push", "pr", "merge"]);

                  expect(merged).toBe(both ? farewell : head);
                  const main = merged === undefined ? undefined : session.snapshots.get(merged);
                  expect(main).toStrictEqual({
                    "greeting.txt": ordinary ? "Hello, moon" : "Hello, world",
                    "farewell.txt": both ? "Goodbye" : "Bye",
                  });
                  expect([...session.revisions.values()]).toStrictEqual(both ? [head, farewell] : [head]);
                  if (both)
                    expect(tokenLine(session.turns)).toStrictEqual([
                      "Tokens: 60 new input, 4,000 cached input, 80 output",
                    ]);
                  if (scenario === "timeout") {
                    expect(await item.sent()).toContainEqual(
                      expect.objectContaining({
                        name: "session.runCommand.v1",
                        payload: expect.objectContaining({ kind: "cancel", causeRef: "helper_time_over" }),
                      }),
                    );
                  }
                  const saved = round.state();
                  if (scenario === "limit") {
                    expect(saved).toMatchObject({ tag: "alone", decision: { reason: "helper_limit", limit: 4 } });
                    expect(session.turns).toStrictEqual(["writer", "alone", "review"]);
                  } else if (ordinary) {
                    expect(session.turns).toHaveLength(2);
                  } else {
                    expect(saved.tag).toBe("closing");
                    if (saved.tag !== "closing") expect.unreachable();
                    expect(saved.head.headRevision).toBe(both ? farewell : head);
                    expect(saved.ends).toHaveLength(scenario === "scope" ? 3 : 2);
                    expect(saved.ends[0]).toMatchObject({
                      outcome: "done",
                      reportRef: digest("Changed greeting.txt."),
                    });
                    expect(saved.ends[1]).toMatchObject(
                      both
                        ? {
                            outcome: "done",
                            reportRef: digest("Changed farewell.txt."),
                            head: { headRevision: farewell },
                          }
                        : { outcome: scenario === "scope" ? "out_of_scope" : "time_up" },
                    );
                    if (!both) expect(saved.ends[1]).not.toHaveProperty("head");
                    if (scenario === "scope")
                      expect(saved.ends[2]).toStrictEqual({
                        outcome: "done",
                        reportRef: digest("The wording is clear."),
                      });
                    expect(session.turns).toStrictEqual([
                      "writer",
                      "helper 1",
                      "helper 2",
                      ...(scenario === "scope" ? ["helper 3"] : []),
                      "closing",
                    ]);
                    if (scenario === "replay") {
                      expect([...round.lost]).toStrictEqual([-1, 1]);
                      expect([...round.attempts]).toStrictEqual([
                        [-1, 2],
                        [0, 1],
                        [1, 2],
                      ]);
                    }
                  }
                }
                expect(session.refused).toStrictEqual([]);
                expect(session.free()).toBe(true);
                expect(session.teardowns()).toBe(session.turns.length);
              },
            ),
          ),
        );
      };
      await run();
      if (scenario === "cancel") await run(true);
    });
  }
});

// WorkItemWorkflow through a Temporal client. Every request, answer, child and signal is checked against its
// contract, in every history (harness.ts, contract-checks.ts).

import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { inspect } from "node:util";
import type {
  Digest,
  LeaseReleaseActivityInput,
  MigrationDisposition,
  MigrationRequest,
  ReleaseRevoked,
  ResolutionScope,
  RunStart,
  TransitionRecordRequest,
} from "@acharapakha/factory-contracts";
import { canonicalJson, digest } from "@acharapakha/factory-contracts/digest";
import type { AssignmentId, RunId } from "@acharapakha/factory-contracts/kernel";
import { readTogether, recordAdmission, submitDirection, submitIntake } from "@acharapakha/factory-platform-db";
import { ItemStartStore } from "@acharapakha/factory-platform-db/started-service-store";
import { activityInfo } from "@temporalio/activity";
import { ApplicationFailure } from "@temporalio/workflow";
import { pipelineActivities } from "../src/activities/index.ts";
import { WORK_ITEM_CURSOR_QUERY, type WorkflowCursor, type WorkItemSnapshot } from "../src/workflows/index.ts";
import { contractChecked, type Fakes } from "./contract-checks.ts";
import {
  ANOTHER_RUNTIME,
  AT,
  DIGEST,
  type Item,
  intakeSignal,
  Lab,
  PROJECT,
  RELEASED,
  resolved,
  shippedType,
  stage,
  task,
} from "./harness.ts";

const SETUP = { variant: "agent_request", preparationRef: "0b8f6a52-6a0b-4c1c-9d3e-2f1a7c5b9e10" } as const;
const releases = (item: Item) =>
  (item.inputs("lease.release.v1") as LeaseReleaseActivityInput[]).map(({ reason }) => reason).sort();
const running = (count: number) => (state: WorkItemSnapshot) => state.heldTurnSlots === count;
const t1Done = ({ tasks }: WorkItemSnapshot) =>
  Object.values(tasks).some((t) => t.assignmentId === "t1" && t.tag === "done");

const revocation: ReleaseRevoked = {
  revocationId: "revo-1",
  componentDigest: DIGEST,
  scope: { projectId: PROJECT },
  effectiveAt: AT,
  affectedManifestRefs: ["rt-1"],
};

const records = (item: Item) => item.inputs("pipeline.recordTransition.v1") as TransitionRecordRequest[];
const visits = (item: Item, stageId: string) => records(item).filter((r) => r.enteredStage?.stageId === stageId).length;
const NEVER_RAN = { fromState: "received", toState: "failed", reasonRef: "workflow_failed" };

describe("WorkItemWorkflow", () => {
  let lab: Lab;
  beforeEach(async () => {
    lab = await Lab.legacy();
  });
  afterEach(() => lab.env.teardown());

  // Temporal applies each child's close policy even if a terminated item cannot run its cleanup.
  it("parent close conformance for admission, shared steps and task runs", async () => {
    const plan = { stagePlans: { build: stage(task("t1", "held")) } };
    const expected = [
      ["admission step", "TERMINATED"],
      ["shared step", "RUNNING"],
      ["task run", "CANCELLED"],
    ] as const;
    const terminate = async (item: Item) => {
      const parent = lab.env.client.workflow.getHandle(`wi/${item.itemId}`);
      await parent.terminate();
      await lab.env.idle();
      expect((await parent.describe()).status.name).toBe("TERMINATED");
      await expect(parent.result()).rejects.toMatchObject({ name: "WorkflowFailedError" });
    };
    const observed: string[][] = [];
    await lab.item(
      plan,
      {
        "intake.prepareAdmission.v1": async () => ({ variant: "held", reasonRef: "repository_read" }),
        "humanDesk.requestStep.v1": async () => ({ stepId: "access-test", state: "preparing" }),
      },
      async (item) => {
        await item.called("humanDesk.requestStep.v1");
        expect(await item.child("hs/access-test")).toBe("RUNNING");
        await terminate(item);
        observed.push(["admission step", await item.child("hs/access-test")]);
      },
    );
    await lab.item(plan, {}, async (item) => {
      const { runs } = await item.until("running", running(1));
      const stepId = "shared-test";
      await item.signal("pipeline.humanStepRequested.v1", { projectId: PROJECT, stepId, assignmentId: "t1" });
      await item.until("waiting", running(0));
      await terminate(item);
      observed.push(
        ["shared step", await item.child(`hs/${stepId}`)],
        ["task run", await item.child(`run/${Object.keys(runs)[0]}`)],
      );
      await item.endStep(stepId);
    });
    expect<unknown>(observed).toStrictEqual(expected);
  });

  it("retries objected plans and waits for approved tickets to be ready", async () => {
    const current = await Lab.open();
    const { definition: workDefinition } = shippedType("research").entry;
    const researcher = (id: string) => stage({ ...task(id), roleMode: "code" });
    let objections = 2;
    let ready = false;
    let revision = 0;
    let refusedDelivery = false;
    try {
      await current.item(
        {
          workDefinition,
          stagePlans: {
            brief: researcher("brief"),
            investigate: researcher("planner"),
            review: stage(task("reviewer")),
          },
        },
        {
          "pipeline.readRound.v1": async () => ({ status: "running", revision, denied: false, implemented: false }),
          "pipeline.recordTransition.v1": async ({ itemId, toState }) => {
            if (toState === "delivered" && !refusedDelivery) {
              refusedDelivery = true;
              throw ApplicationFailure.nonRetryable("Failed to record delivery", "storage_unavailable");
            }
            return { itemId, revision: ++revision, recordedAt: AT };
          },
          "pipeline.assessStage.v1": async ({ requestId, planCheck, ...scope }) => {
            if (planCheck === "review" && objections-- > 0)
              return { variant: "finding", kind: "local_fix", findingId: requestId, reasonRef: "plan_review_objected" };
            if (planCheck === "publication" && !ready)
              return { variant: "pending", evidenceRef: "tracker-publication" };
            return {
              variant: "passed",
              ...(planCheck === "review" && { planApproved: true }),
              evidence: {
                ...scope,
                assessmentRef: requestId,
                outputs: [{ outputId: scope.stageId === "brief" ? "brief" : "report", outputRef: requestId }],
                checkpoints: [],
              },
            };
          },
        },
        async (item) => {
          const retry = await item.until("backoff", (s) => s.roundRetry !== undefined);
          expect(retry.round?.delayMs).toBe(60_000);
          expect(retry.roundRetry?.reason).toBe("plan_review_objected");
          await item.sleep("1 minute");
          await item.until("tracker publication", (s) => s.awaitedEvidence === "tracker-publication");
          const moves = records(item);
          expect(moves.flatMap(({ enteredStage }) => enteredStage?.stageId ?? [])).toEqual([
            "brief",
            "investigate",
            "review",
            "investigate",
            "review",
            "investigate",
            "review",
          ]);
          expect(moves.filter(({ stageEvidence }) => stageEvidence?.stageId === "review")).toHaveLength(1);
          expect(moves.some(({ toState }) => toState === "delivered")).toBe(false);
          ready = true;
          await item.sleep("1 minute");
          expect((await item.result()).item.tag).toBe("closed");
          expect(records(item).filter(({ toState }) => toState === "delivered")).toHaveLength(2);
          expect(records(item).filter(({ enteredStage }) => enteredStage)).toHaveLength(7);
        },
      );
    } finally {
      await current.env.teardown();
    }
  });

  for (const failure of ["missing reviewer", "review unavailable", "invalid list", "publication disabled"] as const) {
    it(`handles a plan with ${failure} on the current route`, async () => {
      const current = await Lab.open();
      const { definition: workDefinition } = shippedType("research").entry;
      const researcher = (id: string) => stage({ ...task(id), roleMode: "code" });
      let failed = false;
      let ready = false;
      try {
        await current.item(
          {
            workDefinition,
            historySoftLimit: 1,
            stagePlans: {
              brief: researcher("brief"),
              investigate: researcher("planner"),
              review: failure === "missing reviewer" ? stage() : stage(task("reviewer")),
            },
          },
          {
            "pipeline.assessStage.v1": async ({ requestId, planCheck, ...scope }) => {
              const reason =
                planCheck === "review"
                  ? failure === "missing reviewer"
                    ? "plan_reviewer_missing"
                    : failure === "review unavailable"
                      ? "plan_review_unavailable"
                      : undefined
                  : planCheck === "publication"
                    ? failure === "invalid list"
                      ? "plan_ticket_list_invalid"
                      : failure === "publication disabled"
                        ? "plan_publication_disabled"
                        : undefined
                    : undefined;
              if (reason && !failed) {
                failed = true;
                return {
                  variant: "finding",
                  kind: reason === "plan_ticket_list_invalid" ? "local_fix" : "rejected",
                  findingId: requestId,
                  reasonRef: reason,
                };
              }
              if (planCheck === "publication" && !ready) return { variant: "pending", evidenceRef: "pending-tickets" };
              return {
                variant: "passed",
                ...(planCheck === "review" && { planApproved: true }),
                evidence: {
                  ...scope,
                  assessmentRef: requestId,
                  outputs: [{ outputId: scope.stageId === "brief" ? "brief" : "report", outputRef: requestId }],
                  checkpoints: [],
                },
              };
            },
          },
          async (item) => {
            const pending = await item.until("plan publication", (s) => s.awaitedEvidence === "pending-tickets");
            await item.sleep("1 minute");
            await item.until("continued publication wait", (s) => s.continuedRuns > pending.continuedRuns);
            ready = true;
            await item.sleep("1 minute");
            expect((await item.result()).item.tag).toBe("closed");
            expect(records(item).flatMap(({ enteredStage }) => enteredStage?.stageId ?? [])).toEqual([
              "brief",
              "investigate",
              ...(failure === "missing reviewer" ? ["brief", "investigate"] : ["review"]),
              ...(failure === "review unavailable" ? ["review"] : []),
              ...(failure === "invalid list" ? ["investigate", "review"] : []),
            ]);
          },
        );
      } finally {
        await current.env.teardown();
      }
    });
  }

  // Why: a new investigation would cost an agent and hide the refusal behind a missing objection.
  it("a refused plan review is tried once more alone, then the plan stands still", async () => {
    const current = await Lab.open();
    const { definition: workDefinition } = shippedType("research").entry;
    const researcher = (id: string) => stage({ ...task(id), roleMode: "code" });
    try {
      await current.item(
        {
          workDefinition,
          stagePlans: {
            brief: researcher("brief"),
            investigate: researcher("planner"),
            review: stage(task("reviewer", "task_text_unsafe")),
          },
        },
        {
          "pipeline.assessStage.v1": async ({ requestId, planCheck: _, ...scope }) => ({
            variant: "passed",
            evidence: {
              ...scope,
              assessmentRef: requestId,
              outputs: [{ outputId: scope.stageId === "brief" ? "brief" : "report", outputRef: requestId }],
              checkpoints: [],
            },
          }),
        },
        async (item) => {
          const entered = () => records(item).flatMap(({ enteredStage }) => enteredStage?.stageId ?? []);
          await item.until("standstill", (s) => s.item.tag === "paused");
          expect(records(item).at(-1)).toMatchObject({ toState: "paused", reasonRef: "task_text_unsafe" });
          await item.sleep("2 days");
          expect(entered()).toEqual(["brief", "investigate", "review", "review"]);
          // Another round would name a newer base than the report has.
          expect(records(item).filter((r) => r.enteredStage && r.reasonRef)).toEqual([]);
          await item.command({ variant: "resume" });
          await item.until("second standstill", (s) => s.item.tag === "paused" && entered().length === 5);
          expect(entered().at(-1)).toBe("review");
        },
      );
    } finally {
      await current.env.teardown();
    }
  });

  // Why: the plan would otherwise be delivered without its review, or ask for one for ever without naming the cause.
  it("a plan review that can't be prepared is repeated alone, then the plan stands still with the reason", async () => {
    const current = await Lab.open();
    const { definition: workDefinition } = shippedType("research").entry;
    const researcher = (id: string) => stage({ ...task(id), roleMode: "code" });
    try {
      await current.item(
        {
          workDefinition,
          stagePlans: {
            brief: researcher("brief"),
            investigate: researcher("planner"),
            review: stage(task("reviewer", "unprepared")),
          },
        },
        {
          "pipeline.assessStage.v1": async ({ requestId, planCheck: _, ...scope }) => ({
            variant: "passed",
            evidence: {
              ...scope,
              assessmentRef: requestId,
              outputs: [{ outputId: scope.stageId === "brief" ? "brief" : "report", outputRef: requestId }],
              checkpoints: [],
            },
          }),
        },
        async (item) => {
          await item.sleep("3 hours");
          await item.until("standstill", (s) => s.item.tag === "paused");
          expect(records(item).at(-1)).toMatchObject({
            toState: "paused",
            reasonRef: "preparation_failed:image_missing:image",
          });
          expect(records(item).flatMap(({ enteredStage }) => enteredStage?.stageId ?? [])).toEqual([
            "brief",
            "investigate",
            ...Array(5).fill("review"),
          ]);
        },
      );
    } finally {
      await current.env.teardown();
    }
  });

  for (const [title, reviewer, watch] of [
    [
      // Why: the round without a host replaced the refusal, so the refused plan review was repeated for ever.
      "a plan review without a host between two refusals is repeated alone and keeps their count",
      "refused_or_away",
      async (item: Item) => {
        const reviews = async (count: number) =>
          item.until(`review ${count}`, (s) => Object.keys(s.runs).length === 1 && visits(item, "review") === count);
        await reviews(1);
        await item.finishRun("reviewer");
        await reviews(2);
        // The run finds no host for two minutes. The next one starts before this sleep is over.
        await item.sleep("3 minutes");
        const away = await item.until("the round without a host", (s) => s.round?.reason === "preparation_failed");
        expect(away.round).toMatchObject({ refusedAt: "review", refusal: "task_text_unsafe" });
        await reviews(3);
        await item.finishRun("reviewer");
        await item.until("standstill", (s) => s.item.tag === "paused");
        expect(records(item).at(-1)).toMatchObject({ toState: "paused", reasonRef: "task_text_unsafe" });
        expect([visits(item, "investigate"), visits(item, "review")]).toEqual([1, 3]);
      },
    ],
    [
      // Why: what the failed start left behind may still run, so another review must not follow as if it were gone.
      "a plan review whose failed preparation left something behind ends the round as unproven",
      "unproven_unprepared",
      async (item: Item) => {
        const { roundRetry } = await item.until("retry", (s) => s.roundRetry !== undefined);
        expect(roundRetry?.reason).toBe("run_end_unproven");
      },
    ],
  ] as const)
    it(title, async () => {
      const current = await Lab.open();
      const { definition: workDefinition } = shippedType("research").entry;
      const researcher = (id: string) => stage({ ...task(id), roleMode: "code" });
      try {
        await current.item(
          {
            workDefinition,
            stagePlans: {
              brief: researcher("brief"),
              investigate: researcher("planner"),
              review: stage(task("reviewer", reviewer)),
            },
          },
          {
            "pipeline.assessStage.v1": async ({ requestId, planCheck: _, ...scope }) => ({
              variant: "passed",
              evidence: {
                ...scope,
                assessmentRef: requestId,
                outputs: [{ outputId: scope.stageId === "brief" ? "brief" : "report", outputRef: requestId }],
                checkpoints: [],
              },
            }),
          },
          watch,
        );
      } finally {
        await current.env.teardown();
      }
    });

  // A stored choice belongs to the original brief, even across a failed assessment or a failed writer.
  for (const stageId of ["brief", "investigate", "review"])
    it(`recovered research resumes at the saved ${stageId} visit`, async () => {
      const publishing = stageId === "review";
      const counts = stageId !== "brief";
      const { entry } = shippedType("research");
      const plan = (id: string) => stage({ ...task(id), roleMode: "code" });
      const checks: string[] = [];
      const failures = new Set(counts ? [1] : [1, 3]);
      let revision = 4;
      const current = await Lab.open();
      try {
        await current.item(
          {
            workDefinition: entry.definition,
            stagePlans: { brief: plan("one"), investigate: plan("two"), review: stage() },
            recovery: {
              execution: "closed",
              status: "running",
              revision: 4,
              effectSeq: 20,
              manifestId: "manifest-1",
              visit: { stageId, traversalSeq: 1, traversalId: "trv_lost" },
              committedOutputs: publishing ? ["brief", "report"] : counts ? ["brief"] : [],
              chosen: stageId === "brief",
              publishing,
            },
          },
          {
            "pipeline.readRound.v1": async () => ({ status: "running", revision, denied: false }),
            "pipeline.recordTransition.v1": async ({ itemId }) => ({ itemId, revision: ++revision, recordedAt: AT }),
            "pipeline.assessStage.v1": async ({ requestId, planCheck, ...scope }) => {
              const brief = scope.stageId === "brief";
              if (publishing) checks.push(`${planCheck} ${scope.traversalId}`);
              else if (!planCheck) checks.push(brief ? `brief ${scope.traversalId}` : scope.stageId);
              if (!planCheck && failures.has(checks.length))
                return { variant: "finding", kind: "rejected", findingId: requestId, reasonRef: "invalid_report" };
              return {
                variant: "passed",
                evidence: {
                  ...scope,
                  assessmentRef: requestId,
                  outputs: [{ outputId: brief ? "brief" : "report", outputRef: requestId }],
                  checkpoints: brief ? [{ checkpointId: "direction", evidenceRef: "decision" }] : [],
                },
              };
            },
          },
          async (item) => {
            expect((await item.result()).item.tag).toBe("closed");
            if (publishing) {
              expect(checks).toEqual(["publication trv_lost"]);
              expect(records(item).some((r) => r.enteredStage)).toBe(false);
              return;
            }
            expect(checks).toEqual([
              ...(counts ? [] : ["brief trv_lost", "brief trv_lost"]),
              "investigate",
              "investigate",
            ]);
            expect(records(item).flatMap(({ enteredStage }) => enteredStage?.stageId ?? [])).toEqual([
              "investigate",
              "investigate",
            ]);
            expect(records(item).flatMap((r) => r.stageEvidence?.outputs.map((o) => o.outputId) ?? [])).toEqual([
              ...(counts ? [] : ["brief"]),
              "report",
            ]);
          },
        );
      } finally {
        await current.env.teardown();
      }
    });

  // A signal only prompts a read. The stored choice must still reach the next stage if its signal is lost.
  it("research checks on signal and recovers a lost direction signal without shipping", async () => {
    const { entry } = shippedType("research");
    const plan = (id: string) =>
      stage({ taskId: id as AssignmentId, provider: "codex", profileId: "default", roleMode: "code" });
    let pending = 0;
    let chosen = false;
    await lab.item(
      {
        workDefinition: entry.definition,
        stagePlans: { brief: plan("one"), investigate: plan("two"), review: stage() },
        historySoftLimit: 1,
      },
      {
        "pipeline.assessStage.v1": async ({ requestId, ...scope }) => {
          if (!chosen) return { variant: "pending", evidenceRef: `brief-${++pending}` };
          const brief = scope.stageId === "brief";
          return {
            variant: "passed",
            evidence: {
              ...scope,
              assessmentRef: requestId,
              outputs: [{ outputId: brief ? "brief" : "report", outputRef: requestId }],
              checkpoints: brief ? [{ checkpointId: "direction", evidenceRef: "decision" }] : [],
            },
          };
        },
      },
      async (item) => {
        await item.until("direction", (s) => s.awaitedEvidence === "brief-1");
        const visit = records(item).at(-1)?.enteredStage;
        if (!visit) expect.unreachable();
        await item.signal("pipeline.directionReceived.v1", {
          projectId: PROJECT,
          itemId: item.itemId,
          traversalId: visit.traversalId,
        });
        await item.until("reread on signal", (s) => s.awaitedEvidence === "brief-2");
        await lab.env.sleep("9 minutes");
        if (item.inputs("pipeline.assessStage.v1").length !== 2) expect.unreachable();
        chosen = true;
        await item.sleep("1 minute");
        await item.called("pipeline.assessStage.v1", 3);
        const result = await item.result();
        if (result.item.tag !== "closed") expect.unreachable();
        if (result.continuedRuns !== 1) expect.unreachable();
        expect(records(item).flatMap((r) => r.stageEvidence?.outputs.map((o) => o.outputId) ?? [])).toStrictEqual([
          "brief",
          "report",
        ]);
        if (item.inputs("gate.planShip.v1").length !== 0) expect.unreachable();
      },
    );
  });

  for (const profileId of ["default", "gives_up"]) {
    it(`delivers a plan after its optional review ends with ${profileId}`, async () => {
      const { entry } = shippedType("research");
      const research = (id: string) => stage({ ...task(id), roleMode: "code" });
      await lab.item(
        {
          workDefinition: entry.definition,
          stagePlans: {
            brief: research("brief-task"),
            investigate: research("report-task"),
            review: stage(task("review-task", profileId)),
          },
        },
        {
          "pipeline.assessStage.v1": async ({ requestId, ...scope }) => ({
            variant: "passed",
            evidence: {
              ...scope,
              assessmentRef: requestId,
              outputs:
                scope.stageId === "brief"
                  ? [{ outputId: "brief", outputRef: "brief-result" }]
                  : [{ outputId: "report", outputRef: "report-result" }],
              checkpoints: scope.stageId === "brief" ? [{ checkpointId: "direction", evidenceRef: "choice" }] : [],
            },
          }),
        },
        async (item) => {
          expect((await item.result()).item.tag).toBe("closed");
          expect(
            records(item)
              .filter((record) => record.enteredStage)
              .map((record) => record.enteredStage?.stageId),
          ).toEqual(["brief", "investigate", "review"]);
          expect(
            records(item).some(
              (record) =>
                record.toState === "delivered" && record.stageEvidence?.outputs[0]?.outputRef === "report-result",
            ),
          ).toBe(true);
        },
      );
    });
  }

  it("a plan with a decided direction advances to reviewed tickets without a human step while a real fork still waits", async () => {
    const { entry } = shippedType("research");
    const research = (id: string) => stage({ ...task(id), roleMode: "code" });
    const sourceRevision = "a".repeat(40);
    const clear = { untrusted: false, sensitive: false, uSources: [], sSources: [] };

    function makeStore(title: string) {
      const store = new ItemStartStore(PROJECT);
      const files = new Map<Digest, Uint8Array>();
      let ready:
        | Promise<{
            itemId: Item["itemId"];
            context: Awaited<ReturnType<typeof store.open>>["context"];
            owner: Awaited<ReturnType<typeof store.open>>["owner"];
            activities: ReturnType<typeof pipelineActivities>;
          }>
        | undefined;
      const ensure = (itemId: Item["itemId"]) => {
        ready ??= (async () => {
          const { context, owner, actor } = await store.open({ verifiedOwnerChannel: true });
          const started = await submitIntake(
            owner,
            {
              commandId: `start-${itemId}`,
              operationName: "SubmitIntake",
              target: "EX-1",
              originalSchemaId: "urn:factory:work:SubmitIntake:1",
              causation: { variant: "root", correlationId: `start-${itemId}` },
              servingBuild: "test",
              preconditions: {},
              payload: {},
            },
            {
              connectorInstanceId: "tracker",
              sourceObjectId: `issue-${itemId}`,
              ticket: { identifier: "EX-1", title, objective: { text: "Plan the work.", labels: clear } },
              workType: "research",
            },
            () => ({ ok: true, value: { itemId } }),
            () => expect.unreachable(),
          );
          if (!started.resultingRef) expect.unreachable();
          await recordAdmission(context, started.resultingRef.provenanceRef, {
            variant: "admitted",
            repository: "repo",
            baseRevision: sourceRevision,
          });
          const activities = pipelineActivities({
            context,
            producer: actor,
            servingBuild: "test",
            closeApprovals: async () => {},
            readResult: async (hash) => files.get(hash),
            workTypes: [entry],
            writes: () => false,
          });
          return { itemId, context, owner, activities };
        })();
        return ready;
      };
      const seal = (
        itemId: Item["itemId"],
        traversalId: string,
        kind: "direction" | "brief" | "report",
        runId: string,
        artifactId: string,
      ) => {
        const value =
          kind === "direction"
            ? {
                kind,
                projectId: PROJECT,
                itemId,
                traversalId,
                runId,
                sourceRevision,
                body: {
                  summary: "The ticket defines the duration units and option.",
                  direction: "Extend the existing CLI duration parser.",
                  reason: "The ticket already fixes the units and error text.",
                },
              }
            : kind === "brief"
              ? {
                  kind,
                  projectId: PROJECT,
                  itemId,
                  traversalId,
                  runId,
                  sourceRevision,
                  body: {
                    summary: "Two incompatible storage layouts fit the request.",
                    questions: ["Which storage layout should later work build on?"],
                    directions: ["Store per-item files.", "Store rows in SQLite."],
                  },
                }
              : {
                  kind,
                  projectId: PROJECT,
                  itemId,
                  traversalId,
                  runId,
                  sourceRevision,
                  body: {
                    findings:
                      'We extend the existing CLI duration parser because the ticket fixes the units.\n\n```json\n{"version":1,"tickets":[]}\n```',
                    references: [{ path: "src/cli.ts", line: 1 }],
                    unverified: "None",
                    recommendations: "Proceed with the tickets.",
                    followUps: "None",
                  },
                };
        const resultDigest = digest(value);
        files.set(resultDigest, Buffer.from(canonicalJson(value)));
        store.sealResearch({
          itemId,
          traversalId,
          runId,
          artifactId,
          resultDigest,
          mediaKind: `research_${kind}`,
        });
        return resultDigest;
      };
      return { ensure, seal };
    }

    // 1. Plan with a decided direction: proceeds through brief -> investigate -> review -> delivered without waiting.
    const decided = makeStore("Plan: Parse durations");
    const sealedVisits = new Set<string>();
    let decidedDigest: Digest | undefined;
    await lab.item(
      {
        workDefinition: entry.definition,
        stagePlans: {
          brief: research("brief-task"),
          investigate: research("report-task"),
          review: stage(task("review-task")),
        },
      },
      {
        "pipeline.recordTransition.v1": async (input) =>
          (await decided.ensure(input.itemId)).activities["pipeline.recordTransition.v1"](input),
        "pipeline.assessStage.v1": async (input) => {
          const { activities } = await decided.ensure(input.itemId);
          if (!sealedVisits.has(input.traversalId)) {
            sealedVisits.add(input.traversalId);
            if (input.stageId === "brief")
              decidedDigest = decided.seal(
                input.itemId,
                input.traversalId,
                "direction",
                "run-brief",
                "checkpoint-brief",
              );
            else if (input.stageId === "investigate")
              decided.seal(input.itemId, input.traversalId, "report", "run-report", "checkpoint-report");
          }
          return activities["pipeline.assessStage.v1"](input);
        },
      },
      async (item) => {
        expect((await item.result()).item.tag).toBe("closed");
        await lab.replayWithCurrent(item);
        const { context, owner } = await decided.ensure(item.itemId);
        expect(
          records(item)
            .filter((record) => record.enteredStage)
            .map((record) => record.enteredStage?.stageId),
        ).toEqual(["brief", "investigate", "review"]);
        expect(
          await readTogether(context, async (read) => ({
            outputs: (await read.stageOutputs(item.itemId)).map((o) => o.outputId),
            chosen: await read.chosenBrief(item.itemId),
          })),
        ).toMatchObject({
          outputs: ["brief", "report"],
          chosen: { artifactId: "checkpoint-brief", mediaKind: "research_direction", choice: null },
        });
        if (!decidedDigest) expect.unreachable();
        const lateDecline = await submitDirection(
          owner,
          {
            commandId: "late-decline",
            operationName: "SubmitDirection",
            target: item.itemId,
            originalSchemaId: "urn:factory:work:SubmitDirection:1",
            causation: { variant: "root", correlationId: "late-decline" },
            servingBuild: "test",
            preconditions: { expectedRevision: "1" },
            payload: { traversalId: "trv-late", resultDigest: decidedDigest, choice: "decline" },
          },
          0,
        );
        expect(lateDecline.disposition).toBe("declined");
      },
    );

    // 2. Plan with a real fork: pauses in brief until the owner submits a direction, then finishes review.
    const fork = makeStore("Plan: Choose storage");
    const forkVisits = new Set<string>();
    let forkDigest: Digest | undefined;
    await lab.item(
      {
        workDefinition: entry.definition,
        stagePlans: {
          brief: research("brief-task"),
          investigate: research("report-task"),
          review: stage(task("review-task")),
        },
      },
      {
        "pipeline.recordTransition.v1": async (input) =>
          (await fork.ensure(input.itemId)).activities["pipeline.recordTransition.v1"](input),
        "pipeline.assessStage.v1": async (input) => {
          const { activities } = await fork.ensure(input.itemId);
          if (!forkVisits.has(input.traversalId)) {
            forkVisits.add(input.traversalId);
            if (input.stageId === "brief")
              forkDigest = fork.seal(
                input.itemId,
                input.traversalId,
                "brief",
                "run-fork-brief",
                "checkpoint-fork-brief",
              );
            else if (input.stageId === "investigate")
              fork.seal(input.itemId, input.traversalId, "report", "run-fork-report", "checkpoint-fork-report");
          }
          return activities["pipeline.assessStage.v1"](input);
        },
      },
      async (item) => {
        await item.until("fork waits for owner choice", (s) => s.awaitedEvidence === "checkpoint-fork-brief");
        const { context, owner } = await fork.ensure(item.itemId);
        const stored = await readTogether(context, (read) => read.item(item.itemId));
        const briefVisit = stored?.route.at(-1)?.traversalId;
        if (!stored || !briefVisit || !forkDigest) expect.unreachable();
        const submitted = await submitDirection(
          owner,
          {
            commandId: "choose-fork",
            operationName: "SubmitDirection",
            target: item.itemId,
            originalSchemaId: "urn:factory:work:SubmitDirection:1",
            causation: { variant: "root", correlationId: "choose-fork" },
            servingBuild: "test",
            preconditions: { expectedRevision: String(stored.revision) },
            payload: { traversalId: briefVisit, resultDigest: forkDigest, choice: "2" },
          },
          2,
        );
        expect(submitted.disposition).toBe("applied");
        await item.signal("pipeline.directionReceived.v1", {
          projectId: PROJECT,
          itemId: item.itemId,
          traversalId: briefVisit,
        });
        expect((await item.result()).item.tag).toBe("closed");
        expect((await readTogether(context, (read) => read.chosenBrief(item.itemId)))?.choice).toBe("2");
      },
    );

    // 3. Ordinary research (without Plan: title) rejects a decided-direction artifact instead of bypassing the owner.
    const ordinaryId = "item-research-only" as Item["itemId"];
    const ordinary = makeStore("Investigate durations");
    const { activities: ordinaryActivities, owner: ordinaryOwner } = await ordinary.ensure(ordinaryId);
    await ordinaryActivities["pipeline.recordTransition.v1"]({
      projectId: PROJECT,
      itemId: ordinaryId,
      workflowId: `wi/${ordinaryId}`,
      effectSeq: 1,
      expectedRevision: 0,
      fromState: "received",
      toState: "running",
      enteredStage: { stageId: "brief", traversalId: "trv-ordinary" },
      causation: { variant: "root", correlationId: "corr-ordinary" },
    });
    const badDigest = ordinary.seal(ordinaryId, "trv-ordinary", "direction", "run-ordinary", "checkpoint-ordinary");
    expect(
      await ordinaryActivities["pipeline.assessStage.v1"]({
        projectId: PROJECT,
        itemId: ordinaryId,
        traversalId: "trv-ordinary",
        stageId: "brief",
        requestId: "req-ordinary",
      }),
    ).toStrictEqual({
      variant: "finding",
      kind: "rejected",
      findingId: "req-ordinary",
      reasonRef: "invalid_brief",
    });
    const declinedDirection = await submitDirection(
      ordinaryOwner,
      {
        commandId: "ordinary-decline",
        operationName: "SubmitDirection",
        target: ordinaryId,
        originalSchemaId: "urn:factory:work:SubmitDirection:1",
        causation: { variant: "root", correlationId: "ordinary-decline" },
        servingBuild: "test",
        preconditions: { expectedRevision: "1" },
        payload: { traversalId: "trv-ordinary", resultDigest: badDigest, choice: "decline" },
      },
      0,
    );
    expect(declinedDirection.disposition).toBe("declined");
  });

  // The host runs between two assessments. Only its matching report may open the writer stage.
  for (const end of ["non_bug", "refused", "red"] as const)
    it(`bug route ends after ${end} without shipping`, async () => {
      const { entry } = shippedType("bug");
      const plan = (id: string) =>
        stage({ taskId: id as AssignmentId, provider: "codex", profileId: "default", roleMode: "code" });
      let calls = 0;
      const host = lab.env.worker({
        taskQueue: "run.fixture",
        activities: contractChecked({
          "session.reproduce.v1": async ({ resultDigest }) => {
            calls++;
            return {
              resultDigest,
              outcome:
                end === "red"
                  ? {
                      variant: "red",
                      name: "sum",
                      path: "tests/sum.test.mjs",
                      baseRevision: "a".repeat(40),
                      line: 2,
                      column: 3,
                      testDigest: DIGEST,
                      runnerDigest: DIGEST,
                    }
                  : { variant: "refused", reason: "already_passes" },
            };
          },
        }),
      });
      await host.runUntil(() =>
        lab.item(
          {
            workDefinition: entry.definition,
            stagePlans: { triage: plan("triage"), reproduce: plan("test"), implement: stage(task("writer")) },
          },
          {
            "pipeline.assessStage.v1": async ({ requestId, untrustedReproduction, ...scope }) => {
              const reject = (reasonRef: string) =>
                ({ variant: "finding", findingId: requestId, kind: "rejected", reasonRef }) as const;
              if (end === "non_bug") return reject("triage_non_bug");
              if (scope.stageId === "implement") return reject("bug_shipping_unavailable");
              if (scope.stageId === "reproduce") {
                if (!untrustedReproduction)
                  return {
                    variant: "pending",
                    evidenceRef: "test",
                    reproduction: {
                      itemId: scope.itemId,
                      projectId: scope.projectId,
                      traversalId: scope.traversalId,
                      hostId: "fixture",
                      repository: "repo",
                      resultDigest: DIGEST,
                    },
                  };
                if (untrustedReproduction.outcome.variant !== "red") return reject("reproduction_refused");
              }
              return {
                variant: "passed",
                evidence: {
                  ...scope,
                  assessmentRef: requestId,
                  outputs: [{ outputId: scope.stageId === "triage" ? "triage" : "test", outputRef: requestId }],
                  checkpoints: [],
                },
              };
            },
          },
          async (item) => {
            if ((await item.result()).item.tag !== "failed") expect.unreachable();
            expect(calls).toBe(end === "non_bug" ? 0 : 1);
            expect<unknown>((await item.runStarts()).map((r) => r.assignmentId)).toStrictEqual(
              ["triage", "test", "writer"].slice(0, end === "non_bug" ? 1 : end === "refused" ? 2 : 3),
            );
            if (item.inputs("gate.planShip.v1").length !== 0) expect.unreachable();
            expect(records(item).at(-1)?.reasonRef).toBe(
              end === "non_bug"
                ? "triage_non_bug"
                : end === "refused"
                  ? "reproduction_refused"
                  : "bug_shipping_unavailable",
            );
          },
        ),
      );
    });

  // Why: a closed item gives its place to the next one, while the test's sandbox would still run on the host.
  it("a cancelled bug closes only after its reproduction is over", async () => {
    const { entry } = shippedType("bug");
    const plan = (id: string) =>
      stage({ taskId: id as AssignmentId, provider: "codex", profileId: "default", roleMode: "code" });
    const started = Promise.withResolvers<void>();
    const over = Promise.withResolvers<void>();
    const host = lab.env.worker({
      taskQueue: "run.fixture",
      activities: contractChecked({
        "session.reproduce.v1": async ({ resultDigest }) => {
          started.resolve();
          await over.promise;
          return { resultDigest, outcome: { variant: "refused", reason: "already_passes" } };
        },
      }),
    });
    await host.runUntil(() =>
      lab.item(
        {
          workDefinition: entry.definition,
          stagePlans: { triage: plan("triage"), reproduce: plan("test"), implement: stage(task("writer")) },
        },
        {
          "pipeline.assessStage.v1": async ({ requestId, untrustedReproduction: _, ...scope }) =>
            scope.stageId === "reproduce"
              ? {
                  variant: "pending",
                  evidenceRef: "test",
                  reproduction: {
                    itemId: scope.itemId,
                    projectId: scope.projectId,
                    traversalId: scope.traversalId,
                    hostId: "fixture",
                    repository: "repo",
                    resultDigest: DIGEST,
                  },
                }
              : {
                  variant: "passed",
                  evidence: {
                    ...scope,
                    assessmentRef: requestId,
                    outputs: [{ outputId: "triage", outputRef: requestId }],
                    checkpoints: [],
                  },
                },
        },
        async (item) => {
          try {
            await started.promise;
            await item.command({ variant: "cancel" });
            await lab.env.idle();
            // Waiting for the result would let the server skip to the end of the activity's time.
            const { status } = await lab.env.client.workflow.getHandle(`wi/${item.itemId}`).describe();
            if (status.name !== "RUNNING") expect.unreachable();
          } finally {
            over.resolve();
          }
          if ((await item.result()).item.tag !== "cancelled") expect.unreachable();
        },
      ),
    );
  });

  describe("intake", () => {
    // Why: a held record must not start work, and its next signal must be able to admit it.
    it("a held record waits for its next signal, then runs to the end", async () => {
      const held = async ({ intakeId }: { intakeId: string }) =>
        intakeId === "intake-1"
          ? ({ variant: "held", reasonRef: "barrier" } as const)
          : ({ variant: "admit" } as const);
      await lab.item(
        { stagePlans: { build: stage(task("t1")) } },
        { "intake.prepareAdmission.v1": held },
        async (item) => {
          await item.until("held", ({ intake }) => intake.tag === "held");
          if (item.inputs("releases.resolveItemManifest.v1").length !== 0) expect.unreachable();
          await item.signal("pipeline.intakeReceived.v1", intakeSignal("intake-2"));
          const { item: end, intake } = await item.result();
          if (intake.tag !== "admitted") expect.unreachable();
          if (end.tag !== "closed") expect.unreachable();
          const steps = item.inputs("pipeline.recordTransition.v1") as TransitionRecordRequest[];
          expect(steps.map(({ toState, enteredStage }) => enteredStage?.stageId ?? toState)).toStrictEqual([
            "triaging",
            "ready",
            "running",
            "build",
            "delivered",
            "closed",
          ]);
        },
      );
    });

    const blocked = async () => ({ variant: "held", reasonRef: "repository_read" }) as const;
    const plan = { stagePlans: { build: stage(task("t1")) } };

    // The desk can have stored the step even though its reply is still on the way.
    it("cancel during creation drains the late step without starting a task", async () => {
      const release = Promise.withResolvers<void>();
      const stepId = "late-access";
      await lab.item(
        plan,
        {
          "intake.prepareAdmission.v1": blocked,
          "humanDesk.requestStep.v1": async () => {
            await release.promise;
            return { stepId, state: "preparing" };
          },
        },
        async (item) => {
          await item.called("humanDesk.requestStep.v1");
          try {
            await item.command({ variant: "cancel", reasonRef: "owner_cancelled" });
            if ((await item.state()).item.tag !== "stopping") expect.unreachable();
          } finally {
            release.resolve();
          }
          if ((await item.result()).item.tag !== "cancelled") expect.unreachable();
          await item.withdrawn(stepId);
          if (item.inputs("releases.resolveItemManifest.v1").length !== 0) expect.unreachable();
        },
      );
    }, 30000);

    it("a refused setup dismisses the intake even without an item transition", async () => {
      await lab.item(plan, { "intake.prepareAdmission.v1": blocked }, async (item) => {
        if ((await item.result()).intake.tag !== "dismissed") expect.unreachable();
        expect(item.inputs("intake.dismissAdmission.v1")).toStrictEqual([
          { projectId: PROJECT, intakeId: "intake-1", reason: "access_step_refused" },
        ]);
        expect(records(item)).toStrictEqual([]);
      });
    }, 30000);

    // Why: intake owns the depth decision; the workflow must report it and start nothing.
    it("a refusal for depth is assessed and starts nothing", async () => {
      const refused = async () => ({ variant: "refused_depth", reasonRef: "depth", triggerId: "due-1" }) as const;
      await lab.item(
        { stagePlans: { build: stage(task("t1")) } },
        { "intake.prepareAdmission.v1": refused },
        async (item) => {
          const { intake, item: end } = await item.result();
          if (intake.tag !== "refused_depth") expect.unreachable();
          if (end.tag !== "received") expect.unreachable();
          // The check-in intake prepared, not a new one nothing is stored for.
          expect(
            (item.inputs("checkIn.assess.v1") as { triggerId: string }[]).map(({ triggerId }) => triggerId),
          ).toStrictEqual(["due-1"]);
        },
      );
    });

    // Why: a plan the workflow cannot finish must be refused before any run is paid for.
    it("a gate this workflow does not carry is refused at the start", async () => {
      await lab.item({ stagePlans: { build: { gates: ["validator"], tasks: [task("t1")] } } }, {}, async (item) => {
        await expect(item.result()).rejects.toThrow();
        expect(records(item)).toMatchObject([NEVER_RAN]);
        if (item.calls.length !== 1) expect.unreachable();
      });
    });

    // Why: a first copy of a large repository takes many minutes. A try that is given up meanwhile starts it again and
    // again, and without a heartbeat a killed worker would be noticed only when all that time is over.
    it("the admission has the time that two Git steps take, and shows that it is alive", async () => {
      let given: { total: number; silent: number | undefined } | undefined;
      const admit = async () => {
        const { startToCloseTimeoutMs, heartbeatTimeoutMs } = activityInfo();
        given = { total: startToCloseTimeoutMs, silent: heartbeatTimeoutMs };
        return { variant: "admit" } as const;
      };
      await lab.item(
        { stagePlans: { build: stage(task("t1")) } },
        { "intake.prepareAdmission.v1": admit },
        async (item) => {
          await item.result();
        },
      );
      expect(given).toStrictEqual({ total: 1_800_000, silent: 60_000 });
    });

    // Why: one item is open in a project at a time. One that failed before it ran would keep every ticket from starting.
    for (const call of ["intake.prepareAdmission.v1", "releases.resolveItemManifest.v1"] as const) {
      it(`an item that fails at ${call} is stored as failed`, async () => {
        const refused = () => Promise.reject(ApplicationFailure.nonRetryable("refused", "invalid_request"));
        await lab.item({ stagePlans: { build: stage(task("t1")) } }, { [call]: refused }, async (item) => {
          await expect(item.result()).rejects.toThrow();
          expect(item.inputs("pipeline.recordTransition.v1")).toMatchObject([NEVER_RAN]);
        });
      });
    }
  });

  describe("tasks", () => {
    // Why: a join must wait for its last dependency, and each run must give its leases back once.
    it("six tasks fan out, and the join starts after the last of them", async () => {
      const fan = ["a", "b", "c", "d", "e", "f"];
      const plan = { ...stage(...fan.map((id) => task(id, "held")), task("join", "default", fan)), fanOut: true };
      await lab.item({ stagePlans: { build: plan } }, {}, async (item) => {
        await item.until("six running", running(6));
        for (const id of fan.slice(1)) await item.finishRun(id);
        const waiting = await item.until("one running", running(1));
        if (waiting.tasks["join" as keyof typeof waiting.tasks]?.tag !== "pending") expect.unreachable();
        await item.finishRun("a");
        if ((await item.result()).item.tag !== "closed") expect.unreachable();
        expect(releases(item)).toStrictEqual(Array(7).fill("run_ended"));
      });
    });

    // Why: a run that fails, or a child that dies without an answer, must end its task and stop its siblings,
    // never strand them or deliver. Both are one rule over the run's end, seen through the two ways it arrives.
    for (const profile of ["gives_up", "breaks"]) {
      it(`a run that ${profile} fails the item and closes its siblings`, async () => {
        await lab.item({ stagePlans: { build: stage(task("t1", "held"), task("t2", profile)) } }, {}, async (item) => {
          const { item: end, lastEscalation } = await item.result();
          if (end.tag !== "failed") expect.unreachable();
          if (lastEscalation !== "task_failed_after_retries") expect.unreachable();
          expect(releases(item)).toStrictEqual(["run_ended", "task_cancelled"]);
        });
      });
    }

    // Why: a journal the host couldn't read needs a different explanation from a task that failed.
    it("a journal outage reaches the owner as the reason the item failed", async () => {
      await lab.item({ stagePlans: { build: stage(task("t1", "journal_unread")) } }, {}, async (item) => {
        expect((await item.result()).item).toMatchObject({ tag: "failed", reasonRef: "journal_unread" });
        expect(records(item).at(-1)).toMatchObject({ toState: "failed", reasonRef: "journal_unread" });
      });
    });

    // Why: a person may take days. The wait must hold no slot or lease, keep its run, and give each back once.
    it("a two-day human step holds no slot and no lease", async () => {
      await lab.item({ stagePlans: { build: stage(task("t1", "held")) } }, {}, async (item) => {
        const beforeAll = await item.until("running", running(1));
        await item.signal("pipeline.humanStepRequested.v1", { projectId: PROJECT, stepId: "hs-1", assignmentId: "t1" });
        await item.until("waiting and released", (s) => running(0)(s) && releases(item).length > 0);
        expect(releases(item)).toStrictEqual(["run_enters_wait"]);
        await item.sleep("2 days");
        if ((await item.state()).heldTurnSlots !== 0) expect.unreachable();
        await item.closeStep("hs-1", "t1");
        await item.endStep("hs-1");
        const again = await item.until("running again", running(1));
        expect(again.runs).toStrictEqual(beforeAll.runs);
        // The desk's own request can still be on its way; the step is over, so it must not start another wait.
        await item.signal("pipeline.humanStepRequested.v1", { projectId: PROJECT, stepId: "hs-1", assignmentId: "t1" });
        await item.finishRun("t1");
        if ((await item.result()).item.tag !== "closed") expect.unreachable();
        expect(releases(item)).toStrictEqual(["run_ended", "run_enters_wait"]);
      });
    });

    // Why: signals have no order between senders. A closure that comes before its request must end the wait at once.
    it("a step closed before it was requested does not leave its task waiting", async () => {
      await lab.item({ stagePlans: { build: stage(task("t1", "held")) } }, {}, async (item) => {
        await item.until("running", running(1));
        await item.closeStep("hs-early", "t1");
        await item.signal("pipeline.humanStepRequested.v1", {
          projectId: PROJECT,
          stepId: "hs-early",
          assignmentId: "t1",
        });
        await item.finishRun("t1");
        if ((await item.result()).item.tag !== "closed") expect.unreachable();
      });
    });

    // Why: a run may end before the desk answers its setup request. Its task must still wait for the human.
    it("a run that ends during its setup request does not skip the human step", async () => {
      const desk = Promise.withResolvers<{ stepId: string; state: "with_human" }>();
      const setup = { ...task("t1"), humanSetup: SETUP };
      await lab.item(
        { stagePlans: { build: stage(setup) } },
        { "humanDesk.requestStep.v1": () => desk.promise },
        async (item) => {
          const { runs } = await item.until("asked", () => item.inputs("humanDesk.requestStep.v1").length === 1);
          expect(await item.child(`run/${Object.keys(runs)[0]}`)).toBe("COMPLETED");
          desk.resolve({ stepId: "hs-setup", state: "with_human" });
          await item.until("waiting", ({ tasks }) => JSON.stringify(tasks).includes("hs-setup"));
          await item.closeStep("hs-setup", "t1");
          await item.endStep("hs-setup");
          if ((await item.result()).item.tag !== "closed") expect.unreachable();
        },
      );
    });

    // Why: when the workflow itself fails, one task's failed cleanup must not leave another's leases held or be hidden.
    it("a failed cleanup of one task does not stop the others and is reported", async () => {
      const refuse = (type: string) => ApplicationFailure.nonRetryable(`${type} happened`, type);
      let released = 0;
      const fakes: Fakes = {
        "humanDesk.requestStep.v1": () => Promise.reject(refuse("access_denied")),
        "lease.release.v1": async () => {
          released += 1;
          if (released === 1) throw refuse("attempt_superseded");
          return RELEASED;
        },
      };
      const plan = stage(task("t1", "held"), { ...task("t2", "held"), humanSetup: SETUP });
      await lab.item({ stagePlans: { build: plan } }, fakes, async (item) => {
        await expect(item.result()).rejects.toThrow(
          expect.toSatisfy((error: Error) => /t1.*attempt_superseded/.test(String(error.cause))),
        );
        expect(releases(item)).toStrictEqual(["task_cancelled", "task_cancelled"]);
      });
    });

    // Why: a run can push until it has closed. The item's end lets the next ticket start, so it must come after that.
    it("an item that fails is stored as failed only when its runs have closed", async () => {
      const refused = () => Promise.reject(ApplicationFailure.nonRetryable("refused", "invalid_request"));
      const plan = stage(task("t1", "lingers"), task("t2"));
      await lab.item({ stagePlans: { build: plan } }, { "lease.release.v1": refused }, async (item) => {
        await item.called("lease.release.v1", 2);
        const { runs } = await item.until("told", ({ tasks }) => JSON.stringify(tasks).includes("cancelled"));
        expect<unknown>(Object.values(runs)).toStrictEqual(["t1"]);
        if (records(item).at(-1)?.toState !== "running") expect.unreachable();
        await item.finishRun("t1");
        await expect(item.result()).rejects.toThrow();
        expect(records(item).at(-1)).toMatchObject({ toState: "failed", reasonRef: "workflow_failed" });
      });
    });

    // Why: storage decides what the item is. An end that it refused is not one, and the item must get another.
    for (const [refused, end, told] of [
      [["delivered"], "failed", /refused/],
      [["closed"], "closed", /refused/],
      [["delivered", "failed"], "failed", /the end of the item is not stored/],
    ] as const) {
      it(`an item whose move to ${refused.join(" and ")} is refused goes to ${end}`, async () => {
        const left: string[] = [...refused];
        let revision = 0;
        const record: Fakes["pipeline.recordTransition.v1"] = async ({ itemId, toState }) => {
          const at = left.indexOf(toState);
          if (at >= 0) {
            left.splice(at, 1);
            throw ApplicationFailure.nonRetryable("refused", "invalid_request");
          }
          revision += 1;
          return { itemId, revision, recordedAt: AT };
        };
        const stagePlans = { build: stage(task("t1")) };
        await lab.item({ stagePlans }, { "pipeline.recordTransition.v1": record }, async (item) => {
          await expect(item.result()).rejects.toThrow(expect.toSatisfy((error: Error) => told.test(inspect(error))));
          if (records(item).at(-1)?.toState !== end) expect.unreachable();
        });
      });
    }

    // Why: the desk may refuse a setup step; that must be visible and must not become a wait nobody ends.
    it("a refused setup step is kept and the task goes on", async () => {
      const setup = {
        ...task("t1"),
        humanSetup: SETUP,
      } as const;
      await lab.item({ stagePlans: { build: stage(setup) } }, {}, async (item) => {
        if ((await item.result()).item.tag !== "closed") expect.unreachable();
        if ((await item.state()).lastRefusal?.reason !== "unsupported_step") expect.unreachable();
      });
    });
  });

  describe("owner commands", () => {
    // Why: two clients can deliver one command at the same moment; it must still happen once.
    it("concurrent Updates with one key pause once and share the answer", async () => {
      await lab.item({ stagePlans: { build: stage(task("t1", "held")) } }, {}, async (item) => {
        await item.until("running", running(1));
        const key = crypto.randomUUID();
        const answers = await Promise.all([1, 2, 3].map(() => item.command({ variant: "pause" }, key)));
        expect(answers).toStrictEqual(Array(3).fill({ variant: "applied", operationRef: key }));
        const pauses = (item.inputs("pipeline.recordTransition.v1") as { toState: string }[]).filter(
          ({ toState }) => toState === "paused",
        );
        if (pauses.length !== 1) expect.unreachable();
        await expect(item.command({ variant: "resume" }, key), "a key names one command").rejects.toThrow();
        await item.command({ variant: "resume" });
        await item.finishRun("t1");
        if ((await item.result()).item.tag !== "closed") expect.unreachable();
      });
    });

    // Why: cancel must reach everything the item owns: runs, leases, and each waiter of a shared human step.
    it("cancel closes runs, releases once and withdraws every waiter", async () => {
      const plan = stage(task("t1", "held"), task("t2", "held"), task("t3", "held"), task("t4", "default", ["t1"]));
      await lab.item({ stagePlans: { build: plan } }, {}, async (item) => {
        const { runs } = await item.until("running", running(3));
        const stepId = `hs_shared-${item.itemId}`;
        for (const assignmentId of ["t1", "t2"]) {
          await item.signal("pipeline.humanStepRequested.v1", { projectId: PROJECT, stepId, assignmentId });
        }
        await item.until("two waiting", running(1));
        await item.command({ variant: "cancel" });
        const end = await item.result();
        if (end.item.tag !== "cancelled") expect.unreachable();
        for (const runId of Object.keys(runs)) expect(await item.child(`run/${runId}`)).toBe("COMPLETED");
        expect(await item.child(`hs/${stepId}`)).toBe("COMPLETED");
        expect(releases(item)).toStrictEqual(["run_enters_wait", "run_enters_wait", "task_cancelled"]);
      });
    });

    // Why: a cancelled run can push until it has closed. Until then no other ticket may start, and the owner sees why.
    it("a cancelled item is stopping until its runs have closed", async () => {
      await lab.item({ stagePlans: { build: stage(task("t1", "lingers")) } }, {}, async (item) => {
        await item.until("running", running(1));
        const commandKey = crypto.randomUUID();
        await item.command({ variant: "cancel", reasonRef: "owner_cancelled" }, commandKey);
        const { item: now, runs } = await item.state();
        expect<unknown>([now.tag, Object.values(runs)]).toStrictEqual(["stopping", ["t1"]]);
        expect(records(item).at(-1)).toMatchObject({ fromState: "running", toState: "stopping", commandKey });
        await expect(item.command({ variant: "cancel" }), "it is being cancelled already").rejects.toThrow();
        await item.finishRun("t1");
        if ((await item.result()).item.tag !== "cancelled") expect.unreachable();
        const end = { fromState: "stopping", toState: "cancelled", commandKey, reasonRef: "owner_cancelled" };
        expect(records(item).at(-1)).toMatchObject(end);
      });
    });

    // Why: a paused item's run goes on. If it asks for another step then, the item must still wait for that step.
    it("a run that asks again while the item is paused gets its wait", async () => {
      await lab.item({ stagePlans: { build: stage(task("t1", "held")) } }, {}, async (item) => {
        await item.until("running", running(1));
        await item.signal("pipeline.humanStepRequested.v1", { projectId: PROJECT, stepId: "hs-a", assignmentId: "t1" });
        await item.until("waiting", running(0));
        await item.command({ variant: "pause" });
        await item.closeStep("hs-a", "t1");
        await item.signal("pipeline.humanStepRequested.v1", { projectId: PROJECT, stepId: "hs-b", assignmentId: "t1" });
        await item.until("waiting for the second", ({ tasks }) => JSON.stringify(tasks).includes("hs-b"));
        await item.command({ variant: "resume" });
        await item.closeStep("hs-b", "t1");
        await item.until("running again", running(1));
        await item.endStep("hs-a");
        await item.endStep("hs-b");
        await item.finishRun("t1");
        if ((await item.result()).item.tag !== "closed") expect.unreachable();
      });
    });

    // Why: a command for one run must not touch the item or the other runs.
    it("a stop for one run leaves the item running, and an unknown run is refused", async () => {
      await lab.item({ stagePlans: { build: stage(task("t1", "held")) } }, {}, async (item) => {
        const { runs } = await item.until("running", running(1));
        const [runId] = Object.keys(runs) as RunStart["runId"][];
        if (!runId) expect.unreachable();
        if ((await item.command({ variant: "stop", runId })).variant !== "applied") expect.unreachable();
        if ((await item.state()).item.tag !== "running") expect.unreachable();
        await expect(item.command({ variant: "stop", runId: "run-none" as typeof runId })).rejects.toThrow();
        await item.finishRun("t1");
        if ((await item.result()).item.tag !== "closed") expect.unreachable();
      });
    });

    // Why: the stop is the owner's latest word. A resume that was sent before it, but comes later, must not undo it.
    it("a resume decided before the latest stop is refused", async () => {
      await lab.item({ stagePlans: { build: stage(task("t1", "held")) } }, {}, async (item) => {
        const { runs } = await item.until("running", running(1));
        const [runId] = Object.keys(runs) as RunStart["runId"][];
        if (!runId) expect.unreachable();
        const resume = async (expectedRevision: string) => item.command({ variant: "resume", runId, expectedRevision });
        await item.command({ variant: "stop", runId });
        const seen = String((await item.state()).revision);
        if ((await resume(seen)).variant !== "applied") expect.unreachable();
        await item.command({ variant: "stop", runId });
        await expect(resume(seen)).rejects.toThrow();
        if ((await resume(String((await item.state()).revision))).variant !== "applied") expect.unreachable();
        await item.finishRun("t1");
        if ((await item.result()).item.tag !== "closed") expect.unreachable();
      });
    });

    // Why: letting the run go on withdraws the choice to end it from the same view.
    it("a cancel decided before a run went on is refused", async () => {
      await lab.item({ stagePlans: { build: stage(task("t1", "held")) } }, {}, async (item) => {
        const { runs } = await item.until("running", running(1));
        const [runId] = Object.keys(runs) as RunStart["runId"][];
        if (!runId) expect.unreachable();
        await item.command({ variant: "stop", runId });
        const expectedRevision = String((await item.state()).revision);
        await item.command({ variant: "resume", runId, expectedRevision });
        await expect(item.command({ variant: "cancel", expectedRevision })).rejects.toThrow(
          expect.toSatisfy(
            (error: unknown) =>
              error instanceof Error &&
              error.cause instanceof ApplicationFailure &&
              error.cause.type === "stale_revision",
          ),
        );
        const now = await item.state();
        if (now.item.tag !== "running") expect.unreachable();
        if ((await item.command({ variant: "cancel", expectedRevision: String(now.revision) })).variant !== "applied")
          expect.unreachable();
        if ((await item.result()).item.tag !== "cancelled") expect.unreachable();
      });
    });

    // Why: whoever sees the run stopping may answer with a resume at once. With the revision from before, it is refused.
    it("a stop and a resume each store their new revision before the run hears of them", async () => {
      const sent: string[][] = [];
      let seen: Item | undefined;
      let revision = 0;
      const record: Fakes["pipeline.recordTransition.v1"] = async ({ itemId, commandKey }) => {
        if (commandKey !== undefined && seen) sent.push((await seen.sent()).map(({ name }) => name));
        revision += 1;
        return { itemId, revision, recordedAt: AT };
      };
      const plans = { stagePlans: { build: stage(task("t1", "held")) } };
      await lab.item(plans, { "pipeline.recordTransition.v1": record }, async (item) => {
        seen = item;
        const [runId] = Object.keys((await item.until("running", running(1))).runs) as RunStart["runId"][];
        if (!runId) expect.unreachable();
        await item.command({ variant: "stop", runId });
        if (sent.length !== 1) expect.unreachable();
        if (sent[0]?.includes("session.runCommand.v1")) expect.unreachable();
        await item.command({ variant: "resume", runId });
        if (sent[1]?.filter((name) => name === "session.runCommand.v1").length !== 1) expect.unreachable();
        if ((await item.sent()).filter(({ name }) => name === "session.runCommand.v1").length !== 2)
          expect.unreachable();
        await item.finishRun("t1");
        if ((await item.result()).item.tag !== "closed") expect.unreachable();
      });
    });

    // Why: an outage behind a call must not hold up the owner's cancel.
    it("cancel works while a call keeps failing", async () => {
      const down = async () => Promise.reject(new Error("the store is down"));
      await lab.item({ stagePlans: { build: stage(task("t1")) } }, { "settings.snapshot.v1": down }, async (item) => {
        await item.until("selecting", ({ stage: at }) => at?.tag === "resolving_runtime");
        await item.command({ variant: "cancel" });
        if ((await item.result()).item.tag !== "cancelled") expect.unreachable();
      });
    });
  });

  // Why: what a run asks of its item and waits for must be answered, or the run and the item wait for ever.
  describe("what a run waits for", () => {
    it("a due check-in is released, and that nobody looked is recorded", async () => {
      await lab.item({ stagePlans: { build: stage(task("t1", "checks_in")) } }, {}, async (item) => {
        const { runs } = await item.until("running", running(1));
        const [runId] = Object.keys(runs);
        const due = {
          projectId: PROJECT,
          itemId: item.itemId,
          assignmentId: "t1",
          trigger: "every_turns",
          sourceId: "turn-15",
          settingsRevision: "set-1",
          evidenceCutRef: "cut-1",
        };
        await item.signal("pipeline.checkInDue.v1", { ...due, runId: "run-other" });
        await item.signal("pipeline.checkInDue.v1", { ...due, runId });
        if ((await item.result()).item.tag !== "closed") expect.unreachable();
        const { releasedCheckIns } = await item.state();
        expect(releasedCheckIns).toMatchObject([{ runId, trigger: "every_turns" }]);
        const triggerId = releasedCheckIns[0]?.triggerId;
        expect(await item.sent()).toStrictEqual([
          {
            to: `run/${runId}`,
            name: "session.checkInGate.v1",
            payload: { variant: "release", projectId: PROJECT, assignmentId: "t1", triggerId },
          },
        ]);
      });
    });

    // Why: the owner can do something about these, so "failed too often" would mislead them.
    for (const [profile, reason] of [
      ["moves", "run_needs_another_provider"],
      ["shows", "protected_value_shown"],
      ["brief_withheld", "brief_withheld"],
      ["puzzles", "unknown_frame:system_mystery"],
      ["misfits", "program_mismatch:hook_ran"],
      ["progress_silent", "progress_silent"],
      ["progress_loop", "progress_loop"],
      ["protected_path", "protected_path"],
      ["stays_down", "run_not_resumed:provision_failed"],
    ] as const)
      it(`a run that ends by ${reason} ends the item with that reason`, async () => {
        await lab.item({ stagePlans: { build: stage(task("t1", profile), task("t2", "held")) } }, {}, async (item) => {
          const { item: end, lastEscalation } = await item.result();
          expect([end.tag, lastEscalation]).toStrictEqual(["failed", reason]);
          expect(releases(item)).toStrictEqual(["task_cancelled", "task_cancelled"]);
        });
      });

    // Why: while the item is paused, both ends are only noted. The later one must not hide what the owner has to see.
    it("a run that gets no session afterwards doesn't hide a protected value that another one showed", async () => {
      const build = stage(task("t1", "shows_late"), task("t2", "stays_down_late"));
      await lab.item({ stagePlans: { build } }, {}, async (item) => {
        const { runs } = await item.until("running", running(2));
        await item.command({ variant: "pause" });
        for (const taskId of ["t1", "t2"]) {
          const [runId = ""] = Object.entries(runs).find(([, owner]) => owner === taskId) ?? [];
          await item.command({ variant: "cancel", runId: runId as RunId });
          await item.until(`${taskId} ended`, (state) => !Object.hasOwn(state.runs, runId));
        }
        await item.command({ variant: "resume" });
        const { item: end, lastEscalation } = await item.result();
        expect([end.tag, lastEscalation]).toStrictEqual(["failed", "protected_value_shown"]);
      });
    });

    it("a stopped run that asks for a successor is ended with its item", async () => {
      await lab.item({ stagePlans: { build: stage(task("t1", "held")) } }, {}, async (item) => {
        const { runs } = await item.until("running", running(1));
        const [runId = ""] = Object.keys(runs);
        const ask = { projectId: PROJECT, assignmentId: "t1", runId, commandKey: crypto.randomUUID() };
        await item.signal("pipeline.successorRequested.v1", { ...ask, assignmentId: "t9" });
        await item.command({ variant: "pause" });
        await item.command({ variant: "resume" });
        expect((await item.state()).item.tag, "another assignment's request changes nothing").toBe("running");
        await item.signal("pipeline.successorRequested.v1", ask);
        const { item: end, lastEscalation } = await item.result();
        expect([end.tag, lastEscalation]).toStrictEqual(["failed", "run_needs_another_provider"]);
        expect(await item.child(`run/${runId}`)).toBe("COMPLETED");
      });
    });

    // Why: a revision that is gone stays gone, so asking for ever would hide the failure.
    it("a stale revision fails the call instead of repeating it", async () => {
      const stale = () => Promise.reject(ApplicationFailure.create({ message: "moved on", type: "stale_revision" }));
      await lab.item(
        { stagePlans: { build: stage(task("t1")) } },
        { "pipeline.assessStage.v1": stale },
        async (item) => {
          await expect(item.result()).rejects.toThrow();
          if (item.inputs("pipeline.assessStage.v1").length !== 1) expect.unreachable();
          // Without a stored end the ticket could never be started again.
          const last = item.inputs("pipeline.recordTransition.v1").at(-1);
          expect(last).toMatchObject({ toState: "failed", reasonRef: "workflow_failed" });
        },
      );
    });
  });

  // Why: the role decides what a run may do, so it has to be the one its task was planned with.
  it("a run starts in its task's role, for its task alone", async () => {
    const plan = stage({ ...task("t1"), roleMode: "web" }, task("t2"));
    await lab.item({ stagePlans: { build: plan } }, {}, async (item) => {
      await item.result();
      expect<unknown>(
        (await item.runStarts()).map(({ assignmentId, roleMode, purpose }) => [assignmentId, roleMode, purpose]),
      ).toStrictEqual([
        ["t1", "web", "standard"],
        ["t2", "default", "standard"],
      ]);
    });
  });

  describe("continue-as-new", () => {
    let own: Lab;
    beforeEach(async () => {
      own = await Lab.open();
    });
    afterEach(() => own?.env.teardown());

    // Why: what arrives in one run of the workflow must hold in the next: the count, the commands and a migration.
    it("continue-as-new carries the state, the command keys and a pending migration", async () => {
      const stagePlans = { build: stage(task("t1", "held")), check: stage(task("t2")) };

      await own.item({ stagePlans, historySoftLimit: 1 }, {}, async (item) => {
        await item.until("running", running(1));
        const key = crypto.randomUUID();
        const migration = { variant: "request_migration", targetManifestRef: "man-2", planRef: "plan-1" } as const;
        const answer = await item.command(migration, key);
        await item.command({ ...migration, targetManifestRef: "man-3" });
        const { effectSeq } = await item.query<WorkflowCursor>(WORK_ITEM_CURSOR_QUERY);
        await item.finishRun("t1");
        await item.called("releases.checkMigration.v1");
        const parked = await item.until("parked", ({ item: now }) => now.tag === "parked_migration");
        if (parked.continuedRuns !== 1) expect.unreachable();
        if (!(parked.effectSeq > effectSeq)) expect.unreachable();
        const checked = item.inputs("releases.checkMigration.v1") as MigrationRequest[];
        expect(checked[0]).toMatchObject({
          workflowId: `wi/${item.itemId}`,
          checkKey: { variant: "command", commandKey: key },
        });
        expect(checked.map(({ target }) => target.variant === "planned" && target.targetManifestRef)).toStrictEqual([
          "man-2",
          "man-3",
        ]);
        expect(await item.command(migration, key)).toStrictEqual(answer);
        await item.command({ variant: "cancel" });
        if ((await item.result()).item.tag !== "cancelled") expect.unreachable();
      });
    });
  });

  // Why: a migration without a plan cannot be checked, so it must park the item rather than be lost.
  it("a migration signal without a target parks the item at the next stage", async () => {
    await lab.item({ stagePlans: { build: stage(task("t1", "held")), check: stage(task("t2")) } }, {}, async (item) => {
      await item.until("running", running(1));
      await item.signal("pipeline.migrationRequired.v1", {
        projectId: PROJECT,
        itemId: item.itemId,
        triggerRef: "rel-2",
      });
      await item.finishRun("t1");
      await item.until("parked", ({ item: now }) => now.tag === "parked_migration");
      if (item.inputs("releases.checkMigration.v1").length !== 0) expect.unreachable();
      await item.command({ variant: "cancel" });
      await item.result();
    });
  });

  // Why: work on a revoked runtime must stop, give back what it holds, and restart on another as its successor.
  it("a revocation of the stage's runtime restarts its unfinished tasks on a new one", async () => {
    let selections = 0;
    const resolve = async () => {
      selections += 1;
      return resolved(`rt-${selections}`, selections);
    };
    const plan = stage(task("t1"), task("t2", "held"));
    await lab.item({ stagePlans: { build: plan } }, { "releases.resolveRuntime.v1": resolve }, async (item) => {
      const beforeAll = await item.until("only t2 running", (s) => s.traversalSeq === 1 && running(1)(s) && t1Done(s));
      const other = { ...revocation, affectedManifestRefs: ["rt-9"] };
      await item.signal("pipeline.runtimeRevoked.v1", other);
      await item.signal("pipeline.runtimeRevoked.v1", revocation);
      const [old] = Object.keys(beforeAll.runs);
      const afterAll = await item.until("restarted", (s) => running(1)(s) && !Object.hasOwn(s.runs, old ?? ""));
      const toOld = (await item.sent()).filter(({ to }) => to === `run/${old}`);
      expect(toOld).toMatchObject([
        { name: "session.runFenced.v1", payload: { projectId: PROJECT, reason: "revoked", causeRef: "revo-1" } },
        { name: "session.runCommand.v1", payload: { projectId: PROJECT, kind: "cancel", causeRef: "revo-1" } },
      ]);
      if (afterAll.previousRuntime !== "rt-2") expect.unreachable();
      const scopes = item.inputs("releases.resolveRuntime.v1") as ResolutionScope[];
      expect(scopes.map(({ trigger }) => trigger)).toStrictEqual([
        { variant: "stage_entered" },
        { variant: "runtime_revoked", revocationId: "revo-1", revokedDigest: DIGEST },
      ]);
      if (!((scopes[0]?.effectSeq ?? 0) < (scopes[1]?.effectSeq ?? 0))) expect.unreachable();
      expect(await item.child(`run/${old}`)).toBe("COMPLETED");
      await item.finishRun("t2");
      if ((await item.result()).item.tag !== "closed") expect.unreachable();
      expect(releases(item)).toStrictEqual(["run_ended", "run_ended", "task_cancelled"]);
    });
  });

  // Why: a pause must not let a revoked run's result count: it is fenced and ended at once, not after the resume.
  it("a revocation while paused rejects the result of the revoked run", async () => {
    await lab.item({ stagePlans: { build: stage(task("t1", "held")) } }, ANOTHER_RUNTIME, async (item) => {
      await item.until("running", running(1));
      await item.command({ variant: "pause" });
      await item.signal("pipeline.runtimeRevoked.v1", revocation);
      await item.finishRun("t1");
      await item.until("the run closed", ({ runs }) => Object.keys(runs).length === 0);
      await item.command({ variant: "resume" });
      const { tasks } = await item.until("restarted or over", (s) => s.item.tag !== "running" || running(1)(s));
      if (Object.values(tasks)[0]?.tag !== "running") expect.unreachable();
      await item.finishRun("t1");
      if ((await item.result()).item.tag !== "closed") expect.unreachable();
    });
  });

  // Why: a setup only a human can do is owed by the task. A replacement run must not finish the task without it.
  it("a revocation keeps an open setup step owed by the replacement run", async () => {
    let asked = 0;
    const desk = async () => {
      asked += 1;
      return { stepId: `hs-setup-${asked}`, state: "with_human" } as const;
    };
    const plan = stage({ ...task("t1"), humanSetup: SETUP });
    await lab.item(
      { stagePlans: { build: plan } },
      { ...ANOTHER_RUNTIME, "humanDesk.requestStep.v1": desk },
      async (item) => {
        const waitsFor = (stepId: string) => (s: WorkItemSnapshot) => JSON.stringify(s.tasks).includes(stepId);
        await item.until("waiting", waitsFor("hs-setup-1"));
        await item.signal("pipeline.runtimeRevoked.v1", revocation);
        await item.until("waiting again", (s) => s.item.tag === "closed" || waitsFor("hs-setup-2")(s));
        if ((await item.state()).item.tag !== "running") expect.unreachable();
        await item.closeStep("hs-setup-2", "t1");
        await item.endStep("hs-setup-2");
        if ((await item.result()).item.tag !== "closed") expect.unreachable();
        if (asked !== 2) expect.unreachable();
      },
    );
  });

  // Why: a person can finish the step just as a revocation withdraws it. They must not be asked to do it twice.
  it("a setup step done while its waiter was withdrawn is not asked for again", async () => {
    const desk = async () => ({ stepId: "hs-done", state: "with_human" }) as const;
    const plan = stage({ ...task("t1"), humanSetup: SETUP });
    await lab.item(
      { stagePlans: { build: plan } },
      { ...ANOTHER_RUNTIME, "humanDesk.requestStep.v1": desk },
      async (item) => {
        await item.until("waiting", ({ tasks }) => JSON.stringify(tasks).includes("hs-done"));
        await item.command({ variant: "pause" });
        await item.signal("pipeline.runtimeRevoked.v1", revocation);
        await item.withdrawn("hs-done");
        await item.closeStep("hs-done", "t1");
        await item.command({ variant: "resume" });
        expect((await item.result()).item.tag).toBe("closed");
        if (item.inputs("humanDesk.requestStep.v1").length !== 1) expect.unreachable();
      },
    );
  });

  // Why: the desk owes a withdrawn waiter no closure, so a wait started by its late request would never end.
  it("a late request for a step withdrawn by a revocation starts no wait", async () => {
    await lab.item({ stagePlans: { build: stage(task("t1", "held")) } }, ANOTHER_RUNTIME, async (item) => {
      const { runs } = await item.until("running", running(1));
      const request = { projectId: PROJECT, stepId: "hs-withdrawn", assignmentId: "t1" };
      await item.signal("pipeline.humanStepRequested.v1", request);
      await item.until("waiting", running(0));
      await item.signal("pipeline.runtimeRevoked.v1", revocation);
      await item.until("restarted", (s) => running(1)(s) && !Object.hasOwn(s.runs, Object.keys(runs)[0] ?? ""));
      await item.signal("pipeline.humanStepRequested.v1", request);
      // An answered Update proves that the signal before it was handled.
      await item.command({ variant: "pause" });
      await item.command({ variant: "resume" });
      if ((await item.state()).heldTurnSlots !== 1) expect.unreachable();
      await item.finishRun("t1");
      if ((await item.result()).item.tag !== "closed") expect.unreachable();
    });
  });

  // Why: the desk can answer after the item let go of the task. Its step must be withdrawn, not left with a dead waiter.
  describe("late setup replies", () => {
    let own: Lab;
    beforeEach(async () => {
      own = await Lab.open();
    });
    afterEach(async () => {
      await own?.env.teardown();
    });

    for (const end of ["revocation", "cancel"] as const) {
      it(`a setup step the desk opens after a ${end} is withdrawn`, async () => {
        const first = Promise.withResolvers<{ stepId: string; state: "with_human" }>();
        let asked = 0;
        const desk = () => {
          asked += 1;
          return asked === 1 ? first.promise : Promise.resolve({ refused: true, reason: "declined_by_owner" } as const);
        };
        const plan = stage({ ...task("t1", "held"), humanSetup: SETUP });
        await own.item(
          { stagePlans: { build: plan } },
          { ...ANOTHER_RUNTIME, "humanDesk.requestStep.v1": desk },
          async (item) => {
            await item.until("asked", () => asked === 1);
            if (end === "cancel") await item.command({ variant: "cancel" });
            else await item.signal("pipeline.runtimeRevoked.v1", revocation);
            await item.until("let go", ({ tasks }) => JSON.stringify(tasks).includes("cancelled"));
            const stepId = `hs-late-${end}`;
            first.resolve({ stepId, state: "with_human" });
            if (end === "revocation") {
              await item.until("restarted", (s) => asked === 2 && s.lastRefusal !== null && running(1)(s));
              await item.finishRun("t1");
            }
            expect((await item.result()).item.tag).toBe(end === "cancel" ? "cancelled" : "closed");
            await item.withdrawn(stepId);
          },
        );
      });
    }
  });

  // Why: a run can ask for a step of its own first. The setup then has to be asked for again, not dropped.
  it("a setup step answered while the task waits for another is asked for again", async () => {
    const first = Promise.withResolvers<{ stepId: string; state: "with_human" }>();
    let asked = 0;
    const desk = () => {
      asked += 1;
      return asked === 1 ? first.promise : Promise.resolve({ stepId: "hs-s", state: "with_human" } as const);
    };
    const plan = stage({ ...task("t1", "held"), humanSetup: SETUP });
    await lab.item({ stagePlans: { build: plan } }, { "humanDesk.requestStep.v1": desk }, async (item) => {
      await item.until("asked", () => asked === 1);
      await item.signal("pipeline.humanStepRequested.v1", { projectId: PROJECT, stepId: "hs-own", assignmentId: "t1" });
      await item.until("waiting for its own", ({ tasks }) => JSON.stringify(tasks).includes("hs-own"));
      first.resolve({ stepId: "hs-s", state: "with_human" });
      await item.withdrawn("hs-s");
      await item.closeStep("hs-own", "t1");
      await item.endStep("hs-own");
      await item.until("waiting for the setup", ({ tasks }) => JSON.stringify(tasks).includes("hs-s"));
      await item.closeStep("hs-s", "t1");
      await item.until("running again", running(1));
      await item.finishRun("t1");
      if ((await item.result()).item.tag !== "closed") expect.unreachable();
      if (asked !== 2) expect.unreachable();
    });
  });

  // Why: with every runtime revoked the item must park without failing, and go on by itself once there is one.
  it("an item without a usable runtime parks until there is one", async () => {
    let tries = 0;
    const resolve = async () => {
      tries += 1;
      return tries < 3
        ? ({ variant: "parked", reason: "runtime_revoked", evidenceRef: "ev-1" } as const)
        : resolved("rt-1");
    };
    await lab.item(
      { stagePlans: { build: stage(task("t1")) } },
      { "releases.resolveRuntime.v1": resolve },
      async (item) => {
        await item.until("parked", ({ item: now }) => now.tag === "parked_runtime");
        if ((await item.result()).item.tag !== "closed") expect.unreachable();
        if (tries !== 3) expect.unreachable();
      },
    );
  });

  // Why: no eligible runtime is a wait like a revoked one, and a revocation that turns out not to matter is no runtime.
  it("a missing runtime and a revocation that changes nothing both lead to another selection", async () => {
    const answers = [resolved("rt-1"), { variant: "revocation_not_affecting", evidenceRef: "ev-1" } as const];
    const missing = { variant: "unavailable", reason: "no_eligible_runtime", evidenceRef: "ev-1" } as const;
    let promoted = false;
    const resolve = async () => answers.shift() ?? (promoted ? resolved("rt-1", 1) : missing);
    await lab.item(
      { stagePlans: { build: stage(task("t1", "held")) } },
      { "releases.resolveRuntime.v1": resolve },
      async (item) => {
        await item.until("running", running(1));
        await item.signal("pipeline.runtimeRevoked.v1", revocation);
        await item.until("parked", ({ item: now }) => now.tag === "parked_runtime");
        promoted = true;
        await item.sleep("1 minute");
        await item.until("running again", running(1));
        await item.finishRun("t1");
        if ((await item.result()).item.tag !== "closed") expect.unreachable();
        const triggers = (item.inputs("releases.resolveRuntime.v1") as ResolutionScope[]).map((s) => s.trigger.variant);
        expect(triggers.slice(0, 3)).toStrictEqual(["stage_entered", "runtime_revoked", "stage_entered"]);
      },
    );
  });

  // Why: a migration must not wait for a stage to run on the old release, and no closed traversal exists to name yet.
  it("a migration asked for before the first stage is checked before it", async () => {
    const stagePlans = { build: stage(task("t1", "held")) };
    const allowed: MigrationDisposition = {
      variant: "authorized",
      toBuild: "build-2",
      compatibilityEvidenceRef: "ev-1",
      authorization: { variant: "rule", ruleRef: "rule-1" },
      evidenceObligationRefs: [],
    };
    const asked = Promise.withResolvers<void>();
    const fakes: Fakes = {
      "releases.checkMigration.v1": async () => allowed,
      "intake.prepareAdmission.v1": async () => {
        await asked.promise;
        return { variant: "admit" };
      },
    };
    await lab.item({ stagePlans }, fakes, async (item) => {
      await item.signal("pipeline.migrationRequired.v1", {
        projectId: PROJECT,
        itemId: item.itemId,
        triggerRef: "rel-2",
        targetManifestRef: "man-2",
        planRef: "plan-1",
      });
      asked.resolve();
      await item.until("running", running(1));
      const checked = item.inputs("releases.checkMigration.v1") as MigrationRequest[];
      expect(checked.map(({ checkKey, boundaryTraversalId }) => [checkKey, boundaryTraversalId])).toStrictEqual([
        [{ variant: "trigger", triggerRef: "rel-2" }, undefined],
      ]);
      await item.finishRun("t1");
      if ((await item.result()).item.tag !== "closed") expect.unreachable();
    });
  });

  // Why: finished tasks are not proof. Only control's assessment passes a stage, and a delivery carries its evidence.
  describe("stage assessment", () => {
    type Assess = NonNullable<Fakes["pipeline.assessStage.v1"]>;
    const passed = (input: Parameters<Assess>[0]): Awaited<ReturnType<Assess>> => {
      const { requestId: _, ...stageOf } = input;
      return { variant: "passed", evidence: { ...stageOf, assessmentRef: "sa-1", outputs: [], checkpoints: [] } };
    };
    const stagePlans = { build: stage(task("t1")) };

    it("pending evidence is shown and asked for again, and the delivery names the pass", async () => {
      const arrived = Promise.withResolvers<void>();
      const assess: Assess = async (input) => {
        if (asks++ === 0) return { variant: "pending", evidenceRef: "ev-ci" };
        await arrived.promise;
        return passed(input);
      };
      let asks = 0;
      await lab.item({ stagePlans }, { "pipeline.assessStage.v1": assess }, async (item) => {
        await item.until("waiting for the evidence", ({ awaitedEvidence }) => awaitedEvidence === "ev-ci");
        const cursor = await item.query<{ awaitingEvidenceIds: string[] }>("pipeline.cursor.v1");
        expect(cursor.awaitingEvidenceIds).toStrictEqual(["ev-ci"]);
        arrived.resolve();
        if ((await item.result()).item.tag !== "closed") expect.unreachable();
        const requests = item.inputs("pipeline.assessStage.v1") as { requestId: string }[];
        if (new Set(requests.map(({ requestId }) => requestId)).size !== 2) expect.unreachable();
        const records = item.inputs("pipeline.recordTransition.v1") as TransitionRecordRequest[];
        const delivered = records.find(({ toState }) => toState === "delivered");
        if (delivered?.stageEvidence?.assessmentRef !== "sa-1") expect.unreachable();
      });
    });

    it("a finding without a way back ends the item with the finding's reason", async () => {
      const assess: Assess = async () => ({
        variant: "finding",
        findingId: "find-1",
        kind: "local_fix",
        reasonRef: "no_change_summary",
      });
      await lab.item({ stagePlans }, { "pipeline.assessStage.v1": assess }, async (item) => {
        await item.result();
        const last = item.inputs("pipeline.recordTransition.v1").at(-1);
        expect(last).toMatchObject({ toState: "failed", reasonRef: "no_change_summary" });
      });
    });

    it("an escalated assessment stops the item", async () => {
      const assess: Assess = async () => ({ variant: "escalated", findingId: "find-1" });
      await lab.item({ stagePlans }, { "pipeline.assessStage.v1": assess }, async (item) => {
        const { item: end, lastEscalation } = await item.result();
        expect([end.tag, lastEscalation]).toStrictEqual(["failed", "stage_assessment_escalated"]);
      });
    });
  });
});

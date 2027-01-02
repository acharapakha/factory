import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import {
  type ChangeSummary,
  type ItemId,
  type RoundState,
  type StepDispatchRequest,
  type TransitionRecordRequest,
  validateItemId,
  validateProjectId,
} from "@acharapakha/factory-contracts";
import { ItemStartStore } from "@acharapakha/factory-platform-db/started-service-store";
import { ApplicationFailure } from "@temporalio/workflow";
import { assessChangeCheck, pipelineActivities } from "../src/activities/index.ts";
import { decisions, END_REASONS } from "../src/workflows/index.ts";

import { approvalPending, approve, codeHost, restless } from "./code-host.ts";
import type { Fakes } from "./contract-checks.ts";
import { ACCEPTED, AT, approvalScope, healthy, Lab, SHIP, shippedType, stage, stepDigest, task } from "./harness.ts";

const { nextRound } = decisions;
const writer = stage(task("writer"));

describe("ticket rounds", () => {
  let lab: Lab;
  let releaseProbe: (() => void) | undefined;
  beforeEach(async () => {
    lab = await Lab.open();
  });
  afterEach(() => {
    releaseProbe?.();
    releaseProbe = undefined;
    return lab.env.teardown();
  });

  it("every stop starts the same item again with its reason", async () => {
    const repeatable = END_REASONS.filter((reason) => !/^(?:change_unscannable|scan_unavailable)(?::|$)/.test(reason));
    let index = 0;
    const times: number[] = [];
    const fakes = healthy();
    const read = fakes["pipeline.readRound.v1"];
    if (!read) expect.unreachable();
    await lab.item(
      { stagePlans: { implement: writer } },
      {
        ...fakes,
        "pipeline.readRound.v1": async (request) => ({ ...(await read(request)), finishedRevision: `commit-${index}` }),
        "pipeline.assessStage.v1": async ({ requestId, ...scope }) => {
          times.push(await lab.env.currentTimeMs());
          const reasonRef = repeatable[index++];
          return reasonRef
            ? { variant: "finding", kind: "rejected", findingId: requestId, reasonRef }
            : { variant: "passed", evidence: { ...scope, assessmentRef: requestId, outputs: [], checkpoints: [] } };
        },
      },
      async (item) => {
        expect((await item.result()).item.tag).toBe("closed");
        expect(times).toEqual(Array(repeatable.length + 1).fill(times[0]));
        const transitions = item.inputs("pipeline.recordTransition.v1") as TransitionRecordRequest[];
        expect(transitions.every((t) => t.itemId === item.itemId && t.toState !== "failed")).toBe(true);
        expect(transitions.filter((t) => t.enteredStage).map((t) => t.reasonRef)).toStrictEqual([
          undefined,
          ...repeatable,
        ]);
      },
    );
  });

  for (const corrected of [false, true]) {
    it(`starts one writer correction and ${corrected ? "accepts it" : "pauses on a second refusal"}`, async () => {
      const reason = "change_unscannable:decode-depth-exceeded:src~file.ts";
      const plan = stage(task("writer", "scan_refusal"));
      await lab.item({ stagePlans: { implement: plan } }, {}, async (item) => {
        await item.until("original writer", (s) => Object.keys(s.runs).length === 1);
        await item.finishRun("writer");
        const correction = await item.until(
          "correction writer",
          (s) => s.round?.reason === reason && Object.keys(s.runs).length === 1,
        );
        expect(correction.roundHistory).toBeUndefined();
        if (corrected) {
          const runId = Object.keys(correction.runs)[0];
          await lab.env.client.workflow
            .getHandle(`run/${runId}`)
            .signal("session.checkInGate.v1", { variant: "release" });
          expect((await item.result()).item.tag).toBe("closed");
        } else {
          await item.finishRun("writer");
          await item.until("scan pause", (s) => s.item.tag === "paused");
          expect(item.inputs("pipeline.recordTransition.v1").at(-1)).toMatchObject({
            toState: "paused",
            reasonRef: reason,
          });
        }
        const entries = (item.inputs("pipeline.recordTransition.v1") as TransitionRecordRequest[]).filter(
          (record) => record.enteredStage,
        );
        expect(entries.map(({ reasonRef }) => reasonRef)).toEqual([undefined, reason]);
      });
    });
  }

  it("a failing repository check on a test absent from the ticket starts another round before publication", async () => {
    const { entry, stagePlans } = shippedType("ticket-first");
    const heads = ["a", "b", "c", "d"].map((letter) => letter.repeat(40));
    let assessments = 0;
    const times: number[] = [];
    let summary: ChangeSummary["checks"] = [
      { command: "pnpm run check:changed", end: { variant: "exited", exitCode: 1 }, output: "FAIL imported.test.ts" },
    ];
    const read = {
      changeSummary: async (_itemId: string, revision: string) => {
        expect(revision).toBe(heads[Math.min(assessments, heads.length) - 1] ?? expect.unreachable());
        return { checks: summary } as ChangeSummary;
      },
    };
    let denied = false;
    const fakes = healthy(() => denied);
    const readRound = fakes["pipeline.readRound.v1"];
    if (!readRound) expect.unreachable();
    await lab.item(
      { stagePlans, workDefinition: entry.definition },
      {
        ...fakes,
        "pipeline.readRound.v1": async (request) => ({
          ...(await readRound(request)),
          headRevision: heads[Math.min(assessments, heads.length) - 1] ?? expect.unreachable(),
          finishedRevision: heads[Math.min(assessments, heads.length) - 1] ?? expect.unreachable(),
        }),
        "pipeline.assessStage.v1": async ({ requestId, ...scope }) => {
          if (scope.stageId === "implement") {
            times.push(await lab.env.currentTimeMs());
            assessments++;
            const headRevision = heads[Math.min(assessments, heads.length) - 1];
            if (!headRevision) expect.unreachable();
            const runs = [{ phase: "completed", headRevision }] as const;
            if (assessments <= heads.length) {
              const red = await assessChangeCheck(read, scope.itemId, requestId, runs);
              if (!red) expect.unreachable();
              return red;
            }
            const own = { command: "make test", end: { variant: "exited", exitCode: 1 } } as const;
            const late = { variant: "not_finished", reason: "time_limit" } as const;
            for (const check of [own, { ...own, end: late }, { command: "pnpm run check:changed", end: late }]) {
              summary = [{ ...check, place: "machine", fromSettings: true }];
              expect(await assessChangeCheck(read, scope.itemId, requestId, runs)).toMatchObject({ kind: "local_fix" });
            }
            // Without the mark it is a command that an older ticket named.
            summary = [own];
            expect(await assessChangeCheck(read, scope.itemId, requestId, runs)).toBeUndefined();
            summary = [{ command: "pnpm run check:changed", end: { variant: "not_finished", reason: "time_limit" } }];
            expect(await assessChangeCheck(read, scope.itemId, requestId, runs)).toBeUndefined();
          }
          return { variant: "passed", evidence: { ...scope, assessmentRef: requestId, outputs: [], checkpoints: [] } };
        },
      },
      async (item) => {
        await item.until("approval", approvalPending);
        const records = item.inputs("pipeline.recordTransition.v1") as TransitionRecordRequest[];
        const entries = records.filter((record) => record.enteredStage);
        expect(entries.map((r) => [r.itemId, r.enteredStage?.stageId, r.reasonRef])).toEqual([
          [item.itemId, "implement", undefined],
          ...heads.map(() => [item.itemId, "implement", "change_checks_failed"]),
          [item.itemId, "ship", undefined],
        ]);
        expect(times.slice(1).map((time, index) => time - (times[index] ?? NaN))).toEqual([0, 0, 0, 0]);
        expect(entries[3]?.enteredStage?.roundHistory).toEqual({
          count: 3,
          ends: heads
            .slice(0, 3)
            .map((headRevision) => ({ reason: "change_checks_failed", headRevision, durationMs: 0 })),
        });
        expect(entries[4]?.enteredStage?.roundHistory).toBeUndefined();
        expect(item.inputs("gate.planPublication.v1")).toHaveLength(1);
        expect(item.inputs("effect.dispatch.v1")).toHaveLength(0);
        denied = true;
        await item.resolveApproval("denied");
        expect((await item.result()).item.tag).toBe("cancelled");
      },
    );
  });

  it("an exception resumes from storage at implement", async () => {
    let once = true;
    await lab.item(
      { stagePlans: { start: writer, implement: writer, review: writer } },
      {
        "pipeline.assessStage.v1": async ({ requestId, ...scope }) => {
          if (scope.stageId === "review" && once) {
            once = false;
            throw ApplicationFailure.nonRetryable("lost", "invalid_request");
          }
          return { variant: "passed", evidence: { ...scope, assessmentRef: requestId, outputs: [], checkpoints: [] } };
        },
      },
      async (item) => {
        expect((await item.result()).item.tag).toBe("closed");
        const records = item.inputs("pipeline.recordTransition.v1") as TransitionRecordRequest[];
        expect(records.flatMap((t) => (t.enteredStage ? [t.enteredStage.stageId] : []))).toStrictEqual([
          "start",
          "implement",
          "review",
          "implement",
          "review",
        ]);
      },
    );
  });

  it("an owner denial cancels without another stage", async () => {
    await lab.item({ stagePlans: { ship: SHIP } }, {}, async (item) => {
      await item.until("approval", approvalPending);
      await item.resolveApproval("denied");
      expect((await item.result()).item.tag).toBe("cancelled");
      expect(item.inputs("effect.dispatch.v1").length).toBe(0);
    });
  });

  for (const moves of [1, 2]) {
    it(`one review and one approval cover ${moves} clean joins`, async () => {
      const { host, fakes } = restless(moves, "broker");
      const dispatch = fakes["effect.dispatch.v1"];
      if (!dispatch) expect.unreachable();
      const calls: Fakes = {
        ...fakes,
        "gate.assess.v1": async ({ operationKey }) => ({
          variant: "owner_required",
          assessmentRef: operationKey,
          reasons: ["evidence_missing"],
          approvalScope: approvalScope("appr-1", undefined, operationKey),
        }),
        "effect.dispatch.v1": async (request) => {
          if (host.base <= moves) return dispatch(request);
          const { operationId, operationKey, stepId, approval } = request;
          if (approval?.approvalId !== "appr-1") expect.unreachable();
          expect(approval.stepScopeDigest).toBe(stepDigest(stepId, operationKey));
          host.sent.push(`${operationKey} ${stepId}`);
          return { operationId, stepId, receiptState: "observed", observationRefs: [] };
        },
      };
      const { entry, stagePlans } = shippedType("ticket-with-review");
      await lab.item({ stagePlans, workDefinition: entry.definition }, calls, async (item) => {
        expect((await item.until("approval", approvalPending)).roundHistory).toBeUndefined();
        await approve(item, "appr-1");
        const end = await item.result();
        expect(end.item.tag).toBe("closed");
        expect(end.edgeCounters.review_passed).toBe(1);
        expect((await item.state()).roundHistory).toBeUndefined();
        expect(item.inputs("approval.request.v1")).toHaveLength(1);
        expect(host.sent).toStrictEqual(["push", "pr", "merge"].map((step) => `op-key-1.${moves + 1} ${step}`));
      });
    });
  }

  it("a replacement execution retries acceptance on the stored traversal and never merges twice", async () => {
    let calls = 0;
    const visit = { stageId: "ship", traversalId: "original", traversalSeq: 7 };
    const position = { status: "running" as const, revision: 12 };
    const recovery = { ...position, execution: "old", effectSeq: 61, visit, committedOutputs: [] };
    await lab.item(
      { stagePlans: { ship: SHIP }, recovery },
      {
        "pipeline.readRound.v1": async ({ projectId, itemId }) => {
          if (!itemId) expect.unreachable();
          const scope = { projectId, itemId, traversalId: visit.traversalId };
          const mergedAcceptance = { scope, operationKey: "op-key-1", approvalId: "appr-1", mergeStepId: "merge" };
          return { ...position, denied: false, implemented: true, mergedOperationId: "op-1", mergedAcceptance };
        },
        "pipeline.recordTransition.v1": async ({ itemId, expectedRevision = 0, effectSeq }) => {
          expect(effectSeq).toBeGreaterThan(61);
          expect(expectedRevision).toBe(position.revision);
          position.revision += 1;
          return { itemId, revision: position.revision, recordedAt: AT };
        },
        "gate.recordAccepted.v1": async ({ approvalId }) => {
          if (calls++) return { ...ACCEPTED, integrityDecisionRef: approvalId };
          throw ApplicationFailure.nonRetryable("lost", "invalid_request");
        },
      },
      async (item) => {
        expect((await item.result()).item.tag).toBe("closed");
        expect(item.inputs("gate.verifyMain.v1")[0]).toMatchObject({ traversalId: "original" });
        const attempts = item.inputs("gate.recordAccepted.v1");
        expect(attempts).toEqual([attempts[0], attempts[0]]);
        expect(item.inputs("effect.dispatch.v1")).toHaveLength(0);
      },
    );
  });

  // Why: each lost workflow takes its count with it, so the same try would be repeated for ever.
  for (const earlier of [1, 2]) {
    it(`a ticket recovered ${earlier} times before ${earlier === 2 ? "goes to the design step" : "tries again"}`, async () => {
      const visit = { stageId: "implement", traversalId: "original", traversalSeq: 7 };
      const position = { status: "running" as const, revision: 12 };
      const stored = { execution: "old", effectSeq: 61, manifestId: "man-1", visit, committedOutputs: [] };
      const recovery = { ...position, ...stored, earlier };
      await lab.item(
        { stagePlans: { implement: writer }, recovery },
        {
          ...healthy(),
          "pipeline.readRound.v1": async () => ({ ...position, denied: false, implemented: true }),
          "pipeline.recordTransition.v1": async ({ itemId }) => ({
            itemId,
            revision: ++position.revision,
            recordedAt: AT,
          }),
        },
        async (item) => {
          expect((await item.result()).item.tag).toBe("closed");
          const records = item.inputs("pipeline.recordTransition.v1") as TransitionRecordRequest[];
          const entered = records.flatMap((t) => (t.enteredStage ? [t.enteredStage] : []));
          expect(entered.map((stage) => stage.roundHistory?.count)).toEqual([earlier === 2 ? 3 : undefined]);
        },
      );
    });
  }

  it("a lost dispatch answer waits for host proof under the old traversal and ships once", async () => {
    const { host, fakes } = codeHost(["green"]);
    const factory = healthy();
    const read = factory["pipeline.readRound.v1"];
    const dispatch = fakes["effect.dispatch.v1"];
    const probe = fakes["effect.settleRound.v1"];
    if (!read || !dispatch || !probe) expect.unreachable();
    let readable = false;
    let shipment: StepDispatchRequest | undefined;
    let mergedOperationId: string | undefined;
    await lab.item(
      { stagePlans: { implement: writer, ship: SHIP } },
      {
        ...factory,
        ...fakes,
        "pipeline.readRound.v1": async (input) => {
          const stored = await read(input);
          if (mergedOperationId && shipment?.approval) {
            const { scope, operationKey, approval, stepId: mergeStepId } = shipment;
            const mergedAcceptance = { scope, operationKey, approvalId: approval.approvalId, mergeStepId };
            return { ...stored, mergedOperationId, mergedAcceptance };
          }
          if (!shipment?.scope.traversalId) return stored;
          const {
            operationId,
            stepId,
            scope: { traversalId },
          } = shipment;
          return { ...stored, shipment: { operationId, stepId, traversalId } };
        },
        "effect.dispatch.v1": async (input) => {
          const result = await dispatch(input);
          if (input.stepId === "merge") {
            shipment = input;
            throw ApplicationFailure.nonRetryable("lost", "invalid_request");
          }
          return result;
        },
        "effect.settleRound.v1": async (input) => {
          if (input.stepId === "merge" && !readable) return { code: "probe_unavailable", retryable: true };
          const result = await probe(input);
          if (input.stepId === "merge") mergedOperationId = input.operationId;
          return result;
        },
      },
      async (item) => {
        await approve(item, "appr-1");
        await item.called("pipeline.readRound.v1");
        expect(host.sent).toStrictEqual(["op-key-1 push", "op-key-1 pr", "op-key-1 merge"]);
        expect(item.inputs("effect.settleRound.v1")).toContainEqual(
          expect.objectContaining({ stepId: "merge", scope: expect.objectContaining({ itemId: item.itemId }) }),
        );
        const polls = item.inputs("effect.settleRound.v1").length;
        const writes = item.inputs("pipeline.recordTransition.v1").length;
        await item.sleep("2 seconds");
        expect(item.inputs("effect.settleRound.v1")).toHaveLength(polls);
        expect(item.inputs("pipeline.recordTransition.v1")).toHaveLength(writes);
        await item.sleep("1 minute");
        const records = item.inputs("pipeline.recordTransition.v1") as TransitionRecordRequest[];
        expect(records.filter((t) => t.enteredStage?.stageId === "implement")).toHaveLength(1);
        expect(records.some((t) => t.toState === "failed")).toBe(false);
        readable = true;
        expect((await item.result()).item.tag).toBe("closed");
        expect(host.sent).toStrictEqual(["op-key-1 push", "op-key-1 pr", "op-key-1 merge"]);
        const merge = item.inputs("effect.dispatch.v1").at(-1) as StepDispatchRequest;
        expect(item.inputs("effect.settleRound.v1").at(-1)).toMatchObject({
          operationId: merge.operationId,
          stepId: "merge",
          scope: merge.scope,
        });
        expect(item.inputs("pipeline.readRound.v1").length).toBeGreaterThan(1);
      },
    );
  });

  for (const answer of ["late", "stored", "absent"] as const) {
    const absent = answer === "absent";
    it(
      absent
        ? "ships once in the next round after proof of an unsent merge"
        : `starts main repair after a ${answer} merge proof`,
      async () => {
        const { host, fakes } = restless(0, "broker");
        const store = healthy();
        const read = store["pipeline.readRound.v1"];
        const dispatch = fakes["effect.dispatch.v1"];
        const probe = fakes["effect.settleRound.v1"];
        if (!read || !dispatch || !probe) expect.unreachable();
        let lost: StepDispatchRequest | undefined;
        let proved = false;
        await lab.item(
          { stagePlans: { implement: writer, ship: SHIP } },
          {
            ...store,
            ...fakes,
            "pipeline.readRound.v1": async (input) => {
              const stored = await read(input);
              if (!lost?.scope.traversalId) return stored;
              if (proved) {
                if (absent) return { ...stored, finishedRevision: "head-1" };
                if (!lost.approval) expect.unreachable();
                return {
                  ...stored,
                  mergedOperationId: lost.operationId,
                  mergedAcceptance: {
                    scope: lost.scope,
                    operationKey: lost.operationKey,
                    approvalId: lost.approval.approvalId,
                    mergeStepId: lost.stepId,
                  },
                };
              }
              return {
                ...stored,
                shipment: { operationId: lost.operationId, traversalId: lost.scope.traversalId, stepId: "merge" },
              };
            },
            "effect.dispatch.v1": async (input) => {
              if (input.stepId !== "merge" || lost) return dispatch(input);
              lost = input;
              if (absent) host.base++;
              else {
                await dispatch(input);
                proved = answer === "stored";
              }
              throw ApplicationFailure.nonRetryable("lost", "invalid_request");
            },
            "effect.settleRound.v1": async (input) => {
              proved = true;
              if (!absent) return probe(input);
              return {
                variant: "absent",
                authoritative: true,
                observedAt: "2026-12-29T00:00:00.000Z",
                evidenceRef: "absence",
              };
            },
            "gate.verifyMain.v1": async () =>
              absent ? { variant: "passed" } : { variant: "failed", check: "unit", cause: "caused_here" },
            "intake.startRepair.v1": async () => ({ variant: "started", repairItemId: "repair-example" as ItemId }),
            "gate.verifyRepair.v1": async () => ({ variant: "repaired" }),
          },
          async (item) => {
            await approve(item, "appr-1");
            if (absent) await approve(item, "appr-1-next");
            const result = await item.result();
            expect(result.item.tag).toBe("closed");
            expect(host.sent.filter((send) => send.endsWith(" merge"))).toHaveLength(1);
            if (absent) {
              const transitions = item.inputs("pipeline.recordTransition.v1") as TransitionRecordRequest[];
              expect(transitions.find((t) => t.enteredStage && t.reasonRef)?.reasonRef).toBe("merge_refused");
            } else {
              expect(result.lastEscalation).toBeNull();
              const roundProbes = item.inputs("effect.settleRound.v1");
              expect(roundProbes).toHaveLength(answer === "stored" ? 0 : 1);
              expect(item.inputs("gate.recordAccepted.v1")).toHaveLength(1);
              expect(item.inputs("intake.startRepair.v1")).toStrictEqual(item.inputs("gate.verifyMain.v1"));
              expect(item.inputs("intake.startRepair.v1")).toHaveLength(1);
            }
          },
        );
      },
    );
  }

  it("a refused PR after a recovered push starts the next round with the refusal", async () => {
    const { host, fakes } = restless(0, "broker");
    const store = healthy();
    const read = store["pipeline.readRound.v1"];
    const dispatch = fakes["effect.dispatch.v1"];
    const probe = fakes["effect.settleRound.v1"];
    if (!read || !dispatch || !probe) expect.unreachable();
    let shipment: RoundState["shipment"];
    let push: StepDispatchRequest | undefined;
    await lab.item(
      { stagePlans: { implement: writer, ship: SHIP } },
      {
        ...store,
        ...fakes,
        "pipeline.readRound.v1": async (input) => ({ ...(await read(input)), ...(shipment && { shipment }) }),
        "effect.dispatch.v1": async (input) => {
          const {
            operationId,
            scope: { traversalId },
            stepId,
          } = input;
          if (!push && stepId === "push" && traversalId) {
            await dispatch(input);
            push = input;
            shipment = { operationId, traversalId, stepId };
            throw ApplicationFailure.nonRetryable("lost", "invalid_request");
          }
          if (stepId === "pr" && shipment?.operationId === operationId) {
            shipment = undefined;
            return {
              operationId,
              stepId,
              receiptState: "denied",
              recoveryRef: "access_withdrawn",
              observationRefs: [],
            };
          }
          return dispatch(input);
        },
        "effect.settleRound.v1": async (input) => {
          if (!shipment || !push?.approval || input.stepId !== "push")
            return { code: "probe_unavailable", retryable: true };
          const { operationKey } = push;
          shipment = {
            ...shipment,
            stepId: "pr",
            publication: {
              operationKey,
              approval: { ...push.approval, stepScopeDigest: stepDigest("pr", operationKey) },
            },
          };
          return probe(input);
        },
      },
      async (item) => {
        await approve(item, "appr-1");
        await item.called("effect.dispatch.v1", 2);
        await item.sleep("1 minute");
        const transitions = item.inputs("pipeline.recordTransition.v1") as TransitionRecordRequest[];
        expect(transitions.find((t) => t.enteredStage && t.reasonRef)?.reasonRef).toBe("access_withdrawn");
        await item.command({ variant: "cancel" });
        expect((await item.result()).item.tag).toBe("cancelled");
        expect(host.sent).toStrictEqual(["op-key-1 push"]);
      },
    );
  });

  it("a stored merge survives a throwing owner job without a second implementation", async () => {
    const { host, fakes } = codeHost(["green"]);
    const factory = healthy();
    const read = factory["pipeline.readRound.v1"];
    const record = factory["pipeline.recordTransition.v1"];
    const probe = fakes["effect.probe.v1"];
    if (!read || !record || !probe) expect.unreachable();
    const merged = Promise.withResolvers<void>();
    const answer = Promise.withResolvers<void>();
    releaseProbe = answer.resolve;
    let mergedOperationId: string | undefined;
    await lab.item(
      { stagePlans: { implement: writer, ship: SHIP } },
      {
        ...factory,
        ...fakes,
        "pipeline.readRound.v1": async (input) => ({
          ...(await read(input)),
          ...(mergedOperationId && { mergedOperationId }),
        }),
        "effect.probe.v1": async (input) => {
          const result = await probe(input);
          if (input.stepId === "merge") {
            mergedOperationId = input.operationId;
            merged.resolve();
            await answer.promise;
          }
          return result;
        },
        "pipeline.recordTransition.v1": async (input) => {
          if (input.toState === "paused") throw ApplicationFailure.nonRetryable("lost", "invalid_request");
          return record(input);
        },
      },
      async (item) => {
        await approve(item, "appr-1");
        await merged.promise;
        expect((await item.command({ variant: "pause" })).variant).toBe("declined");
        answer.resolve();
        await item.called("pipeline.readRound.v1");
        const transitions = () => item.inputs("pipeline.recordTransition.v1") as TransitionRecordRequest[];
        expect(transitions().filter((t) => t.enteredStage?.stageId === "implement")).toHaveLength(1);
        await item.until("acceptance", (s) => s.roundRetry?.reason === "acceptance_not_recorded");
        await item.command({ variant: "cancel" });
        expect((await item.result()).item.tag).toBe("cancelled");
        expect(host.sent).toStrictEqual(["op-key-1 push", "op-key-1 pr", "op-key-1 merge"]);
      },
    );
  });

  it("alternating reasons without a new finished commit double the delay up to ten minutes", () => {
    for (const head of ["one", undefined]) {
      let round = head ? nextRound(undefined, "host_unreadable", head) : undefined;
      if (round) expect(round.delayMs).toBe(0);
      for (const [index, minutes] of [0, 1, 2, 4, 8, 10, 10, 10, 10].entries()) {
        round = nextRound(round, index % 2 ? "host_unreadable" : "workflow_failed", head);
        expect(round.delayMs).toBe(minutes * 60_000);
      }
      const reset = nextRound(round, "host_unreadable", "two");
      expect(reset.delayMs).toBe(0);
      const unchanged = nextRound(reset, "workflow_failed", "two");
      expect(unchanged.delayMs).toBe(0);
      expect(nextRound(unchanged, "host_unreadable", "two").delayMs).toBe(60_000);
    }
    const finished = nextRound(undefined, "host_unreadable", "one");
    const unread = nextRound(finished, "host_unreadable");
    expect(unread.delayMs).toBe(0);
    expect(nextRound(unread, "workflow_failed", "one").delayMs).toBe(60_000);
  });

  it("closes approvals before acknowledging the scheduled retry", async () => {
    const projectId = "11111111-aaaa-4111-8111-000000000001";
    const itemId = "item-1";
    if (!validateProjectId(projectId) || !validateItemId(itemId)) expect.unreachable();
    const { context, actor } = await new ItemStartStore(projectId).open();
    let openApproval = false;
    const record = pipelineActivities({
      context,
      producer: actor,
      servingBuild: "test",
      closeApprovals: async (target) => {
        expect(target).toBe(itemId);
        openApproval = false;
      },
    })["pipeline.recordTransition.v1"];
    const start = {
      projectId,
      itemId,
      workflowId: "wi/item-1",
      causation: { variant: "root", correlationId: "corr-1" },
      toState: "running",
    } as const;
    await record({
      ...start,
      fromState: "received",
      expectedRevision: 0,
      effectSeq: 1,
      enteredStage: { stageId: "ship", traversalId: "trv-1" },
    });
    openApproval = true;
    await record({
      ...start,
      fromState: "running",
      expectedRevision: 1,
      effectSeq: 2,
      roundRetry: { at: "2099-01-02T05:04:05.000Z", reason: "host_unreadable" },
    });
    expect(openApproval).toBe(false);
  });

  function changingHeads(returns: number, times: number[] = [], repeated = false): Fakes {
    const fakes = healthy();
    const read = fakes["pipeline.readRound.v1"];
    const assess = fakes["pipeline.assessStage.v1"];
    if (!read || !assess) expect.unreachable();
    let pass = 0;
    return {
      ...fakes,
      "pipeline.assessStage.v1": async (input) => {
        times.push(await lab.env.currentTimeMs());
        return ++pass <= returns
          ? {
              variant: "finding",
              kind: "rejected",
              reasonRef: repeated && pass % 2 ? "host_unreadable" : "change_checks_failed",
              findingId: input.requestId,
            }
          : assess(input);
      },
      "pipeline.readRound.v1": async (input) => ({
        ...(await read(input)),
        headRevision: `head-${pass}`,
        finishedRevision: repeated ? "same-writer-commit" : `head-${pass}`,
      }),
    };
  }

  it("starts at once after every new finished commit, including after many rounds", async () => {
    const times: number[] = [];
    await lab.item({ stagePlans: { implement: writer } }, changingHeads(12, times), async (item) => {
      expect((await item.result()).item.tag).toBe("closed");
      expect(times).toEqual(Array(13).fill(times[0]));
      const records = item.inputs("pipeline.recordTransition.v1") as TransitionRecordRequest[];
      const history = records.flatMap((record) => record.enteredStage?.roundHistory ?? []).at(-1);
      expect(history?.count).toBe(12);
      expect(history?.ends.map(({ headRevision }) => headRevision)).toEqual(
        Array.from({ length: 12 }, (_, index) => `head-${index + 1}`),
      );
    });
  });

  it("enters implementation without the minimum pause after a restart with an open approval", async () => {
    const fakes = changingHeads(3);
    const record = fakes["pipeline.recordTransition.v1"];
    if (!record) expect.unreachable();
    let failedPauseAt: number | undefined;
    const nextEntry = Promise.withResolvers<number>();
    await lab.item(
      { stagePlans: { implement: writer, ship: SHIP } },
      {
        ...fakes,
        "pipeline.recordTransition.v1": async (input) => {
          if (input.toState === "paused" && failedPauseAt === undefined) {
            failedPauseAt = await lab.env.currentTimeMs();
            throw ApplicationFailure.nonRetryable("lost", "invalid_request");
          }
          if (failedPauseAt !== undefined && input.enteredStage?.stageId === "implement") {
            nextEntry.resolve(await lab.env.currentTimeMs());
          }
          return record(input);
        },
      },
      async (item) => {
        await item.until("open approval", approvalPending);
        const records = item.inputs("pipeline.recordTransition.v1") as TransitionRecordRequest[];
        const entries = records.filter(({ enteredStage }) => enteredStage);
        expect(entries.findLast(({ enteredStage }) => enteredStage?.stageId === "implement")).toHaveProperty(
          "roundFailure",
        );
        const shipEntry = entries.findLast(({ enteredStage }) => enteredStage?.stageId === "ship");
        expect(shipEntry).toBeDefined();
        expect(shipEntry).not.toHaveProperty("roundFailure");
        expect((await item.state()).roundHistory?.count).toBe(3);
        expect((await item.command({ variant: "pause" })).variant).toBe("declined");
        if (failedPauseAt === undefined) expect.unreachable();
        expect(await nextEntry.promise).toBe(failedPauseAt);
        await item.until("four counted round ends", (state) => state.roundHistory?.count === 4);
        await item.command({ variant: "cancel" });
        expect((await item.result()).item.tag).toBe("cancelled");
      },
    );
  });

  it("cancels during the fourth-round pause on a repeated writer commit", async () => {
    await lab.item({ stagePlans: { implement: writer } }, changingHeads(3, [], true), async (item) => {
      await item.until("round-four pause", (state) => !!state.roundRetry);
      await item.command({ variant: "cancel" });
      expect((await item.result()).item.tag).toBe("cancelled");
      expect(item.inputs("pipeline.assessStage.v1")).toHaveLength(3);
    });
  });

  it("backs off repeated writer commits even after new joins, and caps the wait at ten minutes", async () => {
    const times: number[] = [];
    await lab.item({ stagePlans: { implement: writer } }, changingHeads(9, times, true), async (item) => {
      const { roundRetry } = await item.until("scheduled retry", (state) => state.roundRetry !== undefined);
      if (!roundRetry) expect.unreachable();
      expect(roundRetry).toEqual({
        at: new Date((times[2] ?? NaN) + 60_000).toISOString(),
        reason: "host_unreadable",
      });
      expect(item.inputs("pipeline.recordTransition.v1").at(-1)).toMatchObject({ roundRetry });
      expect((await item.result()).item.tag).toBe("closed");
      expect(times.slice(1).map((time, index) => (time - (times[index] ?? NaN)) / 60_000)).toEqual([
        0, 0, 1, 2, 4, 8, 10, 10, 10,
      ]);
      expect(item.inputs("pipeline.recordTransition.v1").at(-1)).not.toHaveProperty("roundRetry");
    });
  });

  it("reports consecutive failures across workflow runs and resets on a different reason", async () => {
    const times: number[] = [];
    const fakes = changingHeads(9, times, true);
    const assess = fakes["pipeline.assessStage.v1"];
    const read = fakes["pipeline.readRound.v1"];
    if (!assess || !read) expect.unreachable();
    await lab.item(
      { stagePlans: { implement: writer }, historySoftLimit: 1 },
      {
        ...fakes,
        "pipeline.readRound.v1": async (input) => ({
          ...(await read(input)),
          ...(times.length >= 7 && { finishedRevision: "new-writer-commit" }),
        }),
        "pipeline.assessStage.v1": async (input) => {
          const result = await assess(input);
          return result.variant === "finding"
            ? { ...result, reasonRef: times.length <= 4 ? "host_unreadable" : "change_checks_failed" }
            : result;
        },
      },
      async (item) => {
        const { roundRetry, continuedRuns } = await item.until("persisted retry after restart", (s) => !!s.roundRetry);
        expect(continuedRuns).toBeGreaterThan(0);
        const firstAt = new Date(times[0] ?? NaN).toISOString();
        const latestAt = new Date(times[2] ?? NaN).toISOString();
        expect(roundRetry?.at).toBe(new Date(Date.parse(latestAt) + 60_000).toISOString());
        expect(item.inputs("pipeline.recordTransition.v1").at(-1)).toMatchObject({
          roundRetry,
          roundFailure: { reason: "host_unreadable", count: 3, firstAt, latestAt },
        });
        expect((await item.result()).item.tag).toBe("closed");
        const laterAt = new Date(times[3] ?? NaN).toISOString();
        expect(Date.parse(laterAt)).toBeGreaterThan(Date.parse(firstAt));
        const changedAt = new Date(times[4] ?? NaN).toISOString();
        const latestChangedAt = new Date(times[5] ?? NaN).toISOString();
        const records = item.inputs("pipeline.recordTransition.v1") as TransitionRecordRequest[];
        const entries = records.filter((record) => record.enteredStage);
        expect(entries[2]).toMatchObject({
          roundFailure: { reason: "host_unreadable", count: 2, firstAt, latestAt: firstAt },
        });
        expect(entries[3]).toMatchObject({
          roundFailure: { reason: "host_unreadable", count: 3, firstAt, latestAt },
        });
        expect(entries[3]).not.toHaveProperty("roundRetry");
        expect(records.at(-1)).not.toHaveProperty("roundFailure");
        const failures = records.filter((record) => record.roundRetry).map((record) => record.roundFailure);
        expect(failures.slice(1)).toEqual([
          { reason: "host_unreadable", count: 4, firstAt, latestAt: laterAt },
          { reason: "change_checks_failed", count: 1, firstAt: changedAt, latestAt: changedAt },
          { reason: "change_checks_failed", count: 2, firstAt: changedAt, latestAt: latestChangedAt },
          {
            reason: "change_checks_failed",
            count: 3,
            firstAt: new Date(times[6] ?? NaN).toISOString(),
            latestAt: new Date(times[8] ?? NaN).toISOString(),
          },
        ]);
      },
    );
  });

  it("an item resume starts the scheduled round without waiting for the timer", async () => {
    const times: number[] = [];
    await lab.item({ stagePlans: { implement: writer } }, changingHeads(3, times, true), async (item) => {
      await item.until("scheduled retry", (state) => state.roundRetry !== undefined);
      const commandKey = crypto.randomUUID();
      expect(await item.command({ variant: "resume" }, commandKey)).toEqual({
        variant: "applied",
        operationRef: commandKey,
      });
      expect((await item.result()).item.tag).toBe("closed");
      expect(times).toEqual(Array(4).fill(times[0]));
      expect(item.inputs("pipeline.recordTransition.v1")).toContainEqual(
        expect.objectContaining({ commandKey, fromState: "running", toState: "running" }),
      );
    });
  });

  // Why: an owner corrects the refused ticket and expects the one new try to use the correction. A try on the earlier
  // text would be refused again and use up the only one.
  it("the try after a refused task waits for the ticket's current text, also across an outage and a pause", async () => {
    let ticket = "refused words";
    const read: string[] = [];
    let reachable = false;
    let hold: Promise<void> | undefined;
    const refresh = {
      ...healthy(),
      "intake.refreshTicket.v1": async () => {
        if (!reachable) throw new Error("The tracker doesn't answer");
        read.push(ticket);
        await hold;
        return "stored";
      },
    } satisfies Fakes;
    await lab.item({ stagePlans: { implement: stage(task("writer", "task_text_unsafe")) } }, refresh, async (item) => {
      const entered = () =>
        (item.inputs("pipeline.recordTransition.v1") as TransitionRecordRequest[]).filter((r) => r.enteredStage).length;
      const waiting = await item.until("wait for the tracker", (s) => s.roundRetry?.reason === "ticket_unread");
      expect(waiting.runs).toEqual({});
      expect(entered()).toBe(1);
      // A second failure is no second refusal, so the item neither starts an agent nor stands still for it.
      const calls = item.inputs("intake.refreshTicket.v1").length;
      await item.sleep("3 hours");
      expect(item.inputs("intake.refreshTicket.v1").length).toBeGreaterThan(calls);
      expect((await item.state()).item.tag).toBe("running");
      expect(entered()).toBe(1);

      ticket = "words of the first edit";
      const answer = Promise.withResolvers<void>();
      hold = answer.promise;
      reachable = true;
      expect((await item.command({ variant: "resume" })).variant).toBe("applied");
      await item.until("read", () => read.length === 1);
      expect((await item.command({ variant: "pause" })).variant).toBe("applied");
      ticket = "words of the last edit";
      answer.resolve();
      await item.sleep("2 days");
      expect(entered()).toBe(1);
      expect((await item.command({ variant: "resume" })).variant).toBe("applied");

      await item.until("standstill", (s) => s.item.tag === "paused");
      expect(item.inputs("pipeline.recordTransition.v1").at(-1)).toMatchObject({ reasonRef: "task_text_unsafe" });
      expect(entered()).toBe(2);
      expect(read).toEqual(["words of the first edit", "words of the last edit"]);
      await item.sleep("2 days");
      expect(read).toHaveLength(2);
    });
  });

  // Why: such a ticket took a slot every ten minutes for ever, and nobody learned what to correct.
  it("the same failed preparation five times in a row lets the ticket stand still with its reason", async () => {
    const reason = "preparation_failed:image_missing:image";
    await lab.item({ stagePlans: { implement: stage(task("writer", "unprepared")) } }, healthy(), async (item) => {
      const records = () => item.inputs("pipeline.recordTransition.v1") as TransitionRecordRequest[];
      const entered = () => records().filter((record) => record.enteredStage).length;
      expect((await item.until("retry", (s) => s.roundRetry !== undefined)).roundRetry?.reason).toBe(reason);
      await item.sleep("3 hours");
      await item.until("standstill", (s) => s.item.tag === "paused");
      expect(records().at(-1)).toMatchObject({
        toState: "paused",
        reasonRef: reason,
        roundFailure: { reason, count: 5 },
      });
      expect(records().at(-1)).not.toHaveProperty("roundRetry");
      expect(entered()).toBe(5);
      await item.sleep("2 days");
      expect(entered()).toBe(5);

      // A resume allows one more try.
      expect((await item.command({ variant: "resume" })).variant).toBe("applied");
      await item.until("second standstill", (s) => s.item.tag === "paused" && s.round?.failures === 6);
      expect(entered()).toBe(6);
    });
  });

  // Why: the run has already waited for eight days. Another round would wait as long again and never tell the owner.
  it("a quota that is still used up after the whole wait lets the ticket stand still at once", async () => {
    await lab.item({ stagePlans: { implement: stage(task("writer", "capped")) } }, healthy(), async (item) => {
      await item.until("standstill", (s) => s.item.tag === "paused");
      const records = item.inputs("pipeline.recordTransition.v1") as TransitionRecordRequest[];
      expect(records.at(-1)).toMatchObject({ toState: "paused", reasonRef: "preparation_failed:quota_wait_over" });
      expect(records.filter((record) => record.enteredStage)).toHaveLength(1);
    });
  });

  // Why: both pass without anybody's help, so a ticket that stood still would miss it.
  for (const [title, profile, reason] of [
    ["without a free place", "crowded_out", "preparation_failed:host_busy:place"],
    ["whose container engine is away", "engine_away", "preparation_failed:engine_unavailable:network"],
  ] as const)
    it(`a runner ${title} never lets the ticket stand still`, async () => {
      await lab.item({ stagePlans: { implement: stage(task("writer", profile)) } }, healthy(), async (item) => {
        const records = () => item.inputs("pipeline.recordTransition.v1") as TransitionRecordRequest[];
        await item.sleep("3 hours");
        const { roundRetry } = await item.until("another retry", (s) => s.roundRetry !== undefined);
        expect(roundRetry?.reason).toBe(reason);
        expect(records().filter((record) => record.enteredStage).length).toBeGreaterThan(6);
        expect(records().some(({ toState }) => toState === "paused")).toBe(false);
      });
    });

  for (const variant of ["pause", "stop"] as const)
    it(`a ${variant} without a run holds a waiting ticket until its resume`, async () => {
      const times: number[] = [];
      await lab.item({ stagePlans: { implement: writer } }, changingHeads(3, times, true), async (item) => {
        const waiting = await item.until("scheduled retry", (state) => state.roundRetry !== undefined);
        expect(waiting.runs).toEqual({});
        const commandKey = crypto.randomUUID();
        expect((await item.command({ variant }, commandKey)).variant).toBe("applied");
        expect(item.inputs("pipeline.recordTransition.v1")).toContainEqual(
          expect.objectContaining({ commandKey, fromState: "running", toState: "paused" }),
        );
        await item.sleep("2 days");
        expect((await item.state()).item.tag).toBe("paused");
        expect(times).toHaveLength(3);
        expect((await item.command({ variant: "resume" })).variant).toBe("applied");
        expect((await item.result()).item.tag).toBe("closed");
        expect(times).toHaveLength(4);
      });
    });

  for (const variant of ["pause", "stop"] as const)
    it(`a ${variant} during admission holds the item before its first agent until a resume`, async () => {
      const admission = Promise.withResolvers<void>();
      const admit = {
        ...healthy(),
        "intake.prepareAdmission.v1": async () => {
          await admission.promise;
          return { variant: "admit" } as const;
        },
      };
      await lab.item({ stagePlans: { implement: writer } }, admit, async (item) => {
        await item.called("intake.prepareAdmission.v1");
        await expect(item.command({ variant: "resume" })).rejects.toThrow();
        const commandKey = crypto.randomUUID();
        try {
          expect((await item.command({ variant })).variant).toBe("applied");
          expect((await item.command({ variant: "resume" })).variant).toBe("applied");
          expect((await item.command({ variant }, commandKey)).variant).toBe("applied");
        } finally {
          admission.resolve();
        }
        await item.until("held start", (state) => state.item.tag === "paused");
        await item.sleep("2 days");
        const records = item.inputs("pipeline.recordTransition.v1") as TransitionRecordRequest[];
        expect(records.at(-1)).toMatchObject({ commandKey, toState: "paused" });
        expect(records.some(({ enteredStage }) => enteredStage)).toBe(false);
        expect((await item.command({ variant: "resume" })).variant).toBe("applied");
        expect((await item.result()).item.tag).toBe("closed");
      });
    });

  it("replays old round histories with three returns and no cross-commit timer", async () => {
    const legacy = await Lab.legacy("pre-round-thinking.ts");
    try {
      await legacy.item({ stagePlans: { implement: writer } }, changingHeads(3), async (item) => {
        expect((await item.result()).item.tag).toBe("closed");
        const records = item.inputs("pipeline.recordTransition.v1") as TransitionRecordRequest[];
        expect(records.some((record) => record.enteredStage?.roundHistory)).toBe(false);
      });
    } finally {
      await legacy.env.teardown();
    }
  });

  it("replays delivery on red and the old count-based pause", async () => {
    const legacy = await Lab.legacy("pre-progress-backoff.ts");
    try {
      const red = { variant: "failed", check: "unit" } as const;
      await legacy.item({ stagePlans: { ship: SHIP } }, { "gate.verifyMain.v1": async () => red }, async (item) => {
        await approve(item, "appr-1");
        expect((await item.result()).lastEscalation).toBe("main_red:unit");
      });
      await legacy.item({ stagePlans: { implement: writer } }, changingHeads(3), async (item) => {
        await item.until("third round ended", (state) => state.roundHistory?.count === 3);
        await legacy.env.idle();
        expect(item.inputs("pipeline.assessStage.v1")).toHaveLength(3);
        await legacy.replayWithCurrent(item);
        const pausedAt = await legacy.env.currentTimeMs();
        await item.called("pipeline.readRound.v1", 3);
        expect((await item.result()).item.tag).toBe("closed");
        expect((await legacy.env.currentTimeMs()) - pausedAt).toBe(61_000);
      });
    } finally {
      await legacy.env.teardown();
    }
  });

  it("counts a routed review return before an approval", async () => {
    const { entry, stagePlans } = shippedType("ticket-with-review");
    const workDefinition = {
      ...entry.definition,
      edges: entry.definition.edges.map((edge) =>
        edge.edgeId === "review_unfinished"
          ? { ...edge, to: { variant: "stage" as const, stageId: "implement" } }
          : edge,
      ),
    };
    let returned = false;
    await lab.item(
      { stagePlans, workDefinition },
      {
        "pipeline.assessStage.v1": async ({ requestId, ...scope }) => {
          if (scope.stageId === "review" && !returned) {
            returned = true;
            return { variant: "finding", kind: "local_fix", findingId: requestId };
          }
          return { variant: "passed", evidence: { ...scope, assessmentRef: requestId, outputs: [], checkpoints: [] } };
        },
      },
      async (item) => {
        const { roundHistory } = await item.until("approval after review return", approvalPending);
        expect(roundHistory).toEqual({ count: 1, ends: [{ reason: "local_fix", durationMs: 0 }] });
        expect(item.inputs("pipeline.readRound.v1")).toHaveLength(1);
        await item.resolveApproval("denied");
        expect((await item.result()).item.tag).toBe("cancelled");
      },
    );
  });

  it("counts ship returns to the second writer and gives that writer the history", async () => {
    const { entry, stagePlans } = shippedType("ticket-with-review");
    const workDefinition = {
      ...entry.definition,
      stages: [...entry.definition.stages, { stageId: "revise" }],
      edges: [
        ...entry.definition.edges.map((edge) => {
          if (edge.edgeId === "impl_passed") return { ...edge, to: { variant: "stage" as const, stageId: "revise" } };
          if (edge.edgeId === "ship_sent_back")
            return { ...edge, to: { variant: "stage" as const, stageId: "revise" } };
          return edge;
        }),
        {
          edgeId: "revise_passed",
          from: "revise",
          onOutcome: "passed",
          to: { variant: "stage" as const, stageId: "review" },
        },
      ],
    };
    const { host, fakes } = codeHost(["green"]);
    const read = healthy()["pipeline.readRound.v1"];
    if (!read) expect.unreachable();
    const withCommit: Fakes = {
      ...fakes,
      "pipeline.readRound.v1": async (request) => ({
        ...(await read(request)),
        finishedRevision: `head-${host.head - 1}`,
      }),
    };
    await lab.item({ workDefinition, stagePlans: { ...stagePlans, revise: writer } }, withCommit, async (item) => {
      const start = await lab.env.currentTimeMs();
      for (let count = 0; count < 3; count++) {
        const { approval } = await item.until(
          "approval to return",
          (state) => approvalPending(state) && state.usedApprovals.length === count + 1,
        );
        if (!approval) expect.unreachable();
        host.head++;
        const { approvalId, scopeDigest } = approval;
        await item.resolveApproval("denied", { approvalId, scopeDigest, sentBack: true });
      }
      const { approval } = await item.until(
        "approval after the third return",
        (state) => approvalPending(state) && state.usedApprovals.length === 4,
      );
      expect(await lab.env.currentTimeMs()).toBe(start);
      const entries = item.inputs("pipeline.recordTransition.v1") as TransitionRecordRequest[];
      expect(
        entries.flatMap(({ enteredStage }) =>
          enteredStage?.roundHistory ? [{ stageId: enteredStage.stageId, ...enteredStage.roundHistory }] : [],
        ),
      ).toEqual([
        {
          stageId: "revise",
          count: 3,
          ends: Array.from({ length: 3 }, (_, i) => ({
            reason: "sent_back",
            headRevision: `head-${i + 1}`,
            durationMs: 0,
          })),
        },
      ]);
      if (!approval) expect.unreachable();
      const { approvalId, scopeDigest } = approval;
      await item.resolveApproval("approved", { approvalId, scopeDigest });
      expect((await item.result()).item.tag).toBe("closed");
    });
  });

  it("cancel interrupts the repeat wait", async () => {
    await lab.item(
      { stagePlans: { implement: writer } },
      {
        "pipeline.assessStage.v1": async ({ requestId }) => ({
          variant: "finding",
          kind: "rejected",
          reasonRef: "host_unreadable",
          findingId: requestId,
        }),
      },
      async (item) => {
        await item.called("pipeline.readRound.v1", 2);
        await item.until("first backoff", (state) => state.round?.delayMs === 60_000 && !!state.roundRetry);
        await item.command({ variant: "cancel" });
        expect((await item.result()).item.tag).toBe("cancelled");
        expect(item.inputs("pipeline.assessStage.v1").length).toBe(2);
      },
    );
  });

  it("a conflict starts a second implementation and only its reviewed resolution ships", async () => {
    const { entry, stagePlans } = shippedType("ticket-with-review");
    const { host, fakes } = restless(1, "gate", async () => {
      host.head++;
      return { variant: "refused", reason: "base_clash:src_a.ts" };
    });
    await lab.item({ stagePlans, workDefinition: entry.definition }, fakes, async (item) => {
      await approve(item, "appr-2");
      expect((await item.result()).item.tag).toBe("closed");
      const records = item.inputs("pipeline.recordTransition.v1") as TransitionRecordRequest[];
      expect(records.flatMap((t) => (t.enteredStage ? [t.enteredStage.stageId] : []))).toStrictEqual([
        "implement",
        "review",
        "ship",
        "implement",
        "review",
        "ship",
      ]);
      expect(records.find((t) => t.reasonRef)?.reasonRef).toBe("base_clash:src_a.ts");
      expect(host.sent).toStrictEqual(["op-key-2 push", "op-key-2 pr", "op-key-2 merge"]);
    });
  });

  it("clashes use up no try, however often the target branch moves", async () => {
    const { entry, stagePlans } = shippedType("ticket-with-review");
    const reviewed: number[] = [];
    const { host, fakes } = restless(7, "gate", async () => {
      host.head++;
      return { variant: "refused", reason: "base_clash:src_a.ts" };
    });
    const factory = healthy();
    const read = factory["pipeline.readRound.v1"];
    if (!read) expect.unreachable();
    await lab.item(
      { stagePlans, workDefinition: entry.definition },
      {
        ...factory,
        ...fakes,
        "pipeline.readRound.v1": async (input) => {
          reviewed.push(await lab.env.currentTimeMs());
          return { ...(await read(input)), headRevision: `head-${host.head}`, finishedRevision: `head-${host.head}` };
        },
      },
      async (item) => {
        await approve(item, "appr-8");
        expect((await item.result()).item.tag).toBe("closed");
        const records = item.inputs("pipeline.recordTransition.v1") as TransitionRecordRequest[];
        const stages = records.flatMap(({ enteredStage }) => (enteredStage ? [enteredStage] : []));
        expect(stages.filter(({ stageId }) => stageId === "implement")).toHaveLength(8);
        expect(stages.some(({ roundHistory }) => roundHistory)).toBe(false);
        expect(records.some(({ toState }) => toState === "failed")).toBe(false);
        expect(reviewed).toEqual(Array(7).fill(reviewed[0]));
      },
    );
  });

  it("a clash after a third return doesn't ask the writer to rethink the change again", async () => {
    const reasons = ["change_checks_failed", "change_checks_failed", "change_checks_failed", "base_clash:src_a.ts"];
    let pass = 0;
    const fakes = healthy();
    const read = fakes["pipeline.readRound.v1"];
    if (!read) expect.unreachable();
    await lab.item(
      { stagePlans: { implement: writer } },
      {
        ...fakes,
        "pipeline.readRound.v1": async (input) => ({ ...(await read(input)), finishedRevision: `head-${pass}` }),
        "pipeline.assessStage.v1": async ({ requestId, ...scope }) => {
          const reasonRef = reasons[pass++];
          return reasonRef
            ? { variant: "finding", kind: "rejected", findingId: requestId, reasonRef }
            : { variant: "passed", evidence: { ...scope, assessmentRef: requestId, outputs: [], checkpoints: [] } };
        },
      },
      async (item) => {
        expect((await item.result()).item.tag).toBe("closed");
        const records = item.inputs("pipeline.recordTransition.v1") as TransitionRecordRequest[];
        expect(records.flatMap(({ enteredStage }) => (enteredStage ? [enteredStage.roundHistory?.count] : []))).toEqual(
          [undefined, undefined, undefined, 3, undefined],
        );
      },
    );
  });

  it("an interrupted admission resumes with the same intake signal", async () => {
    let calls = 0;
    await lab.item(
      { stagePlans: { start: writer, implement: writer } },
      {
        "intake.prepareAdmission.v1": async () => {
          if (!calls++) throw ApplicationFailure.nonRetryable("fetch failed", "unroutable");
          return { variant: "admit" };
        },
      },
      async (item) => {
        expect((await item.result()).item.tag).toBe("closed");
        const attempts = item.inputs("intake.prepareAdmission.v1");
        expect(attempts.length).toBe(2);
        expect(attempts[0]).toStrictEqual(attempts[1]);
        const records = item.inputs("pipeline.recordTransition.v1") as TransitionRecordRequest[];
        expect(records.find((t) => t.enteredStage)?.enteredStage?.stageId).toBe("start");
      },
    );
  });

  it("the store can be away and then behind without losing the item", async () => {
    const factory = healthy();
    const read = factory["pipeline.readRound.v1"];
    const assess = factory["pipeline.assessStage.v1"];
    if (!read || !assess) expect.unreachable();
    let reads = 0;
    await lab.item(
      { stagePlans: { implement: writer } },
      {
        ...factory,
        "pipeline.assessStage.v1": async (input) => {
          if (!reads) throw ApplicationFailure.nonRetryable("lost", "invalid_request");
          return assess(input);
        },
        "pipeline.readRound.v1": async (input) => {
          if (++reads < 3) throw ApplicationFailure.nonRetryable("offline", "invalid_request");
          if (reads === 3) return { ...(await read(input)), revision: 0 };
          return read(input);
        },
      },
      async (item) => {
        expect((await item.result()).item.tag).toBe("closed");
        expect(reads).toBe(4);
        expect(item.inputs("pipeline.assessStage.v1").length).toBe(2);
      },
    );
  });

  it("a refused access step retries the same admission", async () => {
    let blocked = true;
    await lab.item(
      { stagePlans: { implement: writer } },
      {
        "intake.prepareAdmission.v1": async () => {
          if (!blocked) return { variant: "admit" };
          blocked = false;
          return { variant: "held", reasonRef: "repository_read" };
        },
      },
      async (item) => {
        expect((await item.result()).item.tag).toBe("closed");
        expect(item.inputs("intake.dismissAdmission.v1").length).toBe(0);
        expect(item.inputs("intake.prepareAdmission.v1").length).toBe(2);
      },
    );
  });

  it("a cancel with a lost receipt answers the owner and retries its refused finish", async () => {
    const factory = healthy();
    const record = factory["pipeline.recordTransition.v1"];
    if (!record) expect.unreachable();
    let finishes = 0;
    await lab.item(
      { stagePlans: { ship: SHIP } },
      {
        ...factory,
        "pipeline.recordTransition.v1": async (input) => {
          if (input.toState === "cancelled" && !finishes++)
            throw ApplicationFailure.nonRetryable("refused", "invalid_request");
          const receipt = await record(input);
          if (input.toState === "stopping") throw ApplicationFailure.nonRetryable("lost", "invalid_request");
          return receipt;
        },
      },
      async (item) => {
        await item.until("approval", approvalPending);
        await item.command({ variant: "cancel" });
        expect((await item.result()).item.tag).toBe("cancelled");
        expect(finishes).toBe(2);
      },
    );
  });

  it("an unproved push still calls for a join before planning the next round", async () => {
    let first = true;
    const dispatch = healthy()["effect.dispatch.v1"];
    if (!dispatch) expect.unreachable();
    await lab.item(
      { stagePlans: { ship: SHIP } },
      {
        "effect.dispatch.v1": async (input) => {
          if (first) {
            first = false;
            throw ApplicationFailure.nonRetryable("lost", "invalid_request");
          }
          return dispatch(input);
        },
      },
      async (item) => {
        await approve(item, "appr-1");
        await approve(item, "appr-1-next");
        expect((await item.result()).item.tag).toBe("closed");
        expect(
          item.calls
            .map((c) => c.name)
            .filter((name) => name === "gate.joinBase.v1" || name === "gate.planPublication.v1"),
        ).toStrictEqual(["gate.planPublication.v1", "gate.joinBase.v1", "gate.planPublication.v1"]);
      },
    );
  });

  for (const missing of ["ready", "closed"] as const)
    it(`the stored move to ${missing} survives a lost receipt`, async () => {
      const original = healthy();
      const record = original["pipeline.recordTransition.v1"];
      if (!record) expect.unreachable();
      let once = true;
      await lab.item(
        { stagePlans: { implement: writer } },
        {
          ...original,
          "pipeline.recordTransition.v1": async (request) => {
            const accepted = await record(request);
            if (once && request.toState === missing) {
              once = false;
              throw ApplicationFailure.nonRetryable("lost", "invalid_request");
            }
            return accepted;
          },
        },
        async (item) => {
          expect((await item.result()).item.tag).toBe("closed");
          const records = item.inputs("pipeline.recordTransition.v1") as TransitionRecordRequest[];
          expect(records.filter((t) => t.toState === missing).length).toBe(1);
          expect(item.inputs("pipeline.readRound.v1").length).toBe(1);
        },
      );
    });
});

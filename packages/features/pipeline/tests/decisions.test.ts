// The workflow's own choices, without Temporal: the cases that are too many or too rare to run as a workflow.

import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import type {
  GateVerdict,
  OwnerCommand,
  RunId,
  ShipPlan,
  StageEvidence,
  WorkDefinition,
} from "@acharapakha/factory-contracts";
import type { AssignmentId, Instant, ItemId, ProjectId } from "@acharapakha/factory-contracts/kernel";
import {
  type StageState,
  type TaskState,
  type ValidWorkType,
  validateWorkType,
} from "@acharapakha/factory-domain/work";
import { type Approval, decisions, type ShipPhase, type StagePlan } from "../src/workflows/index.ts";
import {
  approvalScope,
  cappedTicket,
  DIGEST,
  OTHER_DIGEST,
  PROJECT,
  shipPlan,
  shippedType,
  stage,
  task,
  workType,
} from "./harness.ts";

function valid(definition: WorkDefinition): ValidWorkType {
  const result = validateWorkType(definition);
  if (!result.ok) expect.unreachable();
  return result.value;
}

interface Machine {
  readonly final: readonly ShipPhase[];
  readonly states: readonly ShipPhase[];
  readonly transitions: readonly {
    readonly from: ShipPhase;
    readonly event: decisions.ShipEvent;
    readonly to: ShipPhase;
    readonly guard?: string;
  }[];
}

describe("decisions", () => {
  // Why: anything the workflow cannot carry out must stop the item before it starts, never pass silently later.
  describe("planProblem", () => {
    const build = stage(task("t1"));
    const setup = {
      ...task("t1"),
      humanSetup: { variant: "agent_request", preparationRef: crypto.randomUUID() } as const,
    };
    const failingTo = (stageId: string): WorkDefinition => {
      const definition = workType("build", "ship");
      const to = { variant: "stage", stageId } as const;
      return {
        ...definition,
        edges: [...definition.edges, { edgeId: "failed", from: "build", onOutcome: "escalated", to }],
      };
    };
    const cases: readonly [string, WorkDefinition, Record<string, StagePlan>, RegExp][] = [
      ["a stage without a plan", workType("build", "ship"), { build }, /has no plan/],
      ["a stage without work", workType("build"), { build: stage() }, /nothing to do/],
      ["a gate no call assesses", workType("build"), { build: { ...build, gates: ["quorum"] } }, /does not carry/],
      [
        "tasks in a circle",
        workType("build"),
        { build: stage(task("a", "x", ["b"]), task("b", "x", ["a"])) },
        /depends/,
      ],
      ["a task planned twice", workType("build"), { build: stage(task("a"), task("a")) }, /twice/],
      [
        "a checkpoint the workflow cannot record",
        { ...workType("build"), humanCheckpoints: [{ stageId: "build", checkpointId: "approval" }] },
        { build },
        /requires outputs or checkpoints/,
      ],
      [
        "an output nothing can commit",
        { ...workType("build"), requiredOutputs: [{ outputId: "report", stageId: "build" }] },
        { build },
        /does not record/,
      ],
      [
        "a stage that follows its own failure",
        failingTo("build"),
        { build, ship: build },
        /repeated after its own failure/,
      ],
      [
        "a person's step in a stage that may fail",
        failingTo("ship"),
        { build: stage(setup), ship: build },
        /can be given/,
      ],
      [
        "a person's step in a stage with a time limit",
        workType("build"),
        { build: { ...stage(setup), timeLimitMs: 60_000 } },
        /can be given/,
      ],
    ];
    for (const [name, definition, plans, problem] of cases) {
      it(name, () => {
        expect(decisions.planProblem(valid(definition), plans) ?? "").toMatch(problem);
      });
    }
  });

  it("a report with one investigation and no required outputs can be carried out", () => {
    const definition = { ...workType("investigate"), typeId: "overview", permittedEffectClasses: [] };
    const investigate = stage({ ...task("report"), roleMode: "code" });
    expect(decisions.planProblem(valid(definition), { investigate })).toBe(null);
  });

  it("the type without a validator can be carried out, and says so", () => {
    const { entry, stagePlans } = shippedType("ticket-first");
    expect(decisions.planProblem(valid(entry.definition), stagePlans)).toBe(null);
    if (entry.definition.typeId !== "ticket_without_validation") expect.unreachable();
    expect(entry.description).toMatch(/No second agent validates the work/);
    if (entry.mergePolicy !== "human_only") expect.unreachable();
    if (entry.stageBindings.some(({ primaryRole }) => primaryRole === "validator")) expect.unreachable();
  });

  // Why: a command no contract can carry out must be refused with its reason, so the owner never sees a false "applied".
  describe("commandRefusal", () => {
    const itemId = "item-1" as ItemId;
    const workTypeRef = { id: "feature", requiredOutputs: [] };
    const projectId = "proj-1" as ProjectId;
    const running = {
      projectId,
      itemId,
      item: { tag: "running", itemId, waiters: [], workType: workTypeRef },
      revision: 3,
      runs: { "run-1": "t1", "run-2": "t2" } as Record<RunId, AssignmentId>,
      runsStopped: false,
      stoppedRuns: ["run-2" as RunId],
    } as const;
    const base = { commandKey: ["2f6b8f0e", "54b5-4c39-9a53-0f6f3c1c7a11"].join("-"), projectId, itemId };
    const cases: readonly [string, OwnerCommand, string | null][] = [
      ["resume while running", { ...base, variant: "resume" }, "invalid_request"],
      ["resume of a run that works", { ...base, variant: "resume", runId: "run-1" as RunId }, "invalid_request"],
      ["resume of a stopped run", { ...base, variant: "resume", runId: "run-2" as RunId }, null],
      ["resume of a closed run", { ...base, variant: "resume", runId: "run-3" as RunId }, "invalid_request"],
      ["the current revision", { ...base, variant: "cancel", expectedRevision: "3" }, null],
      ["an old revision", { ...base, variant: "cancel", expectedRevision: "2" }, "stale_revision"],
      ["another item", { ...base, variant: "cancel", itemId: "item-2" as ItemId }, "invalid_request"],
      ["another project", { ...base, variant: "cancel", projectId: "proj-2" as ProjectId }, "invalid_request"],
      [
        "steer",
        { ...base, variant: "steer", messageId: "msg-1", intentRef: "intent-1", reviewedThrough: 0 },
        "invalid_request",
      ],
      ["extend", { ...base, variant: "extend" }, "invalid_request"],
      ["a type confirmation", { ...base, variant: "confirm_type", typeId: "feature" }, "invalid_request"],
      ["an operation decision", { ...base, variant: "resolve_operation", operationId: "opn-1" }, "invalid_request"],
    ];
    it("resume of a stopped run whose item is being cancelled", () => {
      const item = { ...running.item, tag: "stopping" } as const;
      const resume = { ...base, variant: "resume", runId: "run-2" as RunId } as const;
      if (decisions.commandRefusal(resume, { ...running, item })?.code !== "invalid_request") expect.unreachable();
    });
    for (const [name, command, code] of cases) {
      it(name, () => expect<unknown>(decisions.commandRefusal(command, running)?.code ?? null).toBe(code));
    }
  });

  // Why: a lease freed twice or never blocks others. Each change of a task owes exactly the release that fits it.
  describe("leaseRelease", () => {
    const at = { assignmentId: "t1" as AssignmentId, runId: "run-1" as RunId };
    const running: TaskState = { tag: "running", ...at };
    const step = (verificationHold: boolean): TaskState => ({
      tag: "waiting_human_step",
      ...at,
      stepId: "hs-1",
      verificationHold,
    });
    const ready: TaskState = { tag: "ready", ...at, linkedResume: null, leaseDenial: null };
    const cancelled: TaskState = { tag: "cancelled", assignmentId: at.assignmentId };
    const cases: readonly [string, TaskState, TaskState, object | null][] = [
      [
        "a wait gives the run's leases back",
        running,
        step(false),
        { reason: "run_enters_wait", stageDeclaresHold: false },
      ],
      ["leaving that wait owes nothing", step(false), ready, null],
      [
        "a verification keeps them under a bound",
        running,
        step(true),
        { reason: "run_enters_wait", stageDeclaresHold: true, holdMaxMs: 60, verificationRef: "hs-1" },
      ],
      ["its end gives them back", step(true), ready, { reason: "verification_done", verificationRef: "hs-1" }],
      ["a cancel gives back both", step(true), cancelled, { reason: "task_cancelled", verificationRef: "hs-1" }],
      ["a task that never ran holds none", { tag: "pending", assignmentId: at.assignmentId }, cancelled, null],
    ];
    for (const [name, before, after, release] of cases) {
      it(name, () => {
        const owed = decisions.leaseRelease(before, after, 60);
        if (release === null) {
          if (owed !== null) expect.unreachable();
        } else expect<unknown>(owed).toMatchObject(release);
      });
    }
  });

  describe("the ship gate", () => {
    const plan = shipPlan({ projectId: PROJECT, itemId: "item-1" as ItemId, traversalId: "trv-1" });

    it("the target branch must pass or stay empty for ten minutes, with a two hour limit", () => {
      const decide = decisions.mainDecision;
      const minute = 60_000;
      const limit = 120 * minute;
      for (const elapsed of [0, limit, limit + 1]) {
        expect(decide({ variant: "passed" }, elapsed)).toStrictEqual({ next: "verified", note: undefined });
        expect(decide({ variant: "failed", check: "unit" }, elapsed)).toStrictEqual({
          next: "verified",
          note: "main_red:unit",
        });
      }
      expect(decide({ variant: "none" }, 10 * minute - 1)).toStrictEqual({ next: "wait", ms: minute });
      expect(decide({ variant: "none" }, 10 * minute)).toStrictEqual({ next: "verified", note: undefined });
      for (const answer of [null, { variant: "unavailable" }, { variant: "pending" }] as const) {
        expect(decide(answer, 0)).toStrictEqual({ next: "wait", ms: minute });
        expect(decide(answer, limit - 1)).toStrictEqual({ next: "wait", ms: 1 });
        expect(decide(answer, limit)).toStrictEqual({ next: "verified", note: "main_unverified" });
      }
    });

    it("only a single failure waits five minutes for another result, up to two hours", () => {
      const decide = decisions.mainDecision;
      const red = { variant: "failed", check: "unit" } as const;
      const once = { ...red, cause: "maybe_chance" } as const;
      const limit = 120 * 60_000;
      expect(decide({ ...red, cause: "caused_here" }, 0)).toStrictEqual({ next: "repair", check: "unit" });
      expect(decide({ ...red, cause: "unknown" }, 0)).toStrictEqual({ next: "verified", note: "main_red:unit" });
      expect(decide({ ...red, cause: "broken_before" }, 0)).toStrictEqual({
        next: "verified",
        note: "main_red_before:unit",
      });
      expect(decide(once, 0)).toStrictEqual({ next: "wait", ms: 300_000, failedOnce: "unit" });
      expect(decide(once, limit - 1)).toStrictEqual({ next: "wait", ms: 1, failedOnce: "unit" });
      expect(decide(once, limit)).toStrictEqual({ next: "verified", note: "main_red_once:unit" });
      for (const answer of [null, { variant: "unavailable" }, { variant: "pending" }] as const) {
        expect(decide(answer, limit, "unit")).toStrictEqual({ next: "verified", note: "main_red_once:unit" });
      }
      expect(decide({ variant: "passed" }, limit + 1, "unit")).toStrictEqual({ next: "verified", note: undefined });
    });

    it("an uncertain repair start retries within the original two hours", () => {
      const minute = 60_000;
      const start = decisions.repairStartDecision;
      const drain = { variant: "refused", reason: "draining" } as const;
      for (const answer of [drain, null, { ...drain, reason: "unproved" }] as const) {
        expect(start(answer, 119 * minute)).toStrictEqual({ next: "retry", ms: minute });
        expect(start(answer, 120 * minute - 1)).toStrictEqual({ next: "retry", ms: 1 });
        expect(start(answer, 120 * minute)).toStrictEqual({ next: "red" });
      }
      expect(start({ ...drain, reason: "evidence_changed" }, 0)).toStrictEqual({ next: "recheck" });
      expect(start({ ...drain, reason: "ineligible" }, 0)).toStrictEqual({ next: "red" });
    });

    it("repair polls slow down after one hour and one day and stop after seven days", () => {
      const poll = decisions.repairDecision;
      const minute = 60_000;
      const day = 24 * 60 * minute;
      const end = 7 * day;
      expect(poll({ variant: "waiting" }, 59 * minute)).toStrictEqual({ next: "wait", ms: minute });
      expect(poll(null, 60 * minute)).toStrictEqual({ next: "wait", ms: 15 * minute });
      expect(poll(null, day - 1)).toStrictEqual({ next: "wait", ms: 15 * minute });
      expect(poll(null, day)).toStrictEqual({ next: "wait", ms: 60 * minute });
      expect(poll(null, end - 1)).toStrictEqual({ next: "wait", ms: 1 });
      expect(poll(null, end)).toStrictEqual({ next: "red" });
      expect(poll({ variant: "failed" }, 0)).toStrictEqual({ next: "red" });
      expect(poll({ variant: "repaired" }, end - 1)).toStrictEqual({ next: "verified" });
      expect(poll({ variant: "repaired" }, end)).toStrictEqual({ next: "red" });
      let count = 0;
      for (let elapsed = 0; elapsed < end; ) {
        const next = poll(null, elapsed);
        if (next.next !== "wait") expect.unreachable();
        elapsed += next.ms;
        count++;
      }
      if (count !== 296) expect.unreachable();
    });

    it("an unknown cause preserves the single failure until a definitive answer or the deadline", () => {
      const decide = decisions.mainDecision;
      const red = { variant: "failed", check: "other" } as const;
      const unknown = { ...red, cause: "unknown" } as const;
      const limit = decisions.CI_WAIT.maxMs;
      expect(decide(unknown, 300_000, "unit")).toStrictEqual({ next: "wait", ms: 300_000, failedOnce: "unit" });
      expect(decide(unknown, limit, "unit")).toStrictEqual({ next: "verified", note: "main_red:other" });
      expect(decide(red, 0, "unit")).toStrictEqual({ next: "verified", note: "main_red:other" });
      expect(decide({ ...red, cause: "caused_here" }, 0, "unit")).toStrictEqual({ next: "repair", check: "other" });
      expect(decide({ ...red, cause: "broken_before" }, 0, "unit")).toStrictEqual({
        next: "verified",
        note: "main_red_before:other",
      });
      expect(decide({ variant: "passed" }, 0, "unit")).toStrictEqual({ next: "verified", note: undefined });
    });

    it("a long recorded name survives replay and each new reason fits an identifier", () => {
      const red = { variant: "failed", check: "x".repeat(119) } as const;
      const decide = decisions.mainDecision;
      expect(decide(red, 0)).toStrictEqual({ next: "verified", note: `main_red:${red.check}` });
      for (const cause of ["broken_before", "maybe_chance"] as const) {
        const result = decide({ ...red, cause }, decisions.CI_WAIT.maxMs);
        if (result.next !== "verified") expect.unreachable();
        if (result.note?.length !== 128) expect.unreachable();
      }
    });

    // Why: the workflow cannot import the generated table, so this is what keeps its own copy the simulated machine.
    it("moves exactly as its machine file says", () => {
      const { states, transitions }: Machine = JSON.parse(
        readFileSync(new URL("../machines/ship_stage.machine.json", import.meta.url), "utf8"),
      );
      for (const phase of states) {
        for (const { event } of transitions) {
          for (const mayAskAgain of [true, false]) {
            const fires = transitions.find((t) => t.from === phase && t.event === event && (!t.guard || mayAskAgain));
            const to = decisions.shipTransition(phase, event, mayAskAgain);
            expect(to, `${phase} ${event}`).toBe(fires?.to ?? null);
          }
        }
      }
    });

    // Why: a revocation can come in any phase that waits, and one that doesn't take it fails the whole workflow. A new
    // phase has to take it too, or be named here with its reason.
    it("a revoked runtime leads back to the plan from every phase that isn't past the merge", () => {
      const { states, final }: Machine = JSON.parse(
        readFileSync(new URL("../machines/ship_stage.machine.json", import.meta.url), "utf8"),
      );
      // The merge landed, so its acceptance is stored whatever becomes of the runtime.
      const without = new Set<ShipPhase>(["recording", "verifying_main", "waiting_repair", ...final]);
      for (const phase of states)
        for (const mayAskAgain of [true, false])
          expect(decisions.shipTransition(phase, "runtime_revoked", mayAskAgain), phase).toBe(
            without.has(phase) ? null : "planning",
          );
    });

    // Why: the plan comes from outside at every pass. One that cannot be carried out must not reach the owner.
    it("a plan that cannot be carried out is refused", () => {
      const { proposal } = plan;
      const [push, , merge] = proposal.steps;
      if (!(push && merge)) expect.unreachable();
      const problem = (
        change: Partial<ShipPlan["proposal"]>,
        mergeStepId = "merge",
        permitted = ["git_push", "open_pr", "merge"],
      ) =>
        decisions.shipPlanProblem(valid({ ...workType("ship"), permittedEffectClasses: permitted }), {
          proposal: { ...proposal, ...change },
          mergeStepId,
        });
      expect(problem({})).toBe(null);
      expect(problem({ steps: [push, { ...merge, dependsOn: ["none"] }] })).toBe("ship_plan_unknown_dependency");
      expect(problem({}, "none")).toBe("ship_plan_without_merge_step");
      expect(problem({}, "merge", ["open_pr", "merge"])).toBe("ship_plan_effect_not_permitted");
      expect(problem({}, "merge", ["git_push", "open_pr"])).toBe("ship_plan_effect_not_permitted");
    });

    // Why: an approval of less than the whole operation would let a step run without authority.
    it("a scope that misses a step is not put to the owner", () => {
      const verdict = (...stepIds: string[]): GateVerdict => ({
        variant: "owner_required",
        assessmentRef: "assess-1",
        reasons: ["one_way_door"],
        approvalScope: approvalScope("appr-1", stepIds),
      });
      if (decisions.gateDecision(verdict("push", "pr", "merge"), plan.proposal).next !== "ask") expect.unreachable();
      if (decisions.gateDecision(verdict("push", "merge"), plan.proposal).next !== "leave") expect.unreachable();
    });

    // Why: a late or foreign answer must never turn into an approval, and a denial must stay one.
    it("an approval changes only by its own resolution, and after a decision only by a void", () => {
      const pending: Approval = { approvalId: "appr-1", scopeDigest: DIGEST, state: "pending" };
      const resolve = (from: Approval, state: "approved" | "denied" | "voided", scopeDigest = DIGEST) =>
        decisions.resolveApproval(from, { projectId: "proj-1" as ProjectId, approvalId: "appr-1", scopeDigest, state })
          ?.state;
      expect(resolve(pending, "approved")).toBe("approved");
      expect(resolve(pending, "approved", OTHER_DIGEST)).toBe("pending");
      expect(resolve({ ...pending, state: "denied" }, "approved")).toBe("denied");
      expect(resolve({ ...pending, state: "approved" }, "voided")).toBe("voided");
    });

    // Why: only a probe proves an effect, so not even a receipt that says so may skip it.
    it("no receipt verifies a step", () => {
      const last = (receipt: Parameters<typeof decisions.dispatchEvents>[0]) =>
        decisions.dispatchEvents(receipt, 0 as Instant).at(-1)?.type;
      expect(last("verified")).toBe("call_succeeded");
      expect(last("denied")).toBe("final_check_denied");
      expect(last("proposed")).toBe(undefined);
      expect(last("uncertain")).toBe("reconcile_started");
      expect(last("needs_owner")).toBe(undefined);
    });
  });

  // Why: a route is the only way to `delivered`, so a finding or an escalation must not reach it by any edge.
  it("only a pass follows an edge to a successful end", () => {
    const shipped = workType("build", "ship");
    const definition = valid({
      ...shipped,
      edges: [
        ...shipped.edges,
        { edgeId: "loose", from: "ship", onOutcome: "escalated", to: { variant: "terminate", outcomeId: "delivered" } },
      ],
    });
    const exited = (findings: string[]): Extract<StageState, { tag: "exited" }> => ({
      tag: "exited",
      traversal: { itemId: "item-1" as ItemId, stageId: "ship", traversalSeq: 1 },
      outcome: { variant: "passed" },
      findings,
    });
    const to = (findings: string[], exit: Parameters<typeof decisions.nextStage>[2]) =>
      decisions.nextStage(definition, exited(findings), exit, {}, {}).to;
    const evidence: StageEvidence = {
      projectId: "proj-1" as ProjectId,
      itemId: "item-1" as ItemId,
      traversalId: "trv-1",
      stageId: "ship",
      assessmentRef: "sa-1",
      acceptedRevisionRef: "rev-1",
      outputs: [],
      checkpoints: [],
    };
    expect(to([], { result: "shipped", revisionRef: "rev-1", evidence })).toBe("delivered");
    expect(to([], { result: "shipped", revisionRef: "rev-1" })).toBe("stopped");
    expect(to(["f-1"], { result: "finding", findingId: "f-1", kind: "ship_condition_unmet" })).toBe("stage");
    for (const reason of ["main_red:unit", "main_red_before:unit", "main_red_once:unit", "main_unverified"] as const) {
      const failure = { result: "escalated", findingId: "rev-1", reason, afterMerge: true } as const;
      expect(decisions.nextStage(definition, exited(["rev-1"]), failure, {}, {})).toStrictEqual({
        to: "stopped",
        reason,
        counters: {},
        afterMerge: true,
      });
    }
    expect(to(["f-1"], { result: "escalated", findingId: "f-1", reason: "no_approval" })).toBe("stopped");
  });

  describe("returning a review before approval", () => {
    const { definition } = shippedType("ticket-with-review").entry;
    const def = valid(definition);
    const returned = { variant: "returned", ref: "finding", number: 2 } as const;

    it("only a recorded return sends the change back", () => {
      const decide = decisions.reviewReturn(def, "ship", { ship_sent_back: 1 });
      if (!decide) expect.unreachable();
      expect(decide(returned)).toStrictEqual({ result: "finding", kind: "sent_back", findingId: returned.ref });
      expect(decide({ variant: "not_needed" })).toBe(null);
      expect(decide({ variant: "exhausted" })).toBe(null);
      expect(decide(null)).toBe(null);
    });

    it("neither a spent edge nor a missing route allows the call", () => {
      expect(decisions.reviewReturn(valid(cappedTicket(definition)), "ship", { ship_sent_back: 2 })).toBe(null);
      expect(decisions.reviewReturn(def, "review", {})).toBe(null);
      const terminal = valid({
        ...definition,
        edges: definition.edges.map((edge) =>
          edge.onOutcome === "sent_back" ? { ...edge, to: { variant: "terminate", outcomeId: "rejected" } } : edge,
        ),
      });
      expect(decisions.reviewReturn(terminal, "ship", {})).toBe(null);
    });
  });
});

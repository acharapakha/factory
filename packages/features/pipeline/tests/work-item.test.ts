// WorkItemWorkflow through a Temporal client. Every request, answer, child and signal is checked against its
// contract, and every history replays (harness.ts, contract-checks.ts).

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import type {
  LeaseReleaseActivityInput,
  MigrationDisposition,
  MigrationRequest,
  ReleaseRevoked,
  ResolutionScope,
  RunStart,
  TransitionRecordRequest,
} from "@acharapakha/factory-contracts";
import { ApplicationFailure } from "@temporalio/workflow";
import { WORK_ITEM_CURSOR_QUERY, type WorkflowCursor, type WorkItemSnapshot } from "../src/workflows/index.ts";
import type { Fakes } from "./contract-checks.ts";
import {
  ACCEPTED,
  AT,
  approvalScope,
  DIGEST,
  type Item,
  intakeSignal,
  Lab,
  OTHER_DIGEST,
  PROJECT,
  RELEASED,
  resolved,
  SHIP,
  shipPlan,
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
const approvalPending = (state: WorkItemSnapshot) => state.approval?.state === "pending";

const revocation: ReleaseRevoked = {
  revocationId: "revo-1",
  componentDigest: DIGEST,
  scope: { projectId: PROJECT },
  effectiveAt: AT,
  affectedManifestRefs: ["rt-1"],
};

describe("WorkItemWorkflow", () => {
  let lab: Lab;
  before(async () => {
    lab = await Lab.open();
  });
  after(() => lab.env.teardown());

  describe("intake", () => {
    // Why: a held record must not start work, and its next signal must be able to admit it.
    test("a held record waits for its next signal, then runs to the end", async () => {
      const held = async ({ intakeId }: { intakeId: string }) =>
        intakeId === "intake-1"
          ? ({ variant: "held", reasonRef: "barrier" } as const)
          : ({ variant: "admit" } as const);
      await lab.item(
        { stagePlans: { build: stage(task("t1")) } },
        { "intake.prepareAdmission.v1": held },
        async (item) => {
          await item.until("held", ({ intake }) => intake.tag === "held");
          assert.equal(item.inputs("releases.resolveItemManifest.v1").length, 0);
          await item.signal("pipeline.intakeReceived.v1", intakeSignal("intake-2"));
          const { item: end, intake } = await item.result();
          assert.equal(intake.tag, "admitted");
          assert.equal(end.tag, "closed");
          const steps = (item.inputs("pipeline.recordTransition.v1") as { toState: string }[]).map((t) => t.toState);
          assert.deepEqual(steps, ["triaging", "ready", "running", "delivered", "closed"]);
        },
      );
    });

    // Why: intake owns the depth decision; the workflow must report it and start nothing.
    test("a refusal for depth is assessed and starts nothing", async () => {
      const refused = async () => ({ variant: "refused_depth", reasonRef: "depth", triggerId: "due-1" }) as const;
      await lab.item(
        { stagePlans: { build: stage(task("t1")) } },
        { "intake.prepareAdmission.v1": refused },
        async (item) => {
          const { intake, item: end } = await item.result();
          assert.equal(intake.tag, "refused_depth");
          assert.equal(end.tag, "received");
          // The check-in intake prepared, not a new one nothing is stored for.
          assert.deepEqual(
            (item.inputs("checkIn.assess.v1") as { triggerId: string }[]).map(({ triggerId }) => triggerId),
            ["due-1"],
          );
        },
      );
    });

    // Why: a plan the workflow cannot finish must be refused before any run is paid for.
    test("a gate this workflow does not carry is refused at the start", async () => {
      await lab.item({ stagePlans: { build: { gates: ["validator"], tasks: [task("t1")] } } }, {}, async (item) => {
        await assert.rejects(item.result());
        assert.deepEqual(item.calls, []);
      });
    });
  });

  describe("tasks", () => {
    // Why: a join must wait for its last dependency, and each run must give its leases back once.
    test("six tasks fan out, and the join starts after the last of them", async () => {
      const fan = ["a", "b", "c", "d", "e", "f"];
      const plan = { ...stage(...fan.map((id) => task(id, "held")), task("join", "default", fan)), fanOut: true };
      await lab.item({ stagePlans: { build: plan } }, {}, async (item) => {
        await item.until("six running", running(6));
        for (const id of fan.slice(1)) await item.finishRun(id);
        const waiting = await item.until("one running", running(1));
        assert.equal(waiting.tasks["join" as keyof typeof waiting.tasks]?.tag, "pending");
        await item.finishRun("a");
        assert.equal((await item.result()).item.tag, "closed");
        assert.deepEqual(releases(item), Array(7).fill("run_ended"));
      });
    });

    // Why: a run that fails, or a child that dies without an answer, must end its task and stop its siblings,
    // never strand them or deliver. Both are one rule over the run's end, seen through the two ways it arrives.
    for (const profile of ["gives_up", "breaks"]) {
      test(`a run that ${profile} fails the item and closes its siblings`, async () => {
        await lab.item({ stagePlans: { build: stage(task("t1", "held"), task("t2", profile)) } }, {}, async (item) => {
          const { item: end, lastEscalation } = await item.result();
          assert.equal(end.tag, "failed");
          assert.equal(lastEscalation, "task_failed_after_retries");
          assert.deepEqual(releases(item), ["run_ended", "task_cancelled"]);
        });
      });
    }

    // Why: a person may take days. The wait must hold no slot or lease, keep its run, and give each back once.
    test("a two-day human step holds no slot and no lease", async () => {
      await lab.item({ stagePlans: { build: stage(task("t1", "held")) } }, {}, async (item) => {
        const before = await item.until("running", running(1));
        await item.signal("pipeline.humanStepRequested.v1", { projectId: PROJECT, stepId: "hs-1", assignmentId: "t1" });
        await item.until("waiting and released", (s) => running(0)(s) && releases(item).length > 0);
        assert.deepEqual(releases(item), ["run_enters_wait"]);
        await item.sleep("2 days");
        assert.equal((await item.state()).heldTurnSlots, 0);
        await item.closeStep("hs-1", "t1");
        await item.endStep("hs-1");
        const again = await item.until("running again", running(1));
        assert.deepEqual(again.runs, before.runs);
        // The desk's own request can still be on its way; the step is over, so it must not start another wait.
        await item.signal("pipeline.humanStepRequested.v1", { projectId: PROJECT, stepId: "hs-1", assignmentId: "t1" });
        await item.finishRun("t1");
        assert.equal((await item.result()).item.tag, "closed");
        assert.deepEqual(releases(item), ["run_ended", "run_enters_wait"]);
      });
    });

    // Why: signals have no order between senders. A closure that comes before its request must end the wait at once.
    test("a step closed before it was requested does not leave its task waiting", async () => {
      await lab.item({ stagePlans: { build: stage(task("t1", "held")) } }, {}, async (item) => {
        await item.until("running", running(1));
        await item.closeStep("hs-early", "t1");
        await item.signal("pipeline.humanStepRequested.v1", {
          projectId: PROJECT,
          stepId: "hs-early",
          assignmentId: "t1",
        });
        await item.finishRun("t1");
        assert.equal((await item.result()).item.tag, "closed");
      });
    });

    // Why: a run may end before the desk answers its setup request. Its task must still wait for the human.
    test("a run that ends during its setup request does not skip the human step", async () => {
      const desk = Promise.withResolvers<{ stepId: string; state: "with_human" }>();
      const setup = { ...task("t1"), humanSetup: SETUP };
      await lab.item(
        { stagePlans: { build: stage(setup) } },
        { "humanDesk.requestStep.v1": () => desk.promise },
        async (item) => {
          const { runs } = await item.until("asked", () => item.inputs("humanDesk.requestStep.v1").length === 1);
          while ((await item.child(`run/${Object.keys(runs)[0]}`)) !== "COMPLETED");
          desk.resolve({ stepId: "hs-setup", state: "with_human" });
          await item.until("waiting", ({ tasks }) => JSON.stringify(tasks).includes("hs-setup"));
          await item.closeStep("hs-setup", "t1");
          await item.endStep("hs-setup");
          assert.equal((await item.result()).item.tag, "closed");
        },
      );
    });

    // Why: when the workflow itself fails, one task's failed cleanup must not leave another's leases held or be hidden.
    test("a failed cleanup of one task does not stop the others and is reported", async () => {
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
        await assert.rejects(item.result(), (error: Error) => /t1.*attempt_superseded/.test(String(error.cause)));
        assert.deepEqual(releases(item), ["task_cancelled", "task_cancelled"]);
      });
    });

    // Why: the desk may refuse a setup step; that must be visible and must not become a wait nobody ends.
    test("a refused setup step is kept and the task goes on", async () => {
      const setup = {
        ...task("t1"),
        humanSetup: SETUP,
      } as const;
      await lab.item({ stagePlans: { build: stage(setup) } }, {}, async (item) => {
        assert.equal((await item.result()).item.tag, "closed");
        assert.equal((await item.state()).lastRefusal?.reason, "unsupported_step");
      });
    });
  });

  describe("owner commands", () => {
    // Why: two clients can deliver one command at the same moment; it must still happen once.
    test("concurrent Updates with one key pause once and share the answer", async () => {
      await lab.item({ stagePlans: { build: stage(task("t1", "held")) } }, {}, async (item) => {
        await item.until("running", running(1));
        const key = crypto.randomUUID();
        const answers = await Promise.all([1, 2, 3].map(() => item.command({ variant: "pause" }, key)));
        assert.deepEqual(answers, Array(3).fill({ variant: "applied", operationRef: key }));
        const pauses = (item.inputs("pipeline.recordTransition.v1") as { toState: string }[]).filter(
          ({ toState }) => toState === "paused",
        );
        assert.equal(pauses.length, 1);
        await assert.rejects(item.command({ variant: "resume" }, key), "a key names one command");
        await item.command({ variant: "resume" });
        await item.finishRun("t1");
        assert.equal((await item.result()).item.tag, "closed");
      });
    });

    // Why: cancel must reach everything the item owns: runs, leases, and each waiter of a shared human step.
    test("cancel closes runs, releases once and withdraws every waiter", async () => {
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
        assert.equal(end.item.tag, "cancelled");
        for (const runId of Object.keys(runs)) assert.equal(await item.child(`run/${runId}`), "COMPLETED");
        assert.equal(await item.child(`hs/${stepId}`), "COMPLETED");
        assert.deepEqual(releases(item), ["run_enters_wait", "run_enters_wait", "task_cancelled"]);
      });
    });

    // Why: a paused item's run goes on. If it asks for another step then, the item must still wait for that step.
    test("a run that asks again while the item is paused gets its wait", async () => {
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
        assert.equal((await item.result()).item.tag, "closed");
      });
    });

    // Why: a command for one run must not touch the item or the other runs.
    test("a stop for one run leaves the item running, and an unknown run is refused", async () => {
      await lab.item({ stagePlans: { build: stage(task("t1", "held")) } }, {}, async (item) => {
        const { runs } = await item.until("running", running(1));
        const [runId] = Object.keys(runs) as RunStart["runId"][];
        assert.ok(runId);
        assert.equal((await item.command({ variant: "stop", runId })).variant, "applied");
        assert.equal((await item.state()).item.tag, "running");
        await assert.rejects(item.command({ variant: "stop", runId: "run-none" as typeof runId }));
        await item.finishRun("t1");
        assert.equal((await item.result()).item.tag, "closed");
      });
    });

    // Why: an outage behind a call must not hold up the owner's cancel.
    test("cancel works while a call keeps failing", async () => {
      const down = async () => Promise.reject(new Error("the store is down"));
      await lab.item({ stagePlans: { build: stage(task("t1")) } }, { "settings.snapshot.v1": down }, async (item) => {
        await item.until("selecting", ({ stage: at }) => at?.tag === "resolving_runtime");
        await item.command({ variant: "cancel" });
        assert.equal((await item.result()).item.tag, "cancelled");
      });
    });
  });

  // Why: what a run asks of its item and waits for must be answered, or the run and the item wait for ever.
  describe("what a run waits for", () => {
    test("a due check-in is released, and that nobody looked is recorded", async () => {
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
        assert.equal((await item.result()).item.tag, "closed");
        const { releasedCheckIns } = await item.state();
        assert.partialDeepStrictEqual(releasedCheckIns, [{ runId, trigger: "every_turns" }]);
        const triggerId = releasedCheckIns[0]?.triggerId;
        assert.deepEqual(await item.sent(), [
          {
            to: `run/${runId}`,
            name: "session.checkInGate.v1",
            payload: { variant: "release", projectId: PROJECT, assignmentId: "t1", triggerId },
          },
        ]);
      });
    });

    test("a run that needs another provider ends the item with that reason", async () => {
      await lab.item({ stagePlans: { build: stage(task("t1", "moves"), task("t2", "held")) } }, {}, async (item) => {
        const { item: end, lastEscalation } = await item.result();
        assert.deepEqual([end.tag, lastEscalation], ["failed", "run_needs_another_provider"]);
        assert.deepEqual(releases(item), ["task_cancelled", "task_cancelled"]);
      });
    });

    test("a stopped run that asks for a successor is ended with its item", async () => {
      await lab.item({ stagePlans: { build: stage(task("t1", "held")) } }, {}, async (item) => {
        const { runs } = await item.until("running", running(1));
        const [runId = ""] = Object.keys(runs);
        const ask = { projectId: PROJECT, assignmentId: "t1", runId, commandKey: crypto.randomUUID() };
        await item.signal("pipeline.successorRequested.v1", { ...ask, assignmentId: "t9" });
        await item.command({ variant: "pause" });
        await item.command({ variant: "resume" });
        assert.equal((await item.state()).item.tag, "running", "another assignment's request changes nothing");
        await item.signal("pipeline.successorRequested.v1", ask);
        const { item: end, lastEscalation } = await item.result();
        assert.deepEqual([end.tag, lastEscalation], ["failed", "run_needs_another_provider"]);
        assert.equal(await item.child(`run/${runId}`), "COMPLETED");
      });
    });

    // Why: a revision that is gone stays gone, so asking for ever would hide the failure.
    test("a stale revision fails the call instead of repeating it", async () => {
      const stale = () => Promise.reject(ApplicationFailure.create({ message: "moved on", type: "stale_revision" }));
      await lab.item(
        { stagePlans: { build: stage(task("t1")) } },
        { "pipeline.assessStage.v1": stale },
        async (item) => {
          await assert.rejects(item.result());
          assert.equal(item.inputs("pipeline.assessStage.v1").length, 1);
        },
      );
    });
  });

  // Why: the role decides what a run may do, so it has to be the one its task was planned with.
  test("a run starts in its task's role, for its task alone", async () => {
    const plan = stage({ ...task("t1"), roleMode: "web" }, task("t2"));
    await lab.item({ stagePlans: { build: plan } }, {}, async (item) => {
      await item.result();
      assert.deepEqual(
        (await item.runStarts()).map(({ assignmentId, roleMode, purpose }) => [assignmentId, roleMode, purpose]),
        [
          ["t1", "web", "standard"],
          ["t2", "default", "standard"],
        ],
      );
    });
  });

  // Why: what arrives in one run of the workflow must hold in the next: the count, the commands and a migration.
  test("continue-as-new carries the state, the command keys and a pending migration", async () => {
    const stagePlans = { build: stage(task("t1", "held")), check: stage(task("t2")) };
    // Its own server: the shared one can stop skipping time after a run continued as new.
    const own = await Lab.open();
    await own.item({ stagePlans, historySoftLimit: 1 }, {}, async (item) => {
      await item.until("running", running(1));
      const key = crypto.randomUUID();
      const migration = { variant: "request_migration", targetManifestRef: "man-2", planRef: "plan-1" } as const;
      const answer = await item.command(migration, key);
      await item.command({ ...migration, targetManifestRef: "man-3" });
      const { effectSeq } = await item.query<WorkflowCursor>(WORK_ITEM_CURSOR_QUERY);
      await item.finishRun("t1");
      const parked = await item.until("parked", ({ item: now }) => now.tag === "parked_migration");
      assert.equal(parked.continuedRuns, 1);
      assert.ok(parked.effectSeq > effectSeq);
      const checked = item.inputs("releases.checkMigration.v1") as MigrationRequest[];
      assert.partialDeepStrictEqual(checked[0], {
        workflowId: `wi/${item.itemId}`,
        checkKey: { variant: "command", commandKey: key },
      });
      assert.deepEqual(
        checked.map(({ target }) => target.variant === "planned" && target.targetManifestRef),
        ["man-2", "man-3"],
      );
      assert.deepEqual(await item.command(migration, key), answer);
      await item.command({ variant: "cancel" });
      assert.equal((await item.result()).item.tag, "cancelled");
    });
    await own.env.teardown();
  });

  // Why: a migration without a plan cannot be checked, so it must park the item rather than be lost.
  test("a migration signal without a target parks the item at the next stage", async () => {
    await lab.item({ stagePlans: { build: stage(task("t1", "held")), check: stage(task("t2")) } }, {}, async (item) => {
      await item.until("running", running(1));
      await item.signal("pipeline.migrationRequired.v1", {
        projectId: PROJECT,
        itemId: item.itemId,
        triggerRef: "rel-2",
      });
      await item.finishRun("t1");
      await item.until("parked", ({ item: now }) => now.tag === "parked_migration");
      assert.equal(item.inputs("releases.checkMigration.v1").length, 0);
      await item.command({ variant: "cancel" });
      await item.result();
    });
  });

  // Why: work on a revoked runtime must stop, give back what it holds, and restart on another as its successor.
  test("a revocation of the stage's runtime restarts its unfinished tasks on a new one", async () => {
    let selections = 0;
    const resolve = async () => {
      selections += 1;
      return resolved(`rt-${selections}`, selections);
    };
    const plan = stage(task("t1"), task("t2", "held"));
    await lab.item({ stagePlans: { build: plan } }, { "releases.resolveRuntime.v1": resolve }, async (item) => {
      const before = await item.until("only t2 running", (s) => s.traversalSeq === 1 && running(1)(s) && t1Done(s));
      const other = { ...revocation, affectedManifestRefs: ["rt-9"] };
      await item.signal("pipeline.runtimeRevoked.v1", other);
      await item.signal("pipeline.runtimeRevoked.v1", revocation);
      const [old] = Object.keys(before.runs);
      const after = await item.until("restarted", (s) => running(1)(s) && !Object.hasOwn(s.runs, old ?? ""));
      const toOld = (await item.sent()).filter(({ to }) => to === `run/${old}`);
      assert.partialDeepStrictEqual(toOld, [
        { name: "session.runFenced.v1", payload: { projectId: PROJECT, reason: "revoked", causeRef: "revo-1" } },
        { name: "session.runCommand.v1", payload: { projectId: PROJECT, kind: "cancel", causeRef: "revo-1" } },
      ]);
      assert.equal(after.previousRuntime, "rt-2");
      const scopes = item.inputs("releases.resolveRuntime.v1") as ResolutionScope[];
      assert.deepEqual(
        scopes.map(({ trigger }) => trigger),
        [{ variant: "stage_entered" }, { variant: "runtime_revoked", revocationId: "revo-1", revokedDigest: DIGEST }],
      );
      assert.ok((scopes[0]?.effectSeq ?? 0) < (scopes[1]?.effectSeq ?? 0));
      assert.equal(await item.child(`run/${old}`), "COMPLETED");
      await item.finishRun("t2");
      assert.equal((await item.result()).item.tag, "closed");
      assert.deepEqual(releases(item), ["run_ended", "run_ended", "task_cancelled"]);
    });
  });

  // Why: a pause must not let a revoked run's result count: it is fenced and ended at once, not after the resume.
  test("a revocation while paused rejects the result of the revoked run", async () => {
    await lab.item({ stagePlans: { build: stage(task("t1", "held")) } }, {}, async (item) => {
      await item.until("running", running(1));
      await item.command({ variant: "pause" });
      await item.signal("pipeline.runtimeRevoked.v1", revocation);
      await item.finishRun("t1");
      await item.until("the run closed", ({ runs }) => Object.keys(runs).length === 0);
      await item.command({ variant: "resume" });
      const { tasks } = await item.until("restarted or over", (s) => s.item.tag !== "running" || running(1)(s));
      assert.equal(Object.values(tasks)[0]?.tag, "running");
      await item.finishRun("t1");
      assert.equal((await item.result()).item.tag, "closed");
    });
  });

  // Why: a setup only a human can do is owed by the task. A replacement run must not finish the task without it.
  test("a revocation keeps an open setup step owed by the replacement run", async () => {
    let asked = 0;
    const desk = async () => {
      asked += 1;
      return { stepId: `hs-setup-${asked}`, state: "with_human" } as const;
    };
    const plan = stage({ ...task("t1"), humanSetup: SETUP });
    await lab.item({ stagePlans: { build: plan } }, { "humanDesk.requestStep.v1": desk }, async (item) => {
      const waitsFor = (stepId: string) => (s: WorkItemSnapshot) => JSON.stringify(s.tasks).includes(stepId);
      await item.until("waiting", waitsFor("hs-setup-1"));
      await item.signal("pipeline.runtimeRevoked.v1", revocation);
      await item.until("waiting again", (s) => s.item.tag === "closed" || waitsFor("hs-setup-2")(s));
      assert.equal((await item.state()).item.tag, "running");
      await item.closeStep("hs-setup-2", "t1");
      await item.endStep("hs-setup-2");
      assert.equal((await item.result()).item.tag, "closed");
      assert.equal(asked, 2);
    });
  });

  // Why: a person can finish the step just as a revocation withdraws it. They must not be asked to do it twice.
  test("a setup step done while its waiter was withdrawn is not asked for again", async () => {
    const desk = async () => ({ stepId: "hs-done", state: "with_human" }) as const;
    const plan = stage({ ...task("t1"), humanSetup: SETUP });
    await lab.item({ stagePlans: { build: plan } }, { "humanDesk.requestStep.v1": desk }, async (item) => {
      await item.until("waiting", ({ tasks }) => JSON.stringify(tasks).includes("hs-done"));
      await item.command({ variant: "pause" });
      await item.signal("pipeline.runtimeRevoked.v1", revocation);
      await item.withdrawn("hs-done");
      await item.closeStep("hs-done", "t1");
      await item.command({ variant: "resume" });
      await item.until("closed", (s) => s.item.tag === "closed");
      assert.equal(item.inputs("humanDesk.requestStep.v1").length, 1);
    });
  });

  // Why: the desk owes a withdrawn waiter no closure, so a wait started by its late request would never end.
  test("a late request for a step withdrawn by a revocation starts no wait", async () => {
    await lab.item({ stagePlans: { build: stage(task("t1", "held")) } }, {}, async (item) => {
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
      assert.equal((await item.state()).heldTurnSlots, 1);
      await item.finishRun("t1");
      assert.equal((await item.result()).item.tag, "closed");
    });
  });

  // Why: the desk can answer after the item let go of the task. Its step must be withdrawn, not left with a dead waiter.
  for (const end of ["revocation", "cancel"] as const) {
    test(`a setup step the desk opens after a ${end} is withdrawn`, async (t) => {
      // Its own server: the shared one can stop skipping time after a step's workflow outlives a cancelled item.
      const own = await Lab.open();
      t.after(() => own.env.teardown());
      const first = Promise.withResolvers<{ stepId: string; state: "with_human" }>();
      let asked = 0;
      const desk = () => {
        asked += 1;
        return asked === 1 ? first.promise : Promise.resolve({ refused: true, reason: "declined_by_owner" } as const);
      };
      const plan = stage({ ...task("t1", "held"), humanSetup: SETUP });
      await own.item({ stagePlans: { build: plan } }, { "humanDesk.requestStep.v1": desk }, async (item) => {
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
        assert.equal((await item.result()).item.tag, end === "cancel" ? "cancelled" : "closed");
        await item.withdrawn(stepId);
      });
    });
  }

  // Why: a run can ask for a step of its own first. The setup then has to be asked for again, not dropped.
  test("a setup step answered while the task waits for another is asked for again", async () => {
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
      assert.equal((await item.result()).item.tag, "closed");
      assert.equal(asked, 2);
    });
  });

  // Why: with every runtime revoked the item must park without failing, and go on by itself once there is one.
  test("an item without a usable runtime parks until there is one", async () => {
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
        assert.equal((await item.result()).item.tag, "closed");
        assert.equal(tries, 3);
      },
    );
  });

  // Why: no eligible runtime is a wait like a revoked one, and a revocation that turns out not to matter is no runtime.
  test("a missing runtime and a revocation that changes nothing both lead to another selection", async () => {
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
        assert.equal((await item.result()).item.tag, "closed");
        const triggers = (item.inputs("releases.resolveRuntime.v1") as ResolutionScope[]).map((s) => s.trigger.variant);
        assert.deepEqual(triggers.slice(0, 3), ["stage_entered", "runtime_revoked", "stage_entered"]);
      },
    );
  });

  // Why: a migration must not wait for a stage to run on the old release, and no closed traversal exists to name yet.
  test("a migration asked for before the first stage is checked before it", async () => {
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
      assert.deepEqual(
        checked.map(({ checkKey, boundaryTraversalId }) => [checkKey, boundaryTraversalId]),
        [[{ variant: "trigger", triggerRef: "rel-2" }, undefined]],
      );
      await item.finishRun("t1");
      assert.equal((await item.result()).item.tag, "closed");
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

    test("pending evidence is shown and asked for again, and the delivery names the pass", async () => {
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
        assert.deepEqual(cursor.awaitingEvidenceIds, ["ev-ci"]);
        arrived.resolve();
        assert.equal((await item.result()).item.tag, "closed");
        const requests = item.inputs("pipeline.assessStage.v1") as { requestId: string }[];
        assert.equal(new Set(requests.map(({ requestId }) => requestId)).size, 2);
        const records = item.inputs("pipeline.recordTransition.v1") as TransitionRecordRequest[];
        const delivered = records.find(({ toState }) => toState === "delivered");
        assert.equal(delivered?.stageEvidence?.assessmentRef, "sa-1");
      });
    });

    test("an escalated assessment stops the item", async () => {
      const assess: Assess = async () => ({ variant: "escalated", findingId: "find-1" });
      await lab.item({ stagePlans }, { "pipeline.assessStage.v1": assess }, async (item) => {
        const { item: end, lastEscalation } = await item.result();
        assert.deepEqual([end.tag, lastEscalation], ["failed", "stage_assessment_escalated"]);
      });
    });
  });

  describe("ship", () => {
    const stagePlans = { build: stage(task("t1")), ship: SHIP };

    // Why: the whole path to delivery: only the matching approval opens dispatch, each step is probed, and the
    // acceptance is stored. The waits before it prove what does not count as an approval.
    test("delivers after the matching approval, one probe a step and a stored acceptance", async () => {
      await lab.item({ stagePlans }, {}, async (item) => {
        await item.until("approval pending", approvalPending);
        await item.resolveApproval("approved", { approvalId: "appr-other" });
        await item.resolveApproval("approved", { scopeDigest: OTHER_DIGEST });
        await assert.rejects(item.command({ variant: "approve", approvalId: "appr-1" }));
        await item.sleep("2 days");
        const waiting = await item.state();
        assert.equal(waiting.approval?.state, "pending");
        assert.equal(waiting.heldTurnSlots, 0);
        assert.equal(item.inputs("effect.dispatch.v1").length, 0);
        await item.resolveApproval("approved");
        assert.equal((await item.result()).item.tag, "closed");
        const effects = item.calls.map(({ name }) => name).filter((name) => /^(effect|gate|approval)\./.test(name));
        assert.deepEqual(effects, [
          "gate.planShip.v1",
          "effect.propose.v1",
          "gate.assess.v1",
          "approval.request.v1",
          "effect.dispatch.v1",
          "effect.probe.v1",
          "effect.dispatch.v1",
          "effect.probe.v1",
          "gate.recordAccepted.v1",
        ]);
        const approvals = (item.inputs("effect.dispatch.v1") as { approval: unknown }[]).map((d) => d.approval);
        assert.deepEqual(approvals, Array(2).fill({ approvalId: "appr-1", stepScopeDigest: DIGEST }));
      });
    });

    // Why: when the base moves the approval is void; the gate must be asked again and only the new one counts.
    test("a void before dispatch goes back to the gate with the old approval named", async () => {
      await lab.item({ stagePlans }, {}, async (item) => {
        await item.until("approval pending", approvalPending);
        await item.resolveApproval("voided", { voidCause: "target_changed" });
        await item.until("next approval", ({ approval }) => approval?.approvalId === "appr-1-next");
        await item.resolveApproval("approved");
        assert.equal(item.inputs("effect.dispatch.v1").length, 0);
        await item.resolveApproval("approved", { approvalId: "appr-1-next" });
        assert.equal((await item.result()).item.tag, "closed");
      });
    });

    // Why: a gate assessed on a revoked runtime proves nothing. Its approval must not ship the item.
    test("a revocation while the owner decides drops the approval and asks again", async () => {
      const stages = { ship: SHIP };
      await lab.item({ stagePlans: stages }, {}, async (item) => {
        await item.until("approval pending", approvalPending);
        await item.signal("pipeline.runtimeRevoked.v1", revocation);
        await item.until("asked again", ({ approval }) => approval?.approvalId === "appr-1-next");
        assert.equal(item.inputs("releases.resolveRuntime.v1").length, 2);
        await item.resolveApproval("approved");
        assert.equal((await item.state()).approval?.state, "pending");
        await item.resolveApproval("approved", { approvalId: "appr-1-next" });
        assert.equal((await item.result()).item.tag, "closed");
      });
    });

    // Why: the contract only bars the last approval. An older void one must not come back to life either.
    test("an approval that was void once is never asked for again", async () => {
      const ids = ["appr-1", "appr-2", "appr-1"];
      const assess = async () =>
        ({
          variant: "owner_required",
          assessmentRef: "assess-1",
          reasons: ["one_way_door"],
          approvalScope: approvalScope(ids.shift() ?? "appr-9"),
        }) as const;
      await lab.item({ stagePlans: { ship: SHIP } }, { "gate.assess.v1": assess as never }, async (item) => {
        for (const approvalId of ["appr-1", "appr-2"]) {
          await item.until("pending", ({ approval }) => approval?.approvalId === approvalId);
          await item.resolveApproval("voided", { approvalId, voidCause: "target_changed" });
        }
        assert.equal((await item.result()).lastEscalation, "approval_reused");
      });
    });

    // Why: a lost dispatch answer says nothing. The step must be reconciled from a probe and never sent again.
    test("a dispatch without an answer is reconciled, not repeated", async () => {
      let probes = 0;
      const fakes = {
        "effect.dispatch.v1": async () => Promise.reject(new Error("connection lost")),
        "effect.probe.v1": async () => {
          probes += 1;
          return probes === 1
            ? ({ code: "unavailable", retryable: true } as const)
            : ({ variant: "present_matching", targetRef: "tgt-1", evidenceRef: "ev-probe" } as const);
        },
      };
      await lab.item({ stagePlans }, fakes, async (item) => {
        await item.until("approval pending", approvalPending);
        await item.resolveApproval("approved");
        assert.equal((await item.result()).item.tag, "closed");
        assert.equal(item.inputs("effect.dispatch.v1").length, 2);
        assert.equal(item.inputs("effect.reconcile.v1").length, 2);
      });
    });

    /** A broker and a gate over one head, as CI and the base branch are at each ask for the merge. */
    const codeHost = (answers: readonly ("pending" | "green" | "red" | "base_moved")[]) => {
      const left = [...answers];
      const sent: string[] = [];
      let head = 0;
      let last = "green";
      const fakes: Fakes = {
        "gate.planShip.v1": async (request) => {
          head += 1;
          return shipPlan(request, String(head));
        },
        "effect.dispatch.v1": async ({ operationId, operationKey, stepId }) => {
          const answer = { operationId, stepId, observationRefs: [] };
          if (stepId === "merge") last = left.shift() ?? last;
          if (stepId === "merge" && last === "pending") return { ...answer, receiptState: "proposed" };
          if (stepId === "merge" && last !== "green") return { ...answer, receiptState: "denied" };
          sent.push(`${operationKey} ${stepId}`);
          return { ...answer, receiptState: "observed" };
        },
        "gate.assess.v1": async ({ operationKey, previousApprovalId }) => {
          const assessmentRef = `assess-${operationKey}`;
          if (previousApprovalId !== undefined && (last === "red" || last === "base_moved")) {
            const reasonCode = last === "red" ? "ci_failed" : "head_moved";
            return { variant: "failed", assessmentRef, reasonCode } as const;
          }
          const approvalId = previousApprovalId ? `${previousApprovalId}-next` : operationKey.replace("op-key", "appr");
          const scope = approvalScope(approvalId, undefined, operationKey);
          return { variant: "owner_required", assessmentRef, reasons: ["evidence_missing"], approvalScope: scope };
        },
      };
      return { fakes, sent };
    };
    const awaitingCi = ({ shipPhase }: WorkItemSnapshot) => shipPhase === "awaiting_ci";
    const approve = async (item: Item, approvalId: string) => {
      await item.until(`${approvalId} pending`, (s) => approvalPending(s) && s.approval?.approvalId === approvalId);
      await item.resolveApproval("approved", { approvalId });
    };

    // Why: CI starts only once the pull request is open. Its wait must neither end the item nor send anything twice,
    // also when the approval is reported again meanwhile.
    test("the merge waits for CI under the same approval and is sent once", async () => {
      const { fakes, sent } = codeHost(["pending", "pending", "pending", "green"]);
      await lab.item({ stagePlans }, fakes, async (item) => {
        await approve(item, "appr-1");
        await item.until("waiting for CI", awaitingCi);
        await item.resolveApproval("approved");
        await item.resolveApproval("approved");
        await item.resolveApproval("denied");
        assert.equal((await item.result()).item.tag, "closed");
        assert.deepEqual(sent, ["op-key-1 prepare", "op-key-1 merge"]);
        const asks = item.inputs("effect.dispatch.v1") as { dispatchAttemptId: string }[];
        assert.equal(new Set(asks.map(({ dispatchAttemptId }) => dispatchAttemptId)).size, 5);
        assert.equal(item.inputs("approval.request.v1").length, 1);
      });
    });

    // Why: a work type may send the item back to work. The old approval must then ship nothing: the new head is
    // planned under a new key and approved again.
    test("after red CI a new head needs a new approval", async () => {
      const { fakes, sent } = codeHost(["pending", "red", "green"]);
      await lab.item({ stagePlans }, fakes, async (item) => {
        await approve(item, "appr-1");
        await item.until("waiting for CI", awaitingCi);
        await item.sleep("1 minute");
        await item.until("asked again", (s) => approvalPending(s) && s.approval?.approvalId === "appr-2");
        await item.resolveApproval("approved");
        assert.deepEqual(sent, ["op-key-1 prepare"]);
        await item.resolveApproval("approved", { approvalId: "appr-2" });
        assert.equal((await item.result()).item.tag, "closed");
        assert.deepEqual(sent, ["op-key-1 prepare", "op-key-2 prepare", "op-key-2 merge"]);
      });
    });

    // Why: this is the type real tickets run with. Whatever makes the approved change unfit must end the item with
    // that reason, never merge, and never start a run that isn't told what was wrong.
    describe("the shipped type without a validator", () => {
      const { entry, stagePlans } = shippedType("ticket-first");
      const given = { stagePlans, workDefinition: entry.definition };

      test("ships after approval and green CI", async () => {
        const { fakes, sent } = codeHost(["pending", "green"]);
        await lab.item(given, fakes, async (item) => {
          await approve(item, "appr-1");
          assert.equal((await item.result()).item.tag, "closed");
          assert.deepEqual(sent, ["op-key-1 prepare", "op-key-1 merge"]);
        });
      });

      for (const [name, answers, reason] of [
        ["red CI", ["pending", "red"], "ci_failed"],
        ["a base branch that moved", ["pending", "base_moved"], "head_moved"],
      ] as const) {
        test(`${name} ends it unmerged`, async () => {
          const { fakes, sent } = codeHost(answers);
          await lab.item(given, fakes, async (item) => {
            await approve(item, "appr-1");
            const { item: end, lastEscalation } = await item.result();
            assert.deepEqual([end.tag, lastEscalation], ["failed", reason]);
            assert.deepEqual(sent, ["op-key-1 prepare"]);
            assert.equal((await item.runStarts()).length, 1);
          });
        });
      }

      test("a base branch reported as moved during the wait ends it at once", async () => {
        const { fakes, sent } = codeHost(["pending", "green"]);
        await lab.item(given, fakes, async (item) => {
          await approve(item, "appr-1");
          await item.until("waiting for CI", awaitingCi);
          await item.resolveApproval("voided", { voidCause: "target_changed" });
          // `until` lets no timer fire, so the void alone ended the wait.
          await item.until("over", (s) => s.item.tag === "failed");
          assert.equal((await item.result()).lastEscalation, "head_moved");
          assert.deepEqual(sent, ["op-key-1 prepare"]);
        });
      });

      test("without a commit no approval is asked for", async () => {
        const none = () => Promise.reject(ApplicationFailure.create({ message: "no head", type: "stale_revision" }));
        await lab.item(given, { "gate.planShip.v1": none }, async (item) => {
          assert.equal((await item.result()).lastEscalation, "nothing_to_ship");
          assert.equal(item.inputs("gate.planShip.v1").length, 1);
          assert.equal(item.inputs("approval.request.v1").length, 0);
        });
      });
    });

    // Why: CI that never answers must not hold the item for good, nor may the merge go out in the end.
    test("CI that never ends stops the item after its limit", async () => {
      const { fakes, sent } = codeHost(["pending"]);
      await lab.item({ stagePlans }, fakes, async (item) => {
        await approve(item, "appr-1");
        const { item: end, lastEscalation } = await item.result();
        assert.deepEqual([end.tag, lastEscalation], ["failed", "ci_wait_exhausted"]);
        assert.deepEqual(sent, ["op-key-1 prepare"]);
        // One push, then the merge asked for at once and every minute for two hours.
        assert.equal(item.inputs("effect.dispatch.v1").length, 122);
      });
    });

    // Why: whoever takes the approval back during the wait must be obeyed at once, before the next ask.
    for (const end of ["void", "cancel"] as const) {
      test(`a ${end} during the wait for CI ends it at once`, async () => {
        const { fakes, sent } = codeHost(["pending", "green"]);
        await lab.item({ stagePlans }, fakes, async (item) => {
          await approve(item, "appr-1");
          await item.until("waiting for CI", awaitingCi);
          if (end === "cancel") await item.command({ variant: "cancel" });
          else await item.resolveApproval("voided", { voidCause: "revoked" });
          const over = end === "cancel" ? "cancelled" : "failed";
          await item.until("over", (s) => s.item.tag === over);
          const reason = end === "cancel" ? "cancelled_with_ship_operation_in_progress" : "approval_lost_midway";
          assert.equal((await item.result()).lastEscalation, reason);
          assert.deepEqual(sent, ["op-key-1 prepare"]);
        });
      });
    }

    // Why: a pause must hold the merge back even when CI turns green meanwhile, and a resume must let it go on.
    test("a pause during the wait for CI holds the merge until the resume", async () => {
      const { fakes, sent } = codeHost(["pending", "green"]);
      await lab.item({ stagePlans }, fakes, async (item) => {
        await approve(item, "appr-1");
        await item.until("waiting for CI", awaitingCi);
        await item.command({ variant: "pause" });
        await item.sleep("3 hours");
        assert.deepEqual(sent, ["op-key-1 prepare"]);
        await item.command({ variant: "resume" });
        assert.equal((await item.result()).item.tag, "closed");
        assert.deepEqual(sent, ["op-key-1 prepare", "op-key-1 merge"]);
      });
    });

    // Why: a no, or no answer in time, must end the item without anything having left the factory.
    for (const [state, reason] of [
      ["denied", "rejected"],
      ["expired", "approval_expired"],
    ] as const) {
      test(`an approval that is ${state} ships nothing`, async () => {
        await lab.item({ stagePlans }, {}, async (item) => {
          await item.until("approval pending", approvalPending);
          await item.resolveApproval(state);
          await item.resolveApproval("approved");
          const { item: end, lastEscalation } = await item.result();
          assert.deepEqual([end.tag, lastEscalation], ["failed", reason]);
          assert.equal(item.inputs("effect.dispatch.v1").length, 0);
        });
      });
    }

    // Why: a plan that is refused or cannot be carried out must stop the item before anything is proposed.
    const badPlans: readonly { name: string; plan: NonNullable<Fakes["gate.planShip.v1"]>; reason: string }[] = [
      {
        name: "is refused",
        plan: () => Promise.reject(ApplicationFailure.nonRetryable("no", "access_denied")),
        reason: "ship_not_planned",
      },
      {
        name: "has an effect the type does not permit",
        plan: async (request) => {
          const { proposal, mergeStepId } = shipPlan(request);
          return { proposal: { ...proposal, effectClass: "deploy" }, mergeStepId };
        },
        reason: "ship_plan_effect_not_permitted",
      },
    ];
    for (const { name, plan, reason } of badPlans) {
      test(`a plan that ${name} stops the item`, async () => {
        await lab.item({ stagePlans }, { "gate.planShip.v1": plan }, async (item) => {
          const { item: end, lastEscalation } = await item.result();
          assert.deepEqual([end.tag, lastEscalation], ["failed", reason]);
          assert.equal(item.inputs("effect.propose.v1").length, 0);
        });
      });
    }

    // Why: each piece of proof is needed. Without any one of them the item must fail with its reason, not deliver.
    const missing: readonly { name: string; fakes: Fakes; reason: string }[] = [
      {
        name: "the gate passes without an owner",
        fakes: { "gate.assess.v1": async () => ({ variant: "passed", assessmentRef: "assess-1" }) as const },
        reason: "no_approval",
      },
      {
        name: "the broker denies the dispatch",
        fakes: {
          "effect.dispatch.v1": async ({ operationId, stepId }) => ({
            operationId,
            stepId,
            receiptState: "denied",
            observationRefs: [],
          }),
        },
        reason: "operation_refused",
      },
      {
        name: "the probe finds something else",
        fakes: {
          "effect.probe.v1": async () =>
            ({ variant: "present_conflicting", targetRef: "tgt-1", differenceRef: "diff-1" }) as const,
        },
        reason: "operation_needs_owner",
      },
      {
        name: "the probe proves another target",
        fakes: {
          "effect.probe.v1": async () => ({ variant: "present_matching", targetRef: "tgt-2", evidenceRef: "ev-1" }),
        },
        reason: "operation_needs_owner",
      },
      {
        name: "the reconciliation is of another step",
        fakes: {
          "effect.dispatch.v1": async () => Promise.reject(new Error("connection lost")),
          "effect.reconcile.v1": async ({ operationId }) => ({
            operationId,
            stepId: "other",
            receiptState: "verified",
            observationRefs: [],
            completionEvidenceRef: "ev-probe",
          }),
        },
        reason: "operation_needs_owner",
      },
      {
        name: "the acceptance is not stored",
        fakes: {
          // An answer that breaks its contract is a failed call.
          "gate.recordAccepted.v1": async () => ({}) as never,
        },
        reason: "acceptance_not_recorded",
      },
      {
        name: "the stored acceptance is of another approval",
        fakes: {
          "gate.recordAccepted.v1": async () => ({ ...ACCEPTED, integrityDecisionRef: "appr-0" }),
        },
        reason: "acceptance_not_recorded",
      },
    ];
    for (const { name, fakes, reason } of missing) {
      test(`does not deliver when ${name}`, async () => {
        await lab.item({ stagePlans }, fakes, async (item) => {
          if (reason !== "no_approval") {
            await item.until("approval pending", approvalPending);
            await item.resolveApproval("approved");
          }
          const { item: end, lastEscalation } = await item.result();
          assert.equal(end.tag, "failed");
          assert.equal(lastEscalation, reason);
        });
      });
    }
  });
});

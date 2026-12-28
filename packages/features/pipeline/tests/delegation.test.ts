import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import type { DelegationNext, DelegationProgress } from "@acharapakha/factory-contracts";
import { aFence } from "@acharapakha/factory-testkit";
import { ApplicationFailure } from "@temporalio/workflow";
import { readHelperResult } from "../src/activities/index.ts";
import type { Fakes } from "./contract-checks.ts";
import { ANOTHER_RUNTIME, AT, DIGEST, type Item, Lab, PROJECT, stage, task } from "./harness.ts";

let lab: Lab;
before(async () => {
  lab = await Lab.open();
});
after(() => lab.env.teardown());

const given = {
  helpers: () => true,
  stagePlans: { implement: { ...stage(task("writer")), timeLimitMs: 60 * 60_000 }, review: stage(task("review")) },
};
const advance = "pipeline.advanceDelegation.v1";
const exact = { provider: "codex", profileId: "default" };
const helper = (profileId: string, index = 0, count = 1, timeLimitMs = 60_000): DelegationNext => ({
  variant: "helper",
  provider: "codex",
  profileId,
  index,
  count,
  timeLimitMs,
});
const closing = { variant: "closing", ...exact } as const;
const done = { variant: "done" } as const;
const calls = (item: Item) => item.inputs(advance) as DelegationProgress[];

// A failed part skips its dependent. The next independent part and the next round still belong to this pass.
test("parts run in order, and a refusal leaves one last writer before review", async () => {
  const steps = [
    helper("gives_up", 0, 3),
    helper("default", 2, 3),
    closing,
    helper("moves"),
    closing,
    { variant: "alone", ...exact },
    done,
  ] as const;
  let index = 0;
  await lab.item(given, { [advance]: async () => steps[index++] ?? done }, async (item) => {
    assert.equal((await item.result()).item.tag, "closed");
    const runs = await item.runStarts();
    assert.deepEqual(
      runs.map((r) => r.assignmentId),
      [
        "writer",
        `helper-${runs[0]?.runId}-0`,
        `helper-${runs[0]?.runId}-2`,
        "writer",
        `helper-${runs[3]?.runId}-0`,
        "writer",
        "writer",
        "review",
      ],
    );
    assert.deepEqual(
      runs.map((r) => r.delegation),
      [
        undefined,
        { variant: "helper", parentRunId: runs[0]?.runId, partIndex: 0 },
        { variant: "helper", parentRunId: runs[0]?.runId, partIndex: 2 },
        { variant: "closing", parentRunId: runs[0]?.runId },
        { variant: "helper", parentRunId: runs[3]?.runId, partIndex: 0 },
        { variant: "closing", parentRunId: runs[3]?.runId },
        { variant: "alone", parentRunId: runs[5]?.runId },
        undefined,
      ],
    );
    assert.ok(runs.every((r) => !r.role && !r.predecessor && r.provider === "codex"));
    assert.deepEqual(
      calls(item).map(({ round, helpers, part, alone }) => [round, helpers, part?.outcome, alone]),
      [
        [0, 0, undefined, false],
        [1, 3, "failed", false],
        [1, 3, "done", false],
        [1, 3, undefined, false],
        [2, 4, "failed", false],
        [2, 4, undefined, false],
        [3, 4, undefined, true],
      ],
    );
    assert.equal(calls(item).at(-1)?.writerRunId, runs[6]?.runId);
    assert.equal(item.inputs("pipeline.assessStage.v1").length, 2);
  });
});

const one = (profile: string) => ({
  [advance]: async ({ round, part }: DelegationProgress) => (part ? closing : round ? done : helper(profile)),
});

for (const outcome of ["cancelled", "time_up"]) {
  test(`the writer continues after a helper ends with ${outcome}`, async () => {
    await lab.item(given, one("held"), async (item) => {
      const state = await item.until("helper runs", (s) =>
        Object.values(s.runs).some((id) => id.startsWith("helper-")),
      );
      const [runId] = Object.keys(state.runs) as DelegationProgress["writerRunId"][];
      assert.ok(runId);
      if (outcome === "cancelled") await item.command({ variant: "cancel", runId });
      else {
        await item.command({ variant: "pause" });
        await item.sleep("2 minutes");
        await item.until("released", (s) => !s.runs[runId]);
        assert.equal((await item.runStarts()).length, 2);
        await item.command({ variant: "resume" });
      }
      assert.equal((await item.result()).item.tag, "closed");
      assert.deepEqual(calls(item)[1]?.part, { index: 0, runId, outcome });
      assert.equal((await item.runStarts()).length, 4);
    });
  });
}

for (const [profile, reasonRef] of [
  ["shows", "protected_value_shown"],
  ["spend_limit", "spend_limit"],
  ["unproven_out_of_scope", "run_end_unproven"],
  ["unproven_gives_up", "run_end_unproven"],
] as const) {
  test(`a helper ending with ${profile} stops before closing and review with ${reasonRef}`, async () => {
    await lab.item(given, one(profile), async (item) => {
      assert.partialDeepStrictEqual((await item.result()).item, { tag: "failed", reasonRef });
      assert.equal((await item.runStarts()).length, 2);
      assert.equal(calls(item).length, 1);
    });
  });
}

test("a proven scope failure is reported without abandoning the pass", async () => {
  await lab.item(given, one("out_of_scope"), async (item) => {
    assert.equal((await item.result()).item.tag, "closed");
    assert.equal(calls(item)[1]?.part?.outcome, "out_of_scope");
  });
});

test("the shared implementation deadline leaves no time for another writer", async () => {
  const implement = { ...given.stagePlans.implement, timeLimitMs: 30_000 };
  await lab.item({ ...given, stagePlans: { ...given.stagePlans, implement } }, one("held"), async (item) => {
    assert.equal((await item.result()).item.tag, "failed");
    assert.equal((await item.runStarts()).length, 2);
    assert.equal(calls(item)[1]?.remainingMs, 0);
    assert.equal(item.inputs("pipeline.assessStage.v1").length, 0);
  });
});

// A fresh runtime cannot safely adopt a partial round, even if another release is available.
test("revocation drains the helper and never restarts its round", async () => {
  await lab.item(given, { ...one("held"), ...ANOTHER_RUNTIME }, async (item) => {
    await item.until("helper runs", (s) => Object.values(s.runs).some((id) => id.startsWith("helper-")));
    await revoke(item);

    assert.partialDeepStrictEqual((await item.result()).item, { tag: "failed", reasonRef: "runtime_revoked" });
    assert.equal((await item.runStarts()).length, 2);
    assert.equal(item.inputs("releases.resolveRuntime.v1").length, 1);
  });
});

// Closing reads the report by digest. Only checkout uses the journal of the committing turn.
test("every completed helper supplies a report, only a commit supplies a journal to check out", async () => {
  const { runId } = aFence();
  const headRevision = "c".repeat(40);
  const read = { runResult: async () => "journal", runReport: async () => DIGEST };
  const end = { outcome: "done", reportRef: DIGEST };
  assert.deepEqual(await readHelperResult(read, runId, null), end);
  assert.deepEqual(await readHelperResult(read, runId, headRevision), {
    ...end,
    head: { headRevision, journalId: "journal" },
  });
  await assert.rejects(readHelperResult({ ...read, runReport: async () => null }, runId, null));
});

function revoke(item: Item, revocationId = "revoked") {
  return item.signal("pipeline.runtimeRevoked.v1", {
    revocationId,
    componentDigest: DIGEST,
    scope: { projectId: PROJECT },
    effectiveAt: AT,
    affectedManifestRefs: ["rt-1"],
  });
}

async function current(item: Item, helper: boolean) {
  const { runs } = await item.until("delegated run", (s) =>
    Object.values(s.runs).some((id) => (helper ? id.startsWith("helper-") : id === "writer" && calls(item).length > 0)),
  );
  const [runId] = Object.keys(runs) as DelegationProgress["writerRunId"][];
  assert.ok(runId);
  return { runId, assignmentId: runs[runId] };
}

for (const part of [false, true])
  test(`a resumed ${part ? "helper" : "closing writer"} needs another provider`, async () => {
    const fakes = part ? one("held") : { [advance]: async () => ({ ...closing, profileId: "held" }) };
    await lab.item(given, fakes, async (item) => {
      const run = await current(item, part);
      const { runId } = run;
      await item.command({ variant: "stop", runId });
      await item.command({ variant: "resume", runId });
      await item.signal("pipeline.successorRequested.v1", {
        ...run,
        projectId: PROJECT,
        commandKey: crypto.randomUUID(),
      });
      const result = await item.result();
      if (part) assert.equal(calls(item)[1]?.part?.outcome, "failed");
      else {
        assert.partialDeepStrictEqual(result.item, { tag: "failed", reasonRef: "run_needs_another_provider" });
        assert.partialDeepStrictEqual((await item.sent()).at(-1)?.payload, {
          kind: "cancel",
          causeRef: "unfinishable",
        });
      }
    });
  });

for (const stop of ["owner", "deadline"])
  test(`a sealed result wins over the ${stop} cancellation`, async () => {
    await lab.item(given, one("lingers"), async (item) => {
      const { runId, assignmentId } = await current(item, true);
      assert.ok(assignmentId);
      if (stop === "owner") await item.command({ variant: "cancel", runId });
      else await item.sleep("2 minutes");
      await item.finishRun(assignmentId);
      await item.result();
      assert.equal(calls(item)[1]?.part?.outcome, "done");
    });
  });

test("a stage limit alone does not schedule delegation", async () => {
  await lab.item({ stagePlans: given.stagePlans }, one("default"), async (item) => {
    await item.result();
    assert.equal(calls(item).length, 0);
  });
});

// Why: a project with helpers also runs tickets that can't have any. Their writer may wait long for its provider.
test("helpers put no time limit on a writer whose change nobody reviews", async () => {
  const plan = { helpers: () => true, stagePlans: { implement: stage(task("writer", "held")) } };
  await lab.item(plan, {}, async (item) => {
    await item.until("writer", (s) => s.heldTurnSlots === 1);
    await item.sleep("2 days");
    await item.finishRun("writer");
    assert.equal((await item.result()).item.tag, "closed");
  });
});

test("replay without a helper marker starts no implementation timer", async () => {
  await lab.item(
    { stagePlans: { implement: stage(task("writer")), review: stage(task("review")) } },
    {},
    async (item) => {
      await item.result();
      const history = await lab.env.client.workflow.getHandle(`wi/${item.itemId}`).fetchHistory();
      const payload = history.events
        ?.map((e) => e.activityTaskCompletedEventAttributes?.result?.payloads?.[0])
        .find((p) => p?.data && Buffer.from(p.data).toString().includes("stageRuntimeRef"));
      assert.ok(payload);
      const resolved = JSON.parse(Buffer.from(payload.data ?? []).toString());
      assert.equal(resolved.variant, "resolved");
      payload.data = Buffer.from(JSON.stringify({ ...resolved, helpers: true }));
      await lab.replay(history);
    },
  );
});

for (const enabled of [false, true])
  test(`a replacement writer can delegate with helpers enabled ${enabled ? "from the start" : "on replacement"}`, async () => {
    let calls = 0;
    const implement = stage({ taskId: task("writer").taskId, roleMode: "default", role: "lead" });
    const plan = {
      helpers: () => enabled || ++calls > 1,
      stagePlans: {
        implement: enabled ? { ...implement, timeLimitMs: 3600000 } : implement,
        review: given.stagePlans.review,
      },
    };
    await lab.item(plan, { ...ANOTHER_RUNTIME, ...one("default") }, async (item) => {
      await item.until("original writer", (s) => s.heldTurnSlots === 1);
      await revoke(item);
      await item.result();
      const starts = await item.runStarts();
      assert.equal(starts[3]?.delegation?.variant, "closing");
      assert.deepEqual(starts[1]?.predecessor, { runId: starts[0]?.runId, reason: "revoke" });
      assert.equal(starts[3]?.predecessor, undefined);
    });
  });

test("a revocation during the first handover prevents adoption on a replacement runtime", async () => {
  const handover = Promise.withResolvers<void>();
  const fakes = {
    ...ANOTHER_RUNTIME,
    [advance]: async (p: DelegationProgress) => {
      await handover.promise;
      return one("default")[advance](p);
    },
  };
  await lab.item(given, fakes, async (item) => {
    await item.called(advance);
    await revoke(item);
    handover.resolve();
    assert.partialDeepStrictEqual((await item.result()).item, { tag: "failed", reasonRef: "runtime_revoked" });
    assert.equal((await item.runStarts()).length, 1);
  });
});

test("revoking a paused writer after completion cannot transfer its plan", async () => {
  const implement = { ...given.stagePlans.implement, tasks: [task("writer", "held")] };
  await lab.item(
    { ...given, stagePlans: { ...given.stagePlans, implement } },
    { ...ANOTHER_RUNTIME, ...one("default") },
    async (item) => {
      await item.until("original writer", (s) => s.heldTurnSlots === 1);
      await item.command({ variant: "pause" });
      await item.finishRun("writer");
      await item.until("writer done", (s) => s.heldTurnSlots === 0);
      await revoke(item);
      await item.command({ variant: "resume" });
      assert.partialDeepStrictEqual((await item.result()).item, { tag: "failed", reasonRef: "runtime_revoked" });
      assert.equal((await item.runStarts()).length, 1);
    },
  );
});

test("a second revocation while draining still ends the split as revoked", async () => {
  await lab.item(given, one("lingers"), async (item) => {
    const { assignmentId } = await current(item, true);
    assert.ok(assignmentId);
    await revoke(item);
    await item.command({ variant: "pause" });
    await revoke(item, "again");
    await lab.env.client.withDeadline(Date.now() + 5000, () => item.command({ variant: "resume" }));
    await item.finishRun(assignmentId);
    assert.partialDeepStrictEqual((await item.result()).item, { tag: "failed", reasonRef: "runtime_revoked" });
  });
});

for (const timeLimitMs of [30000, 90000])
  test(`one timeout reaches the helper while storage blocks a pause past the ${timeLimitMs} ms stage limit`, async () => {
    const implement = { ...given.stagePlans.implement, timeLimitMs };
    const blocked = Promise.withResolvers<void>();
    let pauses = 0;
    const away: Fakes = {
      ...one("held"),
      "pipeline.recordTransition.v1": async ({ itemId, toState, expectedRevision = 0 }) => {
        if (toState === "paused" && ++pauses === 1) {
          blocked.resolve();
          throw ApplicationFailure.create({ message: "no connection", nextRetryDelay: "4 minutes" });
        }
        return { itemId, revision: expectedRevision + 1, recordedAt: AT };
      },
    };
    await lab.item({ ...given, stagePlans: { ...given.stagePlans, implement } }, away, async (item) => {
      const { runId } = await current(item, true);
      const paused = item.command({ variant: "pause" });
      await blocked.promise;
      await item.sleep("10 minutes");
      await paused;
      await item.command({ variant: "resume" });
      await item.result();
      const commands = (await item.sent()).filter((s) => s.to === `run/${runId}` && s.name === "session.runCommand.v1");
      assert.deepEqual([commands.length, calls(item)[1]?.part?.outcome], [1, "time_up"]);
    });
  });

for (const timeLimitMs of [30000, 90000])
  test(`the stage alarm at ${timeLimitMs} ms does not cancel a helper twice during slow teardown`, async () => {
    const implement = { ...given.stagePlans.implement, timeLimitMs };
    await lab.item({ ...given, stagePlans: { ...given.stagePlans, implement } }, one("lingers"), async (item) => {
      const { assignmentId } = await current(item, true);
      assert.ok(assignmentId);
      await item.sleep("3 minutes");
      await item.finishRun(assignmentId);
      await item.result();
      assert.equal((await item.sent()).filter((s) => s.name === "session.runCommand.v1").length, 1);
    });
  });

// Why: a question that is open until the stage ends leaves no time to use its answer.
test("each run of a timed stage learns when its question has to end, and an untimed one has no such end", async () => {
  await lab.item(given, { [advance]: async () => done }, async (item) => {
    const before = await lab.env.currentTimeMs();
    await item.result();
    const [writer, review] = await item.runStarts();
    const ends = Date.parse(writer?.askUntil ?? "") - before;
    // The stage has an hour, and a quarter of it stays for the work.
    assert.ok(ends >= 45 * 60_000 && ends < 50 * 60_000, String(ends));
    assert.equal(review?.askUntil, undefined);
  });
});

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
const untimed = (profile: string) => ({
  helpers: () => true,
  stagePlans: { implement: stage(task("writer", profile)), review: stage(task("review")) },
});

/** The test server's own clock jumps ahead once nothing is open. */
const took = async (item: Item) => {
  const { startTime, closeTime } = await lab.env.client.workflow.getHandle(`wi/${item.itemId}`).describe();
  return Number(closeTime) - Number(startTime);
};

// Why: a provider can be at its limit for days. The writer has done nothing then, and its ticket must not end.
test("a writer that waits three days for quota still has its time to work", async () => {
  await lab.item(untimed("quota_three_hours"), { [advance]: async () => done }, async (item) => {
    assert.equal((await item.result()).item.tag, "closed");
    assert.ok((await took(item)) >= 3 * DAY + 3 * HOUR);
    const [writer] = await item.runStarts();
    assert.equal(writer?.quotaWaitExtends, true);
    assert.equal((await item.sent()).filter((s) => s.name === "session.runCommand.v1").length, 0);
  });
});

for (const [profile, days] of [
  ["held", 0],
  ["quota_held", 3],
] as const)
  test(`a writer that works too long ends the stage, ${days} days after its start and four hours`, async () => {
    await lab.item(untimed(profile), {}, async (item) => {
      assert.equal((await item.result()).item.tag, "failed");
      const worked = (await took(item)) - days * DAY;
      assert.ok(worked >= 4 * HOUR && worked < 4.1 * HOUR, String(worked));
      const commands = (await item.sent()).filter((s) => s.name === "session.runCommand.v1");
      assert.deepEqual(
        commands.map(({ payload }) => payload),
        [{ projectId: PROJECT, kind: "cancel", causeRef: "stage_time_over" }],
      );
    });
  });

for (const [profile, outcome] of [
  ["quota_default", "done"],
  ["quota_lost", "failed"],
] as const)
  test(`a wait for quota takes nothing from a helper's time or the stage's, and the helper is ${outcome}`, async () => {
    await lab.item(untimed("default"), one(profile), async (item) => {
      assert.equal((await item.result()).item.tag, "closed");
      const [, after] = calls(item);
      assert.equal(after?.part?.outcome, outcome);
      assert.ok((after?.remainingMs ?? 0) > 3.9 * HOUR, String(after?.remainingMs));
      // A question of the next run gets its time as well.
      const [writer, , closer] = await item.runStarts();
      const moved = Date.parse(closer?.askUntil ?? "") - Date.parse(writer?.askUntil ?? "") - 3 * DAY;
      assert.ok(Math.abs(moved) < 60_000, String(moved));
    });
  });

// Why: the item is busy with a job while the helper begins and ends its wait, so it never sees the clock stand still.
test("a wait for quota during a long job doesn't end the helper at its old deadline", async () => {
  const blocked = Promise.withResolvers<void>();
  let pauses = 0;
  const away: Fakes = {
    [advance]: async ({ round, part }: DelegationProgress) =>
      part ? closing : round ? done : helper("quota_three_hours", 0, 1, 3.5 * HOUR),
    "pipeline.recordTransition.v1": async ({ itemId, toState, expectedRevision = 0 }) => {
      if (toState === "paused" && ++pauses === 1) {
        blocked.resolve();
        throw ApplicationFailure.create({ message: "no connection", nextRetryDelay: "73 hours" });
      }
      return { itemId, revision: expectedRevision + 1, recordedAt: AT };
    },
  };
  await lab.item(untimed("default"), away, async (item) => {
    await current(item, true);
    const paused = item.command({ variant: "pause" });
    await blocked.promise;
    await item.sleep("74 hours");
    await paused;
    await item.command({ variant: "resume" });
    assert.equal((await item.result()).item.tag, "closed");
    assert.equal(calls(item)[1]?.part?.outcome, "done");
  });
});

// Recorded with the workflow whose four hours also ran while a run waited. Only the worker identity was replaced.
test("an item that began before a wait for quota extended its limit replays", async () => {
  await lab.replay(JSON.parse(readFileSync(new URL("./early-quota.history", import.meta.url), "utf8")));
});

// Why: whoever sets a limit for a stage means the whole time.
test("a limit that the stage sets counts the wait for quota", async () => {
  const { implement, review } = given.stagePlans;
  const stagePlans = { implement: { ...implement, tasks: [task("writer", "quota_default")] }, review };
  await lab.item({ ...given, stagePlans }, {}, async (item) => {
    assert.equal((await item.result()).item.tag, "failed");
    assert.equal((await item.runStarts())[0]?.quotaWaitExtends, undefined);
  });
});

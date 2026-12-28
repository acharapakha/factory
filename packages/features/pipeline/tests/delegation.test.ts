import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import type { IndexedDelegationNext, IndexedDelegationProgress } from "@acharapakha/factory-contracts";
import { aFence } from "@acharapakha/factory-testkit";
import { activityInfo } from "@temporalio/activity";
import { ApplicationFailure } from "@temporalio/workflow";
import { readHelperResult } from "../src/activities/index.ts";
import { decisions } from "../src/workflows/index.ts";
import type { Fakes } from "./contract-checks.ts";
import { ANOTHER_RUNTIME, AT, DIGEST, type Item, Lab, PROJECT, RELEASED, stage, task } from "./harness.ts";

let lab: Lab;
before(async () => {
  lab = await Lab.open();
});
after(() => lab.env.teardown());

const given = {
  helpers: () => true,
  stagePlans: { implement: { ...stage(task("writer")), timeLimitMs: 60 * 60_000 }, review: stage(task("review")) },
};
const advance = "pipeline.advanceDelegation.v2";
const exact = { provider: "codex", profileId: "default" };
const id = (name: string) => aFence({ runId: `run-${name}` }).runId;
const helper = (profileId: string, index = 0, count = 1): IndexedDelegationNext => ({
  variant: "helpers",
  provider: "codex",
  profileId,
  width: 1,
  starts: [{ index, runId: id(profileId + index) }],
  count,
  timeLimitMs: 60_000,
});
const closing = { variant: "closing", runId: id("closing"), ...exact } as const;
const done = { variant: "done" } as const;
// Recorded before the parallel marker with Lab and the ordered activity. Only worker identities changed.
for (const name of ["before-helpers", "ordered-round", "ordered-stopped"])
  test(`replay ${name}`, () =>
    lab.replay(JSON.parse(readFileSync(new URL(`./${name}.history`, import.meta.url), "utf8"))));

const calls = (item: Item) => item.inputs(advance) as IndexedDelegationProgress[];

// A failed part skips its dependent. The next independent part and the next round still belong to this pass.
test("parts run in order, and a refusal leaves one last writer before review", async () => {
  const steps = [
    helper("gives_up", 0, 3),
    helper("default", 2, 3),
    closing,
    helper("moves"),
    { ...closing, runId: id("second-closing") },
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
      calls(item).map(({ round, helpers, batch, alone }) => [round, helpers, batch?.parts[0]?.outcome, alone]),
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
  [advance]: async ({ round, batch }: IndexedDelegationProgress) => (batch ? closing : round ? done : helper(profile)),
});

for (const outcome of ["cancelled", "time_up"]) {
  test(`the writer continues after a helper ends with ${outcome}`, async () => {
    await lab.item(given, one("held"), async (item) => {
      const state = await item.until("helper runs", (s) =>
        Object.values(s.runs).some((id) => id.startsWith("helper-")),
      );
      const [runId] = Object.keys(state.runs) as IndexedDelegationProgress["writerRunId"][];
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
      assert.deepEqual(calls(item)[1]?.batch?.parts[0], { index: 0, runId, outcome });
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
    assert.equal(calls(item)[1]?.batch?.parts[0]?.outcome, "out_of_scope");
  });
});

test("the shared implementation deadline leaves no time for another writer", async () => {
  const implement = { ...given.stagePlans.implement, timeLimitMs: 30_000 };
  await lab.item({ ...given, stagePlans: { ...given.stagePlans, implement } }, one("held"), async (item) => {
    assert.equal((await item.result()).item.tag, "failed");
    assert.equal((await item.runStarts()).length, 2);
    assert.equal(calls(item).length, 1);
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
  const [runId] = Object.keys(runs) as IndexedDelegationProgress["writerRunId"][];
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
      if (part) assert.equal(calls(item)[1]?.batch?.parts[0]?.outcome, "failed");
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
      assert.equal(calls(item)[1]?.batch?.parts[0]?.outcome, "done");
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
    [advance]: async (p: IndexedDelegationProgress) => {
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
      assert.equal(commands.length, 1);
      assert.partialDeepStrictEqual(commands[0]?.payload, {
        kind: "cancel",
        causeRef: timeLimitMs < 60000 ? "stage_time_over" : "helper_time_over",
      });
      assert.equal(calls(item).length, 1);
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

function pair(profileId = "held", count = 2, timeLimitMs = 1800000) {
  const selection = (indices: number[]) => ({
    variant: "helpers" as const,
    ...exact,
    profileId,
    width: 2,
    count,
    timeLimitMs,
    starts: indices.map((index) => ({ index, runId: id(String(index)) })),
  });
  return {
    [advance]: async ({ round, batch }: IndexedDelegationProgress) => {
      if (!batch) return round ? done : selection([0, 1]);
      if (batch.after + batch.parts.length === count) return closing;
      return selection(count === 3 && batch.parts.some((p) => p.index === 1) ? [2] : []);
    },
  };
}

async function together(item: Item) {
  const state = await item.until("both helpers", (s) => s.heldTurnSlots === 2);
  assert.equal(state.heldTurnSlots, 2);
  const a = state.runs[id("0")],
    b = state.runs[id("1")];
  assert.ok(a && b);
  return [a, b] as const;
}

test("a faster sibling unlocks its dependant across a worker restart", async () => {
  await lab.item(
    given,
    pair("held", 3),
    async (item) => {
      await together(item);
      assert.equal(calls(item).length, 1);
    },
    async (item) => {
      const [a, b] = await together(item);
      await item.finishRun(b);
      const state = await item.until("third", (s) => !!s.runs[id("2")]);
      assert.equal(state.tasks[b]?.tag, "done");
      assert.equal(state.heldTurnSlots, 2);
      assert.equal(state.runs[id("0")], a);
      await item.finishRun(a);
      await item.until("slow sibling closed", (s) => !s.runs[id("0")]);
      await item.finishRun(state.runs[id("2")] ?? assert.fail("third not active"));
      assert.equal((await item.result()).item.tag, "closed");
      assert.deepEqual(
        calls(item).flatMap((p) => p.batch?.parts.map((q) => q.index) ?? []),
        [1, 0, 2],
      );
      for (const run of await item.runStarts())
        assert.equal(
          item.inputs("lease.release.v1").filter((r) => (r as { runId: string }).runId === run.runId).length,
          1,
        );
    },
  );
});

for (const outcome of ["failed", "out_of_scope", "cancelled", "done"]) {
  test(`one helper ends with ${outcome} while its sibling works`, async () => {
    const profile =
      outcome === "done" ? "lingers" : outcome === "failed" ? "gives_up" : outcome === "cancelled" ? "held" : outcome;
    await lab.item(given, pair(`held.${profile}`), async (item) => {
      if (outcome === "done" || outcome === "cancelled") {
        const [, b] = await together(item);
        await item.command({ variant: "cancel", runId: id("1") });
        if (outcome === "done") await item.finishRun(b);
      }
      const state = await item.until("one left", (s) => s.heldTurnSlots === 1 && calls(item).length === 2);
      assert.equal(state.heldTurnSlots, 1);
      assert.equal(calls(item)[1]?.batch?.parts[0]?.outcome, outcome);
      await item.finishRun(state.runs[id("0")] ?? assert.fail("first not active"));
      assert.equal((await item.result()).item.tag, "closed");
    });
  });
}

test("stop and resume a single helper, then refuse only its successor", async () => {
  await lab.item(given, pair(), async (item) => {
    const [a, b] = await together(item);
    const runId = id("1");
    await item.command({ variant: "stop", runId });
    await item.command({ variant: "resume", runId });
    await item.signal("pipeline.successorRequested.v1", {
      runId,
      assignmentId: b,
      projectId: PROJECT,
      commandKey: crypto.randomUUID(),
    });
    await item.called(advance, 2);
    assert.equal(calls(item)[1]?.batch?.parts[0]?.outcome, "failed");
    assert.ok((await item.sent()).every((s) => s.to === `run/${runId}`));
    await item.finishRun(a);
    await item.result();
  });
});

for (const kind of ["pause", "stop"] as const)
  test(`${kind} holds the next start and retries simultaneous ends in handling order`, async () => {
    let retry = true;
    const fakes = pair("held", 3);
    await lab.item(
      given,
      {
        ...fakes,
        [advance]: async (p) => {
          if (p.batch && retry) {
            retry = false;
            throw ApplicationFailure.create({ message: "lost reply" });
          }
          return fakes[advance](p);
        },
      },
      async (item) => {
        const [a, b] = await together(item);
        await item.command({ variant: kind });
        assert.equal((await item.sent()).length, kind === "stop" ? 2 : 0);
        if (kind === "stop") await Promise.all([item.finishRun(a), item.finishRun(b)]);
        else {
          await item.finishRun(b);
          await item.until("one closed", (s) => !s.runs[id("1")]);
          await item.finishRun(a);
        }
        await item.until("both closed", (s) => s.heldTurnSlots === 0);
        assert.equal((await item.runStarts()).length, 3);
        await item.command({ variant: "resume" });
        await item.sleep("2 seconds");
        const state = await item.until("third", (s) => !!s.runs[id("2")]);
        await item.finishRun(state.runs[id("2")] ?? assert.fail("third not active"));
        await item.result();
        const [, first, again, last] = calls(item);
        assert.deepEqual(first, again);
        const order = first?.batch?.parts.map((p) => p.runId);
        assert.deepEqual(
          order,
          item
            .inputs("lease.release.v1")
            .slice(1, 3)
            .map((r) => (r as { runId: string }).runId),
        );
        if (kind === "pause") assert.deepEqual(order, [id("1"), id("0")]);
        assert.equal(last?.batch?.after, 2);
      },
    );
  });

for (const kind of ["cancel", "revoke"] as const)
  test(`${kind} drains both helpers and starts no writer`, async () => {
    await lab.item(given, { ...pair(), ...ANOTHER_RUNTIME }, async (item) => {
      await together(item);
      if (kind === "cancel") await item.command({ variant: kind });
      else await revoke(item);
      assert.partialDeepStrictEqual(
        (await item.result()).item,
        kind === "cancel" ? { tag: "cancelled" } : { tag: "failed", reasonRef: "runtime_revoked" },
      );
      assert.equal((await item.runStarts()).length, 3);
      assert.equal(
        (await item.sent()).filter((s) => s.name === "session.runFenced.v1").length,
        kind === "revoke" ? 2 : 0,
      );
      assert.equal((await item.sent()).filter((s) => s.name === "session.runCommand.v1").length, 2);
      assert.equal(item.inputs("lease.release.v1").length, 3);
    });
  });

for (const [profile, reasonRef] of [
  ["held.unproven_gives_up", "run_end_unproven"],
  ["held.shows", "protected_value_shown"],
  ["held.journal_unread", "journal_unread"],
  ["unproven_held.journal_unread", "journal_unread"],
  ["journal_unread_late.unproven_gives_up", "journal_unread"],
  ["held.report_withheld", "report_withheld"],
  ["held.spend_limit", "spend_limit"],
  ["shows_late.spend_limit", "protected_value_shown"],
  ["held.default", "composition_refused:overlap"],
  ["shows_late.default", "protected_value_shown"],
]) {
  test(`drain ${profile} with ${reasonRef}`, async () => {
    const fakes = pair(profile);
    await lab.item(
      given,
      {
        ...fakes,
        [advance]: async (p) => {
          if (p.batch)
            throw ApplicationFailure.nonRetryable("composition_refused:overlap", "invalid_request", {
              reason: "overlap",
            });
          return fakes[advance](p);
        },
      },
      async (item) => {
        assert.partialDeepStrictEqual((await item.result()).item, { tag: "failed", reasonRef });
        assert.equal((await item.runStarts()).length, 3);
        assert.equal((await item.sent()).filter((s) => s.to === "run/run-0").length, 1);
        assert.equal(item.inputs("lease.release.v1").length, 3);
      },
    );
  });
}

test("an overdue helper drains while the next helper keeps its own deadline", async () => {
  await lab.item(given, pair("lingers.held.held", 3, 180000), async (item) => {
    const [a, b] = await together(item);
    await item.sleep("2 minutes");
    await item.finishRun(b);
    await item.until("third", (s) => !!s.runs[id("2")]);
    await item.sleep("2 minutes");
    assert.deepEqual(
      (await item.sent()).map((s) => s.to),
      ["run/run-0"],
    );
    await item.sleep("2 minutes");
    await item.until("third closed", (s) => !s.runs[id("2")]);
    await item.finishRun(a);
    await item.result();
    assert.deepEqual(
      calls(item).flatMap((p) => p.batch?.parts.map((q) => q.outcome) ?? []),
      ["done", "time_up", "done"],
    );
  });
});

test("the stage ends the later helper while the first is still draining", async () => {
  const implement = { ...given.stagePlans.implement, timeLimitMs: 300000 };
  await lab.item(
    { ...given, stagePlans: { ...given.stagePlans, implement } },
    pair("lingers.held.held", 3, 240000),
    async (item) => {
      const [a, b] = await together(item);
      await item.sleep("2 minutes");
      await item.finishRun(b);
      await item.until("third", (s) => !!s.runs[id("2")]);
      await item.sleep("10 minutes");
      await item.until("later sibling drained", (s) => !s.runs[id("2")]);
      await item.finishRun(a);
      assert.equal((await item.result()).item.tag, "failed");
      const signals = await item.sent();
      assert.equal(signals.length, 2);
      assert.partialDeepStrictEqual(signals[0], { to: "run/run-0", payload: { causeRef: "helper_time_over" } });
      assert.partialDeepStrictEqual(signals[1], { to: "run/run-2", payload: { causeRef: "stage_time_over" } });
      assert.equal((await item.runStarts()).length, 4);
    },
  );
});

test("a retrying handover cannot outlive the stage or hide the sibling deadline", async () => {
  const fakes = pair("held.default", 2, 60000);
  await lab.item(
    given,
    {
      ...fakes,
      [advance]: async (p) => {
        if (p.batch) throw ApplicationFailure.create({ message: "away", nextRetryDelay: "20 minutes" });
        return fakes[advance](p);
      },
    },
    async (item) => {
      await assert.rejects(item.result());
      assert.partialDeepStrictEqual(item.inputs("pipeline.recordTransition.v1").at(-1), {
        reasonRef: "workflow_failed",
      });
      assert.equal(calls(item).length, 4);
      const [, first, ...retries] = calls(item);
      for (const retry of retries) assert.deepEqual(retry, first);
      assert.partialDeepStrictEqual((await item.sent())[0]?.payload, { causeRef: "helper_time_over" });
      assert.equal((await item.runStarts()).length, 3);
    },
  );
});

for (const timeLimitMs of [90000, 240000])
  test(`both backstops reach a blocked inbox with a ${timeLimitMs} ms stage`, async () => {
    let blocked = false;
    const implement = { ...given.stagePlans.implement, timeLimitMs };
    await lab.item(
      { ...given, stagePlans: { ...given.stagePlans, implement } },
      {
        ...pair("held", 2, 120000),
        "pipeline.recordTransition.v1": async ({ itemId, toState, expectedRevision = 0 }) => {
          if (toState === "paused" && !blocked) {
            blocked = true;
            throw ApplicationFailure.create({ message: "away", nextRetryDelay: "6 minutes" });
          }
          return { itemId, revision: expectedRevision + 1, recordedAt: AT };
        },
      },
      async (item) => {
        await together(item);
        const paused = item.command({ variant: "pause" });
        await item.until("pause blocked", () => blocked);
        await item.sleep("10 minutes");
        await paused;
        await item.command({ variant: "resume" });
        await item.result();
        const signals = await item.sent();
        assert.deepEqual(signals.map((s) => s.to).sort(), ["run/run-0", "run/run-1"]);
        for (const s of signals)
          assert.partialDeepStrictEqual(s.payload, {
            causeRef: timeLimitMs < 120000 ? "stage_time_over" : "helper_time_over",
          });
        assert.equal(calls(item).length, 1);
      },
    );
  });

test("a refusal cancels the other helper even during a pause", async () => {
  const fakes = pair("held.default");
  const answer = Promise.withResolvers<void>();
  await lab.item(
    given,
    {
      ...fakes,
      [advance]: async (p) => {
        if (!p.batch) return fakes[advance](p);
        await answer.promise;
        throw ApplicationFailure.nonRetryable("composition_refused:overlap", "invalid_request", { reason: "overlap" });
      },
    },
    async (item) => {
      await item.called(advance, 2);
      await item.command({ variant: "pause" });
      answer.resolve();
      const state = await item.until("cancelled while paused", (s) => !s.heldTurnSlots);
      await item.command({ variant: "resume" });
      await item.result();
      assert.equal(state.heldTurnSlots, 0);
    },
  );
});

test("item cancellation keeps an unproven sibling end visible", async () => {
  await lab.item(given, pair("unproven_held.held"), async (item) => {
    await together(item);
    await item.command({ variant: "cancel" });
    const result = await item.result();
    assert.equal(result.item.tag, "cancelled");
    assert.equal(result.lastEscalation, "run_end_unproven");
  });
});

const lingeringWriter = {
  ...given,
  stagePlans: { ...given.stagePlans, implement: { ...given.stagePlans.implement, tasks: [task("writer", "lingers")] } },
};

test("a writer finished without a plan while paused can resume after the limit", async () => {
  await lab.item(lingeringWriter, { [advance]: async () => done }, async (item) => {
    await item.until("writer", (s) => s.heldTurnSlots === 1);
    await item.command({ variant: "pause" });
    await item.finishRun("writer");
    await item.until("writer done", (s) => s.tasks[task("writer").taskId]?.tag === "done");
    await item.sleep("3 hours");
    assert.equal(calls(item).length, 0);
    await item.command({ variant: "resume" });
    assert.equal((await item.result()).item.tag, "closed");
    assert.equal(calls(item)[0]?.remainingMs, 0);
  });
});

for (const writer of ["original", "closing", "alone"] as const)
  test(`the ${writer} writer finishes while the stage cancel is on its way`, async () => {
    const plan = writer === "original" ? lingeringWriter : given;
    const fakes: Fakes = {
      [advance]: async ({ round, batch }) => {
        if (writer === "original" || (round && !batch)) return done;
        if (writer === "alone") return { variant: "alone", ...exact, profileId: "lingers" };
        return batch ? { ...closing, profileId: "lingers" } : helper("default");
      },
    };
    await lab.item(plan, fakes, async (item) => {
      await item.until(
        "writer",
        (s) => s.tasks[task("writer").taskId]?.tag === "running" && (writer === "original" || calls(item).length > 0),
      );
      await item.sleep("3 hours");
      assert.partialDeepStrictEqual((await item.sent())[0]?.payload, { kind: "cancel", causeRef: "stage_time_over" });
      await item.finishRun("writer");
      assert.equal((await item.result()).item.tag, "closed");
      assert.equal(calls(item).at(-1)?.remainingMs, 0);
    });
  });

// The writer has finished, so nothing is saved by giving up while storage is away.
for (const [timeLimitMs, nextRetryDelay] of [
  [60_000, "2 minutes"],
  [60 * 60_000, "40 minutes"],
  [4 * 60 * 60_000, "40 minutes"],
] as const)
  test(`storage answers done after ${nextRetryDelay} in a ${timeLimitMs} ms stage without losing the change`, async () => {
    let first = true;
    const implement = { ...given.stagePlans.implement, timeLimitMs };
    await lab.item(
      { ...given, stagePlans: { ...given.stagePlans, implement } },
      {
        [advance]: async () => {
          if (!first) return done;
          first = false;
          throw ApplicationFailure.create({ message: "away", nextRetryDelay });
        },
      },
      async (item) => {
        assert.equal((await item.result()).item.tag, "closed");
        assert.equal(calls(item).length, 2);
      },
    );
  });

test("revocation during a handover without a plan allows a replacement", async () => {
  const answer = Promise.withResolvers<void>();
  await lab.item(
    given,
    {
      ...ANOTHER_RUNTIME,
      [advance]: async () => {
        await answer.promise;
        return done;
      },
    },
    async (item) => {
      await item.called(advance);
      await revoke(item);
      answer.resolve();
      assert.equal((await item.result()).item.tag, "closed");
      assert.equal((await item.runStarts()).at(-1)?.assignmentId, "review");
    },
  );
});

for (const interruption of ["revoke", "cancel"])
  test(`a composition refusal survives ${interruption} while a sibling drains`, async () => {
    const fakes = pair("lingers.default");
    await lab.item(
      given,
      {
        [advance]: async (p) => {
          if (!p.batch) return fakes[advance](p);
          throw ApplicationFailure.nonRetryable("composition_refused:overlap", "invalid_request", {
            reason: "overlap",
          });
        },
      },
      async (item) => {
        const state = await item.until("draining", (s) => calls(item).length === 2 && !s.heldTurnSlots);
        if (interruption === "cancel") await item.command({ variant: "cancel" });
        else await revoke(item);
        await item.finishRun(state.runs[id("0")] ?? assert.fail("sibling missing"));
        const result = await item.result();
        assert.equal(result.item.tag, interruption === "cancel" ? "cancelled" : "failed");
        assert.equal(result.lastEscalation, "composition_refused:overlap");
      },
    );
  });

test("a final handover failure belongs to the workflow", async () => {
  await lab.item(
    given,
    {
      [advance]: async () => {
        throw ApplicationFailure.nonRetryable("missing binding", "invalid_request");
      },
    },
    async (item) => {
      await assert.rejects(item.result());
      assert.partialDeepStrictEqual(item.inputs("pipeline.recordTransition.v1").at(-1), {
        toState: "failed",
        reasonRef: "workflow_failed",
      });
    },
  );
});

// The sibling may still push, and the owner has to know that before the ticket starts again.
for (const [profile, reasonRef] of [
  ["unproven_held.default", "run_end_unproven"],
  ["shows_late.default", "protected_value_shown"],
] as const)
  test(`a final batch failure keeps ${reasonRef} of the sibling`, async () => {
    const fakes = pair(profile);
    await lab.item(
      given,
      {
        ...fakes,
        [advance]: async (p) => {
          if (p.batch) throw ApplicationFailure.nonRetryable("missing binding", "invalid_request");
          return fakes[advance](p);
        },
      },
      async (item) => {
        assert.partialDeepStrictEqual((await item.result()).item, { tag: "failed", reasonRef });
        assert.equal((await item.runStarts()).length, 3);
        assert.equal((await item.sent()).filter((s) => s.to === "run/run-0").length, 1);
        assert.equal(item.inputs("lease.release.v1").length, 3);
      },
    );
  });

for (const [profile, stored] of [
  ["held.default", true],
  ["held.default", false],
  ["unproven_held.default", true],
] as const)
  test(`a final batch failure and a failed cleanup of ${profile} are both told when the end ${stored ? "is stored" : "is refused"}`, async () => {
    const fakes = pair(profile);
    let failed = false;
    await lab.item(
      given,
      {
        ...fakes,
        [advance]: async (p) => {
          failed = !!p.batch;
          if (failed) throw ApplicationFailure.nonRetryable("missing binding", "invalid_request");
          return fakes[advance](p);
        },
        "lease.release.v1": async () => {
          if (failed) throw ApplicationFailure.nonRetryable("lease kept", "invalid_request");
          return RELEASED;
        },
        ...(!stored && {
          "pipeline.recordTransition.v1": async ({ itemId, toState, expectedRevision = 0 }) => {
            if (toState === "failed") throw ApplicationFailure.nonRetryable("end refused", "invalid_request");
            return { itemId, revision: expectedRevision + 1, recordedAt: AT };
          },
        }),
      },
      async (item) => {
        if (profile === "unproven_held.default")
          assert.partialDeepStrictEqual((await item.result()).item, { tag: "failed", reasonRef: "run_end_unproven" });
        else
          await assert.rejects(item.result(), (error: Error) => {
            assert.ok(error.cause instanceof ApplicationFailure);
            assert.equal(error.cause.type, "cleanup_failed");
            assert.match(error.cause.message, /missing binding; cleanup failed for helper-/);
            if (!stored) assert.match(error.cause.message, /end refused/);
            return true;
          });
        assert.equal((await item.runStarts()).length, 3);
      },
    );
  });

test("the first marker answer holds across replacement until the next pass", () => {
  const pass = new decisions.HelperPass();
  for (const enabled of [false, true]) {
    pass.begin();
    pass.select(() => enabled);
    pass.select(() => assert.fail("marker read twice"));
    assert.equal(pass.indexed, enabled);
  }
});

test("a new pass clears ends left by the previous pass", () => {
  const pass = new decisions.HelperPass();
  pass.endedParts.push({ index: 0, runId: id("earlier"), outcome: "failed" });
  pass.begin();
  assert.deepEqual(pass.endedParts, []);
});

for (const target of ["helpers", "closing"])
  test(`a pause while selecting ${target} holds the starts in the reply`, async () => {
    const answer = Promise.withResolvers<void>();
    const fakes = target === "helpers" ? pair("default.default") : one("default");
    await lab.item(
      given,
      {
        [advance]: async (p) => {
          const next = await fakes[advance](p);
          if (next.variant === target) await answer.promise;
          return next;
        },
      },
      async (item) => {
        const starts = target === "helpers" ? 1 : 2;
        await item.called(advance, starts);
        await item.command({ variant: "pause" });
        answer.resolve();
        await item.sleep("2 seconds");
        assert.equal((await item.runStarts()).length, starts);
        await item.command({ variant: "resume" });
        assert.equal((await item.result()).item.tag, "closed");
      },
    );
  });

test("v2 waits for storage after a writer and bounds a batch by the stage", async () => {
  const times: number[][] = [];
  await lab.item(
    given,
    {
      [advance]: async (p) => {
        const { startToCloseTimeoutMs, scheduleToCloseTimeoutMs, heartbeatTimeoutMs } = activityInfo();
        times.push([startToCloseTimeoutMs, scheduleToCloseTimeoutMs, heartbeatTimeoutMs ?? 0]);
        return one("default")[advance](p);
      },
    },
    async (item) => {
      assert.equal((await item.result()).item.tag, "closed");
      const year = 365 * 24 * 60 * 60_000;
      assert.deepEqual(
        times.map(([start, whole = 0, beat]) => [start, whole > year ? "unbounded" : whole, beat]),
        calls(item).map(({ batch, remainingMs }) => [1_800_000, batch ? remainingMs : "unbounded", 60_000]),
      );
    },
  );
});

test("revocation cancels the abandoned batch activity", async () => {
  const fakes = pair("held.default");
  await lab.item(
    given,
    {
      [advance]: async (p) => {
        if (p.batch) throw ApplicationFailure.create({ message: "away", nextRetryDelay: "20 minutes" });
        return fakes[advance](p);
      },
    },
    async (item) => {
      await item.called(advance, 2);
      await revoke(item);
      assert.equal((await item.result()).item.tag, "failed");
      const { events } = await lab.env.client.workflow.getHandle(`wi/${item.itemId}`).fetchHistory();
      const batch = events?.findLast((e) => e.activityTaskScheduledEventAttributes?.activityType?.name === advance);
      assert.ok(batch?.eventId);
      assert.ok(
        events?.some(
          (e) =>
            e.activityTaskCancelRequestedEventAttributes?.scheduledEventId?.toString() === batch.eventId?.toString(),
        ),
      );
    },
  );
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

test("two helpers and the closing writer learn the same end for a question as their writer", async () => {
  await lab.item(given, pair("default"), async (item) => {
    await item.result();
    const runs = await item.runStarts();
    const [writer, ...others] = runs.slice(0, 4).map(({ askUntil }) => askUntil);
    assert.ok(writer);
    assert.deepEqual(others, [writer, writer, writer]);
    assert.equal(runs.length, 5);
  });
});

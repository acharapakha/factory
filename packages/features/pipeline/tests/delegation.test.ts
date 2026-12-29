import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import type { DelegationNext, DelegationProgress } from "@acharapakha/factory-contracts";
import { aFence } from "@acharapakha/factory-testkit";
import { ApplicationFailure } from "@temporalio/workflow";
import { readHelperResult } from "../src/activities/index.ts";
import type { Fakes } from "./contract-checks.ts";
import { ANOTHER_RUNTIME, AT, DIGEST, type Item, Lab, PROJECT, stage, task } from "./harness.ts";

let lab: Lab;

const given = {
  helpers: () => true,
  stagePlans: { implement: { ...stage(task("writer")), timeLimitMs: 60 * 60_000 }, review: stage(task("review")) },
};
const advance = "pipeline.advanceDelegation.v1";
const exact = { provider: "codex", profileId: "default" };
const helper = (profileId: string, index = 0, count = 1): DelegationNext => ({
  variant: "helper",
  provider: "codex",
  profileId,
  index,
  count,
  timeLimitMs: 60_000,
});
const closing = { variant: "closing", ...exact } as const;
const done = { variant: "done" } as const;
const calls = (item: Item) => item.inputs(advance) as DelegationProgress[];

const one = (profile: string) => ({
  [advance]: async ({ round, part }: DelegationProgress) => (part ? closing : round ? done : helper(profile)),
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
  if (!runId) expect.unreachable();
  return { runId, assignmentId: runs[runId] };
}

describe("delegation", () => {
  beforeEach(async () => {
    lab = await Lab.legacy();
  });

  afterEach(() => lab.env.teardown());

  // A failed part skips its dependent. The next independent part and the next round still belong to this pass.
  it("parts run in order, and a refusal leaves one last writer before review", async () => {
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
      if ((await item.result()).item.tag !== "closed") expect.unreachable();
      const runs = await item.runStarts();
      expect<unknown>(runs.map((r) => r.assignmentId)).toStrictEqual([
        "writer",
        `helper-${runs[0]?.runId}-0`,
        `helper-${runs[0]?.runId}-2`,
        "writer",
        `helper-${runs[3]?.runId}-0`,
        "writer",
        "writer",
        "review",
      ]);
      expect<unknown>(runs.map((r) => r.delegation)).toStrictEqual([
        undefined,
        { variant: "helper", parentRunId: runs[0]?.runId, partIndex: 0 },
        { variant: "helper", parentRunId: runs[0]?.runId, partIndex: 2 },
        { variant: "closing", parentRunId: runs[0]?.runId },
        { variant: "helper", parentRunId: runs[3]?.runId, partIndex: 0 },
        { variant: "closing", parentRunId: runs[3]?.runId },
        { variant: "alone", parentRunId: runs[5]?.runId },
        undefined,
      ]);
      if (!runs.every((r) => !r.role && !r.predecessor && r.provider === "codex")) expect.unreachable();
      expect(
        calls(item).map(({ round, helpers, part, alone }) => [round, helpers, part?.outcome, alone]),
      ).toStrictEqual([
        [0, 0, undefined, false],
        [1, 3, "failed", false],
        [1, 3, "done", false],
        [1, 3, undefined, false],
        [2, 4, "failed", false],
        [2, 4, undefined, false],
        [3, 4, undefined, true],
      ]);
      expect(calls(item).at(-1)?.writerRunId).toBe(runs[6]?.runId);
      if (item.inputs("pipeline.assessStage.v1").length !== 2) expect.unreachable();
    });
  });

  for (const outcome of ["cancelled", "time_up"]) {
    it(`the writer continues after a helper ends with ${outcome}`, async () => {
      await lab.item(given, one("held"), async (item) => {
        const state = await item.until("helper runs", (s) =>
          Object.values(s.runs).some((id) => id.startsWith("helper-")),
        );
        const [runId] = Object.keys(state.runs) as DelegationProgress["writerRunId"][];
        if (!runId) expect.unreachable();
        if (outcome === "cancelled") await item.command({ variant: "cancel", runId });
        else {
          await item.command({ variant: "pause" });
          await item.sleep("2 minutes");
          await item.until("released", (s) => !s.runs[runId]);
          if ((await item.runStarts()).length !== 2) expect.unreachable();
          await item.command({ variant: "resume" });
        }
        if ((await item.result()).item.tag !== "closed") expect.unreachable();
        expect<unknown>(calls(item)[1]?.part).toStrictEqual({ index: 0, runId, outcome });
        if ((await item.runStarts()).length !== 4) expect.unreachable();
      });
    });
  }

  for (const [profile, reasonRef] of [
    ["shows", "protected_value_shown"],
    ["spend_limit", "spend_limit"],
    ["unproven_out_of_scope", "run_end_unproven"],
    ["unproven_gives_up", "run_end_unproven"],
  ] as const) {
    it(`a helper ending with ${profile} stops before closing and review with ${reasonRef}`, async () => {
      await lab.item(given, one(profile), async (item) => {
        expect((await item.result()).item).toMatchObject({ tag: "failed", reasonRef });
        if ((await item.runStarts()).length !== 2) expect.unreachable();
        if (calls(item).length !== 1) expect.unreachable();
      });
    });
  }

  it("a proven scope failure is reported without abandoning the pass", async () => {
    await lab.item(given, one("out_of_scope"), async (item) => {
      if ((await item.result()).item.tag !== "closed") expect.unreachable();
      if (calls(item)[1]?.part?.outcome !== "out_of_scope") expect.unreachable();
    });
  });

  it("the shared implementation deadline leaves no time for another writer", async () => {
    const implement = { ...given.stagePlans.implement, timeLimitMs: 30_000 };
    await lab.item({ ...given, stagePlans: { ...given.stagePlans, implement } }, one("held"), async (item) => {
      if ((await item.result()).item.tag !== "failed") expect.unreachable();
      if ((await item.runStarts()).length !== 2) expect.unreachable();
      if (calls(item)[1]?.remainingMs !== 0) expect.unreachable();
      if (item.inputs("pipeline.assessStage.v1").length !== 0) expect.unreachable();
    });
  });

  // A fresh runtime cannot safely adopt a partial round, even if another release is available.
  it("revocation drains the helper and never restarts its round", async () => {
    await lab.item(given, { ...one("held"), ...ANOTHER_RUNTIME }, async (item) => {
      await item.until("helper runs", (s) => Object.values(s.runs).some((id) => id.startsWith("helper-")));
      await revoke(item);

      expect((await item.result()).item).toMatchObject({ tag: "failed", reasonRef: "runtime_revoked" });
      if ((await item.runStarts()).length !== 2) expect.unreachable();
      if (item.inputs("releases.resolveRuntime.v1").length !== 1) expect.unreachable();
    });
  });

  // Closing reads the report by digest. Only checkout uses the journal of the committing turn.
  it("every completed helper supplies a report, only a commit supplies a journal to check out", async () => {
    const { runId } = aFence();
    const headRevision = "c".repeat(40);
    const read = { runResult: async () => "journal", runReport: async () => DIGEST };
    const end = { outcome: "done", reportRef: DIGEST };
    expect<unknown>(await readHelperResult(read, runId, null)).toStrictEqual(end);
    expect<unknown>(await readHelperResult(read, runId, headRevision)).toStrictEqual({
      ...end,
      head: { headRevision, journalId: "journal" },
    });
    await expect(readHelperResult({ ...read, runReport: async () => null }, runId, null)).rejects.toThrow();
  });

  for (const part of [false, true])
    it(`a resumed ${part ? "helper" : "closing writer"} needs another provider`, async () => {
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
        if (part) {
          if (calls(item)[1]?.part?.outcome !== "failed") expect.unreachable();
        } else {
          expect(result.item).toMatchObject({ tag: "failed", reasonRef: "run_needs_another_provider" });
          expect((await item.sent()).at(-1)?.payload).toMatchObject({
            kind: "cancel",
            causeRef: "unfinishable",
          });
        }
      });
    });

  for (const stop of ["owner", "deadline"])
    it(`a sealed result wins over the ${stop} cancellation`, async () => {
      await lab.item(given, one("lingers"), async (item) => {
        const { runId, assignmentId } = await current(item, true);
        if (!assignmentId) expect.unreachable();
        if (stop === "owner") await item.command({ variant: "cancel", runId });
        else await item.sleep("2 minutes");
        await item.finishRun(assignmentId);
        await item.result();
        if (calls(item)[1]?.part?.outcome !== "done") expect.unreachable();
      });
    });

  it("a stage limit alone does not schedule delegation", async () => {
    await lab.item({ stagePlans: given.stagePlans }, one("default"), async (item) => {
      await item.result();
      if (calls(item).length !== 0) expect.unreachable();
    });
  });

  // Why: a project with helpers also runs tickets that can't have any. Their writer may wait long for its provider.
  it("helpers put no time limit on a writer whose change nobody reviews", async () => {
    const plan = { helpers: () => true, stagePlans: { implement: stage(task("writer", "held")) } };
    await lab.item(plan, {}, async (item) => {
      await item.until("writer", (s) => s.heldTurnSlots === 1);
      await item.sleep("2 days");
      await item.finishRun("writer");
      if ((await item.result()).item.tag !== "closed") expect.unreachable();
    });
  });

  for (const enabled of [false, true])
    it(`a replacement writer can delegate with helpers enabled ${enabled ? "from the start" : "on replacement"}`, async () => {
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
        if (starts[3]?.delegation?.variant !== "closing") expect.unreachable();
        expect<unknown>(starts[1]?.predecessor).toStrictEqual({ runId: starts[0]?.runId, reason: "revoke" });
        if (starts[3]?.predecessor !== undefined) expect.unreachable();
      });
    });

  it("a revocation during the first handover prevents adoption on a replacement runtime", async () => {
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
      expect((await item.result()).item).toMatchObject({ tag: "failed", reasonRef: "runtime_revoked" });
      if ((await item.runStarts()).length !== 1) expect.unreachable();
    });
  });

  it("revoking a paused writer after completion cannot transfer its plan", async () => {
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
        expect((await item.result()).item).toMatchObject({ tag: "failed", reasonRef: "runtime_revoked" });
        if ((await item.runStarts()).length !== 1) expect.unreachable();
      },
    );
  });

  it("a second revocation while draining still ends the split as revoked", async () => {
    await lab.item(given, one("lingers"), async (item) => {
      const { assignmentId } = await current(item, true);
      if (!assignmentId) expect.unreachable();
      await revoke(item);
      await item.command({ variant: "pause" });
      await revoke(item, "again");
      await item.command({ variant: "resume" });
      await item.finishRun(assignmentId);
      expect((await item.result()).item).toMatchObject({ tag: "failed", reasonRef: "runtime_revoked" });
    });
  });

  for (const timeLimitMs of [30000, 90000])
    it(`one timeout reaches the helper while storage blocks a pause past the ${timeLimitMs} ms stage limit`, async () => {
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
        const commands = (await item.sent()).filter(
          (s) => s.to === `run/${runId}` && s.name === "session.runCommand.v1",
        );
        expect([commands.length, calls(item)[1]?.part?.outcome]).toStrictEqual([1, "time_up"]);
      });
    });

  for (const timeLimitMs of [30000, 90000])
    it(`the stage alarm at ${timeLimitMs} ms does not cancel a helper twice during slow teardown`, async () => {
      const implement = { ...given.stagePlans.implement, timeLimitMs };
      await lab.item({ ...given, stagePlans: { ...given.stagePlans, implement } }, one("lingers"), async (item) => {
        const { assignmentId } = await current(item, true);
        if (!assignmentId) expect.unreachable();
        await item.sleep("3 minutes");
        await item.finishRun(assignmentId);
        await item.result();
        if ((await item.sent()).filter((s) => s.name === "session.runCommand.v1").length !== 1) expect.unreachable();
      });
    });

  // Why: a question that is open until the stage ends leaves no time to use its answer.
  it("each run of a timed stage learns when its question has to end, and an untimed one has no such end", async () => {
    await lab.item(given, { [advance]: async () => done }, async (item) => {
      const beforeEach = await lab.env.currentTimeMs();
      await item.result();
      const [writer, review] = await item.runStarts();
      const ends = Date.parse(writer?.askUntil ?? "") - beforeEach;
      // The stage has an hour, and a quarter of it stays for the work.
      if (!(ends >= 45 * 60_000 && ends < 50 * 60_000)) expect.unreachable(String(ends));
      if (review?.askUntil !== undefined) expect.unreachable();
    });
  });
});

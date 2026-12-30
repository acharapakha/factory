import { afterEach, describe, expect, it, jest } from "bun:test";
import { validateItemId } from "@acharapakha/factory-contracts";
import type { CheckEntry, ChecksSummary } from "@acharapakha/factory-ports/code-host";
import { temporalLog } from "@acharapakha/factory-testkit/temporal-log";
import { MockActivityEnvironment } from "@temporalio/testing";
import { type MainHost, type ShipStore, shipActivities } from "../src/activities/index.ts";
import { merged, Store, stage } from "./fixture.ts";

const { projectId, itemId, traversalId } = stage;
const request = { projectId, itemId, traversalId, revisionRef: "merge" };
const target = { revision: merged, system: "host", object: "org/repo:refs/heads/release/main" };
const entry = (conclusion: CheckEntry["conclusion"], name = "old"): CheckEntry => ({
  name,
  kind: "check_run",
  status: "completed",
  conclusion,
});

function fixture(summary: Partial<ChecksSummary>, object = target.object) {
  let reads = 0;
  let saved: { body: unknown } | null = null;
  const store: ShipStore = new Store();
  store.readMain = async (input) => {
    if (input.revisionRef !== request.revisionRef) return null;
    return { scope: stage, target: { ...target, object }, proof: saved };
  };
  store.keepProof = async (ref, body) => {
    if (ref !== "merge") expect.unreachable();
    saved ??= { body };
    return saved.body;
  };
  const host: MainHost = {
    system: "host",
    async getChecks(repo, sha) {
      reads++;
      expect([repo, sha]).toStrictEqual([{ owner: "org", name: "repo" }, merged]);
      return { ok: true, value: { headSha: merged, overall: "failed", entries: [], ...summary } };
    },
  };
  const verify = shipActivities(store, { liveFacts: async () => expect.unreachable() }, undefined, undefined, host)[
    "gate.verifyMain.v1"
  ];
  return { host, store, verify, run: () => verify(request), reads: () => reads, saved: () => saved };
}

const job = {
  appId: 1,
  workflowId: 2,
  runId: 3,
  attempt: 1,
  jobId: 4,
  checkRunId: 5,
  suiteId: 6,
  name: "test (api)",
  conclusion: "failure",
};
const before = { ...job, runId: 7, jobId: 8, checkRunId: 9, suiteId: 10, conclusion: "success" };
const check = { ...entry("failure", job.name), appId: job.appId, suiteId: job.suiteId, checkRunId: job.checkRunId };
const unknown = { variant: "failed", check: "test_api", cause: "unknown" };

function repairFixture() {
  const f = fixture({ overall: "green" });
  const repairItemId = "repair";
  if (!validateItemId(repairItemId)) expect.unreachable();
  const fixed = { ...target, revision: "4".repeat(40) };
  f.store.readRepair = async () => ({ target: fixed, proof: { ...fixed, time: "2026-01-01T00:00:00.000Z" } });
  const activities = shipActivities(
    f.store,
    { liveFacts: async () => expect.unreachable() },
    undefined,
    undefined,
    f.host,
  );
  return { ...f, fixed, poll: () => activities["gate.verifyRepair.v1"]({ ...request, repairItemId }) };
}

describe("verify main", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it("checks the accepted branch and requires ancestry for a later green head", async () => {
    const f = fixture({});
    const sha = "4".repeat(40);
    f.host.getChecks = async (_, headSha, _required, branch) => ({
      ok: true,
      value: { headSha, entries: [], overall: branch === "release/main" && headSha !== sha ? "pending" : "green" },
    });
    const liveFacts = async () =>
      ({ ok: true, value: { ...new Store().live, ref_state: { status: "known", state: "present", sha } } }) as const;
    const verify = shipActivities(f.store, { liveFacts }, undefined, undefined, f.host)["gate.verifyMain.v1"];
    f.host.includesCommit = async () => false;
    expect(await verify(request)).toStrictEqual({ variant: "pending" });
    expect(f.saved()).toBe(null);
    f.host.includesCommit = async (_, branch, base, head) =>
      branch === "release/main" && base === merged && head === sha;
    expect(await verify(request)).toEqual({ variant: "passed" });
    expect(f.saved()).toMatchObject({ body: { ...target, greenRevision: sha } });
  });

  it("a green merge has durable proof for this branch and revision", async () => {
    const f = fixture({ overall: "green" });
    for (let n = 0; n < 2; n++) expect(await f.run()).toStrictEqual({ variant: "passed" });
    expect(f.reads()).toBe(1);
    expect(f.saved()).toMatchObject({ body: target });
  });

  for (const overall of ["none", "pending"] as const)
    it(`the host reports ${overall}`, async () => {
      const f = fixture({ overall });
      expect(await f.run()).toStrictEqual({ variant: overall });
      expect(f.saved()).toBe(null);
    });

  it("cancelled or stale runs and suites alone leave verification pending", async () => {
    const f = fixture({ entries: [entry("cancelled")], failedSuites: [{ id: 1, conclusion: "stale" }] });
    expect(await f.run()).toStrictEqual({ variant: "pending" });
    expect(f.saved()).toBe(null);
  });

  it("a real failure beside a cancellation names the first failed check", async () => {
    const f = fixture({ entries: [entry("cancelled"), entry("failure", " Unit: test! "), entry("failure", "later")] });
    expect(await f.run()).toStrictEqual({ variant: "failed", check: "Unit_test", cause: "unknown" });
    expect(f.saved()).toBe(null);
    expect(
      await fixture({ entries: [entry("stale")], failedSuites: [{ id: 1, conclusion: "failure" }] }).run(),
    ).toStrictEqual({ variant: "failed", check: "suite", cause: "unknown" });
    expect(await fixture({ entries: [entry("failure", "x".repeat(150))] }).run()).toStrictEqual({
      variant: "failed",
      check: "x".repeat(112),
      cause: "unknown",
    });
  });

  it("the selected job supplies both the name and cause and nothing from the log", async () => {
    const f = fixture({ entries: [{ ...check, checkRunId: 12, name: "ci-ok" }, check] });
    const earlier = { ...job, checkRunId: 13, jobId: 11 };
    const evidence = { kind: "available", base: [before], extract: "log output", step: "build step" } as const;
    f.host.readEvidence = async () => ({ ...evidence, head: [job] });
    expect<unknown>(await f.run()).toStrictEqual({ ...unknown, cause: "maybe_chance" });
    f.host.readEvidence = async () => ({ ...evidence, head: [{ ...job, attempt: 2 }, earlier] });
    expect<unknown>(await f.run()).toStrictEqual({ ...unknown, cause: "caused_here" });
    f.host.readEvidence = async () => ({ kind: "unavailable", reason: "base_failed", checkRunId: job.checkRunId });
    expect<unknown>(await f.run()).toStrictEqual({ ...unknown, cause: "broken_before" });
  });

  it("a failed base needs no attempts and other missing evidence leaves a red result", async () => {
    const f = fixture({ entries: [check] });
    expect<unknown>(await f.run()).toStrictEqual(unknown);
    f.host.readEvidence = async () => ({ kind: "unavailable", reason: "base_failed" });
    expect<unknown>(await f.run()).toStrictEqual({ ...unknown, cause: "broken_before" });
    f.host.readEvidence = async () => ({ kind: "unavailable", reason: "log_withheld" });
    expect<unknown>(await f.run()).toStrictEqual(unknown);
    f.host.readEvidence = async () => {
      throw new Error("log output");
    };
    expect<unknown>(await f.run()).toStrictEqual(unknown);
  });

  it("a failed suite or commit status cannot be explained by job attempts", async () => {
    for (const summary of [
      { entries: [{ ...check, kind: "commit_status" as const }] },
      { entries: [entry("failure", job.name)] },
      { failedSuites: [{ id: 1, conclusion: "failure" as const }] },
    ]) {
      const f = fixture(summary);
      f.host.readEvidence = async () => ({ kind: "unavailable", reason: "base_failed" });
      expect<unknown>(await f.run()).toStrictEqual({ ...unknown, check: summary.entries ? "test_api" : "suite" });
    }
  });

  it("verification returns red when the activity has no time left for a log", async () => {
    const f = fixture({ entries: [check] });
    f.host.readEvidence = async () => ({ kind: "unavailable", reason: "base_failed" });
    const activity = new MockActivityEnvironment(
      { scheduledTimestampMs: Date.now() - 59_500, scheduleToCloseTimeoutMs: 60_000 },
      { logger: temporalLog },
    );
    expect<unknown>(await activity.run(f.run)).toStrictEqual(unknown);
  });

  it("verification returns red when the evidence read outlasts its budget", async () => {
    jest.useFakeTimers({ now: Date.now() });
    const f = fixture({ entries: [check] });
    const started = Promise.withResolvers<void>();
    f.host.readEvidence = () => {
      started.resolve();
      return new Promise<never>(() => {});
    };
    const activity = new MockActivityEnvironment(
      { scheduledTimestampMs: Date.now() - 58_000, scheduleToCloseTimeoutMs: 60_000 },
      { logger: temporalLog },
    );
    const result = activity.run(f.run);
    await started.promise;
    jest.advanceTimersByTime(1000);
    expect<unknown>(await result).toStrictEqual(unknown);
  }, 2000);

  it("another system or an unreadable host leaves no proof", async () => {
    const f = fixture({});
    f.host.system = "elsewhere";
    expect(await f.run()).toStrictEqual({ variant: "unavailable" });
    expect(f.reads()).toBe(0);
    f.host.system = "host";
    f.host.getChecks = async () => {
      throw new Error("offline");
    };
    expect(await f.run()).toStrictEqual({ variant: "unavailable" });
    expect(f.saved()).toBe(null);
  });

  it("foreign requests, malformed branch targets and mismatched proofs are refused before a host read", async () => {
    const refusal = { code: "invalid_request", activity: "gate.verifyMain.v1" };
    const f = fixture({});
    for (const field of ["projectId", "itemId", "traversalId", "revisionRef"])
      await expect(f.verify({ ...request, [field]: "other" })).rejects.toMatchObject(refusal);
    for (const object of ["org/repo:refs/tags/main", "org/repo:refs/heads/../main", "org/a/b:refs/heads/main"])
      await expect(fixture({}, object).run()).rejects.toMatchObject(refusal);
    await f.store.keepProof("merge", { ...target, revision: "0".repeat(40), time: new Date().toISOString() });
    await expect(f.run()).rejects.toMatchObject(refusal);
    expect(f.reads()).toBe(0);
  });

  it("repair proof names both commits and survives a lost answer", async () => {
    const f = repairFixture();
    f.host.includesCommit = async (repo, branch, base, head) => {
      expect([repo, branch, base, head]).toStrictEqual([
        { owner: "org", name: "repo" },
        "release/main",
        merged,
        f.fixed.revision,
      ]);
      return true;
    };
    expect(await f.poll()).toStrictEqual({ variant: "repaired" });
    expect(f.saved()).toMatchObject({
      body: { ...target, repairRevision: f.fixed.revision, repairItemId: "repair" },
    });
    f.host.includesCommit = async () => null;
    expect(await f.poll()).toStrictEqual({ variant: "repaired" });
    expect(f.reads()).toBe(0);
  });

  it("a green branch cannot replace a repair or its own proof", async () => {
    const f = repairFixture();
    f.store.readRepair = async () => "waiting";
    expect(await f.poll()).toStrictEqual({ variant: "waiting" });
    f.store.readRepair = async () => "failed";
    expect(await f.poll()).toStrictEqual({ variant: "failed" });
    expect(f.reads()).toBe(0);
    expect(f.saved()).toBe(null);
  });

  it("green proof for the original or the wrong repair commit cannot finish the wait", async () => {
    const f = repairFixture();
    f.host.includesCommit = async () => true;
    f.store.readRepair = async () => ({ target: f.fixed, proof: { ...target, time: new Date().toISOString() } });
    expect(await f.poll()).toStrictEqual({ variant: "failed" });
    expect(f.saved()).toBe(null);

    const g = repairFixture();
    expect(await g.run()).toStrictEqual({ variant: "passed" });
    expect(await g.poll()).toStrictEqual({ variant: "failed" });
  });

  it("an unknown comparison waits and a disjoint repair fails", async () => {
    const f = repairFixture();
    for (const result of [null, false]) {
      f.host.includesCommit = async () => result;
      expect(await f.poll()).toStrictEqual({ variant: result === null ? "waiting" : "failed" });
    }
    f.host.includesCommit = async () => {
      throw new Error("offline");
    };
    expect(await f.poll()).toStrictEqual({ variant: "waiting" });
    expect(f.saved()).toBe(null);
  });
});

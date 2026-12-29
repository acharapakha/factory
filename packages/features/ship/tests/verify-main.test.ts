import assert from "node:assert/strict";
import { test } from "node:test";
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
    assert.equal(ref, "merge");
    saved ??= { body };
    return saved.body;
  };
  const host: MainHost = {
    system: "host",
    async getChecks(repo, sha) {
      reads++;
      assert.deepEqual([repo, sha], [{ owner: "org", name: "repo" }, merged]);
      return { ok: true, value: { headSha: merged, overall: "failed", entries: [], ...summary } };
    },
  };
  const verify = shipActivities(store, { liveFacts: async () => assert.fail() }, undefined, undefined, host)[
    "gate.verifyMain.v1"
  ];
  return { host, store, verify, run: () => verify(request), reads: () => reads, saved: () => saved };
}
test("main verification asks for the accepted branch's checks before saving proof", async () => {
  const f = fixture({});
  f.host.getChecks = async (_, headSha, _required, branch) => ({
    ok: true,
    value: { headSha, entries: [], overall: branch === "release/main" ? "pending" : "green" },
  });
  assert.deepEqual(await f.run(), { variant: "pending" });
  assert.equal(f.saved(), null);
});
test("a green merge has durable proof for this branch and revision", async () => {
  const f = fixture({ overall: "green" });
  for (let n = 0; n < 2; n++) assert.deepEqual(await f.run(), { variant: "passed" });
  assert.equal(f.reads(), 1);
  assert.partialDeepStrictEqual(f.saved(), { body: target });
});
for (const overall of ["none", "pending"] as const)
  test(`the host reports ${overall}`, async () => {
    const f = fixture({ overall });
    assert.deepEqual(await f.run(), { variant: overall });
    assert.equal(f.saved(), null);
  });
test("cancelled or stale runs and suites alone leave verification pending", async () => {
  const f = fixture({ entries: [entry("cancelled")], failedSuites: [{ id: 1, conclusion: "stale" }] });
  assert.deepEqual(await f.run(), { variant: "pending" });
  assert.equal(f.saved(), null);
});
test("a real failure beside a cancellation names the first failed check", async () => {
  const f = fixture({ entries: [entry("cancelled"), entry("failure", " Unit: test! "), entry("failure", "later")] });
  assert.deepEqual(await f.run(), { variant: "failed", check: "Unit_test", cause: "unknown" });
  assert.equal(f.saved(), null);
  assert.deepEqual(
    await fixture({ entries: [entry("stale")], failedSuites: [{ id: 1, conclusion: "failure" }] }).run(),
    { variant: "failed", check: "suite", cause: "unknown" },
  );
  assert.deepEqual(await fixture({ entries: [entry("failure", "x".repeat(150))] }).run(), {
    variant: "failed",
    check: "x".repeat(112),
    cause: "unknown",
  });
});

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

test("the selected job supplies both the name and cause and nothing from the log", async () => {
  const f = fixture({ entries: [{ ...check, checkRunId: 12, name: "ci-ok" }, check] });
  const earlier = { ...job, checkRunId: 13, jobId: 11 };
  const evidence = { kind: "available", base: [before], extract: "log output", step: "build step" } as const;
  f.host.readEvidence = async () => ({ ...evidence, head: [job] });
  assert.deepEqual(await f.run(), { ...unknown, cause: "maybe_chance" });
  f.host.readEvidence = async () => ({ ...evidence, head: [{ ...job, attempt: 2 }, earlier] });
  assert.deepEqual(await f.run(), { ...unknown, cause: "caused_here" });
  f.host.readEvidence = async () => ({ kind: "unavailable", reason: "base_failed", checkRunId: job.checkRunId });
  assert.deepEqual(await f.run(), { ...unknown, cause: "broken_before" });
});

test("a failed base needs no attempts and other missing evidence leaves a red result", async () => {
  const f = fixture({ entries: [check] });
  assert.deepEqual(await f.run(), unknown);
  f.host.readEvidence = async () => ({ kind: "unavailable", reason: "base_failed" });
  assert.deepEqual(await f.run(), { ...unknown, cause: "broken_before" });
  f.host.readEvidence = async () => ({ kind: "unavailable", reason: "log_withheld" });
  assert.deepEqual(await f.run(), unknown);
  f.host.readEvidence = async () => {
    throw new Error("log output");
  };
  assert.deepEqual(await f.run(), unknown);
});

test("a failed suite or commit status cannot be explained by job attempts", async () => {
  for (const summary of [
    { entries: [{ ...check, kind: "commit_status" as const }] },
    { entries: [entry("failure", job.name)] },
    { failedSuites: [{ id: 1, conclusion: "failure" as const }] },
  ]) {
    const f = fixture(summary);
    f.host.readEvidence = async () => ({ kind: "unavailable", reason: "base_failed" });
    assert.deepEqual(await f.run(), { ...unknown, check: summary.entries ? "test_api" : "suite" });
  }
});

test("verification returns red when the activity has no time left for a log", async () => {
  const f = fixture({ entries: [check] });
  f.host.readEvidence = async () => ({ kind: "unavailable", reason: "base_failed" });
  const activity = new MockActivityEnvironment(
    { scheduledTimestampMs: Date.now() - 59_500, scheduleToCloseTimeoutMs: 60_000 },
    { logger: temporalLog },
  );
  assert.deepEqual(await activity.run(f.run), unknown);
});

test("verification returns red when the evidence read outlasts its budget", { timeout: 2000 }, async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: Date.now() });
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
  t.mock.timers.tick(1000);
  assert.deepEqual(await result, unknown);
});

test("another system or an unreadable host leaves no proof", async () => {
  const f = fixture({});
  f.host.system = "elsewhere";
  assert.deepEqual(await f.run(), { variant: "unavailable" });
  assert.equal(f.reads(), 0);
  f.host.system = "host";
  f.host.getChecks = async () => {
    throw new Error("offline");
  };
  assert.deepEqual(await f.run(), { variant: "unavailable" });
  assert.equal(f.saved(), null);
});
test("foreign requests, malformed branch targets and mismatched proofs are refused before a host read", async () => {
  const refusal = { code: "invalid_request", activity: "gate.verifyMain.v1" };
  const f = fixture({});
  for (const field of ["projectId", "itemId", "traversalId", "revisionRef"])
    await assert.rejects(f.verify({ ...request, [field]: "other" }), refusal);
  for (const object of ["org/repo:refs/tags/main", "org/repo:refs/heads/../main", "org/a/b:refs/heads/main"])
    await assert.rejects(fixture({}, object).run(), refusal);
  await f.store.keepProof("merge", { ...target, revision: "0".repeat(40), time: new Date().toISOString() });
  await assert.rejects(f.run(), refusal);
  assert.equal(f.reads(), 0);
});

function repairFixture() {
  const f = fixture({ overall: "green" });
  const repairItemId = "repair";
  assert.ok(validateItemId(repairItemId));
  const fixed = { ...target, revision: "4".repeat(40) };
  f.store.readRepair = async () => ({ target: fixed, proof: { ...fixed, time: "2026-01-01T00:00:00.000Z" } });
  const activities = shipActivities(f.store, { liveFacts: async () => assert.fail() }, undefined, undefined, f.host);
  return { ...f, fixed, poll: () => activities["gate.verifyRepair.v1"]({ ...request, repairItemId }) };
}

test("repair proof names both commits and survives a lost answer", async () => {
  const f = repairFixture();
  f.host.includesCommit = async (repo, branch, base, head) => {
    assert.deepEqual(
      [repo, branch, base, head],
      [{ owner: "org", name: "repo" }, "release/main", merged, f.fixed.revision],
    );
    return true;
  };
  assert.deepEqual(await f.poll(), { variant: "repaired" });
  assert.partialDeepStrictEqual(f.saved(), {
    body: { ...target, repairRevision: f.fixed.revision, repairItemId: "repair" },
  });
  f.host.includesCommit = async () => null;
  assert.deepEqual(await f.poll(), { variant: "repaired" });
  assert.equal(f.reads(), 0);
});
test("a green branch cannot replace a repair or its own proof", async () => {
  const f = repairFixture();
  f.store.readRepair = async () => "waiting";
  assert.deepEqual(await f.poll(), { variant: "waiting" });
  f.store.readRepair = async () => "failed";
  assert.deepEqual(await f.poll(), { variant: "failed" });
  assert.equal(f.reads(), 0);
  assert.equal(f.saved(), null);
});
test("green proof for the original or the wrong repair commit cannot finish the wait", async () => {
  const f = repairFixture();
  f.host.includesCommit = async () => true;
  f.store.readRepair = async () => ({ target: f.fixed, proof: { ...target, time: new Date().toISOString() } });
  assert.deepEqual(await f.poll(), { variant: "failed" });
  assert.equal(f.saved(), null);

  const g = repairFixture();
  assert.deepEqual(await g.run(), { variant: "passed" });
  assert.deepEqual(await g.poll(), { variant: "failed" });
});
test("an unknown comparison waits and a disjoint repair fails", async () => {
  const f = repairFixture();
  for (const result of [null, false]) {
    f.host.includesCommit = async () => result;
    assert.deepEqual(await f.poll(), { variant: result === null ? "waiting" : "failed" });
  }
  f.host.includesCommit = async () => {
    throw new Error("offline");
  };
  assert.deepEqual(await f.poll(), { variant: "waiting" });
  assert.equal(f.saved(), null);
});

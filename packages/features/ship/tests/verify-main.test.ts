import assert from "node:assert/strict";
import { test } from "node:test";
import type { CheckEntry, ChecksSummary } from "@acharapakha/factory-ports/code-host";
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
    async getChecks(repo, sha, branch) {
      reads++;
      assert.deepEqual([repo, sha, branch], [{ owner: "org", name: "repo" }, merged, "release/main"]);
      return { ok: true, value: { headSha: merged, overall: "failed", entries: [], ...summary } };
    },
  };
  const verify = shipActivities(store, { liveFacts: async () => assert.fail() }, undefined, host)["gate.verifyMain.v1"];
  return { host, store, verify, run: () => verify(request), reads: () => reads, saved: () => saved };
}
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
  assert.deepEqual(await f.run(), { variant: "failed", check: "Unit_test" });
  assert.equal(f.saved(), null);
  assert.deepEqual(
    await fixture({ entries: [entry("stale")], failedSuites: [{ id: 1, conclusion: "failure" }] }).run(),
    { variant: "failed", check: "suite" },
  );
  assert.deepEqual(await fixture({ entries: [entry("failure", "x".repeat(150))] }).run(), {
    variant: "failed",
    check: "x".repeat(119),
  });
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

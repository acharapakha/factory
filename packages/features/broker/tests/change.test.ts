import assert from "node:assert/strict";
import { test } from "node:test";
import { readChange } from "../src/api/index.ts";
import { fixture, head } from "./fakes.ts";

type Fixture = ReturnType<typeof fixture>;
const seen = (f: Fixture) => readChange(structuredClone(f.store.op));
const opened = { variant: "known", connectorInstanceId: "connector", repo: { owner: "org", name: "repo" }, number: 7 };

// Why: the owner follows the change from the first moment it is public until the commit that the merge made.
test("the pull request is known from its opening on, and its commit from the merge on", async () => {
  const f = fixture();
  await f.ready();
  assert.deepEqual(seen(f), { pullRequest: { variant: "none" } });
  await f.send("push");
  assert.deepEqual(seen(f), { pullRequest: { variant: "none" } });
  // Known from the host's answer on, before a probe has confirmed it.
  assert.equal((await f.dispatch(f.request("pr"))).receiptState, "observed");
  assert.deepEqual(seen(f), { pullRequest: opened });
  await f.probe("pr");
  assert.deepEqual(seen(f), { pullRequest: opened });
  const proof = await f.send("merge");
  const { pullRequest } = seen(f);
  const mergeRevision = f.store.op.observations.at(-1)?.observation?.evidence.mergeCommitSha;
  assert.ok(proof && mergeRevision && mergeRevision !== head);
  assert.deepEqual(pullRequest, { ...opened, mergeRevision });
});

// Why: a pull request that was open before this change is the one that the owner looks for.
test("the pull request of an earlier pass is known before anything is sent", async () => {
  const f = fixture(true);
  await f.ready();
  assert.deepEqual(seen(f).pullRequest, opened);
});

// Why: "none" would be a lie when the answer to the call was lost. Only a probe can tell.
test("a pull request whose opening was not answered is unknown until a probe has found it", async () => {
  const f = fixture();
  await f.ready();
  await f.send("push");
  const { openPr } = f.host;
  let underWay: unknown;
  f.host.openPr = async (input) => {
    await openPr(input);
    underWay = seen(f).pullRequest;
    throw new Error("disconnected");
  };
  await f.dispatch(f.request("pr"));
  assert.deepEqual(underWay, { variant: "unknown" });
  assert.deepEqual(seen(f).pullRequest, { variant: "unknown" });
  // The probe names it. That the workflow settles the step with this proof comes later, or never.
  await f.probe("pr", "reconciling");
  assert.equal(f.store.op.verifiedPrNumber, undefined);
  assert.deepEqual(seen(f).pullRequest, opened);
});

// Why: one damaged record must not take the whole status away, and nothing may be claimed from it.
test("a record that can't be read is unknown", async () => {
  const f = fixture();
  await f.ready();
  await f.send("push");
  await f.send("pr");
  const { op } = f.store;
  const { steps: _, ...plan } = op.plan;
  for (const body of [
    null,
    {},
    { ...op, attempts: undefined },
    { ...op, attempts: [{}] },
    { ...op, attempts: [{ request: { stepId: "pr" }, receipt: { prNumber: "7" } }] },
    { ...op, observations: [{ stepId: "pr", result: null }] },
    { ...op, plan },
    { ...op, plan: { ...plan, steps: [{ stepKey: "pr" }] } },
    { ...op, source: { ...op.source, repo: undefined } },
    { ...op, verifiedPrNumber: "7" },
    { ...op, redSince: "soon" },
    { ...op, failedChecks: [{ name: "test" }] },
  ])
    assert.deepEqual(readChange(body), { pullRequest: { variant: "unknown" } });
});

// Why: a merge whose answer was lost is proved by a probe. The owner needs its commit all the same.
test("the merge commit is read from the probe when the answer to the merge was lost", async () => {
  const f = fixture();
  await f.ready();
  await f.send("push");
  await f.send("pr");
  const { mergePr } = f.host;
  f.host.mergePr = async (input) => {
    await mergePr(input);
    throw new Error("disconnected");
  };
  await f.dispatch(f.request("merge"));
  assert.deepEqual(seen(f).pullRequest, opened);
  const proof = await f.probe("merge", "reconciling");
  assert.ok("variant" in proof && proof.variant === "present_matching");
  const { pullRequest } = seen(f);
  assert.ok(pullRequest.variant === "known" && pullRequest.mergeRevision);
});

// Why: only the owner can run a failed check again, so they must know which one it is and how long that helps.
test("a wait after a failed check names the check and its own end", async () => {
  const f = fixture();
  await f.ready();
  await f.send("push");
  await f.send("pr");
  const ask = async (ci: typeof f.remote.ci) => {
    f.remote.ci = ci;
    await f.dispatch(f.request("merge"));
    return seen(f).wait;
  };
  const failed = {
    step: "proposed",
    kind: "checks",
    reason: "ci_failed:test",
    until: "2026-01-01T00:05:00.000Z",
  };
  assert.deepEqual(await ask("failed"), failed);
  f.time.value += 4 * 60_000;
  assert.deepEqual(await ask("pending"), { step: "proposed", kind: "checks" });
  assert.deepEqual(await ask("failed"), failed);
  // Older attempts kept the check result inside the full dispatch snapshot.
  const legacy = structuredClone(f.store.op);
  const last = legacy.attempts.at(-1);
  const merge = legacy.steps.find((step) => step.action === "merge");
  assert.ok(last?.waiting && merge?.live);
  last.snapshot = { ...merge, live: { ...merge.live, ...last.waiting } };
  delete last.waiting;
  assert.deepEqual(readChange(legacy).wait, failed);
  // A record from before this wait has no time of a failure.
  const { redSince: _, failedChecks: __, ...before } = f.store.op;
  assert.deepEqual(readChange(before).pullRequest, opened);
  assert.equal(readChange(before).wait?.until, undefined);
});

// Why: an owner who waits must know whether to look at the checks or at the code host.
test("a wait names the checks or the code host, and ends with the step", async () => {
  const f = fixture();
  await f.ready();
  await f.send("push");
  await f.send("pr");
  f.remote.ci = "pending";
  await f.dispatch(f.request("merge"));
  assert.deepEqual(seen(f).wait, { step: "proposed", kind: "checks" });
  f.remote.ci = "none";
  await f.dispatch(f.request("merge"));
  assert.deepEqual(seen(f).wait, { step: "proposed", kind: "checks", reason: "ci_never_started" });
  const { getChecks, probeMerge } = f.host;
  f.host.getChecks = async () => ({ ok: false, error: { kind: "rate_limited", retryAfterMs: 1000 } });
  await f.dispatch(f.request("merge"));
  assert.deepEqual(seen(f).wait, { step: "proposed", kind: "code_host" });
  f.host.getChecks = getChecks;
  f.remote.ci = "green";
  await f.dispatch(f.request("merge"));
  assert.equal(seen(f).wait, undefined);
  // The merge went out, and the host can't be asked what became of it.
  f.host.probeMerge = () => Promise.reject(new Error("offline"));
  await f.probe("merge");
  assert.deepEqual(seen(f).wait, { step: "sent", kind: "code_host" });
  // The question itself was refused. Asking again wouldn't help.
  f.host.probeMerge = async () => ({
    ok: false,
    failure: { code: "invalid_spec", retryable: false, reason: "other target" },
  });
  await f.probe("merge");
  assert.equal(seen(f).wait, undefined);
  f.host.probeMerge = probeMerge;
  await f.probe("merge");
  assert.equal(seen(f).wait, undefined);
});

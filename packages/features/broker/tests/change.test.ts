import { describe, expect, it } from "bun:test";
import { readChange } from "../src/api/index.ts";
import { fixture, head } from "./fakes.ts";

type Fixture = ReturnType<typeof fixture>;
const seen = (f: Fixture) => readChange(structuredClone(f.store.op));
const opened = { variant: "known", connectorInstanceId: "connector", repo: { owner: "org", name: "repo" }, number: 7 };

describe("change", () => {
  // Why: the owner follows the change from the first moment it is public until the commit that the merge made.
  it("the pull request is known from its opening on, and its commit from the merge on", async () => {
    const f = fixture();
    await f.ready();
    expect(seen(f)).toStrictEqual({ pullRequest: { variant: "none" } });
    await f.send("push");
    expect(seen(f)).toStrictEqual({ pullRequest: { variant: "none" } });
    // Known from the host's answer on, before a probe has confirmed it.
    if ((await f.dispatch(f.request("pr"))).receiptState !== "observed") expect.unreachable();
    expect<unknown>(seen(f)).toStrictEqual({ pullRequest: opened });
    await f.probe("pr");
    expect<unknown>(seen(f)).toStrictEqual({ pullRequest: opened });
    const proof = await f.send("merge");
    const { pullRequest } = seen(f);
    const mergeRevision = f.store.op.observations.at(-1)?.observation?.evidence.mergeCommitSha;
    if (!(proof && mergeRevision && mergeRevision !== head)) expect.unreachable();
    expect<unknown>(pullRequest).toStrictEqual({ ...opened, mergeRevision });
  });

  // Why: a pull request that was open before this change is the one that the owner looks for.
  it("the pull request of an earlier pass is known before anything is sent", async () => {
    const f = fixture(true);
    await f.ready();
    expect<unknown>(seen(f).pullRequest).toStrictEqual(opened);
  });

  // Why: "none" would be a lie when the answer to the call was lost. Only a probe can tell.
  it("a pull request whose opening was not answered is unknown until a probe has found it", async () => {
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
    expect(underWay).toStrictEqual({ variant: "unknown" });
    expect(seen(f).pullRequest).toStrictEqual({ variant: "unknown" });
    // The probe names it. That the workflow settles the step with this proof comes later, or never.
    await f.probe("pr", "reconciling");
    if (f.store.op.verifiedPrNumber !== undefined) expect.unreachable();
    expect<unknown>(seen(f).pullRequest).toStrictEqual(opened);
  });

  // Why: one damaged record must not take the whole status away, and nothing may be claimed from it.
  it("a record that can't be read is unknown", async () => {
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
      expect(readChange(body)).toStrictEqual({ pullRequest: { variant: "unknown" } });
  });

  // Why: a merge whose answer was lost is proved by a probe. The owner needs its commit all the same.
  it("the merge commit is read from the probe when the answer to the merge was lost", async () => {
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
    expect<unknown>(seen(f).pullRequest).toStrictEqual(opened);
    const proof = await f.probe("merge", "reconciling");
    if (!("variant" in proof && proof.variant === "present_matching")) expect.unreachable();
    const { pullRequest } = seen(f);
    if (!(pullRequest.variant === "known" && pullRequest.mergeRevision)) expect.unreachable();
  });

  // Why: only the owner can run a failed check again, so they must know which one it is and how long that helps.
  it("a wait after a failed check names the check and its own end", async () => {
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
    expect<unknown>(await ask("failed")).toStrictEqual(failed);
    f.time.value += 4 * 60_000;
    expect(await ask("pending")).toStrictEqual({ step: "proposed", kind: "checks" });
    expect<unknown>(await ask("failed")).toStrictEqual(failed);
    // Older attempts kept the check result inside the full dispatch snapshot.
    const legacy = structuredClone(f.store.op);
    const last = legacy.attempts.at(-1);
    const merge = legacy.steps.find((step) => step.action === "merge");
    if (!(last?.waiting && merge?.live)) expect.unreachable();
    last.snapshot = { ...merge, live: { ...merge.live, ...last.waiting } };
    delete last.waiting;
    expect<unknown>(readChange(legacy).wait).toStrictEqual(failed);
    // A record from before this wait has no time of a failure.
    const { redSince: _, failedChecks: __, ...before } = f.store.op;
    expect<unknown>(readChange(before).pullRequest).toStrictEqual(opened);
    if (readChange(before).wait?.until !== undefined) expect.unreachable();
  });

  // Why: an owner who waits must know whether to look at the checks or at the code host.
  it("a wait names the checks or the code host, and ends with the step", async () => {
    const f = fixture();
    await f.ready();
    await f.send("push");
    await f.send("pr");
    f.remote.ci = "pending";
    await f.dispatch(f.request("merge"));
    expect(seen(f).wait).toStrictEqual({ step: "proposed", kind: "checks" });
    f.remote.ci = "none";
    await f.dispatch(f.request("merge"));
    expect(seen(f).wait).toStrictEqual({ step: "proposed", kind: "checks", reason: "ci_never_started" });
    const { getChecks, probeMerge } = f.host;
    f.host.getChecks = async () => ({ ok: false, error: { kind: "rate_limited", retryAfterMs: 1000 } });
    await f.dispatch(f.request("merge"));
    expect(seen(f).wait).toStrictEqual({ step: "proposed", kind: "code_host" });
    f.host.getChecks = getChecks;
    f.remote.ci = "green";
    await f.dispatch(f.request("merge"));
    if (seen(f).wait !== undefined) expect.unreachable();
    // The merge went out, and the host can't be asked what became of it.
    f.host.probeMerge = () => Promise.reject(new Error("offline"));
    await f.probe("merge");
    expect(seen(f).wait).toStrictEqual({ step: "sent", kind: "code_host" });
    // The question itself was refused. Asking again wouldn't help.
    f.host.probeMerge = async () => ({
      ok: false,
      failure: { code: "invalid_spec", retryable: false, reason: "other target" },
    });
    await f.probe("merge");
    if (seen(f).wait !== undefined) expect.unreachable();
    f.host.probeMerge = probeMerge;
    await f.probe("merge");
    if (seen(f).wait !== undefined) expect.unreachable();
  });
});

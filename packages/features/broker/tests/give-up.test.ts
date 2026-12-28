import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BASE_SHA_MOVED,
  CHECKS_CHANGED,
  type CodeHostError,
  type CodeHostLiveFacts,
  HOST_UNREADABLE,
  type LivePrState,
} from "@acharapakha/factory-ports/code-host";
import { recoverShipment } from "../src/activities/index.ts";
import { fixture, old } from "./fakes.ts";

type Fixture = ReturnType<typeof fixture>;
const MINUTE = 60_000;

async function atMerge() {
  const f = fixture();
  await f.ready();
  await f.send("push");
  await f.send("pr");
  return f;
}
/** The worker's look at an ended item, without its owner. */
const sweep = (f: Fixture) => recoverShipment({ ...f.deps, endedItems: f.store }, f.store.op.operationId);
const merge = async (f: Fixture) => {
  const { receiptState, recoveryRef } = await f.dispatch(f.request("merge"));
  return [receiptState, recoveryRef];
};
const refuse = (f: Fixture, reason: string) => {
  f.host.mergePr = async () => ({
    ok: false,
    error: { kind: "precondition_failed", reason, expected: "a", actual: "b" },
  });
};
const baseMoves = (f: Fixture) => {
  f.remote.facts.base_ref = { status: "known", state: "present", sha: old };
};
/** The merge is claimed, and the connector finds changed checks before it sends anything. */
async function released() {
  const f = await atMerge();
  refuse(f, CHECKS_CHANGED);
  assert.equal((await merge(f))[0], "proposed");
  return f;
}

// Changed checks, a spent waiting time and a moved base end most deliveries. None of them may hold up the next ticket.
test("a merge that was released before it left gives the place back", async () => {
  const changed = await released();
  const moved = await released();
  baseMoves(moved);
  assert.deepEqual(await merge(moved), ["denied", "base_moved"]);
  const waited = await atMerge();
  waited.store.waitsUntil = new Date(waited.time.value).toISOString();
  assert.equal((await merge(waited))[0], "proposed");
  const refused = await released();
  refuse(refused, BASE_SHA_MOVED);
  assert.deepEqual(await merge(refused), ["denied", "base_moved"]);
  for (const [name, f] of Object.entries({ changed, moved, waited, refused })) {
    assert.equal(f.store.grant?.rows.at(-1)?.state, "released", name);
    assert.equal(await sweep(f), "settled", name);
    assert.equal(f.store.op.plan.tag, "abandoned", name);
    assert.equal(f.sends.length, 2, name);
  }
});

// The branch has the new commit and the pull request still its old text. No write of the update can be under way.
test("a pushed change whose update never left gives the place back, and a lost update keeps it", async () => {
  for (const [name, outcome] of [
    ["unclaimed", "settled"],
    ["released", "settled"],
    ["lost", "pending"],
  ] as const) {
    const f = fixture(true);
    await f.ready();
    await f.send("push");
    if (name !== "unclaimed") {
      f.host.updatePr = async () => {
        if (name === "lost") throw new Error("disconnected");
        const error = { kind: "precondition_failed", reason: HOST_UNREADABLE, expected: "a", actual: "b" } as const;
        return { ok: false, error };
      };
      const { receiptState } = await f.dispatch(f.request("pr"));
      assert.equal(receiptState, name === "lost" ? "uncertain" : "proposed");
    }
    if (name !== "lost") {
      f.remote.facts.base_ref = { status: "known", state: "absent" };
      assert.partialDeepStrictEqual(
        await f.dispatch(f.request("pr")),
        { receiptState: "denied", recoveryRef: "base_moved" },
        name,
      );
    } else {
      f.hide();
      f.time.value += 6 * MINUTE;
      await sweep(f);
    }
    assert.equal(await sweep(f), outcome, name);
    assert.equal(f.sends.length, 1, name);
  }
});

// The released call makes the counts differ. That must not hide a later one which may have reached the host.
test("an unclear merge after a released one keeps the place", async () => {
  const thrown = await released();
  thrown.host.mergePr = () => Promise.reject(new Error("disconnected"));
  assert.equal((await merge(thrown))[0], "uncertain");
  const killed = await released();
  killed.store.afterCommit = () => Promise.reject(new Error("killed"));
  await assert.rejects(merge(killed), /killed/);
  for (const [name, f] of Object.entries({ thrown, killed })) {
    f.hide();
    assert.equal(await sweep(f), "pending", name);
    // Even an absence that counts as proof is no refusal: the call can still land.
    f.time.value += 6 * MINUTE;
    assert.equal(await sweep(f), "needs_owner", name);
    assert.equal(await sweep(f), "needs_owner", name);
    assert.equal(f.store.op.resolution, undefined, name);
  }
});

// Only the owner can repair a login or a missing permission, so the worker has to say so. A busy host needs nobody.
test("a lasting refusal of the host asks for the owner, and a passing one waits", async () => {
  const unknown = (reason: "missing_permission" | "unverified_404" | "upstream_error" | "timeout") =>
    ({ status: "unknown", reason }) as const;
  const down: CodeHostError = { kind: "unavailable", reason: "down", retryable: true, statusCode: 503 };
  const cases: readonly [string, CodeHostError | Partial<CodeHostLiveFacts>, "pending" | "needs_owner"][] = [
    ["login", { kind: "auth_failed", reason: "rejected" }, "needs_owner"],
    ["permission", { kind: "permission_denied", reason: "no access" }, "needs_owner"],
    ["not found", { ...down, retryable: false, statusCode: 404 }, "needs_owner"],
    ["down", down, "pending"],
    ["pull request without permission", { pr_state: unknown("missing_permission") }, "needs_owner"],
    ["pull request not found", { pr_state: unknown("unverified_404") }, "needs_owner"],
    ["pull request unreadable", { pr_state: unknown("upstream_error") }, "pending"],
    ["branch not found", { ref_state: unknown("unverified_404") }, "needs_owner"],
    ["branch unreadable", { ref_state: unknown("timeout") }, "pending"],
    ["one of each", { pr_state: unknown("timeout"), ref_state: unknown("missing_permission") }, "needs_owner"],
  ];
  const f = await atMerge();
  const before = structuredClone(f.store.op);
  const { liveFacts } = f.host;
  for (const [name, answer, outcome] of cases) {
    if ("kind" in answer) f.host.liveFacts = async () => ({ ok: false, error: answer });
    else {
      f.host.liveFacts = liveFacts;
      f.remote.facts = answer;
    }
    assert.equal(await sweep(f), outcome, name);
    assert.deepEqual(f.store.op, before, name);
  }
  f.remote.facts = {};
  assert.equal(await sweep(f), "settled");
});

test("spent retries settle, but not against a changed branch or text of the pull request", async () => {
  const f = await atMerge();
  for (const state of ["proposed", "proposed", "denied"]) {
    f.host.mergePr = async () => {
      f.remote.ci = "pending";
      return {
        ok: false,
        error: { kind: "precondition_failed", reason: "host_refused_merge", expected: "a", actual: "b" },
      };
    };
    f.remote.ci = "green";
    assert.equal((await merge(f))[0], state);
  }
  const receipt = () => f.store.op.plan.steps.at(-1)?.receipt;
  assert.partialDeepStrictEqual(receipt(), { tag: "needs_owner", cause: "retry_budget_spent", attempts: 3 });
  const { liveFacts } = f.host;
  const before = structuredClone(f.store.op);
  const changes: readonly Partial<LivePrState>[] = [
    { headRef: "factory/other" },
    { representationDigest: f.store.op.bindingDigest },
  ];
  for (const change of changes) {
    f.host.liveFacts = async (target) => {
      const read = await liveFacts(target);
      if (!read.ok || read.value.pr_state.status !== "known") return read;
      const pr = { ...read.value.pr_state.pr, ...change };
      return { ok: true, value: { ...read.value, pr_state: { status: "known", pr } } };
    };
    assert.equal(await sweep(f), "needs_owner");
    assert.deepEqual(f.store.op, before);
  }
  f.host.liveFacts = liveFacts;
  assert.equal(await sweep(f), "settled");
  assert.equal(receipt()?.tag, "abandoned");
});

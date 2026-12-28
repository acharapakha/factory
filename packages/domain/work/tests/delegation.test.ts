import assert from "node:assert/strict";
import { test } from "node:test";
import { validateDelegateInput, validateDelegationSettings, validateToolInput } from "@acharapakha/factory-contracts";
import { type DelegationEvent, type DelegationState, delegationDefaults, delegationTransition } from "../src/index.ts";
import { assignmentId, projectId, turnSeq } from "./ids.ts";
import { readPack } from "./pack.ts";

const reviewed = readPack("pack-ticket/work-types/ticket-with-review.yaml");
const initial = { tag: "writing", helpers: 0, round: 0 } as const;
const settings = { ...delegationDefaults, enabled: true };
const head = { headRevision: "parent", journalId: "mirror" };
const part = (path: string, ...dependsOn: number[]) => ({ objective: "Check the parser", paths: [path], dependsOn });
type Request = Extract<DelegationEvent, { type: "request" }>;
function request(parts = [part("src")], facts: Partial<Request["facts"]> = {}, round = 0): Request {
  return {
    type: "request",
    plan: { parts },
    round,
    head,
    identity: {
      logicalTurn: {
        projectId: projectId("project"),
        assignmentId: assignmentId(`writer-${round}`),
        logicalTurnSeq: turnSeq(1),
      },
      publicationSlot: 0,
    },
    facts: {
      settings,
      role: "writer",
      depth: 0,
      stageId: "implement",
      workType: reviewed,
      remainingMs: 3600000,
      spend: "available",
      providers: ["a", "b"],
      writer: "a",
      writers: [],
      helper: "a",
      ...facts,
    },
  };
}

// A crash leaves only the last committed plain-data state. Replaying a step must give the same answer.
function step(s: DelegationState, e: DelegationEvent) {
  const result = delegationTransition(s, e);
  assert.ok(result.ok);
  assert.deepEqual(delegationTransition(JSON.parse(JSON.stringify(s)), e), result);
  return result.value.state;
}
function admit(e: Request, state: DelegationState = initial) {
  const pending = step(state, e);
  assert.equal(delegationTransition(pending, e).ok, false);
  const next = step(pending, { type: "decide" });
  assert.ok(next.tag === "helping" || next.tag === "alone");
  return next;
}
const report = { outcome: "done", reportRef: "notes" } as const;
const end = (index: number, round = 1) => ({ type: "part_ended", index, round, end: report }) as const;

test("the delegation tool has a closed input and the project setting stays off and pending", () => {
  assert.deepEqual(delegationDefaults, {
    enabled: false,
    maxDepth: 1,
    maxHelpers: 4,
    maxRounds: 2,
    helperTimeMs: 1800000,
  });
  assert.equal(validateDelegationSettings({ ...settings, helperTimeMs: 0 }), false);
  const { plan } = request();
  assert.ok(validateDelegateInput(plan));
  assert.ok(validateToolInput("delegate", plan).ok);
  for (const field of ["provider", "tools", "model", "network", "merge", "projectId"])
    assert.equal(validateDelegateInput({ parts: [{ ...part("src"), [field]: "chosen" }] }), false);
  assert.equal(admit(request(undefined, { settings: delegationDefaults })).decision.reason, "disabled");
});

test("delegation requires the validator pass that the ship gate checks", () => {
  const decision = (workType: Request["facts"]["workType"]) => admit(request(undefined, { workType })).decision.reason;
  assert.equal(decision(reviewed), "accepted");
  assert.equal(admit(request(undefined, { stageId: "ship" })).decision.reason, "writer_only");
  for (const name of ["ticket", "ticket-first"])
    assert.equal(decision(readPack(`pack-ticket/work-types/${name}.yaml`)), "delegation_needs_review", name);
  const { definition, stageBindings } = reviewed;
  assert.equal(decision({ definition, stageBindings: stageBindings.toReversed() }), "accepted");
  assert.equal(
    decision({ definition, stageBindings: stageBindings.map((s) => ({ ...s, primaryRole: "lead" })) }),
    "delegation_needs_review",
  );
  const bypass = {
    edgeId: "bypass",
    from: "implement",
    onOutcome: "passed",
    to: { variant: "stage", stageId: "ship" },
  } as const;
  assert.equal(decision({ definition: { edges: [bypass] }, stageBindings }), "delegation_needs_review");
  assert.equal(
    decision({ definition: { edges: [...definition.edges, bypass] }, stageBindings }),
    "delegation_needs_review",
  );
});

test("only a writer with review, time and known spend can reserve a helper", () => {
  const decision = (facts: Partial<Request["facts"]>) => admit(request(undefined, facts)).decision;
  assert.equal(decision({ role: "helper", depth: 1, settings: { ...settings, maxDepth: 2 } }).reason, "writer_only");
  assert.deepEqual(decision({ depth: 1 }), { reason: "depth_exceeded", limit: 1 });
  assert.equal(decision({ spend: "unknown" }).reason, "unknown_spend");
  assert.deepEqual(decision({ remainingMs: 0 }), { reason: "time_up", limit: 0 });
  assert.equal(decision({ helper: "c" }).reason, "provider_unavailable");
  assert.equal(decision({ helper: "b" }).reason, "no_independent_reviewer");
  assert.equal(decision({ writers: ["b"] }).reason, "no_independent_reviewer");
  assert.deepEqual(decision({ providers: ["a", "b", "c"], helper: "b", remainingMs: 123 }), {
    reason: "accepted",
    provider: "b",
    reviewer: "c",
    timeLimitMs: 123,
  });
  assert.deepEqual(decision({ providers: ["a"], settings: { ...settings, helperTimeMs: 567 } }), {
    reason: "accepted",
    provider: "a",
    reviewer: null,
    timeLimitMs: 567,
  });
});

test("equivalent roots and their descendants overlap after folding", () => {
  for (const [a, b] of [
    ["src", "SRC"],
    ["src/**", "Src/a.ts"],
    ["café", "cafe\u0301"],
    ["Straße", "STRASSE"],
  ] as const)
    assert.equal(admit(request([part(a), part(b)])).decision.reason, "overlapping_paths", b);
});

test("roots must be literal and safe in both their original and folded spellings", () => {
  for (const path of [
    "．．/etc",
    "src／etc",
    ".git /config",
    "src/ file",
    ".ＧＩＴ/config",
    "src/\u202ea",
    "a/\ud800",
    "a\u2028b",
    "src/＊",
    "a/!(b)",
    "src/+(a)",
  ])
    assert.equal(admit(request([part(path)])).decision.reason, "invalid_path", path);
});

test("roots are literal, disjoint at segment boundaries and dependencies point backwards", () => {
  for (const path of ["../root", "/src", "a//b", "a/./b", "a/../b", "a\\b", ".git/config", "*.ts", "C:/tmp"])
    assert.equal(admit(request([part(path)])).decision.reason, "invalid_path", path);
  for (const path of ["src", "src/**", "src/tools"])
    assert.equal(admit(request([part(path), part("src/**")])).decision.reason, "overlapping_paths");
  assert.equal(admit(request([part("src", 0)])).decision.reason, "invalid_dependency");
  assert.equal(admit(request([part("src"), part("src2", 0)])).tag, "helping");
});

test("depth and counts must be nonnegative safe integers", () => {
  for (const value of [-1, 0.5, Number.NaN]) {
    assert.equal(admit(request(undefined, { depth: value })).decision.reason, "depth_exceeded");
    const pending = delegationTransition({ ...initial, helpers: value }, request());
    assert.ok(pending.ok && pending.value.state.tag === "admitting");
    assert.equal(pending.value.state.decision.reason, "helper_limit");
  }
  for (const round of [-1, 0.5])
    assert.equal(admit(request(undefined, {}, round), { ...initial, round }).decision.reason, "round_limit");
});

test("a refusal names the limit and permits just one solo result", () => {
  const five = request(["a", "b", "c", "d", "e"].map((path) => part(path)));
  const solo = admit(five);
  assert.equal(solo.tag, "alone");
  assert.deepEqual(solo.decision, { reason: "helper_limit", limit: 4 });
  assert.equal(delegationTransition(solo, { ...five, round: 1 }).ok, false);
  const result = { type: "result", round: 1, head } as const;
  const finished = step(solo, result);
  assert.equal(finished.tag, "finished");
  assert.equal(delegationTransition(finished, result).ok, false);
  assert.equal(admit(request(), { ...initial, helpers: 4 }).decision.reason, "helper_limit");
});

test("recovery keeps the last sealed head, skips dependants and never reuses a part result", () => {
  const helping = admit(request([part("a"), part("b", 0), part("c", 1), part("d")]));
  const sealed = { headRevision: "first", journalId: "first-mirror" };
  const first = { ...end(0), end: { ...report, head: sealed } };
  const second = step(helping, first);
  assert.equal(delegationTransition(second, first).ok, false);
  assert.equal(delegationTransition(second, end(3)).ok, false);
  for (const outcome of ["cancelled", "failed", "time_up", "out_of_scope"] as const) {
    const next = step(second, { ...end(1), end: { outcome } });
    assert.equal(next.tag, "helping");
    assert.deepEqual(
      next.ends.map((e) => e.outcome),
      ["done", outcome, "skipped"],
    );
    const closing = step(next, end(3));
    assert.equal(closing.tag, "closing");
    assert.deepEqual(closing.head, sealed);
    assert.deepEqual(step(closing, { type: "result", round: 1, head: sealed }), {
      tag: "finished",
      head: sealed,
      helpers: 4,
      round: 1,
    });
  }
});

test("a closing writer can split again within both limits", () => {
  const close = step(admit(request()), end(0));
  assert.equal(delegationTransition(close, request()).ok, false);
  const next = admit(request(undefined, {}, 1), close);
  assert.equal(delegationTransition(next, end(0)).ok, false);
  const last = step(next, end(0, 2));
  assert.deepEqual(admit(request(undefined, {}, 2), last).decision, { reason: "round_limit", limit: 2 });
  assert.equal(admit(request(undefined, { settings: { ...settings, maxRounds: 3 } }, 2), last).tag, "helping");
});

test("a writer can require a split or fail without a result, and unsafe stops still win", () => {
  const alone = admit(request(undefined, { spend: "unknown" }));
  const closing = step(admit(request()), end(0));
  const drained = { type: "drained", mergeProven: false } as const;
  for (const writer of [initial, alone, closing]) {
    for (const cause of ["needs_split", "writer_failed"] as const) {
      const stopping = step(writer, { type: "stop", cause });
      const final = step(stopping, drained);
      assert.equal(final.tag, "failed");
      assert.equal(final.cause, cause);
      if (cause === "needs_split") step(stopping, { type: "stop", cause: "writer_failed" });
      const unsafe = step(stopping, { type: "stop", cause: "run_end_unproven" });
      assert.equal(delegationTransition(unsafe, { type: "stop", cause }).ok, false);
    }
  }
});

test("stopping drains the run, keeps unsafe ends visible and respects a proven merge", () => {
  const stopping = step(admit(request()), { type: "stop", cause: "cancelled" });
  assert.equal(delegationTransition(stopping, end(0)).ok, false);
  const drained = { type: "drained", mergeProven: false } as const;
  assert.equal(step(stopping, drained).tag, "cancelled");
  assert.equal(step(stopping, { ...drained, mergeProven: true }).tag, "delivered");
  for (const cause of ["spend_limit", "run_end_unproven", "protected_value_shown"] as const) {
    const unsafe = step(stopping, { type: "stop", cause });
    assert.equal(delegationTransition(unsafe, { type: "stop", cause: "cancelled" }).ok, false);
    assert.equal(step(unsafe, drained).tag, "failed");
  }
});

function split(parts: ReturnType<typeof part>[], width = 2) {
  const state = step(step(initial, request(parts)), { type: "decide", width });
  assert.equal(state.tag, "helping");
  return state;
}

test("part two can finish before part one, but the writer waits for both", () => {
  const helping = split([part("a"), part("b")]);
  const second = { ...report, head: { headRevision: "second" } };
  const first = { ...report, head: { headRevision: "first" } };
  const waiting = step(helping, { ...end(1), end: second });
  assert.equal(waiting.tag, "helping");
  assert.deepEqual(waiting.schedule?.parts, ["running", second]);
  assert.deepEqual(waiting.ends, []);
  assert.equal(delegationTransition(waiting, { type: "result", round: 1, head }).ok, false);
  const closing = step(waiting, { ...end(0), end: first });
  assert.equal(closing.tag, "closing");
  assert.deepEqual(closing.ends, [first, second]);
  assert.deepEqual(closing.head, head);
  const reverse = step(step(helping, { ...end(0), end: first }), { ...end(1), end: second });
  assert.deepEqual(reverse, closing);
});

test("a freed place goes immediately to the first ready part, even while a sibling runs", () => {
  const helping = split([part("a"), part("b"), part("c", 1), part("d")]);
  assert.deepEqual(helping.schedule?.starts, [0, 1]);
  assert.deepEqual(helping.schedule?.parts, ["running", "running", "blocked", "ready"]);
  const next = step(helping, end(1));
  assert.equal(next.tag, "helping");
  assert.deepEqual(next.schedule?.starts, [2]);
  assert.deepEqual(next.schedule?.parts, ["running", report, "running", "ready"]);
  const last = step(next, end(2));
  assert.equal(last.tag, "helping");
  assert.deepEqual(last.schedule?.starts, [3]);
});

test("the width alone limits the starts, at the beginning and after one end", () => {
  assert.deepEqual(split([part("a"), part("b"), part("c"), part("d")], 3).schedule?.starts, [0, 1, 2]);
  const freed = step(split([part("a"), part("b", 0), part("c", 0)]), end(0));
  assert.equal(freed.tag, "helping");
  assert.deepEqual(freed.schedule?.starts, [1, 2]);
});

test("all prerequisites must succeed, even when the last listed one finishes first", () => {
  const helping = split([part("a"), part("b"), part("c", 0, 1)]);
  const waiting = step(helping, end(1));
  assert.equal(waiting.tag, "helping");
  assert.deepEqual(waiting.schedule?.starts, []);
  assert.equal(delegationTransition(waiting, end(2)).ok, false);
  const next = step(waiting, end(0));
  assert.equal(next.tag, "helping");
  assert.deepEqual(next.schedule?.starts, [2]);
});

test("an unsuccessful end skips indirect dependants across a running part", () => {
  const helping = split([part("a"), part("b"), part("c", 0), part("d", 1, 2)]);
  const skipped = { outcome: "skipped" };
  for (const outcome of ["failed", "cancelled", "time_up", "out_of_scope"] as const) {
    const next = step(helping, { ...end(0), end: { outcome } });
    assert.equal(next.tag, "helping");
    assert.deepEqual(next.schedule?.parts, [{ outcome }, "running", skipped, skipped]);
    assert.equal(delegationTransition(next, end(3)).ok, false);
    const closing = step(next, end(1));
    assert.equal(closing.tag, "closing");
    assert.deepEqual(closing.ends, [{ outcome }, report, skipped, skipped]);
  }
});

test("only running parts in this round can end, exactly once", () => {
  const helping = split([part("a"), part("b"), part("c"), part("d", 1)]);
  for (const e of [end(1, 0), end(-1), end(1.5), end(2), end(3), end(4)])
    assert.equal(delegationTransition(helping, e).ok, false);
  const next = step(helping, end(1));
  assert.equal(delegationTransition(next, end(1)).ok, false);
  assert.equal(delegationTransition(next, { ...end(1), end: { outcome: "failed" } }).ok, false);
});

test("the width must be a positive safe integer", () => {
  const pending = step(initial, request());
  for (const width of [0, -1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1])
    assert.equal(delegationTransition(pending, { type: "decide", width }).ok, false);
});

test("width one keeps the writer head and follows the original order through four parts", () => {
  for (let count = 1; count <= 4; count++) {
    const edges = (count * (count - 1)) / 2;
    for (let graph = 0; graph < 2 ** edges; graph++) {
      let bit = 0;
      const parts = Array.from({ length: count }, (_, i) => {
        const dependencies = [];
        for (let j = 0; j < i; j++) if (graph & (1 << bit++)) dependencies.push(j);
        return part(String(i), ...dependencies);
      });
      const ordered = admit(request(parts));
      const indexed = split(parts, 1);
      for (let failures = 0; failures < 2 ** count; failures++) {
        let legacy: DelegationState = ordered;
        let current: DelegationState = indexed;
        const outcomes: string[] = [];
        for (const [i, p] of parts.entries()) {
          if (p.dependsOn.some((j) => outcomes[j] !== "done")) {
            outcomes.push("skipped");
            continue;
          }
          assert.equal(legacy.tag, "helping");
          assert.equal(legacy.ends.length, i);
          assert.equal(current.tag, "helping");
          assert.deepEqual(current.schedule?.starts, [i]);
          const result =
            failures & (1 << i) ? { outcome: "failed" as const } : { ...report, head: { headRevision: String(i) } };
          outcomes.push(result.outcome);
          const event = { ...end(i), end: result };
          legacy = step(legacy, event);
          current = step(current, event);
          assert.ok(current.tag === "helping" || current.tag === "closing");
          const { schedule, ...prefix } = current;
          assert.deepEqual(prefix, { ...legacy, head });
        }
        assert.equal(current.tag, "closing");
        assert.deepEqual(
          current.ends.map((e) => e.outcome),
          outcomes,
        );
      }
    }
  }
});

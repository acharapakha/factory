import { describe, expect, it } from "bun:test";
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
  if (!result.ok) expect.unreachable();
  expect(delegationTransition(JSON.parse(JSON.stringify(s)), e)).toStrictEqual(result);
  return result.value.state;
}
function admit(e: Request, state: DelegationState = initial) {
  const pending = step(state, e);
  if (delegationTransition(pending, e).ok !== false) expect.unreachable();
  const next = step(pending, { type: "decide" });
  if (!(next.tag === "helping" || next.tag === "alone")) expect.unreachable();
  return next;
}
const report = { outcome: "done", reportRef: "notes" } as const;
const end = (index: number, round = 1) => ({ type: "part_ended", index, round, end: report }) as const;

describe("delegation", () => {
  it("the delegation tool has a closed input and the project setting stays off and pending", () => {
    expect(delegationDefaults).toStrictEqual({
      enabled: false,
      maxDepth: 1,
      maxHelpers: 4,
      maxRounds: 2,
      helperTimeMs: 1800000,
    });
    expect(validateDelegationSettings({ ...settings, helperTimeMs: 0 })).toBe(false);
    const { plan } = request();
    if (!validateDelegateInput(plan)) expect.unreachable();
    if (!validateToolInput("delegate", plan).ok) expect.unreachable();
    for (const field of ["provider", "tools", "model", "network", "merge", "projectId"])
      expect(validateDelegateInput({ parts: [{ ...part("src"), [field]: "chosen" }] })).toBe(false);
    if (admit(request(undefined, { settings: delegationDefaults })).decision.reason !== "disabled")
      expect.unreachable();
  });

  it("delegation requires the validator pass that the ship gate checks", () => {
    const decision = (workType: Request["facts"]["workType"]) =>
      admit(request(undefined, { workType })).decision.reason;
    expect(decision(reviewed)).toBe("accepted");
    if (admit(request(undefined, { stageId: "ship" })).decision.reason !== "writer_only") expect.unreachable();
    expect(decision(readPack("pack-ticket/work-types/ticket-first.yaml"))).toBe("delegation_needs_review");
    const { definition, stageBindings } = reviewed;
    expect(decision({ definition, stageBindings: stageBindings.toReversed() })).toBe("accepted");
    expect(decision({ definition, stageBindings: stageBindings.map((s) => ({ ...s, primaryRole: "lead" })) })).toBe(
      "delegation_needs_review",
    );
    const bypass = {
      edgeId: "bypass",
      from: "implement",
      onOutcome: "passed",
      to: { variant: "stage", stageId: "ship" },
    } as const;
    expect(
      decision({
        definition: { edges: [{ ...bypass, to: { variant: "stage", stageId: "validate" } }] },
        stageBindings: [{ stageId: "validate", primaryRole: "validator" }],
      }),
    ).toBe("delegation_needs_review");
    expect(decision({ definition: { edges: [bypass] }, stageBindings })).toBe("delegation_needs_review");
    expect(decision({ definition: { edges: [...definition.edges, bypass] }, stageBindings })).toBe(
      "delegation_needs_review",
    );
  });

  it("only a writer with review, time and known spend can reserve a helper", () => {
    const decision = (facts: Partial<Request["facts"]>) => admit(request(undefined, facts)).decision;
    if (decision({ role: "helper", depth: 1, settings: { ...settings, maxDepth: 2 } }).reason !== "writer_only")
      expect.unreachable();
    expect(decision({ depth: 1 })).toStrictEqual({ reason: "depth_exceeded", limit: 1 });
    if (decision({ spend: "unknown" }).reason !== "unknown_spend") expect.unreachable();
    expect(decision({ remainingMs: 0 })).toStrictEqual({ reason: "time_up", limit: 0 });
    if (decision({ helper: "c" }).reason !== "provider_unavailable") expect.unreachable();
    if (decision({ helper: "b" }).reason !== "no_independent_reviewer") expect.unreachable();
    if (decision({ writers: ["b"] }).reason !== "no_independent_reviewer") expect.unreachable();
    expect(decision({ providers: ["a", "b", "c"], helper: "b", remainingMs: 123 })).toStrictEqual({
      reason: "accepted",
      provider: "b",
      reviewer: "c",
      timeLimitMs: 123,
    });
    expect(decision({ providers: ["a"], settings: { ...settings, helperTimeMs: 567 } })).toStrictEqual({
      reason: "accepted",
      provider: "a",
      reviewer: null,
      timeLimitMs: 567,
    });
  });

  it("equivalent roots and their descendants overlap after folding", () => {
    for (const [a, b] of [
      ["src", "SRC"],
      ["src/**", "Src/a.ts"],
      ["café", "cafe\u0301"],
      ["Straße", "STRASSE"],
    ] as const)
      expect(admit(request([part(a), part(b)])).decision.reason, b).toBe("overlapping_paths");
  });

  it("roots must be literal and safe in both their original and folded spellings", () => {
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
      expect(admit(request([part(path)])).decision.reason, path).toBe("invalid_path");
  });

  it("roots are literal, disjoint at segment boundaries and dependencies point backwards", () => {
    for (const path of ["../root", "/src", "a//b", "a/./b", "a/../b", "a\\b", ".git/config", "*.ts", "C:/tmp"])
      expect(admit(request([part(path)])).decision.reason, path).toBe("invalid_path");
    for (const path of ["src", "src/**", "src/tools"])
      if (admit(request([part(path), part("src/**")])).decision.reason !== "overlapping_paths") expect.unreachable();
    if (admit(request([part("src", 0)])).decision.reason !== "invalid_dependency") expect.unreachable();
    if (admit(request([part("src"), part("src2", 0)])).tag !== "helping") expect.unreachable();
  });

  it("depth and counts must be nonnegative safe integers", () => {
    for (const value of [-1, 0.5, Number.NaN]) {
      if (admit(request(undefined, { depth: value })).decision.reason !== "depth_exceeded") expect.unreachable();
      const pending = delegationTransition({ ...initial, helpers: value }, request());
      if (!(pending.ok && pending.value.state.tag === "admitting")) expect.unreachable();
      if (pending.value.state.decision.reason !== "helper_limit") expect.unreachable();
    }
    for (const round of [-1, 0.5])
      if (admit(request(undefined, {}, round), { ...initial, round }).decision.reason !== "round_limit")
        expect.unreachable();
  });

  it("a refusal names the limit and permits just one solo result", () => {
    const five = request(["a", "b", "c", "d", "e"].map((path) => part(path)));
    const solo = admit(five);
    if (solo.tag !== "alone") expect.unreachable();
    expect(solo.decision).toStrictEqual({ reason: "helper_limit", limit: 4 });
    if (delegationTransition(solo, { ...five, round: 1 }).ok !== false) expect.unreachable();
    const result = { type: "result", round: 1, head } as const;
    const finished = step(solo, result);
    if (finished.tag !== "finished") expect.unreachable();
    if (delegationTransition(finished, result).ok !== false) expect.unreachable();
    if (admit(request(), { ...initial, helpers: 4 }).decision.reason !== "helper_limit") expect.unreachable();
  });

  it("recovery keeps the last sealed head, skips dependants and never reuses a part result", () => {
    const helping = admit(request([part("a"), part("b", 0), part("c", 1), part("d")]));
    const sealed = { headRevision: "first", journalId: "first-mirror" };
    const first = { ...end(0), end: { ...report, head: sealed } };
    const second = step(helping, first);
    if (delegationTransition(second, first).ok !== false) expect.unreachable();
    if (delegationTransition(second, end(3)).ok !== false) expect.unreachable();
    for (const outcome of ["cancelled", "failed", "time_up", "out_of_scope"] as const) {
      const next = step(second, { ...end(1), end: { outcome } });
      if (next.tag !== "helping") expect.unreachable();
      expect(next.ends.map((e) => e.outcome)).toStrictEqual(["done", outcome, "skipped"]);
      const closing = step(next, end(3));
      if (closing.tag !== "closing") expect.unreachable();
      expect(closing.head).toStrictEqual(sealed);
      expect(step(closing, { type: "result", round: 1, head: sealed })).toStrictEqual({
        tag: "finished",
        head: sealed,
        helpers: 4,
        round: 1,
      });
    }
  });

  it("a closing writer can split again within both limits", () => {
    const close = step(admit(request()), end(0));
    if (delegationTransition(close, request()).ok !== false) expect.unreachable();
    const next = admit(request(undefined, {}, 1), close);
    if (delegationTransition(next, end(0)).ok !== false) expect.unreachable();
    const last = step(next, end(0, 2));
    expect(admit(request(undefined, {}, 2), last).decision).toStrictEqual({ reason: "round_limit", limit: 2 });
    if (admit(request(undefined, { settings: { ...settings, maxRounds: 3 } }, 2), last).tag !== "helping")
      expect.unreachable();
  });

  it("a writer can require a split or fail without a result, and unsafe stops still win", () => {
    const alone = admit(request(undefined, { spend: "unknown" }));
    const closing = step(admit(request()), end(0));
    const drained = { type: "drained", mergeProven: false } as const;
    for (const writer of [initial, alone, closing]) {
      for (const cause of ["needs_split", "writer_failed"] as const) {
        const stopping = step(writer, { type: "stop", cause });
        const final = step(stopping, drained);
        if (final.tag !== "failed") expect.unreachable();
        if (final.cause !== cause) expect.unreachable();
        if (cause === "needs_split") step(stopping, { type: "stop", cause: "writer_failed" });
        const unsafe = step(stopping, { type: "stop", cause: "run_end_unproven" });
        if (delegationTransition(unsafe, { type: "stop", cause }).ok !== false) expect.unreachable();
      }
    }
  });

  it("stopping drains the run, keeps unsafe ends visible and respects a proven merge", () => {
    const stopping = step(admit(request()), { type: "stop", cause: "cancelled" });
    if (delegationTransition(stopping, end(0)).ok !== false) expect.unreachable();
    const drained = { type: "drained", mergeProven: false } as const;
    if (step(stopping, drained).tag !== "cancelled") expect.unreachable();
    if (step(stopping, { ...drained, mergeProven: true }).tag !== "delivered") expect.unreachable();
    for (const cause of ["spend_limit", "run_end_unproven", "protected_value_shown"] as const) {
      const unsafe = step(stopping, { type: "stop", cause });
      if (delegationTransition(unsafe, { type: "stop", cause: "cancelled" }).ok !== false) expect.unreachable();
      if (step(unsafe, drained).tag !== "failed") expect.unreachable();
    }
  });

  it("ordered helpers skip dependants through four parts", () => {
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
        for (let failures = 0; failures < 2 ** count; failures++) {
          let current: DelegationState = ordered;
          const outcomes: string[] = [];
          for (const [i, p] of parts.entries()) {
            if (p.dependsOn.some((j) => outcomes[j] !== "done")) {
              outcomes.push("skipped");
              continue;
            }
            if (current.tag !== "helping") expect.unreachable();
            if (current.ends.length !== i) expect.unreachable();
            const result =
              failures & (1 << i) ? { outcome: "failed" as const } : { ...report, head: { headRevision: String(i) } };
            outcomes.push(result.outcome);
            current = step(current, { ...end(i), end: result });
          }
          if (current.tag !== "closing") expect.unreachable();
          expect<unknown>(current.ends.map((e) => e.outcome)).toStrictEqual(outcomes);
        }
      }
    }
  });
});

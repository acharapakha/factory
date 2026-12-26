// Candidate ordering, eligibility, cycles and local predecessor rules through the package entry.

import assert from "node:assert/strict";
import { test } from "node:test";
import { evaluateReadiness, type LocalCandidateState, type QueueCandidate, type ReadinessInput } from "../src/index.ts";

const candidate = (key: string, more: Partial<QueueCandidate> = {}): QueueCandidate => ({
  key,
  state: "unstarted",
  priority: "none",
  createdAtMs: 100,
  dependsOn: [],
  ...more,
});

const assess = (candidates: readonly QueueCandidate[], more: Partial<Omit<ReadinessInput, "candidates">> = {}) =>
  evaluateReadiness({ candidates, ...more });

// Why: starting work before every dependency is closed wastes a run; cancelled or unknown dependencies never count as done.
test("open, cancelled and unknown dependencies block a candidate and report their keys", () => {
  const result = assess([
    candidate("EX-1", { dependsOn: [{ key: "EX-10", state: "open" }] }),
    candidate("EX-2", {
      dependsOn: [
        { key: "EX-11", state: "closed" },
        { key: "EX-12", state: "cancelled" },
      ],
    }),
    candidate("EX-3", { dependsOn: [{ key: "EX-13", state: "unknown" }] }),
    candidate("EX-4", {
      dependsOn: [
        { key: "EX-11", state: "closed" },
        { key: "EX-14", state: "closed" },
      ],
    }),
  ]);
  assert.ok(result.ok);
  assert.deepEqual(
    result.value.map(({ key, state, blockers }) => [key, state, blockers]),
    [
      ["EX-1", "blocked", [{ key: "EX-10", reason: "open" }]],
      ["EX-2", "blocked", [{ key: "EX-12", reason: "cancelled" }]],
      ["EX-3", "blocked", [{ key: "EX-13", reason: "unknown" }]],
      ["EX-4", "eligible", []],
    ],
  );
});

// Why: circular dependencies wait forever and must agree with the web board's cycle keys without naming bystanders outside the circle.
test("open dependency cycles block their members and name only the members of each circle", () => {
  const result = assess([
    candidate("EX-39", { dependsOn: [{ key: "EX-37", state: "open" }] }),
    candidate("EX-37", { dependsOn: [{ key: "EX-38", state: "open" }] }),
    candidate("EX-38", { dependsOn: [{ key: "EX-39", state: "open" }] }),
    candidate("EX-41", { dependsOn: [{ key: "EX-37", state: "open" }] }),
    candidate("EX-50", { dependsOn: [{ key: "EX-50", state: "open" }] }),
  ]);
  assert.ok(result.ok);
  assert.deepEqual(
    result.value.map(({ key, state, cycle }) => [key, state, cycle]),
    [
      ["EX-37", "blocked", ["EX-37", "EX-38", "EX-39"]],
      ["EX-38", "blocked", ["EX-37", "EX-38", "EX-39"]],
      ["EX-39", "blocked", ["EX-37", "EX-38", "EX-39"]],
      ["EX-41", "blocked", []],
      ["EX-50", "blocked", ["EX-50"]],
    ],
  );
});

// Why: automatic starts get try 1 only and must wait for local predecessors whose work, Done update or failed try is unsettled.
test("local working, unconfirmed and failed tries govern both candidates and closed tracker dependencies", () => {
  const local = new Map<string, LocalCandidateState>([
    ["EX-1", "working"],
    ["EX-2", "failed"],
    ["EX-3", "unconfirmed_done"],
    ["EX-4", "completed"],
  ]);
  const result = assess(
    [
      candidate("EX-1"),
      candidate("EX-2"),
      candidate("EX-3"),
      candidate("EX-4"),
      candidate("EX-5", { state: "started" }),
      candidate("EX-6", { dependsOn: [{ key: "EX-1", state: "closed" }] }),
      candidate("EX-7", { dependsOn: [{ key: "EX-3", state: "closed" }] }),
      candidate("EX-8", { dependsOn: [{ key: "EX-2", state: "closed" }] }),
      candidate("EX-9", { dependsOn: [{ key: "EX-4", state: "closed" }] }),
    ],
    { local },
  );
  assert.ok(result.ok);
  assert.deepEqual(
    result.value.map(({ key, state, blockers }) => [key, state, blockers]),
    [
      ["EX-1", "working", []],
      ["EX-2", "ended_try", []],
      ["EX-3", "ended_try", []],
      ["EX-4", "ended_try", []],
      ["EX-5", "working", []],
      ["EX-6", "blocked", [{ key: "EX-1", reason: "local_working" }]],
      ["EX-7", "blocked", [{ key: "EX-3", reason: "local_unconfirmed_done" }]],
      ["EX-8", "blocked", [{ key: "EX-2", reason: "local_failed_try" }]],
      ["EX-9", "eligible", []],
    ],
  );
});

// Why: duplicate keys or broken timestamps from an external source cannot be ordered unambiguously.
test("duplicate candidate keys and malformed candidate fields are refused", () => {
  assert.deepEqual(assess([candidate("EX-1"), candidate("EX-1")]), {
    ok: false,
    error: { rejected: "duplicate_candidate", key: "EX-1" },
  });
  assert.deepEqual(assess([candidate("EX 1\n")]), {
    ok: false,
    error: { rejected: "invalid_candidate", key: "EX 1\n", field: "key" },
  });
  assert.deepEqual(assess([candidate("EX-1", { createdAtMs: Number.NaN })]), {
    ok: false,
    error: { rejected: "invalid_candidate", key: "EX-1", field: "createdAtMs" },
  });
});

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import waiting from "../fixtures/valid/work/WorkStatus/waiting.json" with { type: "json" };
import { checkRules, validateContract } from "../src/index.ts";

const schemaId = "urn:factory:work:WorkStatus:1";
const evidenceBodySchemaId = "urn:factory:evidence:EvidenceBody:1";
const valid = (value: unknown) => validateContract(schemaId, value).ok;
const snapshot = waiting.value;
const { tasks, openSteers, spend } = snapshot;
const task = tasks.items[0];
const steer = openSteers.items[0];
assert.ok(task);
assert.ok(steer);

test("future machine states decode and free text is rejected", () => {
  assert.ok(
    valid({
      ...snapshot,
      status: "waiting_review",
      stage: { ...snapshot.stage, state: "draining" },
      tasks: { ...tasks, items: [{ ...task, state: "waiting_review", run: { runId: "run-1", phase: "draining" } }] },
    }),
  );
});

test("short lists cannot report omitted rows", () => {
  for (const section of ["tasks", "openSteers"] as const) {
    const list = snapshot[section];
    for (const items of [[], list.items]) {
      assert.ok(!valid({ ...snapshot, [section]: { ...list, items, omitted: 1 } }));
    }
  }
});

test("work status rules only apply to the root of their own contract", () => {
  const duplicate = { ...snapshot, tasks: { ...tasks, items: [task, task] } };
  assert.ok(!valid(duplicate));
  assert.deepEqual(checkRules(duplicate), []);
  assert.deepEqual(checkRules(duplicate, { schemaId: "urn:factory:evidence:WorkContext:1" }), []);
  assert.deepEqual(checkRules({ nested: duplicate }, { schemaId }), []);
});

function snapshotFact(value: unknown) {
  return {
    variant: "fact",
    factType: "work_status_snapshot",
    statement: "Snapshot recorded.",
    subjectId: snapshot.itemId,
    evidence: [],
    data: { schemaId, value },
  };
}

test("a fact enforces work status rules at the payload path", () => {
  const fact = snapshotFact({ ...snapshot, tasks: { ...tasks, omitted: 1 } });
  const result = validateContract(evidenceBodySchemaId, fact, { projectId: snapshot.projectId });
  assert.deepEqual(result.schemaErrors, []);
  assert.deepEqual(
    result.violations.map(({ rule, path }) => [rule, path]),
    [["work-status", "/data/value/tasks/omitted"]],
  );
});

test("a fact payload is checked against the outer project", () => {
  const fact = snapshotFact(snapshot);
  assert.ok(validateContract(evidenceBodySchemaId, fact, { projectId: snapshot.projectId }).ok);
  const result = validateContract(evidenceBodySchemaId, fact, { projectId: "other-project" });
  assert.deepEqual(
    result.violations.map(({ rule, path }) => [rule, path]),
    [["ref-in-project", "/data/value"]],
  );
});

test("an open steer cannot be newer than reviewedThrough", () => {
  assert.ok(!valid({ ...snapshot, openSteers: { ...openSteers, reviewedThrough: steer.sequence - 1 } }));
});

test("distinct open steers cannot share a sequence", () => {
  const items = [steer, { ...steer, messageId: "msg-2" }];
  assert.ok(!valid({ ...snapshot, openSteers: { ...openSteers, items } }));
});

test("an unknown item status cannot carry a revision", () => {
  assert.ok(!valid({ ...snapshot, status: "unknown" }));
});

test("a snapshot carries command revision, steer sequence, and machine reasons", () => {
  assert.ok(
    valid({
      ...snapshot,
      status: "paused",
      revision: "rev-4",
      lastTransitionAt: "2026-01-02T03:04:05.000Z",
      pauseReason: "checkin_stop",
      stage: { ...snapshot.stage, state: "gating", outcome: "failed", failureReason: "cyclic" },
      tasks: { ...tasks, items: [{ ...task, state: "failed", failureReason: "linked_unresolved" }] },
      openSteers: { ...openSteers, reviewedThrough: 5, items: [{ ...openSteers.items[0], sequence: 4 }] },
    }),
  );
  assert.ok(
    valid({
      ...snapshot,
      status: "paused",
      pauseReason: "future_pause",
      stage: { ...snapshot.stage, outcome: "future_outcome", failureReason: "future_reason" },
      tasks: {
        ...tasks,
        items: [
          {
            ...task,
            state: "failed",
            failureReason: "future_failure",
            run: { runId: "run-1", phase: "failed", failureReason: "future_run_failure" },
          },
          {
            assignmentId: "task-2",
            state: "running",
            run: { runId: "run-2", phase: "stopping", interruptKind: "future_interrupt" },
          },
        ],
      },
    }),
  );
  for (const override of [
    { revision: undefined },
    { revision: 4 },
    { lastTransitionAt: "2026-01-02" },
    { lastTransition: { itemId: snapshot.itemId, revision: 4, recordedAt: snapshot.lastTransitionAt } },
    { pauseReason: "free text" },
    { stage: { ...snapshot.stage, outcome: "free text" } },
    { tasks: { ...tasks, items: [{ ...task, linkedItemId: "other" }] } },
    { tasks: { ...tasks, items: [{ ...task, failureReason: "free text" }] } },
    { tasks: { ...tasks, items: [{ ...task, run: { ...task.run, failureReason: "free text" } }] } },
    { openSteers: { ...openSteers, reviewedThrough: undefined } },
    { openSteers: { ...openSteers, items: [{ ...openSteers.items[0], sequence: undefined }] } },
  ]) {
    assert.ok(!valid({ ...snapshot, ...override }), JSON.stringify(override));
  }
});

test("spend distinguishes measured zero from unknown", () => {
  assert.ok(valid({ ...snapshot, spend: { variant: "known", totalsByCurrency: [] } }));
  assert.ok(valid({ ...snapshot, spend: { variant: "unknown" } }));
  assert.ok(!valid({ ...snapshot, spend: undefined }));
  assert.ok(!valid({ ...snapshot, spend: { ...spend, omitted: 0 } }));
  assert.ok(!valid({ ...snapshot, spend: { ...spend, variant: "unknown" } }));
});

// Why: unknown coverage must never read as no work left, and only visible rows can be counted.
test("unknown sections carry no counts and known sections require bounded rows and omissions", () => {
  const unknown = { variant: "unknown" };
  assert.ok(
    valid({
      projectId: "proj-1",
      itemId: "item-1",
      status: "unknown",
      tasks: unknown,
      openSteers: unknown,
      spend: unknown,
    }),
  );
  assert.ok(valid(snapshot));
  for (const section of ["tasks", "openSteers"]) {
    for (const value of [
      { ...unknown, omitted: 0 },
      { variant: "known", items: [] },
      { ...tasks, items: [], omitted: -1 },
    ])
      assert.ok(!valid({ ...snapshot, [section]: value }));
  }
  const items = Array.from({ length: 201 }, (_, i) => ({ assignmentId: `task-${i}`, state: "pending" }));
  assert.ok(valid({ ...snapshot, tasks: { ...tasks, items: items.slice(1), omitted: 1 } }));
  assert.ok(!valid({ ...snapshot, tasks: { ...tasks, items } }));
  const steers = Array.from({ length: 200 }, (_, i) => ({
    messageId: `msg-${i}`,
    createdAt: "2026-01-02T03:05:00.000Z",
    sequence: i,
  }));
  assert.ok(valid({ ...snapshot, openSteers: { ...openSteers, items: steers, omitted: 1, reviewedThrough: 199 } }));
});

// Why: a summary must not smuggle message bodies, guessed phases or unmeasured costs into a reader's view.
test("a status keeps one item's typed metadata and measured totals only", () => {
  assert.ok(valid(snapshot));
  for (const override of [
    { status: "free text" },
    { stage: { ...snapshot.stage, state: "free text" } },
    { tasks: { ...tasks, items: [{ ...task, state: "free text" }] } },
    { tasks: { ...tasks, items: [{ ...task, run: { runId: "run-1", phase: "free text" } }] } },
    { tasks: { ...tasks, items: [task, { ...task, state: "running" }] } },
    { openSteers: { ...openSteers, items: [{ ...openSteers.items[0], text: "private" }] } },
    { openSteers: { ...openSteers, items: [{ ...openSteers.items[0], createdAt: "2026-01-02" }] } },
    { spend: { ...spend, totalsByCurrency: [{ ...spend.totalsByCurrency[0], measurementQuality: "estimated" }] } },
  ])
    assert.ok(!valid({ ...snapshot, ...override }), JSON.stringify(override));
});

test("contracts freshness refuses a stale generated state list", () => {
  const dir = mkdtempSync(join(tmpdir(), "contracts-work-status-"));
  const pkg = join(import.meta.dirname, "..");
  const work = "schemas/work";
  try {
    mkdirSync(join(dir, work), { recursive: true });
    for (const name of ["WorkStatus", "ItemStatus", "StageStatus", "TaskStatus", "RunPhase"]) {
      const file = join(work, `${name}.schema.yaml`);
      copyFileSync(join(pkg, file), join(dir, file));
    }
    const item = join(dir, work, "ItemStatus.schema.yaml");
    const fresh = readFileSync(item, "utf8");
    assert.ok(fresh.includes("- running\n"));
    writeFileSync(item, fresh.replace("- running\n", "- stale_running\n"));
    const result = spawnSync(
      process.execPath,
      [join(pkg, "scripts/cli.ts"), "check", "--only", "freshness", "--root", dir],
      { encoding: "utf8" },
    );
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stdout.trim(), /^freshness work-states schemas\/work\/ItemStatus\.schema\.yaml: [^\n]+$/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

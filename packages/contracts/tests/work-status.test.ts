import { describe, expect, it } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import waiting from "../fixtures/valid/work/WorkStatus/waiting.json" with { type: "json" };
import { formatFinding } from "../scripts/checks.ts";
import { workStates } from "../scripts/work-states.ts";
import { checkRules, validateContract } from "../src/index.ts";

const schemaId = "urn:factory:work:WorkStatus:1";
const evidenceBodySchemaId = "urn:factory:evidence:EvidenceBody:1";
const valid = (value: unknown) => validateContract(schemaId, value).ok;
const snapshot = waiting.value;
const { tasks, openSteers, spend } = snapshot;
const task = tasks.items[0];
const steer = openSteers.items[0];
if (!task) expect.unreachable();
if (!steer) expect.unreachable();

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

describe("work status", () => {
  // Why: Older readers need bounded machine codes for states they do not recognize.
  it("future machine states decode and free text is rejected", () => {
    if (
      !valid({
        ...snapshot,
        status: "waiting_review",
        stage: { ...snapshot.stage, state: "draining" },
        tasks: { ...tasks, items: [{ ...task, state: "waiting_review", run: { runId: "run-1", phase: "draining" } }] },
      })
    )
      expect.unreachable();
  });

  // Why: A short list has room for every visible row.
  it("short lists cannot report omitted rows", () => {
    for (const section of ["tasks", "openSteers"] as const) {
      const list = snapshot[section];
      for (const items of [[], list.items]) {
        if (valid({ ...snapshot, [section]: { ...list, items, omitted: 1 } })) expect.unreachable();
      }
    }
  });

  // Why: A nested object with similar keys may belong to another schema.
  it("work status rules only apply to the root of their own contract", () => {
    const duplicate = { ...snapshot, tasks: { ...tasks, items: [task, task] } };
    if (valid(duplicate)) expect.unreachable();
    expect(checkRules(duplicate)).toStrictEqual([]);
    expect(checkRules(duplicate, { schemaId: "urn:factory:evidence:WorkContext:1" })).toStrictEqual([]);
    expect(checkRules({ nested: duplicate }, { schemaId })).toStrictEqual([]);
  });

  // Why: Wrapping status in a fact must preserve its own validation rules.
  it("a fact enforces work status rules at the payload path", () => {
    const fact = snapshotFact({ ...snapshot, tasks: { ...tasks, omitted: 1 } });
    const result = validateContract(evidenceBodySchemaId, fact, { projectId: snapshot.projectId });
    expect(result.schemaErrors).toStrictEqual([]);
    expect(result.violations.map(({ rule, path }) => [rule, path])).toStrictEqual([
      ["work-status", "/data/value/tasks/omitted"],
    ]);
  });

  // Why: Nested evidence cannot escape the containing project.
  it("a fact payload is checked against the outer project", () => {
    const fact = snapshotFact(snapshot);
    if (!validateContract(evidenceBodySchemaId, fact, { projectId: snapshot.projectId }).ok) expect.unreachable();
    const result = validateContract(evidenceBodySchemaId, fact, { projectId: "other-project" });
    expect(result.violations.map(({ rule, path }) => [rule, path])).toStrictEqual([["ref-in-project", "/data/value"]]);
  });

  // Why: The owner cannot have reviewed a steer that arrived later.
  it("an open steer cannot be newer than reviewedThrough", () => {
    if (valid({ ...snapshot, openSteers: { ...openSteers, reviewedThrough: steer.sequence - 1 } }))
      expect.unreachable();
  });

  // Why: A sequence must identify a single intervention.
  it("distinct open steers cannot share a sequence", () => {
    const items = [steer, { ...steer, messageId: "msg-2" }];
    if (valid({ ...snapshot, openSteers: { ...openSteers, items } })) expect.unreachable();
  });

  // Why: A revision would imply knowledge of a state the producer could not observe.
  it("an unknown item status cannot carry a revision", () => {
    if (valid({ ...snapshot, status: "unknown" })) expect.unreachable();
  });

  // Why: The owner needs a consistent snapshot before issuing commands.
  it("a snapshot carries command revision, steer sequence, and machine reasons", () => {
    if (
      !valid({
        ...snapshot,
        status: "paused",
        revision: "rev-4",
        lastTransitionAt: "2026-01-02T03:04:05.000Z",
        pauseReason: "checkin_stop",
        stage: { ...snapshot.stage, state: "gating", outcome: "failed", failureReason: "cyclic" },
        tasks: { ...tasks, items: [{ ...task, state: "failed", failureReason: "linked_unresolved" }] },
        openSteers: { ...openSteers, reviewedThrough: 5, items: [{ ...openSteers.items[0], sequence: 4 }] },
      })
    )
      expect.unreachable();
    if (
      !valid({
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
      })
    )
      expect.unreachable();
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
      if (valid({ ...snapshot, ...override })) expect.unreachable(JSON.stringify(override));
    }
  });

  // Why: An unmeasured cost must never appear free.
  it("spend distinguishes measured zero from unknown", () => {
    if (!valid({ ...snapshot, spend: { variant: "known", totalsByCurrency: [] } })) expect.unreachable();
    if (!valid({ ...snapshot, spend: { variant: "unknown" } })) expect.unreachable();
    if (valid({ ...snapshot, spend: undefined })) expect.unreachable();
    if (valid({ ...snapshot, spend: { ...spend, omitted: 0 } })) expect.unreachable();
    if (valid({ ...snapshot, spend: { ...spend, variant: "unknown" } })) expect.unreachable();
  });

  // Why: unknown coverage must never read as no work left, and only visible rows can be counted.
  it("unknown sections carry no counts and known sections require bounded rows and omissions", () => {
    const unknown = { variant: "unknown" };
    if (
      !valid({
        projectId: "proj-1",
        itemId: "item-1",
        status: "unknown",
        tasks: unknown,
        openSteers: unknown,
        spend: unknown,
      })
    )
      expect.unreachable();
    if (!valid(snapshot)) expect.unreachable();
    for (const section of ["tasks", "openSteers"]) {
      for (const value of [
        { ...unknown, omitted: 0 },
        { variant: "known", items: [] },
        { ...tasks, items: [], omitted: -1 },
      ])
        if (valid({ ...snapshot, [section]: value })) expect.unreachable();
    }
    const items = Array.from({ length: 201 }, (_, i) => ({ assignmentId: `task-${i}`, state: "pending" }));
    if (!valid({ ...snapshot, tasks: { ...tasks, items: items.slice(1), omitted: 1 } })) expect.unreachable();
    if (valid({ ...snapshot, tasks: { ...tasks, items } })) expect.unreachable();
    const steers = Array.from({ length: 200 }, (_, i) => ({
      messageId: `msg-${i}`,
      createdAt: "2026-01-02T03:05:00.000Z",
      sequence: i,
    }));
    if (!valid({ ...snapshot, openSteers: { ...openSteers, items: steers, omitted: 1, reviewedThrough: 199 } }))
      expect.unreachable();
  });

  // Why: a summary must not smuggle message bodies, guessed phases or unmeasured costs into a reader's view.
  it("a status keeps one item's typed metadata and measured totals only", () => {
    if (!valid(snapshot)) expect.unreachable();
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
      if (valid({ ...snapshot, ...override })) expect.unreachable(JSON.stringify(override));
  });

  // Why: A stale generated enum can misreport a newly added machine state.
  it("contracts freshness refuses a stale generated state list", () => {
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
      if (!fresh.includes("- running\n")) expect.unreachable();
      writeFileSync(item, fresh.replace("- running\n", "- stale_running\n"));
      expect(workStates(dir).map(formatFinding).join("\n")).toMatch(
        /^freshness work-states schemas\/work\/ItemStatus\.schema\.yaml: [^\n]+$/,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

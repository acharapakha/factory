import assert from "node:assert/strict";
import test from "node:test";
import { type TicketList, validateProjectId, type WorkTypePackEntry } from "@acharapakha/factory-contracts";
import type { WorkSourceIssue, WorkSourceIssueRef } from "@acharapakha/factory-ports/work-source";
import { type LocalCandidateState, readQueue, selectReadyTicket } from "../src/api/index.ts";

const projectId = "demo";
assert(validateProjectId(projectId));
const project = {
  projectId,
  connectorInstanceId: "tracker",
  allowedTeamIds: ["team"],
  workType: "change",
  provider: "claude" as const,
  profileId: "default",
  riskRef: "risk",
  confidenceThreshold: 1,
  observeWindowMs: 1000,
  values: { "item.history_soft_limit": 10000 },
};

const entry: WorkTypePackEntry = {
  schemaVersion: 1,
  description: "Implement",
  verificationLevel: "minimal",
  humanInteraction: "autonomous",
  mergePolicy: "forbidden",
  defaultBudget: { softTokenBudget: 100, warnPercent: [80], maxDurationMs: 5000 },
  workTypeSkills: [],
  workTypeTools: [],
  definition: {
    schemaVersion: 1,
    typeId: "change",
    version: "1",
    initialStage: "implement",
    stages: [{ stageId: "implement" }],
    edges: [
      { edgeId: "done", from: "implement", onOutcome: "passed", to: { variant: "terminate", outcomeId: "done" } },
    ],
    terminationOutcomes: [{ outcomeId: "done", successful: true }],
    requiredOutputs: [],
    completionPredicates: [],
    humanCheckpoints: [],
    permittedEffectClasses: [],
    linkedAdmissionRules: [],
    limits: { maxTransitions: 3 },
    lineageRules: { maximumDepth: 1 },
  },
  stageBindings: [
    {
      stageId: "implement",
      primaryRole: "lead",
      allowedDetourRoles: [],
      parallelism: "single",
      gates: [],
      hostedCiPolicy: "none",
      skills: [],
      tools: [],
      permittedEffectClasses: [],
    },
  ],
};

function makeIssue(
  id: string,
  identifier: string,
  more: Partial<WorkSourceIssue> & { readonly category?: WorkSourceIssue["state"]["category"] } = {},
): WorkSourceIssue {
  const { category = "unstarted", teamId = "team", sourceRevision = "rev-1", ...rest } = more;
  return {
    id,
    identifier,
    teamId,
    title: `Title of ${identifier}`,
    description: `Body of ${identifier}`,
    state: { id: category, teamId, name: category, category },
    labelIds: [],
    priority: 0,
    archived: false,
    createdAtMs: 1,
    updatedAtMs: 1,
    sourceRevision,
    authorship: {
      connectorInstanceId: "tracker",
      sourceObjectId: id,
      sourceRevision,
      objectKind: "issue",
      verdict: "unattributed",
    },
    comments: [],
    relations: [],
    ...rest,
  };
}

// Why: automatic selection must pick the next ready ticket in queue order after skipping cyclic, cancelled, open
// and local-ended candidates, then verify the chosen issue and its completed blockers fresh by ID.
test("selectReadyTicket picks the highest-priority eligible ticket and verifies its blockers by ID", async () => {
  const queueResult = await readQueue({
    listQueue: async () => ({
      ok: true,
      value: {
        complete: true,
        backlog: { count: 0, complete: true },
        tickets: [
          {
            key: "EX-1",
            title: "Cancelled dep",
            url: "https://tracker.example/EX-1",
            category: "unstarted",
            priority: 1,
            createdAtMs: 1,
            dependsOn: [{ key: "EX-90", state: "cancelled" }],
          },
          {
            key: "EX-2",
            title: "Cycle A",
            url: "https://tracker.example/EX-2",
            category: "unstarted",
            priority: 1,
            createdAtMs: 2,
            dependsOn: [{ key: "EX-3", state: "open" }],
          },
          {
            key: "EX-3",
            title: "Cycle B",
            url: "https://tracker.example/EX-3",
            category: "unstarted",
            priority: 1,
            createdAtMs: 3,
            dependsOn: [{ key: "EX-2", state: "open" }],
          },
          {
            key: "EX-5",
            title: "Tie later",
            url: "https://tracker.example/EX-5",
            category: "unstarted",
            priority: 2,
            createdAtMs: 10,
            dependsOn: [],
          },
          {
            key: "EX-4",
            title: "Tie earlier",
            url: "https://tracker.example/EX-4",
            category: "unstarted",
            priority: 2,
            createdAtMs: 10,
            dependsOn: [{ key: "EX-0", state: "closed" }],
          },
        ],
      },
    }),
  });
  assert.ok(queueResult.ok);

  const calls: WorkSourceIssueRef[] = [];
  const issues = new Map<string, WorkSourceIssue>([
    [
      "EX-4",
      makeIssue("id-4", "EX-4", {
        relations: [{ id: "r", direction: "inverse", type: "blocks", issueId: "id-0", relatedIssueId: "id-4" }],
      }),
    ],
    ["id-0", makeIssue("id-0", "EX-0", { category: "completed" })],
  ]);

  const choice = await selectReadyTicket({
    reader: {
      async getIssue(ref) {
        calls.push(ref);
        const found = issues.get(ref.kind === "id" ? ref.id : ref.identifier);
        return found
          ? { ok: true, value: found }
          : { ok: false, error: { kind: "not_found", resource: "issue", id: "" } };
      },
    },
    project,
    workType: entry,
    queue: queueResult.value,
  });

  assert.ok(choice.ok);
  assert.equal(choice.value.variant, "ready");
  assert.equal(choice.value.key, "EX-4");
  assert.equal(choice.value.ticket.sourceRevision, "rev-1");
  assert.equal(choice.value.start.intake.sourceObjectId, "id-4");
  assert.deepEqual(calls, [
    { kind: "identifier", identifier: "EX-4" },
    { kind: "id", id: "id-0" },
  ]);
});

// Why: between the queue snapshot and the claim, an issue can move out of unstarted, gain a blocker or point to an
// out-of-scope blocker that listQueue saw as closed; fresh re-read must refuse it.
test("selectReadyTicket refuses stale issues, inaccessible cross-team blockers and unknown relations on re-read", async () => {
  const queue: TicketList = {
    complete: true,
    backlog: { count: 0, complete: true },
    tickets: [
      {
        key: "EX-1",
        title: "Candidate",
        url: "https://tracker.example/EX-1",
        state: "unstarted",
        priority: "urgent",
        createdAt: "2026-01-02T03:04:05.000Z",
        ready: true,
        dependsOn: [{ key: "OPS-1", state: "closed" }],
      },
    ],
  };

  const check = (
    primary: WorkSourceIssue,
    blocker?: WorkSourceIssue | { readonly error: "not_found" | "timeout" },
    local?: ReadonlyMap<string, LocalCandidateState>,
  ) =>
    selectReadyTicket({
      reader: {
        async getIssue(ref) {
          if (ref.kind === "identifier") return { ok: true, value: primary };
          if (!blocker || "error" in blocker) {
            return blocker?.error === "timeout"
              ? { ok: false, error: { kind: "timeout", operation: "getIssue", timeoutMs: 1000 } }
              : { ok: false, error: { kind: "not_found", resource: "issue", id: ref.id } };
          }
          return { ok: true, value: blocker };
        },
      },
      project,
      workType: entry,
      queue,
      ...(local && { local }),
    });

  for (const [category, reason] of [
    ["started", "not_unstarted"],
    ["backlog", "not_unstarted"],
    ["triage", "not_unstarted"],
    ["completed", "closed_ticket"],
    ["canceled", "closed_ticket"],
  ] as const) {
    const res = await check(makeIssue("id-1", "EX-1", { category }));
    assert.ok(res.ok);
    assert.equal(res.value.variant, "refused");
    assert.equal(res.value.reason, reason);
  }

  const withBlocker = makeIssue("id-1", "EX-1", {
    relations: [{ id: "r", direction: "inverse", type: "blocks", issueId: "id-ops", relatedIssueId: "id-1" }],
  });
  const missingBlocker = await check(withBlocker, { error: "not_found" });
  assert.ok(missingBlocker.ok);
  assert.equal(missingBlocker.value.variant, "refused");
  assert.equal(missingBlocker.value.reason, "inaccessible_blocker");

  const foreignTeamBlocker = await check(
    withBlocker,
    makeIssue("id-ops", "OPS-1", { category: "completed", teamId: "ops" }),
  );
  assert.ok(foreignTeamBlocker.ok);
  assert.equal(foreignTeamBlocker.value.variant, "refused");
  assert.equal(foreignTeamBlocker.value.reason, "inaccessible_blocker");

  const newlyBlocked = await check(withBlocker, makeIssue("id-ops", "EX-0", { category: "started" }));
  assert.ok(newlyBlocked.ok);
  assert.equal(newlyBlocked.value.variant, "refused");
  assert.equal(newlyBlocked.value.reason, "blocked_ticket:EX-0");

  const unknownRel = await check(
    makeIssue("id-1", "EX-1", {
      relations: [{ id: "u", direction: "forward", type: "unknown", issueId: "id-1", relatedIssueId: "id-9" }],
    }),
  );
  assert.ok(unknownRel.ok);
  assert.equal(unknownRel.value.variant, "refused");
  assert.equal(unknownRel.value.reason, "unknown_relation");

  const renamedEndedTry = await check(makeIssue("id-1", "EX-1"), undefined, new Map([["id-1", "failed"]]));
  assert.ok(renamedEndedTry.ok);
  assert.equal(renamedEndedTry.value.variant, "refused");
  assert.equal(renamedEndedTry.value.reason, "ended_try");

  assert.deepEqual(await check(withBlocker, { error: "timeout" }), { ok: false, error: "timeout" });
});

// Why: incomplete or stale queues and unsupported work types must stop selection without launching connector reads.
test("selectReadyTicket checks work type, completeness and freshness before reading any issue", async () => {
  const queue: TicketList = {
    complete: true,
    backlog: { count: 0, complete: true },
    tickets: [
      {
        key: "EX-1",
        title: "Candidate",
        url: "https://tracker.example/EX-1",
        state: "unstarted",
        priority: "urgent",
        createdAt: "2026-01-02T03:04:05.000Z",
        ready: true,
        dependsOn: [],
      },
    ],
  };
  const neverRead = {
    async getIssue(): Promise<never> {
      return assert.fail("unexpected getIssue call");
    },
  };

  const incomplete = await selectReadyTicket({
    reader: neverRead,
    project,
    workType: entry,
    queue: { ...queue, complete: false },
  });
  assert.ok(incomplete.ok);
  assert.deepEqual(incomplete.value.variant, "none");
  assert.equal(incomplete.value.reason, "incomplete_queue");

  const stale = await selectReadyTicket({
    reader: neverRead,
    project,
    workType: entry,
    queue,
    current: false,
  });
  assert.ok(stale.ok);
  assert.equal(stale.value.variant, "none");
  assert.equal(stale.value.reason, "stale_queue");

  const unsupported: WorkTypePackEntry = {
    ...entry,
    stageBindings: entry.stageBindings.map((b) => ({ ...b, parallelism: "fan_out" })),
  };
  const badType = await selectReadyTicket({ reader: neverRead, project, workType: unsupported, queue });
  assert.equal(badType.ok, false);
  assert.match(badType.error, /^unsupported_work_type:/);
});

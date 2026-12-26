import assert from "node:assert/strict";
import test from "node:test";
import { validateProjectId, type WorkTypePackEntry } from "@acharapakha/factory-contracts";
import type { QueueTicket, WorkSourceIssue } from "@acharapakha/factory-ports/work-source";
import { type ReadyTicketQuery, readQueue, selectReadyTicket } from "../src/api/index.ts";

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

type Reader = ReadyTicketQuery["reader"];
const queued = (number: number, dependsOn: QueueTicket["dependsOn"] = []): QueueTicket => ({
  key: `EX-${number}`,
  sourceId: `issue-${number}`,
  title: "Work",
  url: `https://tracker.example/EX-${number}`,
  category: "unstarted",
  priority: 1,
  createdAtMs: number,
  dependsOn,
});
const dep = (number: number) => ({ key: `EX-${number}`, sourceId: `issue-${number}`, state: "closed" as const });
const edge = (number: number, type: "blocks" | "unknown" = "blocks") => ({
  id: `edge-${number}`,
  direction: "inverse" as const,
  type,
  issueId: `issue-${number}`,
  relatedIssueId: "issue-1",
});
const candidate = makeIssue("issue-1", "EX-1", { relations: [edge(3), edge(4)] });
const second = makeIssue("issue-2", "EX-2");
const firstBlocker = makeIssue("issue-3", "EX-3", { category: "completed" });
const lastBlocker = makeIssue("issue-4", "EX-4", { category: "completed" });
const queue =
  (tickets: readonly QueueTicket[], complete = true): Reader["listQueue"] =>
  async () => ({ ok: true, value: { tickets, complete, backlog: { count: 0, complete: true } } });

test("choice reads the tracker anew, even when a display has an earlier answer", async () => {
  let listQueue = queue([queued(2)]);
  const reader: Reader = {
    listQueue: () => listQueue(),
    getIssues: async (ids) => {
      assert.deepEqual(ids, ["issue-1"]);
      return { ok: true, value: [makeIssue("issue-1", "EX-1")] };
    },
  };
  const display = await readQueue(reader);
  assert(display.ok);
  assert.equal(display.value.tickets[0]?.key, "EX-2");
  const choose = () => selectReadyTicket({ reader, project, workType: entry });
  listQueue = async () => ({ ok: false, error: { kind: "timeout", timeoutMs: 1, operation: "listQueue" } });
  assert.deepEqual(await choose(), { ok: false, error: "timeout" });
  listQueue = queue([queued(2)], false);
  assert.deepEqual(await choose(), { ok: true, value: { variant: "none", reason: "incomplete_queue" } });
  listQueue = queue([queued(2), queued(1)]);
  const choice = await choose();
  assert(choice.ok && choice.value.variant === "ready");
  assert.equal(choice.value.key, "EX-1");
});

test("choice reads the selected ticket and every blocker together before building the start", async () => {
  const calls: (readonly string[])[] = [];
  const choice = await selectReadyTicket({
    project,
    workType: entry,
    reader: {
      listQueue: queue([queued(2), queued(1, [dep(3), dep(4)])]),
      async getIssues(ids) {
        calls.push(ids);
        return { ok: true, value: [lastBlocker, candidate, firstBlocker] };
      },
    },
  });
  assert(choice.ok && choice.value.variant === "ready");
  assert.equal(choice.value.start.intake.sourceObjectId, "issue-1");
  assert.equal(choice.value.ticket.sourceRevision, candidate.sourceRevision);
  assert.deepEqual(calls, [["issue-1", "issue-3", "issue-4"]]);
});

const changed = (more: Partial<WorkSourceIssue>) => [{ ...candidate, ...more }, firstBlocker, lastBlocker];
const cases: Readonly<Record<string, Awaited<ReturnType<Reader["getIssues"]>>>> = {
  "a removed edge": { ok: true, value: changed({ relations: [edge(4)] }) },
  "a new edge": { ok: true, value: changed({ relations: [...candidate.relations, edge(5)] }) },
  "an unknown edge": { ok: true, value: changed({ relations: [...candidate.relations, edge(5, "unknown")] }) },
  "a blocker without revision evidence": {
    ok: true,
    value: [candidate, { ...firstBlocker, sourceRevision: "" }, lastBlocker],
  },
  "a missing blocker": { ok: true, value: [candidate, lastBlocker] },
  "a renamed blocker": { ok: true, value: [candidate, { ...firstBlocker, identifier: "EX-9" }, lastBlocker] },
  "a reopened blocker": { ok: true, value: [candidate, { ...firstBlocker, state: second.state }, lastBlocker] },
  "a blocker outside the team": { ok: true, value: [candidate, { ...firstBlocker, teamId: "other" }, lastBlocker] },
  "a blocker the tracker cannot find": { ok: false, error: { kind: "not_found", id: "issue-3", resource: "issue" } },
};
for (const [reason, reply] of Object.entries(cases)) {
  test(`choice skips a ticket with ${reason} and tries the next ticket`, async () => {
    const choice = await selectReadyTicket({
      project,
      workType: entry,
      reader: {
        listQueue: queue([queued(2), queued(1, [dep(3), dep(4)])]),
        getIssues: async ([id]) => (id === "issue-1" ? reply : { ok: true, value: [second] }),
      },
    });
    assert(choice.ok && choice.value.variant === "ready", JSON.stringify(choice));
    assert.equal(choice.value.key, "EX-2");
  });
}

test("choice stops on tracker failure and skips conflicting local aliases before a tracker read", async () => {
  const listQueue = queue([queued(1, [dep(3), dep(4)]), queued(2)]);
  const outage = { kind: "rate_limited", retryAfterMs: 50 } as const;
  const calls: string[] = [];
  const reader: Reader = {
    listQueue,
    async getIssues(ids) {
      calls.push(...ids);
      return ids.includes("issue-1") ? { ok: false, error: outage } : { ok: true, value: [second] };
    },
  };
  assert.deepEqual(await selectReadyTicket({ reader, project, workType: entry }), { ok: false, error: "rate_limited" });
  assert.deepEqual(calls.splice(0), ["issue-1", "issue-3", "issue-4"]);

  const local = new Map([
    ["EX-3", "completed"],
    ["issue-3", "working"],
  ] as const);
  const choice = await selectReadyTicket({ reader, project, workType: entry, local });
  assert(choice.ok && choice.value.variant === "ready");
  assert.equal(choice.value.key, "EX-2");
  assert.deepEqual(calls, ["issue-2"]);
});

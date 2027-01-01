import { describe, expect, it } from "bun:test";
import type { IssueFacts, QueueTicket } from "@acharapakha/factory-ports/work-source";
import { type ReadyTicketQuery, readQueue, selectReadyTicket } from "../src/api/index.ts";
import { ticketEntry as entry, ticketProject as project } from "./project.ts";

function makeIssue(id: string, identifier: string, more: Partial<IssueFacts> = {}): IssueFacts {
  return {
    id,
    identifier,
    teamId: "team",
    category: "unstarted",
    archived: false,
    sourceRevision: "rev-1",
    relations: [],
    ...more,
  };
}

type Reader = ReadyTicketQuery["reader"];
const queued = (number: number, dependsOn: QueueTicket["dependsOn"] = []): QueueTicket => ({
  key: `EX-${number}`,
  sourceId: `issue-${number}`,
  sourceRevision: "rev-1",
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

const changed = (more: Partial<IssueFacts>) => [{ ...candidate, ...more }, firstBlocker, lastBlocker];
const cases: Readonly<Record<string, Awaited<ReturnType<Reader["getIssueFacts"]>>>> = {
  "a different revision than the queue listed": { ok: true, value: changed({ sourceRevision: "rev-2" }) },
  "a removed edge": { ok: true, value: changed({ relations: [edge(4)] }) },
  "a new edge": { ok: true, value: changed({ relations: [...candidate.relations, edge(5)] }) },
  "an unknown edge": { ok: true, value: changed({ relations: [...candidate.relations, edge(5, "unknown")] }) },
  "a blocker without revision evidence": {
    ok: true,
    value: [candidate, { ...firstBlocker, sourceRevision: "" }, lastBlocker],
  },
  "a missing blocker": { ok: true, value: [candidate, lastBlocker] },
  "a renamed blocker": { ok: true, value: [candidate, { ...firstBlocker, identifier: "EX-9" }, lastBlocker] },
  "a reopened blocker": { ok: true, value: [candidate, { ...firstBlocker, category: second.category }, lastBlocker] },
  "a blocker outside the team on a scoped-only reader": {
    ok: true,
    value: [candidate, { ...firstBlocker, teamId: "other" }, lastBlocker],
  },
  "a blocker the tracker cannot find": { ok: false, error: { kind: "not_found", id: "issue-3", resource: "issue" } },
};

describe("readiness", () => {
  it("can start after a completed cross-team blocker and shows an unreadable blocker as waiting", async () => {
    let readable = true;
    const reader = {
      instanceId: project.connectorInstanceId,
      listQueue: queue([queued(1, [dep(3), dep(4)])]),
      getIssueFacts: async () => ({ ok: true as const, value: [candidate] }),
      getBlockerStates: async () => ({
        ok: true as const,
        value: [
          { id: firstBlocker.id, identifier: firstBlocker.identifier, completed: true },
          ...(readable ? [{ id: lastBlocker.id, identifier: lastBlocker.identifier, completed: true }] : []),
        ],
      }),
    };
    const choose = () => selectReadyTicket({ reader, project, workType: entry });
    const display = () => readQueue(reader, undefined, { reader, project });
    expect(await choose()).toMatchObject({
      ok: true,
      value: { variant: "ready", start: { intake: { sourceObjectId: candidate.id } } },
    });
    expect(await display()).toMatchObject({ value: { list: { tickets: [{ ready: true }] } } });
    readable = false;
    expect(await choose()).toMatchObject({ value: { variant: "none", reason: "candidate_unconfirmed" } });
    const waiting = await display();
    if (!waiting.ok) expect.unreachable();
    expect(waiting.value.list.tickets[0]).toMatchObject({
      ready: false,
      dependsOn: [
        { key: "EX-3", state: "closed" },
        { key: "EX-4", state: "unknown", reason: "not_readable" },
      ],
    });
  });

  it("reports candidate changes and tracker failures without changing the displayed blocker status", async () => {
    let reply: Awaited<ReturnType<Reader["getIssueFacts"]>> = {
      ok: true,
      value: changed({ sourceRevision: "rev-2" }),
    };
    const reader: Reader = {
      instanceId: project.connectorInstanceId,
      listQueue: queue([queued(1, [dep(3), dep(4)])]),
      getIssueFacts: async () => reply,
    };
    const display = () => readQueue(reader, undefined, { reader, project });
    const check = (readinessReason: string) => ({
      value: {
        list: {
          tickets: [
            {
              ready: false,
              readinessReason,
              dependsOn: [
                { key: "EX-3", state: "closed" },
                { key: "EX-4", state: "closed" },
              ],
            },
          ],
        },
      },
    });
    expect(await display()).toMatchObject(check("candidate_changed"));
    reply = { ok: false, error: { kind: "timeout", timeoutMs: 1, operation: "getIssueFacts" } };
    expect(await display()).toMatchObject(check("tracker_unavailable"));
  });

  it("choice reads the tracker anew, even when a display has an earlier answer", async () => {
    let listQueue = queue([queued(2)]);
    const reader: Reader = {
      instanceId: "tracker",
      listQueue: () => listQueue(),
      getIssueFacts: async (ids) => {
        expect(ids).toStrictEqual(["issue-1"]);
        return { ok: true, value: [makeIssue("issue-1", "EX-1")] };
      },
    };
    const display = await readQueue(reader);
    if (!display.ok) expect.unreachable();
    if (display.value.list.tickets[0]?.key !== "EX-2") expect.unreachable();
    const choose = () => selectReadyTicket({ reader, project, workType: entry });
    listQueue = async () => ({ ok: false, error: { kind: "timeout", timeoutMs: 1, operation: "listQueue" } });
    expect(await choose()).toStrictEqual({ ok: false, error: "timeout" });
    listQueue = queue([queued(2)], false);
    expect(await choose()).toStrictEqual({ ok: true, value: { variant: "none", reason: "incomplete_queue" } });
    listQueue = queue([queued(2), queued(1)]);
    const choice = await choose();
    if (!(choice.ok && choice.value.variant === "ready")) expect.unreachable();
    if (choice.value.key !== "EX-1") expect.unreachable();
  });

  it("choice reads the selected ticket and every blocker together before building the start", async () => {
    const calls: (readonly string[])[] = [];
    const choice = await selectReadyTicket({
      project,
      workType: entry,
      reader: {
        instanceId: "tracker",
        listQueue: queue([queued(2), queued(1, [dep(3), dep(4)])]),
        async getIssueFacts(ids) {
          calls.push(ids);
          return { ok: true, value: [lastBlocker, candidate, firstBlocker] };
        },
      },
    });
    if (!(choice.ok && choice.value.variant === "ready")) expect.unreachable();
    if (choice.value.start.intake.sourceObjectId !== "issue-1") expect.unreachable();
    expect(choice.value.ticket.sourceRevision).toBe(candidate.sourceRevision);
    expect(calls).toStrictEqual([["issue-1", "issue-3", "issue-4"]]);
  });

  for (const [reason, reply] of Object.entries(cases)) {
    it(`choice skips a ticket with ${reason} and tries the next ticket`, async () => {
      const choice = await selectReadyTicket({
        project,
        workType: entry,
        reader: {
          instanceId: "tracker",
          listQueue: queue([queued(2), queued(1, [dep(3), dep(4)])]),
          getIssueFacts: async ([id]) => (id === "issue-1" ? reply : { ok: true, value: [second] }),
        },
      });
      if (!(choice.ok && choice.value.variant === "ready")) expect.unreachable(JSON.stringify(choice));
      if (choice.value.key !== "EX-2") expect.unreachable();
    });
  }

  it("a queue whose ready tickets all fail the check says so, unlike one with nothing ready", async () => {
    const choose = (tickets: Parameters<typeof queue>[0]) =>
      selectReadyTicket({
        project,
        workType: entry,
        reader: {
          instanceId: "tracker",
          listQueue: queue(tickets),
          getIssueFacts: async () => ({ ok: true, value: [] }),
        },
      });
    const none = (reason: string) => ({ ok: true, value: { variant: "none", reason } });
    expect<unknown>(await choose([queued(1)])).toStrictEqual(none("candidate_unconfirmed"));
    expect<unknown>(await choose([])).toStrictEqual(none("no_eligible_candidate"));
  });

  it("choice stops on tracker failure and skips conflicting local aliases before a tracker read", async () => {
    const listQueue = queue([queued(1, [dep(3), dep(4)]), queued(2)]);
    const outage = { kind: "rate_limited", retryAfterMs: 50 } as const;
    const calls: string[] = [];
    const reader: Reader = {
      instanceId: "tracker",
      listQueue,
      async getIssueFacts(ids) {
        calls.push(...ids);
        return ids.includes("issue-1") ? { ok: false, error: outage } : { ok: true, value: [second] };
      },
    };
    expect(await selectReadyTicket({ reader, project, workType: entry })).toStrictEqual({
      ok: false,
      error: "rate_limited",
    });
    expect(calls.splice(0)).toStrictEqual(["issue-1", "issue-3", "issue-4"]);

    for (const n of [1, 3]) {
      for (const [byId, byKey] of [
        ["working", "completed"],
        ["completed", "working"],
      ] as const) {
        const local = new Map([
          [`issue-${n}`, byId],
          [`EX-${n}`, byKey],
        ]);
        const choice = await selectReadyTicket({ reader, project, workType: entry, local });
        if (!(choice.ok && choice.value.variant === "ready")) expect.unreachable();
        if (choice.value.key !== "EX-2") expect.unreachable();
        expect(calls.splice(0)).toStrictEqual(["issue-2"]);
      }
    }
  });

  it("bad queue identities end the choice before a lower ticket can win", async () => {
    const { sourceId: _id, ...missing } = queued(1);
    const { sourceRevision: _revision, ...unversioned } = queued(1);
    for (const first of [
      unversioned,
      missing,
      { ...missing, priority: 0 },
      { ...queued(1), sourceId: " " },
      queued(1, [{ key: "EX-3", state: "closed" }]),
      queued(1, [{ ...dep(3), sourceId: "" }]),
      queued(1, [dep(3), dep(3)]),
      queued(1, [{ ...dep(3), sourceId: "issue-2" }]),
      queued(1, [dep(2)]),
      queued(1, [{ ...dep(2), sourceId: "other", state: "open" }]),
      { ...queued(1), sourceId: "issue-2" },
    ]) {
      const reader: Reader = {
        instanceId: "tracker",
        listQueue: queue([first, queued(2)]),
        getIssueFacts: async () => expect.unreachable("checked a ticket in an invalid queue"),
      };
      expect(await selectReadyTicket({ reader, project, workType: entry })).toStrictEqual({
        ok: false,
        error: "malformed_payload",
      });
    }
  });

  it("automatic choice refuses a kind that can't run", async () => {
    const reader: Reader = {
      instanceId: "tracker",
      listQueue: queue([queued(2)]),
      getIssueFacts: async () => ({ ok: true, value: [second] }),
    };
    const workType = { ...entry, stageBindings: entry.stageBindings.map((b) => ({ ...b, gates: [] })) };
    const choice = await selectReadyTicket({ reader, project, workType });
    expect(choice).toStrictEqual({ ok: false, error: "unsupported_work_type" });
  });

  it("a connector from another instance ends the choice", async () => {
    const reader: Reader = {
      instanceId: "tracker",
      listQueue: queue([queued(1), queued(2)]),
      getIssueFacts: async () => ({ ok: true, value: [second] }),
    };
    const outside = { ...project, connectorInstanceId: "other" };
    expect(await selectReadyTicket({ reader, project: outside, workType: entry })).toStrictEqual({
      ok: false,
      error: "invalid_source",
    });
  });

  it("bad or repeated source IDs in a successful tracker answer end the choice", async () => {
    for (const id of ["", "issue-1"]) {
      const reader: Reader = {
        instanceId: "tracker",
        listQueue: queue([queued(1, [dep(3), dep(4)]), queued(2)]),
        getIssueFacts: async () => ({ ok: true, value: [candidate, { ...firstBlocker, id }, lastBlocker] }),
      };
      expect(await selectReadyTicket({ reader, project, workType: entry })).toStrictEqual({
        ok: false,
        error: "malformed_payload",
      });
    }
  });
});

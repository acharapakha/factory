// Creating the tickets of a checked list: once for each key, also after a stop, a lost answer or a person's change.

import { afterAll, describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type CreateTicketsInput,
  type CreateTicketsResult,
  createTickets,
  linearAgentWorkSource,
  readTicketList,
} from "@acharapakha/factory-connectors/linear-agent";
import type { RenderedCreateIssueFields, WorkSource } from "@acharapakha/factory-ports/work-source";
import { agentOptions, FakeLinear, TEAM } from "./fake-agent.ts";

const KEYS = ["read", "write", "show"];
const PLAN = "item-research-1";
const PREFIX = `p${createHash("sha256").update(PLAN).digest("hex").slice(0, 16)}.`;
const BACKLOG = `${TEAM.slice(-2)}-backlog`;

const list = readTicketList(
  [
    "```json",
    JSON.stringify({
      version: 1,
      tickets: KEYS.map((key) => ({
        key,
        title: `Ticket ${key}`,
        today: "Nothing.",
        after: "Something.",
        files: [`src/${key}.ts`],
        checks: [{ text: "It works" }],
        blockedBy: [],
      })),
    }),
    "```",
  ].join("\n"),
);
if (!list.ok) expect.unreachable(JSON.stringify(list));
const { tickets } = list;

const root = mkdtempSync(join(tmpdir(), "create-tickets-"));

function open() {
  const fake = new FakeLinear();
  const source = linearAgentWorkSource(agentOptions(fake));
  const journalFile = join(mkdtempSync(join(root, "run-")), "journal.json");
  const run = (
    more: Partial<Pick<CreateTicketsInput, "source" | "retry" | "projectId" | "recovery" | "tickets">> = {},
  ) => createTickets({ source, teamId: TEAM, planId: PLAN, tickets, journalFile, ...more });
  /** The journal, with a word in place of each digest. */
  const journal = (): unknown =>
    JSON.parse(readFileSync(journalFile, "utf8"), (_, value) => (/^[0-9a-f]{64}$/.test(value) ? "digest" : value));
  const issueOf = (key: string) => {
    const issue = [...fake.issues.values()].find(({ description }) =>
      description.includes(`factory:key=${PREFIX}${key} `),
    );
    if (!(issue !== undefined)) expect.unreachable(`no ticket for ${key}`);
    return issue;
  };
  return { fake, source, journalFile, run, journal, issueOf };
}
const digests = (keys: readonly string[]) => Object.fromEntries(keys.map((key) => [key, "digest"]));
function stopped(result: CreateTicketsResult) {
  if (result.ok) expect.unreachable(JSON.stringify(result));
  expect(result.reason).not.toMatch(/\n/);
  return result;
}

/** Creates each ticket, then answers for the one of `write` as the connector does when it can't confirm the text. */
function unconfirmed(source: WorkSource, afterwards: (issueId: string) => void): WorkSource {
  return {
    ...source,
    async createIssue(input) {
      const result = await source.createIssue(input);
      const fields = input.rendered.renderedFields;
      if (!result.ok || fields.kind !== "create_issue" || fields.title !== "Ticket write") return result;
      afterwards(result.value.issueId);
      return { ok: false, error: { kind: "ambiguous_uncertain", operation: "createIssue", reason: "other text" } };
    },
  };
}

describe("create tickets", () => {
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it("retries a create that was refused before dispatch", async () => {
    const { fake, source, run } = open();
    let first = true;
    const tracker: WorkSource = {
      ...source,
      async createIssue(input) {
        if (!first) return source.createIssue(input);
        first = false;
        return { ok: false, error: { kind: "unavailable", statusCode: null, reason: "queue closed", notSent: true } };
      },
    };
    const recovery = { now: () => 0 };
    expect(stopped(await run({ source: tracker, recovery })).reason).toContain("queue closed");
    expect(fake.issues.size).toBe(0);
    expect((await run({ source: tracker, recovery })).ok).toBe(true);
    expect(fake.issues.size).toBe(3);
  });

  it("retries when the connector gate rejects changed create arguments", async () => {
    const { fake, run } = open();
    fake.attempts = (given) =>
      given.tool === "CreateIssue" ? [{ ...given, args: { title: "Changed title" } }, given] : [given];
    const recovery = { now: () => 0 };
    const refusal = stopped(await run({ recovery }));
    expect(refusal.reason).toContain("arguments changed before dispatch");
    expect(refusal.recovery?.action).toBe("retry");
    expect(fake.issues.size).toBe(0);
    fake.attempts = null;
    expect((await run({ recovery })).ok).toBe(true);
    expect(fake.issues.size).toBe(3);
  });

  it("stops automatic pre-dispatch retries after three refusals", async () => {
    const { source, run } = open();
    let writes = 0;
    const tracker: WorkSource = {
      ...source,
      async createIssue() {
        writes += 1;
        return { ok: false, error: { kind: "malformed_payload", reason: "changed before dispatch", notSent: true } };
      },
    };
    const again = () => run({ source: tracker, recovery: { now: () => 0 } });
    expect(stopped(await again()).recovery?.action).toBe("retry");
    expect(stopped(await again()).recovery?.action).toBe("retry");
    expect(stopped(await again()).recovery?.action).toBe("confirm_absent");
    expect(stopped(await again()).recovery?.action).toBe("confirm_absent");
    expect(writes).toBe(3);
  });

  it.each(["empty", "failed", "incomplete", "found"] as const)(
    "reconciles an unclear create with a final marker search (%s)",
    async (finalSearch) => {
      const { fake, source, run } = open();
      expect(source.capabilities().clientSuppliedIds).toBe(false);
      let now = 0;
      let writes = 0;
      let finalLook = false;
      const tracker: WorkSource = {
        ...source,
        async createIssue(input) {
          expect(input.clientIssueId).toBeUndefined();
          if (++writes === 2 || finalSearch === "found") expect((await source.createIssue(input)).ok).toBe(true);
          return { ok: false, error: { kind: "ambiguous_uncertain", operation: "createIssue", reason: "lost reply" } };
        },
        async listIssues(query) {
          const page = await source.listIssues(query);
          if (!page.ok) return page;
          if (query.markerPrefix === `${PREFIX}read`) {
            finalLook = true;
            if (finalSearch === "failed")
              return { ok: false, error: { kind: "timeout", operation: "listIssues", timeoutMs: 1 } };
            if (finalSearch === "incomplete")
              return { ok: true, value: { issues: [], endCursor: null, hasNextPage: true } };
            return page;
          }
          return { ok: true, value: { ...page.value, issues: [] } };
        },
      };
      const again = () => run({ source: tracker, tickets: tickets.slice(0, 1), recovery: { now: () => now } });
      expect(stopped(await again()).recovery?.action).toBe("search");
      expect(stopped(await again()).recovery?.action).toBe("search");
      now = 60_000;
      expect(stopped(await again()).recovery?.action).toBe("search");
      expect(finalLook).toBe(false);
      now = 5 * 60_000;
      const result = await again();
      expect(finalLook).toBe(true);
      if (finalSearch === "found") {
        expect(result.ok).toBe(true);
        expect(result.created.map(({ key }) => key)).toEqual(["read"]);
        expect(writes).toBe(1);
        expect(fake.issues.size).toBe(1);
      } else if (finalSearch === "empty") {
        expect(stopped(result).recovery?.action).toBe("confirm_absent");
        expect(stopped(await again()).recovery?.action).toBe("confirm_absent");
        expect(writes).toBe(2);
        expect(fake.issues.size).toBe(1);
      } else {
        expect(stopped(result).recovery?.action).toBe("search");
        expect(writes).toBe(1);
        expect(fake.issues.size).toBe(0);
      }
    },
  );

  // Why: a second run must find every ticket, or each run would add the whole list again.
  it("three tickets go to the backlog, and a second run writes nothing and returns the same", async () => {
    const { fake, run, journal, issueOf } = open();
    const first = await run();
    if (!first.ok) expect.unreachable(JSON.stringify(first));
    if (fake.issues.size !== 3) expect.unreachable();
    if (fake.mutations !== 3) expect.unreachable();
    expect(first.created).toStrictEqual(
      KEYS.map((key) => ({ key, issueId: issueOf(key).id, identifier: issueOf(key).identifier, differs: [] })),
    );
    if (![...fake.issues.values()].every(({ stateId }) => stateId === BACKLOG)) expect.unreachable();
    const written = {
      planId: PLAN,
      tickets: Object.fromEntries(KEYS.map((key) => [key, issueOf(key).id])),
      texts: digests(KEYS),
    };
    expect(journal()).toStrictEqual(written);

    expect(await run()).toStrictEqual(first);
    if (fake.mutations !== 3) expect.unreachable();
    expect(journal()).toStrictEqual(written);
  });

  // Why: a program can end between Linear's write and the journal's, which then only says "intended".
  it("after a stop right behind the first write, the next run ends with one ticket for each key", async () => {
    const { fake, source, run, journal } = open();
    const stopping: WorkSource = {
      ...source,
      async createIssue(input) {
        await source.createIssue(input);
        throw new Error("stopped");
      },
    };
    await expect(run({ source: stopping })).rejects.toThrow(/stopped/);
    expect(journal()).toStrictEqual({ planId: PLAN, tickets: { read: "intended" }, texts: {} });

    const next = await run();
    if (!next.ok) expect.unreachable(JSON.stringify(next));
    expect(next.created.map(({ key }) => key)).toStrictEqual(KEYS);
    if (fake.issues.size !== 3) expect.unreachable();
    if (fake.mutations !== 3) expect.unreachable();
  });

  // Why: an unclear write may have reached Linear, so neither this run nor the next may send it again.
  it("a lost answer ends the run with a reason, and the next run creates no second ticket", async () => {
    const { fake, source, run } = open();
    fake.fault = "post_commit_ambiguous";
    // Linear's search can lag behind the write, so the second look does not show the ticket.
    let looks = 0;
    const lagging: WorkSource = {
      ...source,
      async listIssues(query) {
        looks += 1;
        const page = await source.listIssues(query);
        return looks === 1 || !page.ok ? page : { ok: true, value: { ...page.value, issues: [] } };
      },
    };
    const recovery = { now: () => 0 };
    const lost = stopped(await run({ source: lagging, recovery }));
    if (lost.key !== "read") expect.unreachable();
    expect(lost.reason).toMatch(/ambiguous_uncertain/);
    if (fake.mutations !== 1) expect.unreachable();

    fake.fault = null;
    const next = await run({ recovery });
    if (!next.ok) expect.unreachable(JSON.stringify(next));
    if (fake.issues.size !== 3) expect.unreachable();
    expect<unknown>(fake.mutations).toBe(3);
  });

  // Why: Linear turns some words into links, and a person should not have to run the command again for each such ticket.
  it("a ticket that Linear rewrote counts as created, is named in differs, and the run goes on", async () => {
    const { fake, source, run, journal, issueOf } = open();
    const rewriting = unconfirmed(source, () => {
      const issue = issueOf("write");
      issue.description = `A rewritten text\n\n${issue.description}`;
    });
    const first = await run({ source: rewriting });
    if (!first.ok) expect.unreachable(JSON.stringify(first));
    expect(first.created).toStrictEqual(
      KEYS.map((key) => ({
        key,
        issueId: issueOf(key).id,
        identifier: issueOf(key).identifier,
        differs: key === "write" ? ["description"] : [],
      })),
    );
    if (fake.issues.size !== 3) expect.unreachable();
    if (fake.mutations !== 3) expect.unreachable();
    const written = {
      planId: PLAN,
      tickets: Object.fromEntries(KEYS.map((key) => [key, issueOf(key).id])),
      texts: digests(KEYS),
    };
    expect(journal()).toStrictEqual(written);

    expect(await run({ source: rewriting })).toStrictEqual(first);
    if (fake.mutations !== 3) expect.unreachable();
    expect(journal()).toStrictEqual(written);
  });

  // Why: only exactly one ticket with the marker shows what the write did; anything else needs a person.
  it("an unclear answer stops the run when the second look finds none, two or can't be read", async () => {
    for (const second of ["none", "two", "unreadable"] as const) {
      const { fake, source, run, journal, issueOf } = open();
      const unclear = unconfirmed(source, (issueId) => {
        const { title, description } = issueOf("write");
        if (second === "none") fake.issues.delete(issueId);
        else if (second === "two") fake.addIssue({ teamId: TEAM, title, description });
        else fake.fault = "unavailable";
      });
      const result = stopped(await run({ source: unclear }));
      expect(result.key, second).toBe("write");
      expect(result.reason).toBe(
        "look for the ticket of write in Linear and run again; if there is none, add write to retry " +
          "(ambiguous_uncertain: other text)",
      );
      expect(result.created.map(({ key }) => key)).toStrictEqual(["read"]);
      expect(fake.mutations, second).toBe(2);
      expect(journal()).toStrictEqual({
        planId: PLAN,
        tickets: { read: issueOf("read").id, write: "intended" },
        texts: digests(["read"]),
      });
    }
  });

  // Why: a person's changes are theirs, and the factory only says that the ticket is not as planned.
  it("a ticket that a person edited and archived is kept and named in differs", async () => {
    const { fake, run, issueOf } = open();
    if (!(await run()).ok) expect.unreachable();
    const issue = issueOf("write");
    issue.title = "A person's title";
    issue.description = `A person's text\n\n${issue.description}`;
    issue.stateId = `${TEAM.slice(-2)}-started`;
    issue.archived = true;
    const before = { ...issue };

    const next = await run();
    if (!next.ok) expect.unreachable(JSON.stringify(next));
    expect(next.created.map(({ differs }) => differs)).toStrictEqual([[], ["title", "description"], []]);
    expect(issue).toStrictEqual(before);
    if (fake.mutations !== 3) expect.unreachable();
  });

  // Why: Linear's search can lag behind a write, so a ticket that it does not show may still exist.
  it("a journal entry without a found ticket stops the run without a write until its key is in retry", async () => {
    const { fake, run, issueOf } = open();
    if (!(await run()).ok) expect.unreachable();
    fake.issues.delete(issueOf("write").id);
    fake.issues.delete(issueOf("show").id);

    const halted = stopped(await run());
    if (halted.key !== "write") expect.unreachable();
    expect(halted.reason).toMatch(/write in retry/);
    expect(halted.created.map(({ key }) => key)).toStrictEqual(["read"]);
    if (stopped(await run({ retry: ["write"] })).key !== "show") expect.unreachable();
    if (fake.mutations !== 3) expect.unreachable();

    if (!(await run({ retry: ["write", "show"] })).ok) expect.unreachable();
    if (fake.issues.size !== 3) expect.unreachable();
    expect<unknown>(fake.mutations).toBe(5);
  });

  // Why: without a journal that can be trusted, a run could repeat a write that the search does not show yet.
  it("a broken journal or one of another plan stops the run without a write", async () => {
    const broken = [
      "{",
      "[]",
      "{}",
      `{"planId":"${PLAN}","tickets":{"read":1}}`,
      `{"planId":"${PLAN}","tickets":{},"texts":[]}`,
      `{"planId":"${PLAN}","tickets":{"read":"1"},"texts":{"read":"the text itself"}}`,
      '{"planId":"other","tickets":{}}',
    ];
    for (const content of broken) {
      const { fake, run, journalFile } = open();
      writeFileSync(journalFile, content);
      expect(stopped(await run()).reason).toMatch(/journal/);
      if (fake.mutations !== 0) expect.unreachable();
      expect(readFileSync(journalFile, "utf8")).toBe(content);
    }
  });

  // Why: without a named state Linear would choose one, and a new ticket could look ready to be worked on.
  it("a team without a backlog state stops the run without a write", async () => {
    const { fake, run } = open();
    fake.states.set(
      TEAM,
      (fake.states.get(TEAM) ?? []).filter(({ stateType }) => stateType !== "backlog"),
    );
    expect(stopped(await run()).reason).toMatch(/backlog/);
    if (fake.mutations !== 0) expect.unreachable();
  });

  // Why: with two tickets for one key, the factory cannot know which of them a person means to keep.
  it("two tickets with one key stop the run", async () => {
    const { fake, run, issueOf } = open();
    if (!(await run()).ok) expect.unreachable();
    const { title, description } = issueOf("show");
    fake.addIssue({ teamId: TEAM, title, description });
    if (stopped(await run()).key !== "show") expect.unreachable();
    if (fake.mutations !== 3) expect.unreachable();
  });

  // Why: a ticket on a later page of the list would else be created again.
  it("every page of the list is read", async () => {
    const { fake, source, run } = open();
    const first = await run();
    const paged: WorkSource = { ...source, listIssues: (query) => source.listIssues({ ...query, limit: 1 }) };
    expect(await run({ source: paged })).toStrictEqual(first);
    if (fake.mutations !== 3) expect.unreachable();
  });

  // Why: after a refused write the next tickets may be refused too, or be built before what they wait for.
  it("a refused write ends the run, and the project is part of what is written", async () => {
    const { source, run } = open();
    const sent: RenderedCreateIssueFields[] = [];
    const refusing: WorkSource = {
      ...source,
      async createIssue({ rendered }) {
        if (rendered.renderedFields.kind === "create_issue") sent.push(rendered.renderedFields);
        return { ok: false, error: { kind: "forbidden", reason: "no" } };
      },
    };
    const result = stopped(await run({ source: refusing, projectId: "project-1" }));
    if (result.key !== "read") expect.unreachable();
    expect(result.reason).toMatch(/forbidden: no/);
    expect(sent.map(({ projectId, stateId }) => [projectId, stateId])).toStrictEqual([["project-1", BACKLOG]]);
  });
});

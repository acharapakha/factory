// Setting the order of created tickets: each link once, and no ticket is to do before every link is there.

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { WorkSource } from "@acharapakha/factory-ports/work-source";
import { createTickets } from "../scripts/create.ts";
import { type OrderTicketsInput, type OrderTicketsResult, orderTickets } from "../scripts/order.ts";
import { readTicketList } from "../scripts/ticket-list.ts";
import { linearAgentWorkSource } from "../src/index.ts";
import { agentOptions, FakeLinear, TEAM } from "./fake-agent.ts";

const BLOCKED_BY = { read: [], write: ["read"], show: ["read", "write"] };
const KEYS = Object.keys(BLOCKED_BY);
const state = (category: string) => `${TEAM.slice(-2)}-${category}`;

const list = readTicketList(
  [
    "```json",
    JSON.stringify({
      version: 1,
      tickets: Object.entries(BLOCKED_BY).map(([key, blockedBy]) => ({
        key,
        title: `Ticket ${key}`,
        today: "Nothing.",
        after: "Something.",
        files: [`src/${key}.ts`],
        checks: [{ text: "It works" }],
        blockedBy,
      })),
    }),
    "```",
  ].join("\n"),
);
assert.ok(list.ok, JSON.stringify(list));
const { tickets } = list;

const root = mkdtempSync(join(tmpdir(), "order-tickets-"));
after(() => rmSync(root, { recursive: true, force: true }));

async function open() {
  const fake = new FakeLinear();
  const source = linearAgentWorkSource(agentOptions(fake));
  const journalFile = join(mkdtempSync(join(root, "run-")), "journal.json");
  const result = await createTickets({ source, teamId: TEAM, planId: "item-research-1", tickets, journalFile });
  assert.ok(result.ok, JSON.stringify(result));
  const { created } = result;
  const run = (more: Partial<OrderTicketsInput> = {}) =>
    orderTickets({ source, teamId: TEAM, tickets, created, todo: true, ...more });
  const issueOf = (key: string) => {
    const issue = fake.issues.get(created.find((ticket) => ticket.key === key)?.issueId ?? "");
    assert.ok(issue !== undefined, `no ticket for ${key}`);
    return issue;
  };
  const states = () => KEYS.map((key) => issueOf(key).stateId);
  /** The links as pairs of keys: the blocker, then what it blocks. */
  const links = () => {
    const keyOf = (id: string) => created.find(({ issueId }) => issueId === id)?.key;
    return fake.relations.map(({ source, target, type }) => `${keyOf(source)} ${type} ${keyOf(target)}`);
  };
  // What creating wrote is not counted.
  const before = fake.mutations;
  const writes = () => fake.mutations - before;
  return { fake, source, created, run, issueOf, states, links, writes };
}
function stopped(result: OrderTicketsResult) {
  assert.ok(!result.ok, JSON.stringify(result));
  assert.doesNotMatch(result.reason, /\n/);
  return result;
}
const LINKS = ["read blocks write", "read blocks show", "write blocks show"];
const UNTOUCHED = KEYS.map(() => state("backlog"));

// Why: the factory builds in the order of the links, and a second run must not change what is set.
test("the links have the right direction, all tickets become to do, and a second run writes nothing", async () => {
  const { run, links, states, writes } = await open();
  const first = await run();
  assert.deepEqual(first, { ok: true, links: 3, moved: KEYS, kept: [] });
  assert.deepEqual(links(), LINKS);
  assert.deepEqual(
    states(),
    KEYS.map(() => state("unstarted")),
  );
  assert.equal(writes(), 6);

  assert.deepEqual(await run(), first);
  assert.equal(writes(), 6);
});

// Why: a program can end at any point, and the next run has no memory of what it wrote.
test("after a stop between two links, the next run ends with each link once", async () => {
  const { source, run, links, states } = await open();
  const stopping: WorkSource = {
    ...source,
    async createBlockingRelation(input) {
      await source.createBlockingRelation(input);
      throw new Error("stopped");
    },
  };
  await assert.rejects(run({ source: stopping }), /stopped/);
  assert.deepEqual(links(), LINKS.slice(0, 1));
  assert.deepEqual(states(), UNTOUCHED);

  assert.deepEqual(await run(), { ok: true, links: 3, moved: KEYS, kept: [] });
  assert.deepEqual(links(), LINKS);
});

// Why: a ticket that is to do is started by itself, so it must not be before what it waits for is linked.
test("a failed link ends the run and leaves every state", async () => {
  const { source, run, states } = await open();
  let calls = 0;
  const failing: WorkSource = {
    ...source,
    async createBlockingRelation(input) {
      calls += 1;
      if (calls === 3) return { ok: false, error: { kind: "forbidden", reason: "no\nway" } };
      return source.createBlockingRelation(input);
    },
  };
  const result = stopped(await run({ source: failing }));
  assert.equal(result.key, "show");
  assert.match(result.reason, /forbidden: no way/);
  assert.equal(result.links, 2);
  assert.deepEqual([result.moved, result.kept], [[], []]);
  assert.deepEqual(states(), UNTOUCHED);
});

// Why: the owner may want to look at the order before the factory starts.
test("without todo the tickets are linked and keep their state", async () => {
  const { run, links, states, writes } = await open();
  assert.deepEqual(await run({ todo: false }), { ok: true, links: 3, moved: [], kept: [] });
  assert.deepEqual(links(), LINKS);
  assert.deepEqual(states(), UNTOUCHED);
  assert.equal(writes(), 3);
});

// Why: a link that a person set the other way round says something else than the plan.
test("a link in the other direction ends the run, and the reason names both tickets", async () => {
  const { fake, run, issueOf, states, writes } = await open();
  fake.relations.push({ source: issueOf("write").id, target: issueOf("read").id, type: "blocks" });
  const result = stopped(await run());
  assert.equal(result.key, "write");
  assert.match(result.reason, /read and write are already related in another way/);
  assert.equal(result.links, 0);
  assert.deepEqual(states(), UNTOUCHED);
  assert.equal(writes(), 0);
});

// Why: what a person has decided about a ticket is theirs.
test("a ticket that a person has started, cancelled or archived stays as it is", async () => {
  const changes = [{ stateId: state("started") }, { stateId: state("canceled") }, { archived: true }];
  for (const change of changes) {
    const { run, issueOf } = await open();
    const issue = issueOf("write");
    Object.assign(issue, change);
    const { stateId, archived } = issue;
    assert.deepEqual(await run(), { ok: true, links: 3, moved: ["read", "show"], kept: ["write"] });
    assert.deepEqual([issue.stateId, issue.archived], [stateId, archived]);
  }
});

// Why: a half-made order is worse than none, and both can be seen before the first write.
test("a missing ticket and a team without a to-do state stop the run without a write", async () => {
  const { fake, created, run, writes } = await open();
  // Only as a blocker, then only as a ticket of its own.
  for (const given of [tickets.slice(1), tickets.slice(0, 1)]) {
    const missing = stopped(await run({ tickets: given, created: created.filter(({ key }) => key !== "read") }));
    assert.equal(missing.key, "read");
    assert.match(missing.reason, /read/);
  }

  fake.states.set(
    TEAM,
    (fake.states.get(TEAM) ?? []).filter(({ stateType }) => stateType !== "unstarted"),
  );
  assert.match(stopped(await run()).reason, /to-do state/);
  assert.equal(writes(), 0);
});

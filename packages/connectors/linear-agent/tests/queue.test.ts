// What the port's suite does not cover: long lists, answers that contradict themselves, and what a look costs.

import assert from "node:assert/strict";
import { test } from "node:test";
import { linearAgentWorkSource } from "../src/index.ts";
import { agentOptions, FakeLinear, type Json, TEAM } from "./fake-agent.ts";

const state = (category: string) => `${TEAM.slice(-2)}-${category}`;

function open(todo = 1) {
  const fake = new FakeLinear();
  const source = linearAgentWorkSource(agentOptions(fake));
  const issues = Array.from({ length: todo }, (_, index) =>
    fake.addIssue({ teamId: TEAM, title: `Ticket ${index}`, stateId: state("unstarted") }),
  );
  return { fake, source, issues };
}
async function read(source: ReturnType<typeof open>["source"]) {
  const result = await source.listQueue();
  assert.ok(result.ok, JSON.stringify(result));
  return result.value;
}
const rewrite = (answer: Json, from: string, to: string): Json =>
  JSON.parse(JSON.stringify(answer).replaceAll(from, to));

// Why: a cut list that looks whole hides work, and a list without an end would use up the owner's plan.
test("250 open tickets are read in order in 14 calls including the backlog count", async () => {
  const { fake, source, issues } = open(250);
  const whole = await read(source);
  assert.equal(fake.commands.length, 14);
  assert.deepEqual([whole.tickets.map(({ key }) => key), whole.complete], [issues.map((i) => i.identifier), true]);
  assert.deepEqual(whole.backlog, { count: 0, complete: true });
});

test("501 open tickets stop at 500 and both cut lists say so", async () => {
  const { fake, source } = open(501);
  for (let i = 0; i < 51; i += 1) fake.addIssue({ teamId: TEAM, title: "Later", stateId: state("backlog") });
  const cut = await read(source);
  assert.deepEqual([cut.tickets.length, cut.complete, cut.backlog], [500, false, { count: 50, complete: false }]);
  assert.equal(fake.commands.length, 26);
});

test("the queue gives label names only for complete label lists", async () => {
  const {
    fake,
    source,
    issues: [named, empty, cut],
  } = open(3);
  assert.ok(named && empty && cut);
  fake.labelNames.set("label-1", "Report");
  fake.labelNames.set("label-2", "Needs review");
  named.labelIds = ["label-1", "label-2"];
  cut.labelIds = Array.from({ length: 51 }, (_, index) => `label-${index + 1}`);

  const { tickets, complete } = await read(source);
  const find = (key: string) => tickets.find((ticket) => ticket.key === key) ?? assert.fail("the ticket is missing");
  assert.deepEqual(find(named.identifier).labels, ["Report", "Needs review"]);
  assert.deepEqual(find(empty.identifier).labels, []);
  assert.equal(Object.hasOwn(find(cut.identifier), "labels"), false);
  assert.equal(complete, true);
  assert.equal(fake.commands.length, 2);
});

// Why: a state that Linear leaves out or adds later must not make a ticket look ready.
test("a dependency whose state is missing or new, or that is a duplicate, is unknown", async () => {
  for (const given of ["null", '"paused"', '"duplicate"']) {
    const { fake, source, issues } = open();
    const [issue] = issues;
    const blocker = fake.addIssue({ teamId: TEAM, title: "First", stateId: state("completed") });
    fake.relations.push({ source: blocker.id, target: issue?.id ?? "", type: "blocks" });
    fake.tamper = ({ answer }) => ({ answer: rewrite(answer, '"statusType":"completed"', `"statusType":${given}`) });
    const { tickets } = await read(source);
    assert.deepEqual(tickets[0]?.dependsOn, [{ key: blocker.identifier, sourceId: blocker.id, state: "unknown" }]);
  }
});

// Why: from such an answer nobody can tell what is to do or what waits for what, and a guess would be shown as a fact.
test("an answer that contradicts itself or the question is refused", async () => {
  const wrong: readonly (readonly [string, string])[] = [
    ['"statusType":"unstarted"', '"statusType":"completed"'],
    ['"identifier":"TST-', '"identifier":"no key '],
    ['"direction":"inbound"', '"direction":"outbound"'],
    [
      '"relations":{"page":{"offset":0,"count":1,"totalCount":1,"hasMore":false}',
      '"relations":{"page":{"offset":0,"count":1,"totalCount":2,"hasMore":true}',
    ],
    ["https://linear.app/example/", "https://linear.app/else/"],
  ];
  for (const [from, to] of wrong) {
    const { fake, source, issues } = open(2);
    const [first, second] = issues;
    fake.relations.push({ source: first?.id ?? "", target: second?.id ?? "", type: "blocks" });
    fake.tamper = ({ answer }) => ({ answer: rewrite(answer, from, to) });
    assert.equal((await source.listQueue()).ok, false, to);
  }

  const {
    fake,
    source,
    issues: [first, second],
  } = open(2);
  assert(first && second);
  fake.relations.push({ source: first.id, target: second.id, type: "blocks" });
  fake.tamper = ({ answer }) => ({
    answer: rewrite(answer, `"issue":{"id":"${first.id}"`, `"issue":{"id":"${second.id}"`),
  });
  const result = await source.listQueue();
  assert(!result.ok);
  assert.equal(result.error.kind, "malformed_payload");
});

// Why: a ticket that is closed or comes back between two pages can push another one out of the list unseen.
test("a list that moves once is read again from the start", async () => {
  for (const change of ["closed", "came back", "both"]) {
    const { fake, source, issues } = open(45);
    const [first] = issues;
    // With the first ticket closed, the 21st is last on page one.
    const last = issues[20];
    assert.ok(first && last);
    if (change !== "closed") first.stateId = state("completed");
    fake.tamper = ({ calledArgs, answer }) => {
      if (JSON.stringify(calledArgs).includes('"skip":0') && JSON.stringify(calledArgs).includes("unstarted")) {
        first.stateId = state(change === "closed" ? "completed" : "unstarted");
        if (change === "both") last.stateId = state("completed");
      }
      return { answer };
    };
    const { tickets, complete } = await read(source);
    assert.equal(complete, true, change);
    const expected = issues.filter((issue) => issue.stateId === state("unstarted"));
    assert.deepEqual(
      tickets.map(({ key }) => key),
      expected.map((i) => i.identifier),
      change,
    );
    assert.equal(fake.commands.length, 6); // Two pages, three on the second read and one count.
  }
});

test("a list that moves twice finishes the second read without duplicates and stays incomplete", async () => {
  const { fake, source, issues } = open(45);
  const [first] = issues;
  assert.ok(first);
  fake.tamper = ({ calledArgs }) => {
    if (JSON.stringify(calledArgs).includes('"skip":0') && JSON.stringify(calledArgs).includes("unstarted"))
      first.stateId = first.stateId === state("unstarted") ? state("completed") : state("unstarted");
    return {};
  };
  const { tickets, complete } = await read(source);
  assert.equal(complete, false);
  assert.deepEqual(
    tickets.map(({ key }) => key),
    issues.slice(1).map((i) => i.identifier),
  );
  assert.equal(fake.commands.length, 6);
});

// Why: each of these once made a ticket look ready although something open or unclear stands before it.
test("a ticket waits for all that any ticket of the list says", async () => {
  const cases: readonly (readonly [string, (answer: Json) => Json, string])[] = [
    [
      "closed only in the relation",
      (answer) =>
        rewrite(rewrite(answer, '"statusType":"unstarted"}}', '"statusType":"completed"}}'), '"blocks"', '"related"'),
      "open",
    ],
    ["named only by the ticket before it", (answer) => rewrite(answer, '"blockedBy"', '"related"'), "open"],
    [
      "a relation with a new name",
      (answer) => rewrite(rewrite(answer, '"blockedBy"', '"blocked_by"'), '"blocks"', '"related"'),
      "unknown",
    ],
  ];
  for (const [name, change, expected] of cases) {
    const { fake, source, issues } = open(2);
    const [first, second] = issues;
    fake.relations.push({ source: first?.id ?? "", target: second?.id ?? "", type: "blocks" });
    fake.tamper = ({ answer }) => ({ answer: change(answer) });
    const { tickets } = await read(source);
    assert.deepEqual(
      tickets.map(({ dependsOn }) => dependsOn),
      [[], [{ key: first?.identifier, sourceId: first?.id, state: expected }]],
      name,
    );
  }
});

// Why: the next question would start while the rest of the last one still runs, and both would use the owner's plan.
test("a failed look ends only when all its calls have ended", async () => {
  const { fake, source } = open(45);
  fake.tamper = ({ answer }) => ({ answer: JSON.stringify(answer).includes('"title"') ? answer : null });
  const result = await source.listQueue();
  assert(!result.ok);
  assert.equal(result.error.kind, "malformed_payload");
  assert.equal(fake.commands.length, 3);
});

test("the queue reports the same ticket revision as a fresh read after an edit", async () => {
  const {
    source,
    issues: [issue],
  } = open();
  assert(issue);
  issue.updatedAt += 1000;
  const { tickets } = await read(source);
  const batch = await source.getIssueFacts([issue.id]);
  assert(batch.ok);
  assert.equal(tickets[0]?.sourceRevision, batch.value[0]?.sourceRevision);
});

test("unrecognized relation names stay unknown on the final read", async () => {
  const {
    fake,
    source,
    issues: [first, second],
  } = open(2);
  assert(first && second);
  fake.relations.push({ source: first.id, target: second.id, type: "constructor" });
  const batch = await source.getIssueFacts([first.id]);
  assert(batch.ok);
  assert.equal(batch.value[0]?.relations[0]?.type, "unknown");
});

test("the queue and one batch read bind candidates and blockers to the same source IDs", async () => {
  const {
    fake,
    source,
    issues: [waiting, blocker],
  } = open(2);
  assert(waiting && blocker);
  blocker.stateId = state("completed");
  fake.relations.push({ source: blocker.id, target: waiting.id, type: "blocks" });
  const {
    tickets: [ticket],
  } = await read(source);
  assert.equal(ticket?.sourceId, waiting.id);
  assert.equal(ticket?.dependsOn[0]?.sourceId, blocker.id);

  for (const { id } of [waiting, blocker]) for (let i = 0; i < 51; i++) fake.addComment(id, "Long discussion");
  const before = fake.commands.length;
  const batch = await source.getIssueFacts([waiting.id, blocker.id]);
  assert(batch.ok);
  assert.deepEqual(
    batch.value.map(({ id, category }) => [id, category]),
    [
      [waiting.id, "unstarted"],
      [blocker.id, "completed"],
    ],
  );
  assert.equal(fake.commands.length - before, 1);
  assert.doesNotMatch(fake.commands[before]?.input ?? "", /"comments"|"title"|"description"/);
  assert.equal(batch.value[0]?.relations[0]?.issueId, blocker.id);
});

test("the queue refuses malformed source IDs on tickets and their dependencies", async () => {
  const {
    fake,
    source,
    issues: [waiting],
  } = open();
  assert(waiting);
  const blocker = fake.addIssue({ teamId: TEAM, title: "First", stateId: state("completed") });
  for (const [id, type] of [
    [waiting.id, "blocks"],
    [blocker.id, "blocks"],
    [blocker.id, "related"],
  ] as const) {
    fake.relations.splice(0, 1, { source: blocker.id, target: waiting.id, type });
    fake.tamper = ({ answer }) => ({ answer: rewrite(answer, id, " ") });
    const result = await source.listQueue();
    assert(!result.ok);
    assert.equal(result.error.kind, "malformed_payload");
  }
});

test("an empty or ambiguous request never reaches the tracker", async () => {
  const { fake, source } = open();
  for (const ids of [[], ["one", ""], ["one", "one"]]) {
    const read = await source.getIssueFacts(ids);
    assert(!read.ok);
    assert.equal(read.error.kind, "invalid_input");
  }
  assert.equal(fake.commands.length, 0);
});

test("a repeated answer is malformed and an out-of-team batch ends without reading comments", async () => {
  const {
    fake,
    source,
    issues: [first, second],
  } = open(2);
  assert(first && second);
  fake.tamper = ({ answer }) => ({ answer: rewrite(answer, second.id, first.id) });
  const result = await source.getIssueFacts([first.id, second.id]);
  assert(!result.ok);
  assert.equal(result.error.kind, "malformed_payload");
  fake.tamper = () => ({});
  for (let i = 0; i < 51; i++) fake.addComment(first.id, "Discussion");
  second.teamId = "outside";
  const outside = await source.getIssueFacts([first.id, second.id]);
  assert(!outside.ok);
  assert.equal(outside.error.kind, "not_found");
  assert.equal(fake.commands.length, 2);
});

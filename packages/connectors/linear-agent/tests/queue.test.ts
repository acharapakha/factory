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
test("every page is read up to a limit, and a cut list or count says so", async () => {
  const { fake, source, issues } = open(45);
  const whole = await read(source);
  assert.deepEqual([whole.tickets.map(({ key }) => key), whole.complete], [issues.map((i) => i.identifier), true]);
  assert.deepEqual(whole.backlog, { count: 0, complete: true });

  for (let i = 45; i < 101; i += 1) fake.addIssue({ teamId: TEAM, title: "More", stateId: state("unstarted") });
  for (let i = 0; i < 51; i += 1) fake.addIssue({ teamId: TEAM, title: "Later", stateId: state("backlog") });
  const before = fake.commands.length;
  const cut = await read(source);
  assert.deepEqual([cut.tickets.length, cut.complete, cut.backlog], [100, false, { count: 50, complete: false }]);
  assert.equal(fake.commands.length - before, 6);
});

// Why: a state that Linear leaves out or adds later must not make a ticket look ready.
test("a dependency whose state is missing or new is unknown", async () => {
  for (const given of ["null", '"paused"']) {
    const { fake, source, issues } = open();
    const [issue] = issues;
    const blocker = fake.addIssue({ teamId: TEAM, title: "First", stateId: state("completed") });
    fake.relations.push({ source: blocker.id, target: issue?.id ?? "", type: "blocks" });
    fake.tamper = ({ answer }) => ({ answer: rewrite(answer, '"statusType":"completed"', `"statusType":${given}`) });
    const { tickets } = await read(source);
    assert.deepEqual(tickets[0]?.dependsOn, [{ key: blocker.identifier, state: "unknown" }]);
  }
});

// Why: from such an answer nobody can tell what is to do or what waits for what, and a guess would be shown as a fact.
test("an answer that contradicts itself or the question is refused", async () => {
  const wrong: readonly (readonly [string, string])[] = [
    ['"statusType":"unstarted"', '"statusType":"completed"'],
    ['"identifier":"TST-', '"identifier":"no key '],
    ['"direction":"inbound"', '"direction":"outbound"'],
    ['"hasMore":false},"items"', '"hasMore":true},"items"'],
    ["https://linear.app/example/", "https://linear.app/else/"],
  ];
  for (const [from, to] of wrong) {
    const { fake, source, issues } = open(2);
    const [first, second] = issues;
    fake.relations.push({ source: first?.id ?? "", target: second?.id ?? "", type: "blocks" });
    fake.tamper = ({ answer }) => ({ answer: rewrite(answer, from, to) });
    assert.equal((await source.listQueue()).ok, false, to);
  }
});

// Why: a ticket that moves between two pages can push another one out of the list unseen.
test("a ticket that comes twice refuses the list", async () => {
  const { fake, source, issues } = open(21);
  const [first] = issues;
  const last = issues.at(-1);
  fake.tamper = ({ answer }) => ({
    answer: rewrite(answer, `"identifier":"${last?.identifier}"`, `"identifier":"${first?.identifier}"`),
  });
  assert.deepEqual(await source.listQueue(), {
    ok: false,
    error: { kind: "malformed_payload", reason: "a ticket came twice" },
  });
});

// What the port's suite does not cover: long lists, answers that contradict themselves, and what a look costs.

import { describe, expect, it } from "bun:test";
import { linearAgentWorkSource } from "@acharapakha/factory-connectors/linear-agent";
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
  if (!result.ok) expect.unreachable(JSON.stringify(result));
  return result.value;
}
const rewrite = (answer: Json, from: string, to: string): Json =>
  JSON.parse(JSON.stringify(answer).replaceAll(from, to));

describe("queue", () => {
  // Why: a cut list that looks whole hides work, and a list without an end would use up the owner's plan.
  it("250 open tickets are read in order in 14 calls including the backlog count", async () => {
    const { fake, source, issues } = open(250);
    const whole = await read(source);
    if (fake.commands.length !== 14) expect.unreachable();
    expect([whole.tickets.map(({ key }) => key), whole.complete]).toStrictEqual([
      issues.map((i) => i.identifier),
      true,
    ]);
    expect(whole.backlog).toStrictEqual({ count: 0, complete: true });
  });

  it("501 open tickets stop at 500 and both cut lists say so", async () => {
    const { fake, source } = open(501);
    for (let i = 0; i < 51; i += 1) fake.addIssue({ teamId: TEAM, title: "Later", stateId: state("backlog") });
    const cut = await read(source);
    expect([cut.tickets.length, cut.complete, cut.backlog]).toStrictEqual([500, false, { count: 50, complete: false }]);
    if (fake.commands.length !== 26) expect.unreachable();
  });

  // Why: a shortened list could hide the label that says which kind of work a ticket is.
  it("a ticket whose list of labels was cut has none, and the others keep theirs", async () => {
    const { fake, source, issues } = open(3);
    const [two, , cut] = issues;
    if (!(two && cut)) expect.unreachable();
    two.labelIds = ["lbl-a", "lbl-b"];
    cut.labelIds = Array.from({ length: 51 }, (_, index) => `lbl-${index}`);
    const { tickets } = await read(source);
    expect(tickets.map((ticket) => ("labels" in ticket ? ticket.labels : "absent"))).toStrictEqual([
      ["Name of lbl-a", "Name of lbl-b"],
      [],
      "absent",
    ]);
    if (fake.commands.length !== 2) expect.unreachable();
  });

  // Why: a state that Linear leaves out or adds later must not make a ticket look ready.
  it("a dependency whose state is missing or new, or that is a duplicate, is unknown", async () => {
    for (const given of ["null", '"paused"', '"duplicate"']) {
      const { fake, source, issues } = open();
      const [issue] = issues;
      const blocker = fake.addIssue({ teamId: TEAM, title: "First", stateId: state("completed") });
      fake.relations.push({ source: blocker.id, target: issue?.id ?? "", type: "blocks" });
      fake.tamper = ({ answer }) => ({ answer: rewrite(answer, '"statusType":"completed"', `"statusType":${given}`) });
      const { tickets } = await read(source);
      expect(tickets[0]?.dependsOn).toStrictEqual([
        { key: blocker.identifier, sourceId: blocker.id, state: "unknown" },
      ]);
    }
  });

  // Why: from such an answer nobody can tell what is to do or what waits for what, and a guess would be shown as a fact.
  it("an answer that contradicts itself or the question is refused", async () => {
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
      expect((await source.listQueue()).ok, to).toBe(false);
    }

    const {
      fake,
      source,
      issues: [first, second],
    } = open(2);
    if (!(first && second)) expect.unreachable();
    fake.relations.push({ source: first.id, target: second.id, type: "blocks" });
    fake.tamper = ({ answer }) => ({
      answer: rewrite(answer, `"issue":{"id":"${first.id}"`, `"issue":{"id":"${second.id}"`),
    });
    const result = await source.listQueue();
    if (result.ok) expect.unreachable();
    if (result.error.kind !== "malformed_payload") expect.unreachable();
  });

  // Why: a ticket that is closed or comes back between two pages can push another one out of the list unseen.
  it("a list that moves once is read again from the start", async () => {
    for (const change of ["closed", "came back", "both"]) {
      const { fake, source, issues } = open(45);
      const [first] = issues;
      // With the first ticket closed, the 21st is last on page one.
      const last = issues[20];
      if (!(first && last)) expect.unreachable();
      if (change !== "closed") first.stateId = state("completed");
      fake.tamper = ({ calledArgs, answer }) => {
        if (JSON.stringify(calledArgs).includes('"skip":0') && JSON.stringify(calledArgs).includes("unstarted")) {
          first.stateId = state(change === "closed" ? "completed" : "unstarted");
          if (change === "both") last.stateId = state("completed");
        }
        return { answer };
      };
      const { tickets, complete } = await read(source);
      expect(complete, change).toBe(true);
      const expected = issues.filter((issue) => issue.stateId === state("unstarted"));
      expect(
        tickets.map(({ key }) => key),
        change,
      ).toStrictEqual(expected.map((i) => i.identifier));
      if (fake.commands.length !== 6) expect.unreachable(); // Two pages, three on the second read and one count.
    }
  });

  it("a list that moves twice finishes the second read without duplicates and stays incomplete", async () => {
    const { fake, source, issues } = open(45);
    const [first] = issues;
    if (!first) expect.unreachable();
    fake.tamper = ({ calledArgs }) => {
      if (JSON.stringify(calledArgs).includes('"skip":0') && JSON.stringify(calledArgs).includes("unstarted"))
        first.stateId = first.stateId === state("unstarted") ? state("completed") : state("unstarted");
      return {};
    };
    const { tickets, complete } = await read(source);
    if (complete !== false) expect.unreachable();
    expect(tickets.map(({ key }) => key)).toStrictEqual(issues.slice(1).map((i) => i.identifier));
    if (fake.commands.length !== 6) expect.unreachable();
  });

  // Why: each of these once made a ticket look ready although something open or unclear stands before it.
  it("a ticket waits for all that any ticket of the list says", async () => {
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
      expect<unknown>(
        tickets.map(({ dependsOn }) => dependsOn),
        name,
      ).toStrictEqual([[], [{ key: first?.identifier, sourceId: first?.id, state: expected }]]);
    }
  });

  // Why: the next question would start while the rest of the last one still runs, and both would use the owner's plan.
  it("a failed look ends only when all its calls have ended", async () => {
    const { fake, source } = open(45);
    fake.tamper = ({ answer }) => ({ answer: JSON.stringify(answer).includes('"title"') ? answer : null });
    const result = await source.listQueue();
    if (result.ok) expect.unreachable();
    if (result.error.kind !== "malformed_payload") expect.unreachable();
    if (fake.commands.length !== 3) expect.unreachable();
  });

  it("the queue reports the same ticket revision as a fresh read after an edit", async () => {
    const {
      source,
      issues: [issue],
    } = open();
    if (!issue) expect.unreachable();
    issue.updatedAt += 1000;
    const { tickets } = await read(source);
    const batch = await source.getIssueFacts([issue.id]);
    if (!batch.ok) expect.unreachable();
    expect(tickets[0]?.sourceRevision).toBe(batch.value[0]?.sourceRevision);
  });

  it("unrecognized relation names stay unknown on the final read", async () => {
    const {
      fake,
      source,
      issues: [first, second],
    } = open(2);
    if (!(first && second)) expect.unreachable();
    fake.relations.push({ source: first.id, target: second.id, type: "constructor" });
    const batch = await source.getIssueFacts([first.id]);
    if (!batch.ok) expect.unreachable();
    if (batch.value[0]?.relations[0]?.type !== "unknown") expect.unreachable();
  });

  it("the queue and one batch read bind candidates and blockers to the same source IDs", async () => {
    const {
      fake,
      source,
      issues: [waiting, blocker],
    } = open(2);
    if (!(waiting && blocker)) expect.unreachable();
    blocker.stateId = state("completed");
    fake.relations.push({ source: blocker.id, target: waiting.id, type: "blocks" });
    const {
      tickets: [ticket],
    } = await read(source);
    expect(ticket?.sourceId).toBe(waiting.id);
    expect(ticket?.dependsOn[0]?.sourceId).toBe(blocker.id);

    for (const { id } of [waiting, blocker]) for (let i = 0; i < 51; i++) fake.addComment(id, "Long discussion");
    const before = fake.commands.length;
    const batch = await source.getIssueFacts([waiting.id, blocker.id]);
    if (!batch.ok) expect.unreachable();
    expect(batch.value.map(({ id, category }) => [id, category])).toStrictEqual([
      [waiting.id, "unstarted"],
      [blocker.id, "completed"],
    ]);
    if (fake.commands.length - before !== 1) expect.unreachable();
    expect(fake.commands[before]?.input ?? "").not.toMatch(/"comments"|"title"|"description"/);
    expect(batch.value[0]?.relations[0]?.issueId).toBe(blocker.id);
  });

  it("reads only completion evidence across teams in the same workspace", async () => {
    const { fake, source } = open(0);
    const blocker = fake.addIssue({ teamId: TEAM, title: "Private title", stateId: state("completed") });
    blocker.teamId = "outside";
    expect(await source.getBlockerStates([blocker.id, "missing"])).toStrictEqual({
      ok: true,
      value: [{ id: blocker.id, identifier: blocker.identifier, completed: true }],
    });
    expect(fake.commands[0]?.input ?? "").not.toMatch(/"comments"|"title"|"description"|"relations"|"team"/);
    fake.tamper = ({ answer }) => ({
      answer: rewrite(answer, "https://linear.app/example/", "https://linear.app/else/"),
    });
    expect(await source.getBlockerStates([blocker.id])).toMatchObject({
      ok: false,
      error: { kind: "scope_violation" },
    });
  });

  it("the queue refuses malformed source IDs on tickets and their dependencies", async () => {
    const {
      fake,
      source,
      issues: [waiting],
    } = open();
    if (!waiting) expect.unreachable();
    const blocker = fake.addIssue({ teamId: TEAM, title: "First", stateId: state("completed") });
    for (const [id, type] of [
      [waiting.id, "blocks"],
      [blocker.id, "blocks"],
      [blocker.id, "related"],
    ] as const) {
      fake.relations.splice(0, 1, { source: blocker.id, target: waiting.id, type });
      fake.tamper = ({ answer }) => ({ answer: rewrite(answer, id, " ") });
      const result = await source.listQueue();
      if (result.ok) expect.unreachable();
      if (result.error.kind !== "malformed_payload") expect.unreachable();
    }
  });

  it("an empty or ambiguous request never reaches the tracker", async () => {
    const { fake, source } = open();
    for (const ids of [[], ["one", ""], ["one", "one"]]) {
      const read = await source.getIssueFacts(ids);
      if (read.ok) expect.unreachable();
      if (read.error.kind !== "invalid_input") expect.unreachable();
    }
    if (fake.commands.length !== 0) expect.unreachable();
  });

  it("a repeated answer is malformed and an out-of-team batch ends without reading comments", async () => {
    const {
      fake,
      source,
      issues: [first, second],
    } = open(2);
    if (!(first && second)) expect.unreachable();
    fake.tamper = ({ answer }) => ({ answer: rewrite(answer, second.id, first.id) });
    const result = await source.getIssueFacts([first.id, second.id]);
    if (result.ok) expect.unreachable();
    if (result.error.kind !== "malformed_payload") expect.unreachable();
    fake.tamper = () => ({});
    for (let i = 0; i < 51; i++) fake.addComment(first.id, "Discussion");
    second.teamId = "outside";
    const outside = await source.getIssueFacts([first.id, second.id]);
    if (outside.ok) expect.unreachable();
    if (outside.error.kind !== "not_found") expect.unreachable();
    if (fake.commands.length !== 2) expect.unreachable();
  });
});

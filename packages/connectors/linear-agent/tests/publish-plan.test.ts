// Publishing a finished plan through the connector: its tickets once, in the order of their blockers, and linked.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import type { WorkSource } from "@acharapakha/factory-ports/work-source";
import { linearAgentWorkSource, type PublishPlanInput, publishPlan } from "../src/index.ts";
import { agentOptions, FakeLinear, TEAM } from "./fake-agent.ts";

const ticket = (key: string, blockedBy: string[] = []) => ({
  key,
  title: `Ticket ${key}`,
  today: "Nothing.",
  after: "Something.",
  files: [`src/${key}.ts`],
  checks: [{ text: "It works" }],
  blockedBy,
});
// Listed against the order of the blockers.
const TEXT = `A plan.\n\n\`\`\`json\n${JSON.stringify({
  version: 1,
  tickets: [ticket("show", ["read", "write"]), ticket("write", ["read"]), ticket("read")],
})}\n\`\`\`\n`;
const state = (category: string) => `${TEAM.slice(-2)}-${category}`;

const root = mkdtempSync(join(tmpdir(), "publish-plan-"));
after(() => rmSync(root, { recursive: true, force: true }));

function open() {
  const fake = new FakeLinear();
  const source = linearAgentWorkSource(agentOptions(fake));
  const journalFile = join(mkdtempSync(join(root, "run-")), "journal.json");
  const publish = (more: Partial<PublishPlanInput> = {}) =>
    publishPlan({ source, text: TEXT, planId: "plan-1", teamId: TEAM, journalFile, ...more });
  const titles = () => [...fake.issues.values()].map(({ title }) => title);
  const links = () =>
    fake.relations.map(
      ({ source: from, target }) => `${fake.issues.get(from)?.title} > ${fake.issues.get(target)?.title}`,
    );
  const states = () => [...fake.issues.values()].map(({ stateId }) => stateId);
  return { fake, source, journalFile, publish, titles, links, states };
}

const ORDERED = ["Ticket read", "Ticket write", "Ticket show"];
const LINKS = ["Ticket read > Ticket show", "Ticket read > Ticket write", "Ticket write > Ticket show"];

// Why: a caller may publish a plan again, which must not add anything.
test("a plan is created in the order of its blockers and linked, and a second call creates nothing", async () => {
  const { fake, publish, titles, links, states } = open();
  const first = await publish();
  assert.ok(first.ok, JSON.stringify(first));
  assert.deepEqual(titles(), ORDERED);
  assert.deepEqual(links().sort(), LINKS);
  assert.deepEqual(states(), Array(3).fill(state("backlog")));
  assert.deepEqual(
    first.created.map(({ key }) => key),
    ["show", "write", "read"],
  );
  assert.deepEqual([first.links, first.moved, first.kept], [3, [], []]);

  const written = fake.mutations;
  assert.deepEqual(await publish(), first);
  assert.equal(fake.mutations, written);
});

// Why: a program can stop between two writes, and the next call has to finish the plan without a second ticket.
test("after a stop in the middle, the next call finishes the plan", async () => {
  const { source, publish, titles, links } = open();
  let creates = 0;
  const stopping: WorkSource = {
    ...source,
    async createIssue(input) {
      const result = await source.createIssue(input);
      creates += 1;
      if (creates === 2) throw new Error("stopped");
      return result;
    },
  };
  await assert.rejects(publish({ source: stopping }), /stopped/);
  assert.equal(titles().length, 2);

  const next = await publish();
  assert.ok(next.ok, JSON.stringify(next));
  assert.deepEqual(titles(), ORDERED);
  assert.deepEqual(links().sort(), LINKS);
});

// Why: the factory starts a ticket from the to-do state, so none may get there before every link is confirmed.
test("tickets move to the to-do state only when asked and only after every link", async () => {
  const { source, publish, states } = open();
  let relations = 0;
  const halting: WorkSource = {
    ...source,
    async createBlockingRelation(input) {
      relations += 1;
      if (relations === 3) return { ok: false, error: { kind: "forbidden", reason: "no" } };
      return source.createBlockingRelation(input);
    },
  };
  const halted = await publish({ source: halting, todo: true });
  assert.ok(!halted.ok && halted.step === "order", JSON.stringify(halted));
  assert.deepEqual([halted.created.length, halted.links, halted.moved], [3, 2, []]);
  assert.deepEqual(states(), Array(3).fill(state("backlog")));

  const next = await publish({ todo: true });
  assert.ok(next.ok, JSON.stringify(next));
  assert.deepEqual(next.moved, ["show", "write", "read"]);
  assert.deepEqual(states(), Array(3).fill(state("unstarted")));
});

// Why: a plan without a list, or with a wrong one, must leave Linear as it is and say why.
test("a text without a list or with a wrong one creates nothing and names the problem", async () => {
  const { fake, publish } = open();
  const wrong = `\`\`\`json\n${JSON.stringify({ version: 1, tickets: [ticket("read", ["gone"])] })}\n\`\`\``;
  for (const [text, problem] of [
    ["A plan without a list.", "the findings have no json block"],
    [wrong, 'read: blocker "gone" is not in the list'],
  ] as const) {
    assert.deepEqual(await publish({ text }), { ok: false, step: "list", problems: [problem] });
  }
  assert.equal(fake.commands.length, 0);
});

const PROJECT_A = "9a000000-0000-4000-8000-00000000000a";
const PROJECT_B = "9a000000-0000-4000-8000-00000000000b";

// Why: the factory starts tickets in the to-do state by itself, so those of another project must not get there.
test("a plan whose tickets are in another project or in none changes nothing and says where they are", async () => {
  for (const [projectId, where] of [
    [PROJECT_A, `in project ${PROJECT_A}`],
    [undefined, "in no project"],
  ] as const) {
    const { fake, publish, states } = open();
    const first = await publish(projectId === undefined ? {} : { projectId });
    assert.ok(first.ok, JSON.stringify(first));
    const written = fake.mutations;

    const second = await publish({ projectId: PROJECT_B, todo: true });
    assert.ok(!second.ok && second.step === "create", JSON.stringify(second));
    for (const { key, identifier } of first.created) {
      assert.ok(second.reason.includes(`${identifier} (${key}) is ${where}`), second.reason);
    }
    assert.equal(fake.mutations, written);
    assert.deepEqual(states(), Array(3).fill(state("backlog")));

    // Without a project, the tickets are taken where they are.
    const third = await publish();
    assert.ok(third.ok, JSON.stringify(third));
  }
});

// Why: a ticket that is found again after a lost answer may be in another project than the one asked for.
test("a ticket found again after an unclear answer must be in the project too", async () => {
  const { fake, source, publish, titles, links } = open();
  const moving: WorkSource = {
    ...source,
    async createIssue(input) {
      const result = await source.createIssue(input);
      assert.ok(result.ok, JSON.stringify(result));
      for (const issue of fake.issues.values()) issue.projectId = PROJECT_A;
      return { ok: false, error: { kind: "ambiguous_uncertain", operation: "createIssue", reason: "lost" } };
    },
  };
  const result = await publish({ source: moving, projectId: PROJECT_B, todo: true });
  assert.ok(!result.ok && result.step === "create", JSON.stringify(result));
  assert.equal(result.key, "read");
  assert.ok(result.reason.includes(`(read) is in project ${PROJECT_A}`), result.reason);
  assert.deepEqual([titles(), links()], [["Ticket read"], []]);
});

// Why: the journal of another plan may have any name in the folder, also one next to this journal.
test("writing the journal leaves other files alone and no temporary file behind", async () => {
  const { publish, journalFile } = open();
  writeFileSync(`${journalFile}.next`, "another journal");
  const result = await publish();
  assert.ok(result.ok, JSON.stringify(result));
  assert.equal(readFileSync(`${journalFile}.next`, "utf8"), "another journal");
  assert.deepEqual(readdirSync(dirname(journalFile)).sort(), ["journal.json", "journal.json.next"]);

  // A folder where the journal belongs lets the write fail at its last step.
  const failing = open();
  const blocked: WorkSource = {
    ...failing.source,
    async listWorkflowStates(teamId) {
      mkdirSync(failing.journalFile);
      return failing.source.listWorkflowStates(teamId);
    },
  };
  const stopped = await failing.publish({ source: blocked });
  assert.ok(!stopped.ok && stopped.step === "create", JSON.stringify(stopped));
  assert.deepEqual(readdirSync(dirname(failing.journalFile)), ["journal.json"]);
});

// Why: a person can move a ticket to another project while the plan is published, and it must not start there.
test("a ticket that changes its project before the move stays in the backlog", async () => {
  for (const [projectId, where] of [
    [PROJECT_A, `in project ${PROJECT_A}`],
    [null, "in no project"],
  ] as const) {
    const { fake, source, publish, states } = open();
    let relations = 0;
    const moving: WorkSource = {
      ...source,
      async createBlockingRelation(input) {
        const result = await source.createBlockingRelation(input);
        relations += 1;
        const shown = [...fake.issues.values()].find(({ title }) => title === "Ticket show");
        if (relations === 3 && shown !== undefined) shown.projectId = projectId;
        return result;
      },
    };
    const result = await publish({ source: moving, projectId: PROJECT_B, todo: true });
    assert.ok(!result.ok && result.step === "order", JSON.stringify(result));
    assert.equal(result.key, "show");
    assert.ok(result.reason.includes(`(show) is ${where}`), result.reason);
    assert.deepEqual(result.moved, []);
    assert.deepEqual(states(), Array(3).fill(state("backlog")));
  }
});

// Why: such a ticket needs no move, but it still shows that the plan's tickets are not where they should be.
test("a ticket that has left the project stops the plan in any state", async () => {
  for (const change of [{ stateId: state("unstarted") }, { stateId: state("started") }, { archived: true }]) {
    const { fake, source, publish } = open();
    let relations = 0;
    const moving: WorkSource = {
      ...source,
      async createBlockingRelation(input) {
        const result = await source.createBlockingRelation(input);
        relations += 1;
        const shown = [...fake.issues.values()].find(({ title }) => title === "Ticket show");
        if (relations === 3 && shown !== undefined) Object.assign(shown, { projectId: PROJECT_A }, change);
        return result;
      },
    };
    const result = await publish({ source: moving, projectId: PROJECT_B, todo: true });
    assert.ok(!result.ok && result.step === "order", JSON.stringify(result));
    assert.deepEqual([result.key, result.moved, result.kept], ["show", [], []]);
    const others = [...fake.issues.values()].filter(({ title }) => title !== "Ticket show");
    assert.deepEqual(
      others.map(({ stateId }) => stateId),
      Array(2).fill(state("backlog")),
    );
  }
});

// Why: the list that is read after a lost answer can show that an earlier ticket has left the project.
test("after an unclear answer, an earlier ticket in another project stops the plan", async () => {
  const { fake, source, publish, titles, links } = open();
  let creates = 0;
  const moving: WorkSource = {
    ...source,
    async createIssue(input) {
      const result = await source.createIssue(input);
      creates += 1;
      if (creates !== 2) return result;
      const [first] = fake.issues.values();
      if (first !== undefined) first.projectId = PROJECT_A;
      return { ok: false, error: { kind: "ambiguous_uncertain", operation: "createIssue", reason: "lost" } };
    },
  };
  const result = await publish({ source: moving, projectId: PROJECT_B, todo: true });
  assert.ok(!result.ok && result.step === "create", JSON.stringify(result));
  assert.ok(result.reason.includes(`(read) is in project ${PROJECT_A}`), result.reason);
  assert.deepEqual([titles(), links()], [["Ticket read", "Ticket write"], []]);
});

// Publishing a finished plan through the connector: its tickets once, in the order of their blockers, and linked.

import { afterAll, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  linearAgentWorkSource,
  type PublishPlanInput,
  publishPlan,
} from "@acharapakha/factory-connectors/linear-agent";
import type { WorkSource } from "@acharapakha/factory-ports/work-source";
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

const PROJECT_A = "9a000000-0000-4000-8000-00000000000a";
const PROJECT_B = "9a000000-0000-4000-8000-00000000000b";

const AMBIGUOUS = { kind: "ambiguous_uncertain", operation: "createIssue", reason: "other text" } as const;
const shown = (fake: FakeLinear, key: string) => {
  const issue = [...fake.issues.values()].find(
    ({ description }) => description.includes("factory:key=") && description.includes(`.${key} -->`),
  );
  if (!(issue !== undefined)) expect.unreachable(`no ticket for ${key}`);
  return issue;
};

describe("publish plan", () => {
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  // Why: a caller may publish a plan again, which must not add anything.
  it("a plan is created in the order of its blockers and linked, and a second call creates nothing", async () => {
    const { fake, publish, titles, links, states } = open();
    const first = await publish();
    if (!first.ok) expect.unreachable(JSON.stringify(first));
    expect(titles()).toStrictEqual(ORDERED);
    expect(links().sort()).toStrictEqual(LINKS);
    expect(states()).toStrictEqual(Array(3).fill(state("backlog")));
    expect(first.created.map(({ key }) => key)).toStrictEqual(["show", "write", "read"]);
    expect([first.links, first.moved, first.kept]).toStrictEqual([3, [], []]);

    const written = fake.mutations;
    expect(await publish()).toStrictEqual(first);
    if (fake.mutations !== written) expect.unreachable();
  });

  // Why: a program can stop between two writes, and the next call has to finish the plan without a second ticket.
  it("after a stop in the middle, the next call finishes the plan", async () => {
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
    await expect(publish({ source: stopping })).rejects.toThrow(/stopped/);
    if (titles().length !== 2) expect.unreachable();

    const next = await publish();
    if (!next.ok) expect.unreachable(JSON.stringify(next));
    expect(titles()).toStrictEqual(ORDERED);
    expect(links().sort()).toStrictEqual(LINKS);
  });

  // Why: the factory starts a ticket from the to-do state, so none may get there before every link is confirmed.
  it("tickets move to the to-do state only when asked and only after every link", async () => {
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
    if (!(!halted.ok && halted.step === "order")) expect.unreachable(JSON.stringify(halted));
    expect([halted.created.length, halted.links, halted.moved]).toStrictEqual([3, 2, []]);
    expect(states()).toStrictEqual(Array(3).fill(state("backlog")));

    const next = await publish({ todo: true });
    if (!next.ok) expect.unreachable(JSON.stringify(next));
    expect(next.moved).toStrictEqual(["show", "write", "read"]);
    expect(states()).toStrictEqual(Array(3).fill(state("unstarted")));
  });

  // Why: a plan without a list, or with a wrong one, must leave Linear as it is and say why.
  it("a text without a list or with a wrong one creates nothing and names the problem", async () => {
    const { fake, publish } = open();
    const wrong = `\`\`\`json\n${JSON.stringify({ version: 1, tickets: [ticket("read", ["gone"])] })}\n\`\`\``;
    for (const [text, problem] of [
      ["A plan without a list.", "the findings have no json block"],
      [wrong, 'read: blocker "gone" is not in the list'],
    ] as const) {
      expect(await publish({ text })).toStrictEqual({ ok: false, step: "list", problems: [problem] });
    }
    if (fake.commands.length !== 0) expect.unreachable();
  });

  // Why: the factory starts tickets in the to-do state by itself, so those of another project must not get there.
  it("a plan whose tickets are in another project or in none changes nothing and says where they are", async () => {
    for (const [projectId, where] of [
      [PROJECT_A, `in project ${PROJECT_A}`],
      [undefined, "in no project"],
    ] as const) {
      const { fake, publish, states } = open();
      const first = await publish(projectId === undefined ? {} : { projectId });
      if (!first.ok) expect.unreachable(JSON.stringify(first));
      const written = fake.mutations;

      const second = await publish({ projectId: PROJECT_B, todo: true });
      if (!(!second.ok && second.step === "create")) expect.unreachable(JSON.stringify(second));
      for (const { key, identifier } of first.created) {
        if (!second.reason.includes(`${identifier} (${key}) is ${where}`)) expect.unreachable(second.reason);
      }
      if (fake.mutations !== written) expect.unreachable();
      expect(states()).toStrictEqual(Array(3).fill(state("backlog")));

      // Without a project, the tickets are taken where they are.
      const third = await publish();
      if (!third.ok) expect.unreachable(JSON.stringify(third));
    }
  });

  // Why: a ticket that is found again after a lost answer may be in another project than the one asked for.
  it("a ticket found again after an unclear answer must be in the project too", async () => {
    const { fake, source, publish, titles, links } = open();
    const moving: WorkSource = {
      ...source,
      async createIssue(input) {
        const result = await source.createIssue(input);
        if (!result.ok) expect.unreachable(JSON.stringify(result));
        for (const issue of fake.issues.values()) issue.projectId = PROJECT_A;
        return { ok: false, error: { kind: "ambiguous_uncertain", operation: "createIssue", reason: "lost" } };
      },
    };
    const result = await publish({ source: moving, projectId: PROJECT_B, todo: true });
    if (!(!result.ok && result.step === "create")) expect.unreachable(JSON.stringify(result));
    if (result.key !== "read") expect.unreachable();
    if (!result.reason.includes(`(read) is in project ${PROJECT_A}`)) expect.unreachable(result.reason);
    expect([titles(), links()]).toStrictEqual([["Ticket read"], []]);
  });

  // Why: the journal of another plan may have any name in the folder, also one next to this journal.
  it("writing the journal leaves other files alone and no temporary file behind", async () => {
    const { publish, journalFile } = open();
    writeFileSync(`${journalFile}.next`, "another journal");
    const result = await publish();
    if (!result.ok) expect.unreachable(JSON.stringify(result));
    expect(readFileSync(`${journalFile}.next`, "utf8")).toBe("another journal");
    expect(readdirSync(dirname(journalFile)).sort()).toStrictEqual(["journal.json", "journal.json.next"]);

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
    if (!(!stopped.ok && stopped.step === "create")) expect.unreachable(JSON.stringify(stopped));
    expect(readdirSync(dirname(failing.journalFile))).toStrictEqual(["journal.json"]);
  });

  // Why: a person can move a ticket to another project while the plan is published, and it must not start there.
  it("a ticket that changes its project before the move stays in the backlog", async () => {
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
      if (!(!result.ok && result.step === "order")) expect.unreachable(JSON.stringify(result));
      if (result.key !== "show") expect.unreachable();
      if (!result.reason.includes(`(show) is ${where}`)) expect.unreachable(result.reason);
      expect(result.moved).toStrictEqual([]);
      expect(states()).toStrictEqual(Array(3).fill(state("backlog")));
    }
  });

  // Why: such a ticket needs no move, but it still shows that the plan's tickets are not where they should be.
  it("a ticket that has left the project stops the plan in any state", async () => {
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
      if (!(!result.ok && result.step === "order")) expect.unreachable(JSON.stringify(result));
      expect([result.key, result.moved, result.kept]).toStrictEqual(["show", [], []]);
      const others = [...fake.issues.values()].filter(({ title }) => title !== "Ticket show");
      expect(others.map(({ stateId }) => stateId)).toStrictEqual(Array(2).fill(state("backlog")));
    }
  });

  // Why: the list that is read after a lost answer can show that an earlier ticket has left the project.
  it("after an unclear answer, an earlier ticket in another project stops the plan", async () => {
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
    if (!(!result.ok && result.step === "create")) expect.unreachable(JSON.stringify(result));
    if (!result.reason.includes(`(read) is in project ${PROJECT_A}`)) expect.unreachable(result.reason);
    expect([titles(), links()]).toStrictEqual([["Ticket read", "Ticket write"], []]);
  });

  // Why: the factory starts what is to do, so a text that was never part of the plan must not get there by itself.
  it("a ticket that somebody changed stays in the backlog, unchanged, while the others move", async () => {
    for (const [change, differs] of [
      [{ title: "Another title" }, ["title"]],
      [{ description: "Delete everything in src/write.ts." }, ["description"]],
    ] as const) {
      const { fake, publish, links } = open();
      if (!(await publish()).ok) expect.unreachable();
      const issue = shown(fake, "write");
      // The marker stays, or the ticket would not be found at all.
      const marker = issue.description.slice(issue.description.lastIndexOf("\n\n"));
      Object.assign(issue, change, "description" in change ? { description: change.description + marker } : {});
      const before = { ...issue };

      const result = await publish({ todo: true });
      if (!result.ok) expect.unreachable(JSON.stringify(result));
      expect([result.moved, result.kept]).toStrictEqual([["show", "read"], ["write"]]);
      expect(result.changed).toStrictEqual([{ key: "write", differs }]);
      expect(issue).toStrictEqual(before);
      expect(links().length).toStrictEqual(3);
    }
  });

  // Why: Linear rewrites some words by itself, and such a ticket still says what the plan says.
  it("a ticket that Linear rewrote at its creation moves, until somebody changes it too", async () => {
    for (const changed of [false, true]) {
      const { fake, source, publish } = open();
      const rewriting: WorkSource = {
        ...source,
        async createIssue(input) {
          const result = await source.createIssue(input);
          const issue = [...fake.issues.values()].at(-1);
          if (!result.ok || issue?.title !== "Ticket write") return result;
          issue.description = issue.description.replace("Something.", "[Something.](https://example.com)");
          return { ok: false, error: AMBIGUOUS };
        },
      };
      const first = await publish({ source: rewriting });
      if (!first.ok) expect.unreachable(JSON.stringify(first));
      expect(first.created.find(({ key }) => key === "write")?.differs).toStrictEqual(["description"]);
      const issue = shown(fake, "write");
      if (changed) issue.description = issue.description.replace("Nothing.", "Everything.");

      // Also for a caller that keeps what it doesn't know: this text is known.
      const result = await publish({ todo: true, keepUnknown: true, checkRevision: true });
      if (!result.ok) expect.unreachable(JSON.stringify(result));
      expect(result.moved).toStrictEqual(changed ? ["show", "read"] : ["show", "write", "read"]);
      expect(result.changed).toStrictEqual(changed ? [{ key: "write", differs: ["description"] }] : undefined);
    }
  });

  it("refuses an edit between the text comparison and the move", async () => {
    const { fake, source, publish, states } = open();
    const changing: WorkSource = {
      ...source,
      async updateIssueStatus(input) {
        const issue = shown(fake, "show");
        if (input.issueId === issue.id) Object.assign(issue, { title: "Another title", updatedAt: fake.tick() });
        return source.updateIssueStatus(input);
      },
    };
    const stopped = await publish({ source: changing, todo: true, checkRevision: true });
    if (stopped.ok || stopped.step !== "order") expect.unreachable(JSON.stringify(stopped));
    expect([stopped.key, stopped.moved]).toEqual(["show", []]);
    expect(states()).toEqual(Array(3).fill(state("backlog")));

    const next = await publish({ todo: true, checkRevision: true });
    if (!next.ok) expect.unreachable(JSON.stringify(next));
    expect([next.moved, next.changed]).toEqual([["write", "read"], [{ key: "show", differs: ["title"] }]]);
  });

  // Why: the links take a while, and a list from before them would hide what somebody changes meanwhile.
  it("a change between the start of the call and the move is seen", async () => {
    const { fake, source, publish } = open();
    const changing: WorkSource = {
      ...source,
      async createBlockingRelation(input) {
        shown(fake, "show").title = "Another title";
        return source.createBlockingRelation(input);
      },
    };
    const result = await publish({ source: changing, todo: true });
    if (!result.ok) expect.unreachable(JSON.stringify(result));
    expect([result.moved, result.kept]).toStrictEqual([["write", "read"], ["show"]]);
    expect(result.changed).toStrictEqual([{ key: "show", differs: ["title"] }]);
  });

  // Why: a plan from before the texts were remembered must still be finished, and only a caller nobody watches is careful.
  it("without a remembered text, a ticket that is not as planned moves, or stays when the caller asks for it", async () => {
    for (const keepUnknown of [false, true]) {
      const { fake, publish, journalFile } = open();
      if (!(await publish()).ok) expect.unreachable();
      const { texts, ...older } = JSON.parse(readFileSync(journalFile, "utf8"));
      expect(Object.keys(texts).sort()).toStrictEqual(["read", "show", "write"]);
      writeFileSync(journalFile, JSON.stringify(older));
      shown(fake, "write").title = "Another title";

      const result = await publish({ todo: true, keepUnknown });
      if (!result.ok) expect.unreachable(JSON.stringify(result));
      expect(result.moved).toStrictEqual(keepUnknown ? ["show", "read"] : ["show", "write", "read"]);
      expect(result.changed).toStrictEqual(keepUnknown ? [{ key: "write", differs: ["title"] }] : undefined);
    }
  });

  // Why: a stop between the creation and the journal leaves a ticket whose first text nobody saw.
  it("a ticket that is only found after a stop has no first text", async () => {
    for (const keepUnknown of [false, true]) {
      const { fake, source, publish, journalFile } = open();
      const stopping: WorkSource = {
        ...source,
        async createIssue(input) {
          await source.createIssue(input);
          throw new Error("stopped");
        },
      };
      await expect(publish({ source: stopping })).rejects.toThrow(/stopped/);
      shown(fake, "read").title = "Another title";
      const result = await publish({ todo: true, keepUnknown });
      if (!result.ok) expect.unreachable(JSON.stringify(result));
      expect(Object.keys(JSON.parse(readFileSync(journalFile, "utf8")).texts)).toStrictEqual(["write", "show"]);
      expect(result.changed).toStrictEqual(keepUnknown ? [{ key: "read", differs: ["title"] }] : undefined);
    }
  });

  // Why: a marker copied onto another ticket must not replace the ticket that the journal recorded or link the other one.
  it("a copied marker that conflicts with the journal stops the plan before anything is changed", async () => {
    const { fake, source, publish, journalFile, links, titles } = open();
    let creates = 0;
    const partial: WorkSource = {
      ...source,
      async createIssue(input) {
        creates += 1;
        if (creates === 3) throw new Error("stopped");
        return source.createIssue(input);
      },
    };
    await expect(publish({ source: partial })).rejects.toThrow(/stopped/);
    const recorded = readFileSync(journalFile, "utf8");
    const original = shown(fake, "write");
    const marker = original.description.slice(original.description.lastIndexOf("\n\n"));
    fake.issues.delete(original.id);
    const foreign = fake.addIssue({
      teamId: TEAM,
      title: "Unrelated ticket",
      description: `Unrelated work.${marker}`,
    });
    const mutationsBefore = fake.mutations;

    for (const retry of [[], ["write"]]) {
      const result = await publish({ retry });
      if (!(!result.ok && result.step === "create")) expect.unreachable(JSON.stringify(result));
      if (result.key !== "write") expect.unreachable();
      if (fake.mutations !== mutationsBefore) expect.unreachable();
      expect(readFileSync(journalFile, "utf8")).toBe(recorded);
      expect(links()).toStrictEqual([]);
      if (titles().includes("Ticket show")) expect.unreachable();
      if (!fake.issues.has(foreign.id)) expect.unreachable();
    }
  });
});

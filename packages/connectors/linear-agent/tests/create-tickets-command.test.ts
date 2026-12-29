// The command from a saved report to tickets: it shows first, writes only after a yes to what it showed, and the text
// that asks for a plan is one that it can read.

import { afterAll, describe, expect, it } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { linearAgentWorkSource, readTicketList } from "@acharapakha/factory-connectors/linear-agent";
import type { WorkSource } from "@acharapakha/factory-ports/work-source";
import { type CommandIo, createTicketsCommand, openLinear } from "../scripts/create-tickets.ts";
import { agentOptions, FakeLinear, ORG, TEAM } from "./fake-agent.ts";

const CONNECTOR = `linear:agent:${ORG.id}:${ORG.slug}`;
const OTHER_TEAM = "7ea00000-0000-4000-8000-000000000002";
const fixture = (name: string) =>
  JSON.parse(readFileSync(new URL(`../../../contracts/fixtures/valid/work/${name}`, import.meta.url), "utf8")).value;

const ticket = (key: string, blockedBy: string[] = []) => ({
  key,
  title: `Ticket ${key}`,
  today: "Nothing.",
  after: "Something.",
  files: [`src/${key}.ts`],
  checks: [{ text: "It works" }],
  blockedBy,
});
const findings = (...tickets: unknown[]) => `\`\`\`json\n${JSON.stringify({ version: 1, tickets })}\n\`\`\``;
const LIST = findings(ticket("read"), ticket("show", ["read"]));

const root = mkdtempSync(join(tmpdir(), "create-tickets-command-"));

function save(content: string): string {
  const file = join(mkdtempSync(join(root, "run-")), "report.json");
  writeFileSync(file, content);
  return file;
}
function report(text = LIST): string {
  const answer = fixture("ResearchResult/none.json");
  const stored = fixture("ResearchReport/example.json");
  stored.body.findings = text;
  answer.result = { variant: "report", resultDigest: `sha256:${"a".repeat(64)}`, report: stored, labels: {} };
  return save(JSON.stringify(answer));
}

function setup(change: (source: WorkSource) => Partial<WorkSource> = () => ({})) {
  const fake = new FakeLinear();
  const calls = { opened: 0, disposed: 0 };
  const open: CommandIo["open"] = (target) => {
    calls.opened += 1;
    const source = linearAgentWorkSource(agentOptions(fake, target));
    return {
      ...source,
      ...change(source),
      async dispose() {
        calls.disposed += 1;
        await source.dispose();
      },
    };
  };
  const run = async (file: string, more: string[] = [], team = TEAM) => {
    const lines: string[] = [];
    const argv = [file, "--connector", CONNECTOR, "--team", team, ...more];
    const code = await createTicketsCommand(argv, { env: {}, print: (line) => lines.push(line), open });
    return { code, lines, out: lines.join("\n") };
  };
  const seen = async (file: string, more: string[] = []) => {
    const shown = await run(file, more);
    const digest = /--seen (sha256:[0-9a-f]{64})$/.exec(shown.out)?.[1];
    if (!digest) expect.unreachable(shown.out);
    return digest;
  };
  return { fake, calls, run, seen };
}

describe("create tickets command", () => {
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  // Why: a research agent copies the text, so its example must be a list that the command takes.
  it("the text of PLAN.md is accepted and its example has two tickets", () => {
    const list = readTicketList(readFileSync(new URL("../PLAN.md", import.meta.url), "utf8"));
    if (!list.ok) expect.unreachable(JSON.stringify(list));
    if (list.tickets.length !== 2) expect.unreachable();
    expect<unknown>(list.tickets[1]?.blockedBy).toStrictEqual([list.tickets[0]?.key]);
  });

  // Why: the owner reads before anything is written.
  it("without --seen the tickets, the target and the digest are shown and nothing is opened", async () => {
    const { calls, run } = setup();
    const file = report();
    const { code, lines, out } = await run(file, ["--project", "project-1"]);
    if (code !== 0) expect.unreachable();
    expect(out).toMatch(/## read: Ticket read[\s\S]*## show: Ticket show/);
    expect(lines.slice(-4, -1)).toStrictEqual([`Team: ${TEAM}`, 'Project: "project-1"', "They stay in the backlog."]);
    expect(lines.at(-1) ?? "").toMatch(/^Create them with: --seen sha256:[0-9a-f]{64}$/);
    expect((await run(file, ["--todo"])).out).toMatch(
      /They go to the to-do state\. The factory can start them by itself\./,
    );
    if (calls.opened !== 0) expect.unreachable();
    expect(existsSync(`${file}.tickets.json`)).toBe(false);
  });

  // Why: a second run with the same yes must not add the tickets again.
  it("the shown digest creates linked tickets once", async () => {
    const { fake, calls, run, seen } = setup();
    const file = report();
    const digest = await seen(file);
    const first = await run(file, ["--seen", digest]);
    expect(first.code, first.out).toBe(0);
    const [read, show] = [...fake.issues.values()];
    expect(first.lines).toStrictEqual([`read ${read?.identifier}`, `show ${show?.identifier}`]);
    expect<unknown>(fake.relations).toStrictEqual([{ source: read?.id, target: show?.id, type: "blocks" }]);
    if (!existsSync(`${file}.tickets.json`)) expect.unreachable();

    const written = fake.mutations;
    expect(await run(file, ["--seen", digest])).toStrictEqual(first);
    if (fake.mutations !== written) expect.unreachable();
    expect(calls).toStrictEqual({ opened: 2, disposed: 2 });
  });

  // Why: a person's changes are theirs, and the owner has to hear of them.
  it("a ticket that was changed or started is named", async () => {
    const { fake, run, seen } = setup();
    const file = report();
    const digest = await seen(file, ["--todo"]);
    if ((await run(file, ["--todo", "--seen", digest])).code !== 0) expect.unreachable();
    const [read] = [...fake.issues.values()];
    if (!read) expect.unreachable();
    read.title = "A person's title";
    read.stateId = `${TEAM.slice(-2)}-started`;
    const next = await run(file, ["--todo", "--seen", digest]);
    expect(next.code, next.out).toBe(0);
    expect(next.lines[0]).toBe(`read ${read.identifier} (differs: title)`);
    expect(next.lines.at(-1)).toBe("Kept where they are: read");
  });

  // Why: a yes to one team or to the backlog is no yes to another target.
  it("a digest is refused for another state or team", async () => {
    const { calls, run, seen } = setup();
    const file = report();
    const digest = await seen(file);
    for (const refused of [
      await run(file, ["--todo", "--seen", digest]),
      await run(file, ["--seen", digest], OTHER_TEAM),
      await run(file, ["--project", "project-1", "--seen", digest]),
    ]) {
      if (refused.code !== 1) expect.unreachable();
      expect(refused.out).toMatch(/has changed since it was shown/);
    }
    if (calls.opened !== 0) expect.unreachable();
  });

  // Why: the exit code tells a script whether to fix the report or the call.
  it("a wrong report ends with 1 and wrong options with 2", async () => {
    const { calls, run } = setup();
    const brief = fixture("ResearchResult/none.json");
    brief.result = { variant: "brief" };
    for (const [file, said] of [
      [save(JSON.stringify(brief)), /not a report, its variant is "brief"/],
      [save("{"), /can't be read/],
      [join(root, "missing.json"), /can't be read/],
      [report(findings(ticket("read", ["gone"]))), /blocker "gone" is not in the list/],
    ] as const) {
      const result = await run(file);
      if (result.code !== 1) expect.unreachable();
      expect(result.out).toMatch(said);
    }
    for (const argv of [
      [],
      [report()],
      [report(), "--team", TEAM],
      [report(), "--connector", "linear:other", "--team", TEAM],
      [report(), "--connector", CONNECTOR, "--team", "a team"],
      [report(), "--connector", CONNECTOR, "--team", TEAM, "--unknown"],
    ]) {
      const lines: string[] = [];
      const io = { env: {}, print: (line: string) => lines.push(line), open: openLinear };
      expect(await createTicketsCommand(argv, io), argv.join(" ")).toBe(2);
      if (lines.length !== 1) expect.unreachable();
      expect(lines[0] ?? "").toMatch(/^Use: /);
    }
    if (calls.opened !== 0) expect.unreachable();
  });

  // Why: the owner must learn what already exists, and no agent may be left running.
  it("a stop while creating or ordering shows what exists and disposes the source", async () => {
    let creates = 0;
    const halting = setup((source) => ({
      async createIssue(input) {
        creates += 1;
        if (creates > 1) return { ok: false, error: { kind: "forbidden", reason: "no" } };
        return source.createIssue(input);
      },
    }));
    const file = report();
    const stopped = await halting.run(file, ["--seen", await halting.seen(file)]);
    const [read] = [...halting.fake.issues.values()];
    if (stopped.code !== 1) expect.unreachable();
    expect(stopped.lines[0]).toBe(`read ${read?.identifier}`);
    expect(stopped.lines[1] ?? "").toMatch(/^".*forbidden: no.*"$/);
    if (halting.calls.disposed !== 1) expect.unreachable();

    const unlinked = setup(() => ({
      createBlockingRelation: async () => ({ ok: false, error: { kind: "forbidden", reason: "no" } }),
    }));
    const second = report();
    const unordered = await unlinked.run(second, ["--seen", await unlinked.seen(second)]);
    if (unordered.code !== 1) expect.unreachable();
    expect(unordered.lines.length, unordered.out).toBe(4);
    expect(unordered.out).toMatch(/forbidden: no/);
    if (unlinked.calls.disposed !== 1) expect.unreachable();

    const throwing = setup(() => ({
      listIssues: async () => {
        throw new Error("broken");
      },
    }));
    const third = report();
    const thrown = await throwing.run(third, ["--seen", await throwing.seen(third)]);
    expect([thrown.code, thrown.lines]).toStrictEqual([1, ['"broken"']]);
    if (throwing.calls.disposed !== 1) expect.unreachable();
  });

  // Why: showing needs no login and no program, and writing without them must say what is missing.
  it("the program shows a list without the factory's environment", async () => {
    const file = report();
    const args = [file, "--connector", CONNECTOR, "--team", TEAM];
    async function run(argv: string[]) {
      const lines: string[] = [];
      const code = await createTicketsCommand(argv, { env: {}, print: (line) => lines.push(line), open: openLinear });
      return { code, output: lines.join("\n") };
    }
    const shown = await run(args);
    expect(shown.code).toBe(0);
    expect(shown.output).toMatch(/## read: Ticket read/);

    const digest = /--seen (\S+)/.exec(shown.output)?.[1] ?? "";
    const written = await run([...args, "--seen", digest]);
    expect(written.code).toBe(1);
    expect(written.output).toMatch(/Set FACTORY_CLAUDE_PROGRAM and FACTORY_LINEAR_PLUGIN/);
  });
});

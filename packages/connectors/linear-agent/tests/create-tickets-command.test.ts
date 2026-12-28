// The command from a saved report to tickets: it shows first, writes only after a yes to what it showed, and the text
// that asks for a plan is one that it can read.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import type { WorkSource } from "@acharapakha/factory-ports/work-source";
import { type CommandIo, createTicketsCommand, openLinear } from "../scripts/create-tickets.ts";
import { readTicketList } from "../scripts/ticket-list.ts";
import { linearAgentWorkSource } from "../src/index.ts";
import { agentOptions, FakeLinear, ORG, TEAM } from "./fake-agent.ts";

const CONNECTOR = `linear:agent:${ORG.id}:${ORG.slug}`;
const OTHER_TEAM = "7ea00000-0000-4000-8000-000000000002";
const SCRIPT = fileURLToPath(new URL("../scripts/create-tickets.ts", import.meta.url));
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
after(() => rmSync(root, { recursive: true, force: true }));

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
    assert.ok(digest, shown.out);
    return digest;
  };
  return { fake, calls, run, seen };
}

// Why: a research agent copies the text, so its example must be a list that the command takes.
test("the text of PLAN.md is accepted and its example has two tickets", () => {
  const list = readTicketList(readFileSync(new URL("../PLAN.md", import.meta.url), "utf8"));
  assert.ok(list.ok, JSON.stringify(list));
  assert.equal(list.tickets.length, 2);
  assert.deepEqual(list.tickets[1]?.blockedBy, [list.tickets[0]?.key]);
});

// Why: the owner reads before anything is written.
test("without --seen the tickets, the target and the digest are shown and nothing is opened", async () => {
  const { calls, run } = setup();
  const file = report();
  const { code, lines, out } = await run(file, ["--project", "project-1"]);
  assert.equal(code, 0);
  assert.match(out, /## read: Ticket read[\s\S]*## show: Ticket show/);
  assert.deepEqual(lines.slice(-4, -1), [`Team: ${TEAM}`, 'Project: "project-1"', "They stay in the backlog."]);
  assert.match(lines.at(-1) ?? "", /^Create them with: --seen sha256:[0-9a-f]{64}$/);
  assert.match(
    (await run(file, ["--todo"])).out,
    /They go to the to-do state\. The factory can start them by itself\./,
  );
  assert.equal(calls.opened, 0);
  assert.equal(existsSync(`${file}.tickets.json`), false);
});

// Why: a second run with the same yes must not add the tickets again.
test("the shown digest creates linked tickets once", async () => {
  const { fake, calls, run, seen } = setup();
  const file = report();
  const digest = await seen(file);
  const first = await run(file, ["--seen", digest]);
  assert.equal(first.code, 0, first.out);
  const [read, show] = [...fake.issues.values()];
  assert.deepEqual(first.lines, [`read ${read?.identifier}`, `show ${show?.identifier}`]);
  assert.deepEqual(fake.relations, [{ source: read?.id, target: show?.id, type: "blocks" }]);
  assert.ok(existsSync(`${file}.tickets.json`));

  const written = fake.mutations;
  assert.deepEqual(await run(file, ["--seen", digest]), first);
  assert.equal(fake.mutations, written);
  assert.deepEqual(calls, { opened: 2, disposed: 2 });
});

// Why: a person's changes are theirs, and the owner has to hear of them.
test("a ticket that was changed or started is named", async () => {
  const { fake, run, seen } = setup();
  const file = report();
  const digest = await seen(file, ["--todo"]);
  assert.equal((await run(file, ["--todo", "--seen", digest])).code, 0);
  const [read] = [...fake.issues.values()];
  assert.ok(read);
  read.title = "A person's title";
  read.stateId = `${TEAM.slice(-2)}-started`;
  const next = await run(file, ["--todo", "--seen", digest]);
  assert.equal(next.code, 0, next.out);
  assert.equal(next.lines[0], `read ${read.identifier} (differs: title)`);
  assert.equal(next.lines.at(-1), "Kept where they are: read");
});

// Why: a yes to one team or to the backlog is no yes to another target.
test("a digest is refused for another state or team", async () => {
  const { calls, run, seen } = setup();
  const file = report();
  const digest = await seen(file);
  for (const refused of [
    await run(file, ["--todo", "--seen", digest]),
    await run(file, ["--seen", digest], OTHER_TEAM),
    await run(file, ["--project", "project-1", "--seen", digest]),
  ]) {
    assert.equal(refused.code, 1);
    assert.match(refused.out, /has changed since it was shown/);
  }
  assert.equal(calls.opened, 0);
});

// Why: the exit code tells a script whether to fix the report or the call.
test("a wrong report ends with 1 and wrong options with 2", async () => {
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
    assert.equal(result.code, 1);
    assert.match(result.out, said);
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
    assert.equal(await createTicketsCommand(argv, io), 2, argv.join(" "));
    assert.equal(lines.length, 1);
    assert.match(lines[0] ?? "", /^Use: /);
  }
  assert.equal(calls.opened, 0);
});

// Why: the owner must learn what already exists, and no agent may be left running.
test("a stop while creating or ordering shows what exists and disposes the source", async () => {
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
  assert.equal(stopped.code, 1);
  assert.equal(stopped.lines[0], `read ${read?.identifier}`);
  assert.match(stopped.lines[1] ?? "", /^".*forbidden: no.*"$/);
  assert.equal(halting.calls.disposed, 1);

  const unlinked = setup(() => ({
    createBlockingRelation: async () => ({ ok: false, error: { kind: "forbidden", reason: "no" } }),
  }));
  const second = report();
  const unordered = await unlinked.run(second, ["--seen", await unlinked.seen(second)]);
  assert.equal(unordered.code, 1);
  assert.equal(unordered.lines.length, 4, unordered.out);
  assert.match(unordered.out, /forbidden: no/);
  assert.equal(unlinked.calls.disposed, 1);

  const throwing = setup(() => ({
    listIssues: async () => {
      throw new Error("broken");
    },
  }));
  const third = report();
  const thrown = await throwing.run(third, ["--seen", await throwing.seen(third)]);
  assert.deepEqual([thrown.code, thrown.lines], [1, ['"broken"']]);
  assert.equal(throwing.calls.disposed, 1);
});

// Why: showing needs no login and no program, and writing without them must say what is missing.
test("the program shows a list without the factory's environment", async () => {
  const file = report();
  const args = [SCRIPT, file, "--connector", CONNECTOR, "--team", TEAM];
  const shown = spawnSync(process.execPath, args, { env: {}, encoding: "utf8" });
  assert.equal(shown.status, 0, shown.stderr);
  assert.match(shown.stdout, /## read: Ticket read/);

  const digest = /--seen (\S+)/.exec(shown.stdout)?.[1] ?? "";
  const written = spawnSync(process.execPath, [...args, "--seen", digest], { env: {}, encoding: "utf8" });
  assert.equal(written.status, 1, written.stderr);
  assert.match(written.stdout, /Set FACTORY_CLAUDE_PROGRAM and FACTORY_LINEAR_PLUGIN/);
});

// The first project of a new machine: what is found, what is asked and what is written.

import { afterEach, describe, expect, it } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ticketsFolderWorkSource } from "../../../packages/connectors/tickets-folder/src/index.ts";
import { machineDefaults } from "../../../packages/features/projects/src/api/index.ts";
import { loadPacks } from "../../../packages/platform/packs/src/index.ts";
import { CONNECTORS, type Connector, githubEntry } from "../connectors.ts";
import { places } from "../factory.ts";
import { readProjects } from "../projects.ts";
import { findSetUp, firstProject, hasProject, startTickets } from "../setup.ts";
import { startCommand } from "./start-command.ts";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

const worker = (name: string, ready = true): Connector => ({
  id: name,
  name,
  purpose: "works",
  worker: true,
  check: async () => (ready ? { state: "ready" } : { state: "signed_out", next: `Run ${name} login.` }),
});
const code = (...repositories: string[]): Connector => ({
  id: "code",
  name: "Code",
  purpose: "code",
  check: async () => ({ state: "unclear", next: "Run code login." }),
  repositories: async () =>
    repositories.map((name) => ({
      name,
      settings: async () => ({
        connector: "connector-github",
        connectorInstanceId: "github:gh:github.com:octo",
        externalRepoId: name.replace("/", ":"),
        baseRef: "trunk",
      }),
    })),
});
const tracker = (...teams: string[]): Connector => ({
  id: "tracker",
  name: "Tracker",
  purpose: "tickets",
  check: async () => ({ state: "ready" }),
  tickets: async () =>
    teams.map((team) => ({
      name: `Team ${team}`,
      settings: async () => ({ connector: "any", connectorInstanceId: "any:1", allowedTeamIds: [team] }),
    })),
});
const folder = CONNECTORS.find(({ id }) => id === "tickets-folder") as Connector;

function home() {
  const user = realpathSync(mkdtempSync(join(tmpdir(), "first-setup-")));
  registerTestCleanup(() => rmSync(user, { recursive: true, force: true }));
  const at = places(join(user, ".factory"));
  for (const path of [at.home, at.data]) mkdirSync(path, { mode: 0o700 });
  return { user, at };
}
/** Answers each question with the option of this name and keeps what was asked. */
function person(...answers: string[]) {
  const asked: string[] = [];
  return {
    asked,
    choose: async ({ question, options }: { question: string; options: readonly string[] }) => {
      asked.push(question);
      return options.indexOf(answers.shift() ?? "");
    },
  };
}
const given = { env: {}, data: "/none", toDo: async () => [] };

describe("setup", () => {
  // Why: this is the whole promise: one program, one repository and no tracker, and nobody writes a file.
  it("with one of each nothing is asked, and the written file is one that a start takes", async () => {
    for (const name of ["Claude", "Codex", "Antigravity"]) {
      const { user, at } = home();
      const said: string[] = [];
      expect(hasProject(at)).toBe(false);
      expect(
        await firstProject(at, { HOME: user }, user, [worker(name), code("octo/widget"), folder], {
          run: async () => undefined,
          terminal: false,
          say: (line) => said.push(line),
        }),
      ).toBe(undefined);
      expect(hasProject(at)).toBe(true);
      const file = join(at.home, "project.yaml");
      if ((statSync(file).mode & 0o777) !== 0o600) expect.unreachable();
      const { projects } = readProjects(at.home, machineDefaults({ image: "none", dataRoot: "/" }, await loadPacks()));
      const [only] = projects;
      if (!only) expect.unreachable();
      expect(only.internet).toBe("open");
      expect(said.join("\n")).toMatch(/any public internet address.*code can be sent out.*internet: listed/);
      if (only.approvalCode !== false) expect.unreachable();
      if (only.project.workType !== "ticket_with_review") expect.unreachable();
      expect(only.project.configuration.repos).toStrictEqual([
        {
          repoId: "main",
          codeHostInstanceId: "github:gh:github.com:octo",
          externalRepoId: "octo:widget",
          baseRef: "trunk",
        },
      ]);
      expect(only.claims.teams.length).toStrictEqual(1);
      expect(readFileSync(file, "utf8")).not.toMatch(/provider|model|effort|profileId/);
      if (!existsSync(join(at.data, "tickets/TASK"))) expect.unreachable();
      const note = join(at.home, ".starts-tickets");
      const original = readFileSync(note, "utf8");
      expect(original).toBe(readFileSync(file, "utf8"));

      // Other tickets than those that were agreed to need a yes of their own.
      writeFileSync(file, original.replaceAll("TASK", "OTHER"));
      expect((await startTickets(at, { HOME: user }, "/none")) ?? "").toMatch(/was changed, so no ticket starts/);
      if (existsSync(note)) expect.unreachable();

      writeFileSync(note, original);
      rmSync(file);
      expect((await startTickets(at, { HOME: user }, "/none")) ?? "").toMatch(/was changed, so no ticket starts/);
      if (existsSync(note)) expect.unreachable();
    }
  });

  it("automatic starts pass FACTORY_HOME to the terminal and keep HOME", async () => {
    const { user } = home();
    const at = places(join(user, "trial"));
    mkdirSync(at.home);
    for (const file of ["project.yaml", ".starts-tickets"]) writeFileSync(join(at.home, file), "projectId: test\n");
    let called = false;
    expect(
      await startTickets(at, { HOME: user, FACTORY_HOME: at.home }, user, async (file, args, env) => {
        called = true;
        expect(file).toBe(process.execPath);
        expect(args[0]).toBe(join(user, "apps/cli/src/main.ts"));
        expect(env.HOME).toBe(user);
        expect(env.FACTORY_HOME).toBe(join(user, "trial"));
        return "";
      }),
    ).toBeUndefined();
    expect(called).toBe(true);
  });

  describe("the first ticket", () => {
    async function firstStart(name = "TASK") {
      const { user, at } = home();
      const tickets = join(at.data, "tickets", name);
      mkdirSync(tickets, { recursive: true });
      const system = { run: async () => undefined, terminal: false, say: () => {} };
      await firstProject(at, { HOME: user }, user, [worker("Codex"), code("octo/widget"), folder], system);
      const asked: string[] = [];
      const said: string[] = [];
      const start = (answer?: () => string, run = async (): Promise<string | undefined> => "") =>
        startTickets(
          at,
          { HOME: user },
          user,
          run,
          answer &&
            (async (question) => {
              asked.push(question);
              return answer();
            }),
          (line) => said.push(line),
        );
      return { tickets, asked, said, start };
    }

    it("an answer becomes one ready ticket, and a restart asks and adds nothing", async () => {
      for (const name of ["TASK", "NOTES"]) {
        const { tickets, asked, said, start } = await firstStart(name);
        const answer = () => "  Add a short introduction to the project ";
        expect(await start(answer)).toBeUndefined();
        expect(await start(answer)).toBeUndefined();
        expect(asked).toStrictEqual(["What should the first ticket do? Press Enter to skip."]);
        expect(said).toStrictEqual([`Created ${name}-1. Follow its progress with factory status ${name}-1.`]);
        expect(readdirSync(tickets)).toStrictEqual(["1.md"]);
        const queue = await ticketsFolderWorkSource({ folder: tickets, name, report: expect.unreachable }).listQueue();
        if (!queue.ok) expect.unreachable();
        expect(queue.value.tickets).toMatchObject([
          { key: `${name}-1`, title: "Add a short introduction to the project", category: "unstarted" },
        ]);
      }
    });

    it("a blank answer or nobody to ask creates nothing", async () => {
      for (const answer of [() => "  ", undefined]) {
        const { tickets, said, start } = await firstStart();
        expect(await start(answer)).toBeUndefined();
        expect(readdirSync(tickets)).toStrictEqual([]);
        expect(said).toStrictEqual([]);
      }
    });

    it("a folder with tickets is not asked about and stays as it is", async () => {
      const { tickets, asked, start } = await firstStart();
      writeFileSync(join(tickets, "7.md"), "# Mine\n");
      expect(await start(() => "Other")).toBeUndefined();
      expect(asked).toStrictEqual([]);
      expect(readdirSync(tickets)).toStrictEqual(["7.md"]);
      expect(readFileSync(join(tickets, "7.md"), "utf8")).toBe("# Mine\n");
    });

    it("a ticket that appears during the question stays, and the answer gets the next number", async () => {
      const { tickets, said, start } = await firstStart();
      await start(() => {
        writeFileSync(join(tickets, "1.md"), "# Mine\n");
        return "Other";
      });
      expect(readFileSync(join(tickets, "1.md"), "utf8")).toBe("# Mine\n");
      expect(readFileSync(join(tickets, "2.md"), "utf8")).toBe("# Other\n");
      expect(said).toStrictEqual(["Created TASK-2. Follow its progress with factory status TASK-2."]);
    });

    it("nothing is written through a link that took the folder's place during the question", async () => {
      const { tickets, said, start } = await firstStart();
      const elsewhere = `${tickets}-elsewhere`;
      mkdirSync(elsewhere);
      const problem = await start(() => {
        rmSync(tickets, { recursive: true });
        symlinkSync(elsewhere, tickets);
        return "Lost";
      });
      expect(readdirSync(elsewhere)).toStrictEqual([]);
      expect(said).toStrictEqual([]);
      expect(problem).toBe(`The first ticket was not saved. ${tickets} is a link or not a folder.`);
    });

    it("it is asked for only once tickets start by themselves, and a failed save is said", async () => {
      const { tickets, asked, start } = await firstStart();
      const answer = () => {
        rmSync(tickets, { recursive: true });
        return "Lost";
      };
      expect(await start(answer, async () => undefined)).toMatch(/don't start by themselves yet/);
      expect(asked).toStrictEqual([]);
      expect(await start(answer)).toMatch(/^The first ticket was not saved\. ENOENT/);
    });
  });

  it("only a real choice is asked, by name", async () => {
    const { asked, choose } = person("octo/two", "Team B");
    const all = [worker("Codex"), worker("Claude", false), code("octo/one", "octo/two"), tracker("A", "B")];
    const found = await findSetUp(all, { ...given, choose });
    if (!("codeHost" in found)) expect.unreachable();
    if (found.codeHost.externalRepoId !== "octo:two") expect.unreachable();
    expect(found.tracker.allowedTeamIds).toStrictEqual(["B"]);
    if (found.automatic !== true) expect.unreachable();
    if (asked.length !== 2) expect.unreachable();
    expect(found.lines.join("\n")).toMatch(
      /Code: octo\/two, branch trunk\.\nTickets: Team B\.\nWork: Codex\.\nMerges: a passed review can approve without you.*sole enabled provider/,
    );

    // Without a terminal nobody is asked. The answer holds the questions.
    const silent = await findSetUp(all, given);
    if (!("missing" in silent)) expect.unreachable();
    expect(silent.missing).toStrictEqual([]);
    expect(silent.choose.map(({ options }) => options)).toStrictEqual([
      ["octo/one", "octo/two"],
      ["Team A", "Team B"],
    ]);
  });

  it("tickets that are ready in a tracker start only after a yes", async () => {
    const toDo = async () => ["A-1 First", "A-2 Second"];
    const all = [worker("Codex"), code("octo/one"), tracker("A")];
    for (const answer of ["yes", "no"]) {
      const { asked, choose } = person(answer);
      const found = await findSetUp(all, { ...given, toDo, choose });
      if (!("automatic" in found)) expect.unreachable();
      expect(found.automatic).toBe(answer === "yes");
      expect(asked).toStrictEqual([
        "2 tickets are marked as to do in Team A, first: A-1 First; A-2 Second. Start working on them now, one at a time?",
      ]);
    }
    const silent = await findSetUp(all, { ...given, toDo });
    if (!("choose" in silent)) expect.unreachable();
    expect(silent.choose[0]?.options).toStrictEqual(["yes", "no"]);
    // Nobody can say what would start.
    const unread = await findSetUp(all, { ...given, toDo: async () => undefined });
    if (!("automatic" in unread)) expect.unreachable();
    if (unread.automatic !== false) expect.unreachable();
  });

  it("what is missing is said in the connector's own words, all at once", async () => {
    const found = await findSetUp([worker("Codex", false), code(), tracker("A")], given);
    if (!("missing" in found)) expect.unreachable();
    expect(found.missing).toStrictEqual([
      "One of these must be ready. Codex: Run Codex login.",
      "Code: Run code login.",
    ]);

    const empty = githubEntry(
      async () => ({
        ok: true,
        hostname: "github.com",
        account: "octo",
        repositories: [{ owner: "octo", name: "new", visibility: "private" }],
        complete: true,
      }),
      async () => ({ ok: false, code: "repository_empty" }),
    );
    const refused = await findSetUp([worker("Codex"), empty, tracker("A")], given);
    if (!("missing" in refused)) expect.unreachable();
    expect(refused.missing).toStrictEqual(["octo/new is empty. Push a first commit to it."]);
  });

  // Why: an agent starts the factory without a terminal and must get an answer that it can read.
  it("up on a machine without any program writes no file and gives what is missing as JSON too", async () => {
    const { user, at } = home();
    for (const path of [at.secrets, at.logins, at.runner]) mkdirSync(path, { mode: 0o700 });
    chmodSync(at.data, 0o700);
    const up = await startCommand(["up"], { HOME: user, PATH: user });
    if (up.status !== 1) expect.unreachable();
    const answer =
      up.stdout.split("\n").find((line) => line.startsWith("{")) ?? expect.unreachable(up.stdout + up.stderr);
    if (JSON.parse(answer).missing.length !== 2) expect.unreachable();
    expect(up.stderr).toMatch(/There is no project file .*\n.*One of these must be ready/);
    expect(up.stderr).toMatch(/Docker does not answer/);
    expect(hasProject(at)).toBe(false);
  });
});

afterEach(async () => {
  const errors: unknown[] = [];
  for (const cleanup of testCleanups.splice(0).reverse()) {
    try {
      await cleanup();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "Test cleanup failed");
});

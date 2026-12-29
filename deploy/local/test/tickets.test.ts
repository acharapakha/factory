// The owner's short command from a research report to tickets: who may run it, what it takes from the project file and
// where it keeps the report.

import { afterEach, describe, expect, it } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deviceLogins } from "../../../packages/connectors/client-auth-file/src/index.ts";
import { linearAgentWorkSource } from "../../../packages/connectors/linear-agent/src/index.ts";
import { agentOptions, FakeLinear, ORG, TEAM } from "../../../packages/connectors/linear-agent/tests/fake-agent.ts";
import { fileSecretStore } from "../../../packages/connectors/secrets-file/src/index.ts";
import { places } from "../factory.ts";
import { type TicketsIo, ticketsCommand } from "../tickets.ts";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

const PROJECT = "11111111-aaaa-4111-8111-111111111111";
const OTHER_TEAM = "7ea00000-0000-4000-8000-000000000002";
const ITEM = "item-1";
const contract = (name: string) =>
  JSON.parse(readFileSync(new URL(`../../../packages/contracts/fixtures/valid/work/${name}`, import.meta.url), "utf8"))
    .value;

const ticket = (key: string) => ({
  key,
  title: `Ticket ${key}`,
  today: "Nothing.",
  after: "Something.",
  files: [`src/${key}.ts`],
  checks: [{ text: "It works" }],
  blockedBy: [],
});

function report(): string {
  const answer = contract("ResearchResult/none.json");
  const stored = contract("ResearchReport/example.json");
  stored.body.findings = `\`\`\`json\n${JSON.stringify({ version: 1, tickets: [ticket("read")] })}\n\`\`\``;
  answer.result = { variant: "report", resultDigest: `sha256:${"a".repeat(64)}`, report: stored, labels: {} };
  return JSON.stringify(answer);
}

const EXAMPLE = readFileSync(new URL("../project.example.yaml", import.meta.url), "utf8");
const projectFile = (teams: readonly string[]) =>
  EXAMPLE.replace("<uuid>", PROJECT)
    .replace("<a model name that this program knows>", "claude-test")
    .replace("<team ID>", teams.join(", "))
    .replaceAll("<account that gh is logged in with>", "author")
    .replace("<owner>:<repository>", "octo:repo")
    .replace("<organization ID>:<organization name>", `${ORG.id}:${ORG.slug}`);

async function home(teams: readonly string[] = [TEAM]) {
  const user = realpathSync(mkdtempSync(join(tmpdir(), "factory-tickets-")));
  registerTestCleanup(() => rmSync(user, { recursive: true, force: true }));
  const at = places(join(user, "trial"));
  for (const folder of [at.home, at.logins]) {
    mkdirSync(folder, { mode: 0o700 });
    chmodSync(folder, 0o700);
  }
  writeFileSync(join(at.home, "project.yaml"), projectFile(teams), { mode: 0o600 });
  mkdirSync(join(user, "bin"));
  writeFileSync(join(user, "bin/claude"), "");
  const logins = deviceLogins(at.logins, fileSecretStore);
  const env = {
    HOME: user,
    FACTORY_HOME: at.home,
    PATH: join(user, "bin"),
    FACTORY_LINEAR_PLUGIN: "/plugin",
    FACTORY_PORT: "9100",
    FACTORY_TOKEN: (await logins.create("desk"))(),
  };

  const fake = new FakeLinear();
  const reads: Parameters<NonNullable<TicketsIo["readResult"]>>[] = [];
  const opened: NodeJS.ProcessEnv[] = [];
  const run = async (argv: string[], io: TicketsIo = {}) => {
    const lines: string[] = [];
    const code = await ticketsCommand(argv, {
      env,
      places: at,
      print: (line) => lines.push(line),
      readResult: async (...args) => {
        reads.push(args);
        return { code: 0, stdout: report() };
      },
      open: (target, given) => {
        opened.push(given);
        return linearAgentWorkSource(agentOptions(fake, target));
      },
      ...io,
    });
    return { code, out: lines.join("\n") };
  };
  const digest = (out: string) => {
    const found = /--seen (sha256:[0-9a-f]{64})$/.exec(out)?.[1];
    if (!found) expect.unreachable(out);
    return found;
  };
  return { at, env, logins, fake, reads, opened, run, digest };
}

describe("tickets", () => {
  // A chat login cannot authorize ticket creation on behalf of the owner.
  it("only the owner's own terminal login reaches the report", async () => {
    const { env, logins, reads, run } = await home();
    const chat = (await logins.create("chat", undefined, undefined, true))();
    const program = (await logins.create("program", "helper"))();
    for (const refused of [
      { ...env, FACTORY_TOKEN: chat },
      { ...env, FACTORY_TOKEN: program },
      { ...env, FACTORY_TOKEN: "unknown" },
      { ...env, FACTORY_TOKEN: "" },
      { ...env, FACTORY_TOKEN_FILE: "" },
    ]) {
      expect(await run([ITEM], { env: refused })).toStrictEqual({
        code: 1,
        out: "Set FACTORY_TOKEN to the owner's own terminal login.",
      });
    }
    if (reads.length !== 0) expect.unreachable();
  });

  // A malformed request should fail before touching a tracker.
  it("wrong options end with one line and 2", async () => {
    const { reads, run } = await home();
    for (const argv of [[], ["a.b"], ["../x"], [ITEM, "more"], [ITEM, "--unknown"], [ITEM, "--seen"]]) {
      const { code, out } = await run(argv);
      expect(code, argv.join(" ")).toBe(2);
      expect(out).toMatch(/^Use: pnpm factory:tickets [^\n]*$/);
    }
    if (reads.length !== 0) expect.unreachable();
  });

  // Ticket creation must use exactly the report the owner previewed.
  it("the list is shown, and only its digest creates it", async () => {
    const { env, fake, reads, opened, run, digest } = await home();
    const shown = await run([ITEM]);
    expect(shown.code, shown.out).toBe(0);
    expect(shown.out).toMatch(/## read: Ticket read/);
    expect(reads[0]?.slice(0, 2)).toStrictEqual([PROJECT, ITEM]);
    expect(reads[0]?.[2]).toStrictEqual({
      HOME: env.HOME,
      FACTORY_HOME: env.FACTORY_HOME,
      PATH: env.PATH,
      FACTORY_TOKEN: env.FACTORY_TOKEN,
      FACTORY_API_URL: "http://127.0.0.1:9100",
    });

    const wrong = await run([ITEM, "--seen", `sha256:${"b".repeat(64)}`]);
    if (wrong.code !== 1) expect.unreachable();
    expect(wrong.out).toMatch(/has changed since it was shown/);
    if (opened.length !== 0) expect.unreachable();
    if (fake.mutations !== 0) expect.unreachable();

    const created = await run([ITEM, "--seen", digest(shown.out)]);
    expect(created.code, created.out).toBe(0);
    if (fake.issues.size !== 1) expect.unreachable();
    expect(opened).toStrictEqual([
      {
        HOME: env.HOME,
        PATH: env.PATH,
        FACTORY_CLAUDE_PROGRAM: join(env.HOME, "bin/claude"),
        FACTORY_LINEAR_PLUGIN: "/plugin",
      },
    ]);
  });

  // A guessed team could receive another team's work.
  it("with two teams one of them must be named", async () => {
    const { run, digest, opened } = await home([TEAM, OTHER_TEAM]);
    const needed = { code: 1, out: `Name the team with --team: ${TEAM}, ${OTHER_TEAM}` };
    expect(await run([ITEM])).toStrictEqual(needed);
    expect(await run([ITEM, "--team", "7ea00000-0000-4000-8000-000000000003"])).toStrictEqual(needed);
    const shown = await run([ITEM, "--team", OTHER_TEAM]);
    expect(shown.code, shown.out).toBe(0);
    expect(shown.out).toMatch(new RegExp(`Team: ${OTHER_TEAM}`));
    digest(shown.out);
    if (opened.length !== 0) expect.unreachable();
  });

  // A changed project file can redirect a previously reviewed request.
  it("the preview names the project file's Linear project, and its digest covers it", async () => {
    const { at, fake, opened, run, digest } = await home();
    const without = await run([ITEM]);
    expect(without.out).not.toMatch(/^Project:/m);

    const name = (project: string) =>
      writeFileSync(join(at.home, "project.yaml"), `${projectFile([TEAM])}\nlinearProjectId: ${project}\n`);
    name("linear-project");
    const shown = await run([ITEM]);
    expect(shown.code, shown.out).toBe(0);
    expect(shown.out).toMatch(/^Project: "linear-project"$/m);
    expect(digest(shown.out)).not.toBe(digest(without.out));

    name("other-project");
    const stale = await run([ITEM, "--seen", digest(shown.out)]);
    if (stale.code !== 1) expect.unreachable();
    expect(stale.out).toMatch(/has changed since it was shown/);
    if (opened.length !== 0) expect.unreachable();
    if (fake.mutations !== 0) expect.unreachable();
  });

  // Why: the ID of another tracker can look like Linear's. Its tickets must never go to Linear.
  it("a project that names another tracker after the preview gets no ticket in Linear", async () => {
    const { at, fake, opened, run, digest } = await home();
    const shown = await run([ITEM]);
    writeFileSync(
      join(at.home, "project.yaml"),
      projectFile([TEAM]).replace("connector: connector-linear", "connector: connector-other"),
    );
    const out = "This command creates tickets only in Linear. The project's tracker is connector-other.";
    expect(await run([ITEM, "--seen", digest(shown.out)])).toStrictEqual({ code: 1, out });
    expect(await run([ITEM])).toStrictEqual({ code: 1, out });
    if (opened.length !== 0) expect.unreachable();
    if (fake.mutations !== 0) expect.unreachable();
  });

  // Retrying a lost response must not duplicate tickets.
  it("a second call finds the saved report and its journal in the same place", async () => {
    const { at, fake, run, digest } = await home();
    const file = join(at.home, "plans", `${ITEM}.json`);
    const seen = digest((await run([ITEM])).out);
    const first = await run([ITEM, "--seen", seen]);
    expect(first.code, first.out).toBe(0);
    expect(readFileSync(file, "utf8")).toBe(report());
    if ((statSync(join(at.home, "plans")).mode & 0o777) !== 0o700) expect.unreachable();
    if ((statSync(file).mode & 0o777) !== 0o600) expect.unreachable();
    if (!existsSync(`${file}.tickets.json`)) expect.unreachable();

    const written = fake.mutations;
    expect(await run([ITEM, "--seen", seen])).toStrictEqual(first);
    if (fake.mutations !== written) expect.unreachable();
  });

  // The owner needs to distinguish unfinished research from a failed lookup.
  it("an item without a result is said to have none", async () => {
    const { at, run } = await home();
    const none = JSON.stringify(contract("ResearchResult/none.json"));
    for (const answer of [
      { code: 0, stdout: none },
      { code: 1, stdout: report() },
    ]) {
      expect(await run([ITEM], { readResult: async () => answer })).toStrictEqual({
        code: 1,
        out: "No result was found for this item.",
      });
    }
    if (existsSync(join(at.home, "plans"))) expect.unreachable();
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

// The first project of a new machine: what is found, what is asked and what is written.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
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
import { type TestContext, test } from "node:test";
import { machineDefaults } from "../../../packages/features/projects/src/api/index.ts";
import { loadPacks } from "../../../packages/platform/packs/src/index.ts";
import { CONNECTORS, type Connector, githubEntry } from "../connectors.ts";
import { places } from "../factory.ts";
import { readProjects } from "../projects.ts";
import { findSetUp, firstProject, hasProject, startTickets } from "../setup.ts";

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

function home(t: TestContext) {
  const user = realpathSync(mkdtempSync(join(tmpdir(), "first-setup-")));
  t.after(() => rmSync(user, { recursive: true, force: true }));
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

// Why: this is the whole promise: one program, one repository and no tracker, and nobody writes a file.
test("with one of each nothing is asked, and the written file is one that a start takes", async (t) => {
  for (const name of ["Claude", "Codex", "Antigravity"]) {
    const { user, at } = home(t);
    assert.equal(hasProject(at), false);
    assert.equal(await firstProject(at, { HOME: user }, user, [worker(name), code("octo/widget"), folder]), undefined);
    assert.equal(hasProject(at), true);
    const file = join(at.home, "project.yaml");
    assert.equal(statSync(file).mode & 0o777, 0o600);
    const { projects } = readProjects(at.home, machineDefaults({ image: "none", dataRoot: "/" }, await loadPacks()));
    const [only] = projects;
    assert.ok(only);
    assert.equal(only.approvalCode, false);
    assert.equal(only.project.workType, "ticket_with_review");
    assert.deepEqual(only.project.configuration.repos, [
      {
        repoId: "main",
        codeHostInstanceId: "github:gh:github.com:octo",
        externalRepoId: "octo:widget",
        baseRef: "trunk",
      },
    ]);
    assert.deepEqual(only.claims.teams.length, 1);
    assert.doesNotMatch(readFileSync(file, "utf8"), /provider|model|effort|profileId/);
    assert.ok(existsSync(join(at.data, "tickets/TASK")));
    const note = join(at.home, ".starts-tickets");
    const original = readFileSync(note, "utf8");
    assert.equal(original, readFileSync(file, "utf8"));

    // Other tickets than those that were agreed to need a yes of their own.
    writeFileSync(file, original.replaceAll("TASK", "OTHER"));
    assert.match((await startTickets(at, { HOME: user }, "/none")) ?? "", /was changed, so no ticket starts/);
    assert.ok(!existsSync(note));

    writeFileSync(note, original);
    rmSync(file);
    assert.match((await startTickets(at, { HOME: user }, "/none")) ?? "", /was changed, so no ticket starts/);
    assert.ok(!existsSync(note));
  }
});

test("automatic starts pass FACTORY_HOME to the terminal and keep HOME", async (t) => {
  const { user } = home(t);
  const at = places(join(user, "trial"));
  mkdirSync(at.home);
  for (const file of ["project.yaml", ".starts-tickets"]) writeFileSync(join(at.home, file), "projectId: test\n");
  mkdirSync(join(user, "apps/cli/src"), { recursive: true });
  const cli = join(user, "apps/cli/src/main.ts");
  writeFileSync(cli, 'if (process.env.FACTORY_HOME !== process.env.HOME + "/trial") process.exit(1);');
  assert.equal(await startTickets(at, { HOME: user, FACTORY_HOME: at.home }, user), undefined);
});

test("only a real choice is asked, by name", async () => {
  const { asked, choose } = person("octo/two", "Team B");
  const all = [worker("Codex"), worker("Claude", false), code("octo/one", "octo/two"), tracker("A", "B")];
  const found = await findSetUp(all, { ...given, choose });
  assert.ok("codeHost" in found);
  assert.equal(found.codeHost.externalRepoId, "octo:two");
  assert.deepEqual(found.tracker.allowedTeamIds, ["B"]);
  assert.equal(found.automatic, true);
  assert.equal(asked.length, 2);
  assert.match(
    found.lines.join("\n"),
    /Code: octo\/two, branch trunk\.\nTickets: Team B\.\nWork: Codex\.\nMerges: you /,
  );

  // Without a terminal nobody is asked. The answer holds the questions.
  const silent = await findSetUp(all, given);
  assert.ok("missing" in silent);
  assert.deepEqual(silent.missing, []);
  assert.deepEqual(
    silent.choose.map(({ options }) => options),
    [
      ["octo/one", "octo/two"],
      ["Team A", "Team B"],
    ],
  );
});

test("tickets that are ready in a tracker start only after a yes", async () => {
  const toDo = async () => ["A-1 First", "A-2 Second"];
  const all = [worker("Codex"), code("octo/one"), tracker("A")];
  for (const answer of ["yes", "no"]) {
    const { asked, choose } = person(answer);
    const found = await findSetUp(all, { ...given, toDo, choose });
    assert.ok("automatic" in found);
    assert.equal(found.automatic, answer === "yes");
    assert.deepEqual(asked, [
      "2 tickets are marked as to do in Team A, first: A-1 First; A-2 Second. Start working on them now, one at a time?",
    ]);
  }
  const silent = await findSetUp(all, { ...given, toDo });
  assert.ok("choose" in silent);
  assert.deepEqual(silent.choose[0]?.options, ["yes", "no"]);
  // Nobody can say what would start.
  const unread = await findSetUp(all, { ...given, toDo: async () => undefined });
  assert.ok("automatic" in unread);
  assert.equal(unread.automatic, false);
});

test("what is missing is said in the connector's own words, all at once", async () => {
  const found = await findSetUp([worker("Codex", false), code(), tracker("A")], given);
  assert.ok("missing" in found);
  assert.deepEqual(found.missing, ["One of these must be ready. Codex: Run Codex login.", "Code: Run code login."]);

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
  assert.ok("missing" in refused);
  assert.deepEqual(refused.missing, ["octo/new is empty. Push a first commit to it."]);
});

// Why: an agent starts the factory without a terminal and must get an answer that it can read.
test("up on a machine without any program writes no file and gives what is missing as JSON too", (t) => {
  const { user, at } = home(t);
  for (const path of [at.secrets, at.logins, at.runner]) mkdirSync(path, { mode: 0o700 });
  chmodSync(at.data, 0o700);
  const up = spawnSync(process.execPath, ["deploy/local/factory.ts", "up"], {
    env: { HOME: user, PATH: user },
    encoding: "utf8",
  });
  assert.equal(up.status, 1);
  const answer = up.stdout.split("\n").find((line) => line.startsWith("{")) ?? assert.fail(up.stdout + up.stderr);
  assert.equal(JSON.parse(answer).missing.length, 2);
  assert.match(up.stderr, /There is no project file .*\n.*One of these must be ready/);
  assert.match(up.stderr, /Docker does not answer/);
  assert.equal(hasProject(at), false);
});

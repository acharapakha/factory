// A chat asks for a second project while the factory runs: no file is edited, and nothing is started again.
// Run with node --test scripts/projects.live.ts after building sandbox-base:local. It needs Docker and python3. The
// request takes the real way: a chat's login, the agents' tool, the API, the queue, the lookup and the setup. Only
// Claude, GitHub and Linear are stand-ins, where the factory calls them. PROJECTS_PART picks one of the two tests.

import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { type TestContext, test } from "node:test";
import { setTimeout } from "node:timers/promises";
import { promisify } from "node:util";
import { toolClient } from "../apps/cli/tests/tool-client.ts";
import { seedRepository } from "../apps/worker/tests/stand-ins/code-host.ts";
import {
  codeOf,
  emptyHome,
  inRepository,
  installClaude,
  ownerSteps,
  ownersTerminal,
  repository,
  until,
} from "./first-ticket-machine.ts";

const run = promisify(execFile);
const only = (part: string) => ({
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: This live test starts outside Turborepo.
  skip: ![undefined, "", part].includes(process.env.PROJECTS_PART),
  timeout: 1_100_000,
});
const widget = { owner: "octo", name: "widget", defaultBranch: "main" };
const docs = { ...widget, name: "docs" };
const site = { ...widget, name: "site" };

/** A home with one project, a repository and a ticket for a second one, and a login for a chat. */
async function machine(t: TestContext) {
  const { user, env, outside, at } = await emptyHome();
  const stops: (() => Promise<unknown>)[] = [];
  t.after(async () => {
    // The factory first: it needs its database and Temporal to end in order.
    for (const stop of stops) await stop();
    await run(inRepository("deploy/local/stack.sh"), ["reset"], { env, cwd: repository, maxBuffer: 1e8 });
  });
  const node = async (args: string[], more: Record<string, string> = {}) =>
    (await run(process.execPath, args, { cwd: repository, env: { ...env, FACTORY_LOGIN_ROOT: at.logins, ...more } }))
      .stdout;
  await node(["deploy/local/factory.ts", "secrets"]);
  const steps = ownerSteps(at);
  steps.account();
  steps.approvalCode();
  steps.project(true);
  const { turns } = installClaude(user);
  writeFileSync(turns, "no turn waits here\n");
  writeFileSync(join(user, "gh"), "#!/bin/sh\nexit 1\n", { mode: 0o700 });
  const plugin = join(user, ".claude/plugins/synced/one/tickets");
  mkdirSync(join(plugin, ".claude-plugin"), { recursive: true });
  writeFileSync(join(plugin, ".claude-plugin/plugin.json"), JSON.stringify({ name: "tickets" }));
  const servers = { linear: { type: "http", url: "https://mcp.linear.app/mcp" } };
  writeFileSync(join(plugin, ".mcp.json"), JSON.stringify({ mcpServers: servers }, null, 2));

  await seedRepository({ folder: outside, repo: widget }, { "greeting.txt": "Hello\n" }, "sha1");
  for (const repo of [docs, site])
    await seedRepository({ folder: join(outside, repo.name), repo }, { "greeting.txt": "Hello\n" }, "sha1");
  const ticket = { title: "Greet the world", description: "Say hello to all." };
  const tickets = [
    { ...ticket, identifier: "EX-1", teamId: "team-1" },
    { ...ticket, identifier: "DOC-1", teamId: "team-2" },
  ];
  writeFileSync(join(outside, "tickets.json"), JSON.stringify(tickets));

  const said: string[] = [];
  /** The real start command. Gives the running factory, or what it wants the owner to do first. */
  async function start() {
    const mark = said.length;
    const child = spawn(process.execPath, ["scripts/first-ticket-program.ts", "up"], {
      cwd: repository,
      env: { ...env, FIRST_TICKET_OUTSIDE: outside },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const closed = once(child, "close");
    stops.push(() => {
      child.kill("SIGTERM");
      return closed;
    });
    const ready = Promise.withResolvers<"runs">();
    for (const stream of [child.stdout, child.stderr])
      createInterface({ input: stream }).on("line", (line) => {
        said.push(line);
        // biome-ignore lint/suspicious/noUndeclaredEnvVars: This live test starts outside Turborepo.
        if (process.env.FIRST_TICKET_LOG) console.error(line);
        if (line.startsWith("The factory runs")) ready.resolve("runs");
      });
    const first = await Promise.race([ready.promise, closed]);
    return { child, closed, runs: first === "runs", lines: () => said.slice(mark) };
  }

  const owner = (await node(["apps/api/src/main.ts", "login", "create", "desk"])).trim();
  const chat = (
    await node(["apps/api/src/main.ts", "login", "create", "chat", "--chats"], { FACTORY_TOKEN: owner })
  ).trim();
  const login = join(user, "chat-login");
  writeFileSync(login, chat, { mode: 0o600 });
  const tool = () =>
    toolClient({
      PATH: process.env.PATH ?? "",
      FACTORY_API_URL: `http://127.0.0.1:${env.FACTORY_PORT}`,
      FACTORY_TOKEN_FILE: login,
      FACTORY_STATE_DIR: join(user, "chat"),
      // What the owner's terminal would hand down. The tool must not take it.
      FACTORY_TOKEN: owner,
    });
  const terminal = (token: string, folder: string) => {
    const home = join(user, folder);
    mkdirSync(home);
    return ownersTerminal(home, env.FACTORY_PORT, token, said);
  };
  return { at, env, outside, said, start, tool, terminal, owner, chat, secret: steps.secret };
}
type Machine = Awaited<ReturnType<typeof machine>>;
type Tool = Awaited<ReturnType<Machine["tool"]>>;

const last = (lines: readonly string[]) =>
  lines
    .filter((line) => !line.startsWith("[local stack]"))
    .slice(-60)
    .join("\n");

/** The chat looks again until the project is ready, as the tool tells it to. */
const isReady = (tool: Tool, { said }: Machine) =>
  until("the second project", 400_000, async () => {
    const { json } = await tool.call("projects");
    const row = json.projects?.find((project: { name: string }) => project.name === docs.name);
    assert.ok(!["refused", "down"].includes(row?.state), `${JSON.stringify(row)}\n${last(said)}`);
    return row?.state === "ready" ? String(row.projectId) : undefined;
  });

/** The chat starts the ticket that it has read. */
async function startTicket(tool: Tool, ticket: string, project: string) {
  const { json: read } = await tool.call("ticket", { ticket, project });
  const { json } = await tool.call("start", { ticket, project, digest: read.digest });
  assert.equal(json.status, "applied", JSON.stringify(json));
  return String(json.result.id);
}

/** Everything that the launcher runs, by name. A program that was started again has another process ID. */
const programs = ({ at }: Machine): ReadonlyMap<string, number> =>
  new Map(
    JSON.parse(readFileSync(at.running, "utf8")).map(({ name, pid }: { name: string; pid: number }) => [name, pid]),
  );

// Why: the owner's wish is one sentence in a chat. Each part of the way is tested alone. Only this shows that a project
// comes to work without an edited file or a restart, and that the project beside it doesn't notice.
test(
  "a chat adds a project to the running factory, and tickets of both projects are delivered side by side",
  only("beside"),
  async (t) => {
    const home = await machine(t);
    const { at, outside, said, secret } = home;
    const factory = await home.start();
    assert.ok(factory.runs, last(said));
    const before = programs(home);
    const file = readFileSync(join(at.home, "project.yaml"), "utf8");
    const [first = ""] = /^projectId: (.*)$/m.exec(file)?.slice(1) ?? [];
    const tool = await home.tool();
    t.after(() => tool.close());

    const firstItem = await startTicket(tool, "EX-1", first);

    const wrongRepository = await tool.call("project_add", { repository: "octo/nothing", team: "Documents" });
    assert.equal(wrongRepository.isError, true);
    assert.match(wrongRepository.json.message, /^GitHub shows no repository octo\/nothing to the factory's login\./);
    const wrongTeam = await tool.call("project_add", { repository: "octo/docs", team: "ment" });
    assert.equal(wrongTeam.isError, true);
    assert.match(wrongTeam.json.message, /^No Linear team .* "ment"\. Similar teams: DOC \("Documents"\)\.$/);

    const asked = await tool.call("project_add", { repository: "octo/docs", team: "Documents" });
    assert.equal(asked.isError, false, JSON.stringify(asked.json));
    const second = await isReady(tool, home);
    const secondItem = await startTicket(tool, "DOC-1", second);

    // No file was edited, and nothing that ran was started again.
    assert.equal(readFileSync(join(at.home, "project.yaml"), "utf8"), file);
    assert.deepEqual(readdirSync(join(at.home, "projects")), ["docs.yaml"]);
    assert.equal(statSync(join(at.home, "projects/docs.yaml")).mode & 0o777, 0o600);
    const now = programs(home);
    for (const [name, pid] of before) assert.equal(now.get(name), pid, `${name} was started again`);
    // Whatever words name the repository and the team, a request never takes over a project that exists.
    const served = readFileSync(join(at.home, "projects/docs.yaml"), "utf8");
    for (const asked of [
      { repository: "octo/docs", team: "Documents" },
      { repository: "Octo/Docs", team: "doc" },
    ]) {
      const again = await tool.call("project_add", { ...asked, name: "other" });
      assert.equal(again.isError, true, JSON.stringify(again.json));
      assert.match(again.json.message, /already belongs to the project docs\./);
    }
    assert.deepEqual(readdirSync(join(at.home, "projects")), ["docs.yaml"]);
    assert.equal(readFileSync(join(at.home, "projects/docs.yaml"), "utf8"), served);

    // A file of the owner counts from the next start. Until then the chat can't see that project, so it isn't named.
    const own = join(at.home, "projects/private-plans.yaml");
    const third = file.replace(first, randomUUID()).replace("octo:widget", "octo:site").replace("team-1", "team-3");
    writeFileSync(own, third, { mode: 0o600 });
    const hidden = await tool.call("project_add", { repository: "octo/site", team: "Documents" });
    rmSync(own);
    assert.equal(hidden.isError, true, JSON.stringify(hidden.json));
    assert.match(hidden.json.message, /^The repository octo\/site already belongs to another project\.$/);
    assert.doesNotMatch(JSON.stringify([hidden.json, (await tool.call("projects")).json]), /private-plans/);

    const terminal = home.terminal(home.owner, "owner-terminal");
    const chat = home.terminal(home.chat, "chat-terminal");
    const status = async (project: string, item: string) => {
      // When one of two waits has failed, the other must not go on.
      t.signal.throwIfAborted();
      const { code, text } = await terminal(["--project", project, "status", item, "--json"]);
      assert.doesNotMatch(text, /"status":"(failed|cancelled)"/, last(said));
      return code === 0 ? text : "";
    };
    const waiting = (project: string, item: string) =>
      until(
        `the approval request of ${item}`,
        400_000,
        async () => /"waitingApprovals":\["([^"]+)"/.exec(await status(project, item))?.[1],
      );
    const both = [
      { project: first, item: firstItem, folder: outside },
      { project: second, item: secondItem, folder: join(outside, docs.name) },
    ];
    // Both wait for the owner at the same time, so neither had to end for the other to begin.
    const requests = await Promise.all(both.map(({ project, item }) => waiting(project, item)));
    let used = "";
    for (const [index, { project }] of both.entries()) {
      const request = requests[index] ?? "";
      // The login that added the project decides nothing in it.
      const refused = await chat(["--project", project, "approve", request], codeOf(secret));
      assert.notEqual(refused.code, 0, refused.text);
      // One code opens one approval.
      used = await until("the next code", 60_000, () => (codeOf(secret) === used ? undefined : codeOf(secret)));
      const approved = await terminal(["--project", project, "approve", request], used);
      assert.equal(approved.code, 0, approved.text);
    }
    await Promise.all(
      both.map(({ project, item }) =>
        until(
          `the merge of ${item}`,
          600_000,
          async () => /"status":"closed"/.test(await status(project, item)) || undefined,
        ),
      ),
    );
    for (const { folder } of both) {
      const { stdout } = await run("git", ["-C", join(folder, "repository.git"), "show", "main:greeting.txt"]);
      assert.equal(stdout, "Hello, world\n");
      const { writes } = JSON.parse(readFileSync(join(folder, "remote.json"), "utf8"));
      assert.deepEqual(
        writes.map((line: string) => line.split(" ")[0]),
        ["push", "open", "merge"],
      );
    }

    // The next start takes both from their files.
    factory.child.kill("SIGINT");
    assert.deepEqual(await factory.closed, [0, null], last(said));
    const next = await home.start();
    assert.ok(next.runs, last(said));
    const { json } = await tool.call("projects");
    const states = json.projects.map(({ projectId = "", state }: { projectId?: string; state: string }) =>
      `${projectId} ${state}`.trim(),
    );
    // The refused requests stay in the list with their reasons.
    const expected = [`${first} ready`, `${second} ready`, ...Array(4).fill("refused")];
    assert.deepEqual(states.sort(), expected.sort());
    next.child.kill("SIGINT");
    assert.deepEqual(await next.closed, [0, null], last(said));
    assert.ok(![home.owner, home.chat].some((login) => said.join("\n").includes(login)), "a program printed a login");
  },
);

// Why: an addition takes minutes and passes through four programs. If the computer stops in the middle, the owner must
// not have to find out what is half done: the same request goes on, with the same project.
test("a request goes on after the launcher dies in each of its steps", only("crash"), async (t) => {
  const home = await machine(t);
  const { at, outside, said } = home;
  const dying = join(outside, "launcher-dies");

  /** Does what a refused start tells the owner to do, as they would, and starts again. */
  async function startAfterCrash() {
    for (let tries = 0; tries < 10; tries += 1) {
      const factory = await home.start();
      if (factory.runs) return factory;
      const [code] = await factory.closed;
      const told = factory.lines().join("\n");
      assert.equal(code, 1, last(said));
      const processes = /Stop it with: kill ([\d ]+)/.exec(told)?.[1]?.trim().split(" ") ?? [];
      const container = /docker rm -f (\S+)/.exec(told)?.[1];
      assert.ok(processes.length > 0 || container || /uses port/.test(told), told);
      for (const pid of processes) process.kill(Number(pid));
      // The old proxy takes its container with it. Only one that is left alone has to be removed.
      if (container && processes.length === 0) await run("docker", ["rm", "-f", container], { env: home.env });
      await until(
        "the end of the old programs",
        60_000,
        () =>
          processes.every((pid) => {
            try {
              process.kill(Number(pid), 0);
              return false;
            } catch {
              return true;
            }
          }) || undefined,
      );
    }
    throw new Error(`The factory doesn't start again.\n${last(said)}`);
  }

  let factory = await home.start();
  assert.ok(factory.runs, last(said));
  const tool = await home.tool();
  t.after(() => tool.close());
  const steps = ["in the lookup of docs", "in the setup of docs", "after the setup of docs", "in the start of docs"];
  const [firstStep = "", ...others] = steps;
  writeFileSync(dying, firstStep);
  // The chat may lose its answer with the factory. The request is stored before anything is done for it.
  const asked = tool.call("project_add", { repository: "octo/docs", team: "Documents" }).catch(() => undefined);
  const ids = new Set<string>();
  for (const next of [...others, undefined]) {
    const died = await Promise.race([factory.closed, setTimeout(240_000, undefined, { ref: false })]);
    assert.ok(died, `the launcher never came to its next step: ${JSON.stringify((await tool.call("projects")).json)}`);
    const [, signal] = died;
    assert.equal(signal, "SIGKILL", last(said));
    assert.ok(!existsSync(dying), "the launcher did not die where it should");
    for (const name of readdirSync(join(at.home, "project-requests")).filter((name) => name.endsWith(".state.json")))
      ids.add(JSON.parse(readFileSync(join(at.home, "project-requests", name), "utf8")).projectId);
    if (next) writeFileSync(dying, next);
    factory = await startAfterCrash();
  }
  await asked;
  const second = await isReady(tool, home);
  assert.deepEqual([...ids], [second], "the request changed its project on the way");
  assert.deepEqual(readdirSync(join(at.home, "projects")), ["docs.yaml"]);
  const { json } = await tool.call("projects");
  assert.equal(json.projects.length, 2, JSON.stringify(json.projects));

  // It works like any other one.
  const item = await startTicket(tool, "DOC-1", second);
  await until("the approval request", 400_000, async () => {
    const { json: status } = await tool.call("status", { item, project: second });
    assert.doesNotMatch(String(status.status), /failed|cancelled/, last(said));
    return status.waitingApprovals?.length ? true : undefined;
  });
  factory.child.kill("SIGINT");
  assert.deepEqual(await factory.closed, [0, null], last(said));
});

// A chat asks for a second project while the factory runs: no file is edited, and nothing is started again.
// Run with node --test scripts/projects.live.ts after building sandbox-base:local. It needs Docker and python3. The
// request takes the real way: a chat's login, the agents' tool, the API, the queue, the lookup and the setup. Only
// Claude, GitHub and Linear are stand-ins, where the factory calls them. PROJECTS_PART picks one of the four tests.

import { expect, onTestFinished, test } from "bun:test";
import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout } from "node:timers/promises";
import { promisify } from "node:util";
import { refusalMessage } from "../apps/cli/src/refusal-message.ts";
import { toolClient } from "../apps/cli/tests/tool-client.ts";
import { seedRepository } from "../apps/worker/tests/stand-ins/code-host.ts";
import { addresses } from "../deploy/local/factory.ts";
import "../packages/testkit/src/leftovers.ts";
import {
  codeOf,
  emptyHome,
  inRepository,
  installClaude,
  isPublished,
  ownerSteps,
  ownersTerminal,
  repository,
  until,
} from "./first-ticket-machine.ts";

const run = promisify(execFile);
const parts = ["beside", "crash", "restore", "update"] as const;
// biome-ignore lint/suspicious/noUndeclaredEnvVars: This live test starts outside Turborepo.
const chosen = process.env.PROJECTS_PART || undefined;
expect(
  chosen === undefined || parts.some((part) => part === chosen),
  `PROJECTS_PART names no part: ${chosen}`,
).toBeTruthy();
const only = (part: (typeof parts)[number]) => ({
  skip: chosen !== undefined && chosen !== part,
  // A CI job has 20 minutes, and some of them go to the images. The test has to end first, to say what it saw.
  timeout: 840_000,
});

/** Sends it a signal, unless it has ended. */
function signal(pid: number, name: NodeJS.Signals | 0) {
  try {
    return process.kill(pid, name);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ESRCH") return false;
    throw error;
  }
}
const widget = { owner: "octo", name: "widget", defaultBranch: "main" };
const docs = { ...widget, name: "docs" };
const site = { ...widget, name: "site" };

/** Ends what the last start in this home wrote down, and only that. */
async function endPrograms({ at, env }: Pick<Awaited<ReturnType<typeof emptyHome>>, "at" | "env">) {
  if (!existsSync(at.running)) return;
  const left: { pid: number }[] = JSON.parse(readFileSync(at.running, "utf8"));
  if (left.length === 0) return;
  const ended = () => left.every(({ pid }) => !signal(pid, 0)) || undefined;
  for (const { pid } of left) signal(pid, "SIGTERM");
  await until("the end of the programs", 30_000, ended).catch(() => {
    for (const { pid } of left) signal(pid, "SIGKILL");
  });
  const { stdout } = await run("docker", ["ps", "-aq", "--filter", `name=^${addresses(env).proxy}$`], { env });
  if (stdout.trim()) await run("docker", ["rm", "--force", stdout.trim()], { env });
}

/** A home with one project, a repository and a ticket for a second one, and a login for a chat. */
async function machine() {
  const { user, env, outside, at } = await emptyHome();
  const stops: (() => Promise<unknown>)[] = [];
  onTestFinished(async () => {
    // The factory first: it needs its database and Temporal to end in order.
    for (const stop of stops) await stop();
    // A killed launcher leaves its programs and the proxy's container. The next start would have named them.
    await endPrograms({ at, env });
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
    { ...ticket, identifier: "DOC-2", teamId: "team-2" },
  ];
  writeFileSync(join(outside, "tickets.json"), JSON.stringify(tickets));

  const said: string[] = [];
  /** The real start command. Gives the running factory, or what it wants the owner to do first. */
  async function start(...options: string[]) {
    const mark = said.length;
    const child = spawn(process.execPath, ["scripts/first-ticket-program.ts", "up", ...options], {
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
  return { user, at, env, outside, said, node, start, tool, terminal, owner, chat, secret: steps.secret };
}
type Machine = Awaited<ReturnType<typeof machine>>;
type Tool = Awaited<ReturnType<Machine["tool"]>>;

const last = (lines: readonly string[]) =>
  lines
    .filter((line) => !line.startsWith("[local stack]"))
    .slice(-60)
    .join("\n");

/** The factory says that it runs a moment before it takes requests. */
const takesProjects = (tool: Tool) =>
  until("the open queue", 30_000, async () => (await tool.call("projects")).json.acceptsProjects || undefined);

/** The chat looks again until the project is ready, as the tool tells it to. */
const isReady = (tool: Tool, { said }: Machine) =>
  until("the second project", 400_000, async () => {
    const { json } = await tool.call("projects");
    // A refused request for the same name stays in the list, and before the new one while that is being set up.
    const row = json.projects?.find(
      (project: { name: string; linearTeam?: string }) =>
        project.name === docs.name && project.linearTeam === "Documents",
    );
    expect(!["refused", "down"].includes(row?.state), `${JSON.stringify(row)}\n${last(said)}`).toBeTruthy();
    return row?.state === "ready" ? String(row.projectId) : undefined;
  });

/** The chat starts the ticket that it has read. */
async function startTicket(tool: Tool, ticket: string, project: string) {
  const { json: read } = await tool.call("ticket", { ticket, project });
  const { json } = await tool.call("start", { ticket, project, digest: read.digest });
  expect(json.status, JSON.stringify(json)).toBe("applied");
  return String(json.result.id);
}

/** Everything that the launcher runs, by name. A program that was started again has another process ID. */
const programs = ({ at }: Machine): ReadonlyMap<string, number> =>
  new Map(
    JSON.parse(readFileSync(at.running, "utf8")).map(({ name, pid }: { name: string; pid: number }) => [name, pid]),
  );

/** Whether the ticket has its pull request, in the repository of either project. */
const published = (outside: string, item: string) =>
  [outside, join(outside, docs.name)].some((folder) => isPublished(folder, item));

/** The owner approves each ticket with a code, and it is merged. All of them wait for the owner at the same time. */
async function deliver(
  { terminal: terminalOf, owner, outside, said, secret }: Machine,
  tickets: readonly { project: string; item: string }[],
  before?: (project: string, request: string) => Promise<void>,
) {
  const terminal = terminalOf(owner, "owner-terminal");
  const status = async (project: string, item: string) => {
    // When one of two waits has failed, the other must not go on.
    new AbortController().signal.throwIfAborted();
    const { code, text } = await terminal(["--project", project, "status", item, "--json"]);
    expect(text, last(said)).not.toMatch(/"status":"(failed|cancelled)"/);
    return code === 0 ? text : "";
  };
  const waiting = (project: string, item: string) =>
    until(`the approval request of ${item}`, 400_000, async () => {
      const seen = published(outside, item);
      const text = await status(project, item);
      return seen ? /"waitingApprovals":\["([^"]+)"/.exec(text)?.[1] : undefined;
    });
  const requests = await Promise.all(tickets.map(({ project, item }) => waiting(project, item)));
  let used = "";
  for (const [index, { project }] of tickets.entries()) {
    const request = requests[index] ?? "";
    await before?.(project, request);
    // One code opens one approval.
    used = await until("the next code", 60_000, () => (codeOf(secret) === used ? undefined : codeOf(secret)));
    const approved = await terminal(["--project", project, "approve", request], used);
    expect(approved.code, approved.text).toBe(0);
  }
  await Promise.all(
    tickets.map(({ project, item }) =>
      until(
        `the merge of ${item}`,
        600_000,
        async () => /"status":"closed"/.test(await status(project, item)) || undefined,
      ),
    ),
  );
}

// Why: the owner's wish is one sentence in a chat. Each part of the way is tested alone. Only this shows that a project
// comes to work without an edited file or a restart, and that the project beside it doesn't notice.
test(
  "a chat adds a project to the running factory, and tickets of both projects are delivered side by side",
  async () => {
    const home = await machine();
    const { at, outside, said, secret } = home;
    const factory = await home.start();
    expect(factory.runs, last(said)).toBeTruthy();
    const before = programs(home);
    const file = readFileSync(join(at.home, "project.yaml"), "utf8");
    const [first = ""] = /^projectId: (.*)$/m.exec(file)?.slice(1) ?? [];
    const tool = await home.tool();
    onTestFinished(() => tool.close());
    await takesProjects(tool);
    let refusals = 0;
    const refused = async (request: Record<string, string>) => {
      const { isError, json } = await tool.call("project_add", request);
      expect(isError, JSON.stringify(json)).toBe(true);
      refusals += 1;
      return json;
    };

    const firstItem = await startTicket(tool, "EX-1", first);

    const wrongRepository = await refused({ repository: "octo/nothing", team: "Documents" });
    expect(wrongRepository.message).toMatch(/^GitHub shows no repository octo\/nothing to the factory's login\./);
    const wrongTeam = await refused({ repository: "octo/docs", team: "ment" });
    expect(wrongTeam.message).toMatch(/^No Linear team .* "ment"\. Similar teams: DOC \("Documents"\)\.$/);

    const asked = await tool.call("project_add", { repository: "octo/docs", team: "Documents" });
    expect(asked.isError, JSON.stringify(asked.json)).toBe(false);
    const second = await isReady(tool, home);
    const secondItem = await startTicket(tool, "DOC-1", second);

    // No file was edited, and nothing that ran was started again.
    expect(readFileSync(join(at.home, "project.yaml"), "utf8")).toBe(file);
    expect(readdirSync(join(at.home, "projects"))).toStrictEqual(["docs.yaml"]);
    expect(statSync(join(at.home, "projects/docs.yaml")).mode & 0o777).toBe(0o600);
    const now = programs(home);
    for (const [name, pid] of before) expect(now.get(name), `${name} was started again`).toBe(pid);
    // Whatever words name the repository and the team, a request never takes over a project that exists.
    const served = readFileSync(join(at.home, "projects/docs.yaml"), "utf8");
    for (const asked of [
      { repository: "octo/docs", team: "Documents" },
      { repository: "Octo/Docs", team: "doc" },
    ]) {
      const again = await refused({ ...asked, name: "other" });
      expect(again.message).toMatch(/already belongs to the project docs\./);
    }
    expect(readdirSync(join(at.home, "projects"))).toStrictEqual(["docs.yaml"]);
    expect(readFileSync(join(at.home, "projects/docs.yaml"), "utf8")).toBe(served);

    // A file of the owner counts from the next start. Until then the chat can't see that project, so it isn't named.
    const own = join(at.home, "projects/private-plans.yaml");
    const third = file.replace(first, randomUUID()).replace("octo:widget", "octo:site").replace("team-1", "team-3");
    writeFileSync(own, third, { mode: 0o600 });
    const hidden = await refused({ repository: "octo/site", team: "Documents" });
    rmSync(own);
    expect(hidden.message).toMatch(/^The repository octo\/site already belongs to another project\.$/);
    expect(JSON.stringify([hidden, (await tool.call("projects")).json])).not.toMatch(/private-plans/);

    const both = [
      { project: first, item: firstItem, folder: outside },
      { project: second, item: secondItem, folder: join(outside, docs.name) },
    ];
    const chat = home.terminal(home.chat, "chat-terminal");
    await deliver(home, both, async (project, request) => {
      // The login that added the project decides nothing in it. The API refuses it before it reads what was sent.
      for (const step of ["challenges", "responses"]) {
        const answer = async (login: string) => {
          const response = await fetch(
            `http://127.0.0.1:${home.env.FACTORY_PORT}/v1/projects/${project}/approvals/${request}/${step}`,
            {
              method: "POST",
              headers: { authorization: `Bearer ${login}`, "content-type": "application/json" },
              body: "{}",
            },
          );
          return (await response.json()).code;
        };
        expect(await answer(home.owner)).toBe("invalid_request");
        expect(await answer(home.chat)).toBe("access_denied");
      }
      const refused = await chat(["--project", project, "approve", request], codeOf(secret));
      expect(refused.code, refused.text).toBe(1);
      expect(refused.text.includes(refusalMessage("operation_unavailable")), refused.text).toBeTruthy();
    });
    for (const { folder } of both) {
      const { stdout } = await run("git", ["-C", join(folder, "repository.git"), "show", "main:greeting.txt"]);
      expect(stdout).toBe("Hello, world\n");
      const { writes } = JSON.parse(readFileSync(join(folder, "remote.json"), "utf8"));
      expect(writes.map((line: string) => line.split(" ")[0])).toStrictEqual(["push", "open", "merge"]);
    }

    // The next start takes both from their files.
    factory.child.kill("SIGINT");
    expect(await factory.closed, last(said)).toStrictEqual([0, null]);
    const next = await home.start();
    expect(next.runs, last(said)).toBeTruthy();
    const { json } = await tool.call("projects");
    const states = json.projects.map(({ projectId = "", state }: { projectId?: string; state: string }) =>
      `${projectId} ${state}`.trim(),
    );
    // The refused requests stay in the list with their reasons.
    const expected = [`${first} ready`, `${second} ready`, ...Array(refusals).fill("refused")];
    expect(states.sort()).toStrictEqual(expected.sort());
    next.child.kill("SIGINT");
    expect(await next.closed, last(said)).toStrictEqual([0, null]);
    expect(
      ![home.owner, home.chat].some((login) => said.join("\n").includes(login)),
      "a program printed a login",
    ).toBeTruthy();
  },
  only("beside"),
);

// Why: an addition takes minutes and passes through four programs. If the computer stops in the middle, the owner must
// not have to find out what is half done: the same request goes on, with the same project.
test(
  "a request goes on after the launcher dies in each of its steps",
  async () => {
    const home = await machine();
    const { at, outside, said } = home;
    const dying = join(outside, "launcher-dies");

    /** Does what a refused start tells the owner to do, as they would, and starts again. */
    async function startAfterCrash() {
      for (let tries = 0; tries < 10; tries += 1) {
        const factory = await home.start();
        if (factory.runs) return factory;
        const [code] = await factory.closed;
        const told = factory.lines().join("\n");
        expect(code, last(said)).toBe(1);
        const processes = /Stop it with: kill ([\d ]+)/.exec(told)?.[1]?.trim().split(" ") ?? [];
        const container = /docker rm -f (\S+)/.exec(told)?.[1];
        expect(processes.length > 0 || container || /uses port/.test(told), told).toBeTruthy();
        for (const pid of processes) signal(Number(pid), "SIGTERM");
        // The old proxy takes its container with it. Only one that is left alone has to be removed.
        if (container && processes.length === 0) await run("docker", ["rm", "-f", container], { env: home.env });
        await until(
          "the end of the old programs",
          60_000,
          () => processes.every((pid) => !signal(Number(pid), 0)) || undefined,
        );
      }
      throw new Error(`The factory doesn't start again.\n${last(said)}`);
    }

    let factory = await home.start();
    expect(factory.runs, last(said)).toBeTruthy();
    const tool = await home.tool();
    onTestFinished(() => tool.close());
    await takesProjects(tool);
    const steps = ["in the lookup of docs", "in the setup of docs", "after the setup of docs", "in the start of docs"];
    const [firstStep = "", ...others] = steps;
    writeFileSync(dying, firstStep);
    // The chat may lose its answer with the factory. The request is stored before anything is done for it.
    const asked = tool.call("project_add", { repository: "octo/docs", team: "Documents" }).catch(() => undefined);
    const ids = new Set<string>();
    for (const next of [...others, undefined]) {
      const died = await Promise.race([factory.closed, setTimeout(240_000, undefined, { ref: false })]);
      if (!died) expect.unreachable(`the launcher never came to its next step: ${last(said)}`);
      const [, by] = died;
      expect(by, last(said)).toBe("SIGKILL");
      expect(!existsSync(dying), "the launcher did not die where it should").toBeTruthy();
      for (const name of readdirSync(join(at.home, "project-requests")).filter((name) => name.endsWith(".state.json")))
        ids.add(JSON.parse(readFileSync(join(at.home, "project-requests", name), "utf8")).projectId);
      if (next) writeFileSync(dying, next);
      factory = await startAfterCrash();
    }
    await asked;
    const second = await isReady(tool, home);
    expect([...ids], "the request changed its project on the way").toStrictEqual([second]);
    expect(readdirSync(join(at.home, "projects"))).toStrictEqual(["docs.yaml"]);
    const { json } = await tool.call("projects");
    expect(json.projects.length, JSON.stringify(json.projects)).toBe(2);

    // It works like any other one.
    const item = await startTicket(tool, "DOC-1", second);
    await until("the approval request", 400_000, async () => {
      const seen = published(outside, item);
      const { json: status } = await tool.call("status", { item, project: second });
      expect(String(status.status), last(said)).not.toMatch(/failed|cancelled/);
      return seen && status.waitingApprovals?.length ? true : undefined;
    });
    factory.child.kill("SIGINT");
    expect(await factory.closed, last(said)).toStrictEqual([0, null]);
  },
  only("crash"),
);

/** The whole installation in two files: the database's volume and the home. The factory has no command for it. */
async function savedCopy({ user, at, env }: Machine) {
  const compose = { cwd: inRepository("deploy/local"), env };
  const { stdout } = await run("docker", ["compose", "config", "--format", "json"], compose);
  const { name, services, volumes } = JSON.parse(stdout);
  const volume: string = volumes["postgres-data"].name;
  const inVolume = (command: string) =>
    run(
      "docker",
      [
        ...["run", "--rm", "--network", "none", "--user", "0", "--entrypoint", "sh"],
        ...["--volume", `${volume}:/volume`, "--volume", `${user}:/user`, "--tmpfs", "/var/lib/postgresql"],
        ...[services.postgres.image, "-c", command],
      ],
      { env },
    );
  const home = join(user, "home.tar");
  await inVolume("tar -cf /user/database.tar -C /volume .");
  await run("tar", ["-cf", home, "-C", user, basename(at.home)]);
  return {
    /** What a new disk leaves: no home and no volume. */
    async lose() {
      await run(inRepository("deploy/local/stack.sh"), ["reset"], { env, cwd: repository, maxBuffer: 1e8 });
      rmSync(at.home, { recursive: true, force: true });
    },
    async restore() {
      expect(!existsSync(at.home)).toBeTruthy();
      await run("tar", ["-xpf", home, "-C", user]);
      const labels = [`com.docker.compose.project=${name}`, "com.docker.compose.volume=postgres-data"];
      await run("docker", ["volume", "create", ...labels.flatMap((label) => ["--label", label]), volume], { env });
      await inVolume("tar -xpf /user/database.tar -C /volume");
    },
  };
}

/** A factory with an added project, where one ticket of each project is delivered. */
async function withAddedProject() {
  const home = await machine();
  const { at, said, env } = home;
  const factory = await home.start();
  expect(factory.runs, last(said)).toBeTruthy();
  const [first = ""] = /^projectId: (.*)$/m.exec(readFileSync(join(at.home, "project.yaml"), "utf8"))?.slice(1) ?? [];
  const tool = await home.tool();
  onTestFinished(() => tool.close());
  await takesProjects(tool);
  const asked = await tool.call("project_add", { repository: "octo/docs", team: "Documents" });
  expect(asked.isError, JSON.stringify(asked.json)).toBe(false);
  const second = await isReady(tool, home);
  const tickets = [
    { project: first, item: await startTicket(tool, "EX-1", first) },
    { project: second, item: await startTicket(tool, "DOC-1", second) },
  ];
  await deliver(home, tickets);

  const requests = join(at.home, "project-requests");
  const hold = join(requests, "hold.json");
  /** What the factory wrote for the added project. */
  const written = () => [
    readFileSync(join(at.home, "projects/docs.yaml"), "utf8"),
    ...readdirSync(requests)
      .filter((name) => /\.(request|state)\.json$/.test(name))
      .sort()
      .map((name) => `${name} ${readFileSync(join(requests, name), "utf8")}`),
  ];
  const before = written();
  expect(before.length).toBe(3);
  const update = (action: string) =>
    home.node(["deploy/local/update.ts", action], action === "stopped" ? {} : { FACTORY_TOKEN: home.owner });
  const stack = (action: string) =>
    run(inRepository("deploy/local/stack.sh"), [action], { env, cwd: repository, maxBuffer: 1e8 });

  /** From the drain to the moment when the new version would be installed. */
  async function stopForUpdate() {
    await update("drain");
    expect(JSON.parse(readFileSync(hold, "utf8")).projects.toSorted()).toStrictEqual([first, second].toSorted());
    const { json } = await tool.call("projects");
    expect(json.acceptsProjects, JSON.stringify(json)).toBe(false);
    factory.child.kill("SIGINT");
    expect(await factory.closed, last(said)).toStrictEqual([0, null]);
    await stack("up");
    await update("stopped");
    await stack("down");
  }
  /** Both are served as before, and what is in them can be read. */
  async function bothServed() {
    const { json } = await tool.call("projects");
    const rows: { projectId: string; name: string; state: string }[] = json.projects;
    expect(rows.map(({ projectId, name, state }) => `${projectId} ${name} ${state}`).sort()).toStrictEqual(
      [`${first} factory ready`, `${second} docs ready`].sort(),
    );
    for (const { project, item } of tickets) {
      const { json: status } = await tool.call("status", { item, project });
      expect(status.status, JSON.stringify(status)).toBe("closed");
    }
    expect(written()).toStrictEqual(before);
    return json;
  }
  async function open() {
    expect(!existsSync(hold), "the hold was left behind").toBeTruthy();
    expect((await bothServed()).acceptsProjects).toBe(true);
  }
  return { home, tool, second, update, stopForUpdate, bothServed, open };
}

/** Stops the factory as its owner does, and looks for a login in all that it said. */
async function end(home: Awaited<ReturnType<typeof machine>>, factory: Awaited<ReturnType<typeof home.start>>) {
  const { said } = home;
  factory.child.kill("SIGINT");
  expect(await factory.closed, last(said)).toStrictEqual([0, null]);
  expect(
    ![home.owner, home.chat].some((login) => said.join("\n").includes(login)),
    "a program printed a login",
  ).toBeTruthy();
}

// Why: the files of an added project and of its request were written by the factory, not by the owner. A backup, an
// update or its end that forgets one of them loses the project, or leaves the factory closed for new ones.
test(
  "an added project outlives a restored backup and an ended update",
  async () => {
    const { home, tool, second, update, stopForUpdate, bothServed, open } = await withAddedProject();
    const { said } = home;
    // The backup of an update is taken here, so it holds the closed admission, too.
    await stopForUpdate();
    const copy = await savedCopy(home);
    await copy.lose();
    await copy.restore();
    const factory = await home.start();
    expect(factory.runs, last(said)).toBeTruthy();
    expect((await bothServed()).acceptsProjects).toBe(false);
    expect(factory.lines().join("\n")).toMatch(/The update is not finished, so no project can be added\./);
    const { json: read } = await tool.call("ticket", { ticket: "DOC-2", project: second });
    const early = await tool.call("start", { ticket: "DOC-2", project: second, digest: read.digest });
    expect(JSON.stringify(early.json)).toMatch(/admission_draining/);
    expect(await update("abort")).toMatch(/Admission is open\./);
    await takesProjects(tool);
    await open();
    await end(home, factory);
  },
  only("restore"),
);

test(
  "an added project outlives an update and takes work again",
  async () => {
    const { home, tool, second, stopForUpdate, open } = await withAddedProject();
    const { outside, said } = home;
    await stopForUpdate();
    const factory = await home.start("--after-update");
    expect(factory.runs, last(said)).toBeTruthy();
    expect(factory.lines().join("\n")).toMatch(/Admission is open\./);
    await takesProjects(tool);
    await open();
    const again = await tool.call("project_add", { repository: "octo/docs", team: "Documents", name: "other" });
    expect(again.json.message).toMatch(/already belongs to the project docs\./);

    // The added project takes work again. The first change is merged, so Claude needs another one to make.
    const control = join(home.user, "control.json");
    const acts = JSON.parse(readFileSync(control, "utf8"));
    acts.work = { ...acts.work, old_text: "Hello, world", new_text: "Hello, moon", message: "Say hello to the moon" };
    writeFileSync(control, JSON.stringify(acts));
    const item = await startTicket(tool, "DOC-2", second);
    await until("the approval request", 400_000, async () => {
      const seen = published(outside, item);
      const { json: status } = await tool.call("status", { item, project: second });
      expect(String(status.status), last(said)).not.toMatch(/failed|cancelled/);
      return seen && status.waitingApprovals?.length ? true : undefined;
    });
    await end(home, factory);
  },
  only("update"),
);

// Projects that are asked for while the factory runs: the real launcher, queue and files, with small programs in place
// of the real ones. The API's part is its own handlers over HTTP, with a stand-in for the database.
import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { suite, type TestContext, test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import {
  type AdditionRequest,
  type ProjectAdditions,
  type ProjectRequest,
  type ProjectRequestState,
  type ProjectSettingsChange,
  readState,
  requestKey,
  requestPaths,
  store,
} from "../../../apps/api/src/bindings/project-requests.ts";
import { deviceLogins } from "../../../packages/connectors/client-auth-file/src/index.ts";
import { fileSecretStore } from "../../../packages/connectors/secrets-file/src/index.ts";
import { validateProjectId } from "../../../packages/contracts/src/index.ts";
import { ApiError, createClient } from "../../../packages/contracts/src/sdk.ts";
import { writePrivate } from "../factory.ts";
import { additionProblem } from "../recovery.ts";
import { freePorts } from "./free-ports.ts";
import { id, PROJECT, recoveryHome } from "./home.ts";

interface Readiness {
  readonly served: string[];
  readonly ready: string[];
  readonly names: Record<string, string>;
  readonly additions: ProjectAdditions;
}

/** `once("crash-x")` is true one time if the test left that file. A program then takes the launcher away. */
const helpers = `
  import { appendFileSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
  const env = process.env;
  const once = (name) => existsSync(name) && (rmSync(name), true);
  const kill = () => process.kill(process.ppid, "SIGKILL");
  const added = env.FACTORY_PROJECTS !== "${PROJECT}";
  const last = (line) => { console.log(line); setInterval(() => {}, 1000); };`;

const binding = (name: string) =>
  JSON.stringify(new URL(`../../../apps/api/src/bindings/${name}.ts`, import.meta.url).pathname);

const source = (name: string) =>
  JSON.stringify(new URL(`../../../packages/${name}/index.ts`, import.meta.url).pathname);

const api = `${helpers}
  const [, , command, verb, request, projectOrProfile, projectId] = process.argv;
  const rows = () => JSON.parse(readFileSync("rows", "utf8"));
  const store = (row) => writeFileSync("rows", JSON.stringify([...rows().filter((r) => r.projectId !== row.projectId), row]));
  if (command === "login") console.log(verb === "list" ? "[]" : "token");
  else if (verb === "inventory" && existsSync("stopping") && once("no-inventory")) process.exit(1);
  else if (verb === "inventory") {
    console.log(JSON.stringify({ projects: rows() }));
    const readiness = env.HOME + "/.factory/readiness.json";
    const open = existsSync(readiness) && readFileSync(readiness, "utf8").includes('"open":true');
    if (rows().length > 1 && open && once("crash-inventory")) kill();
  } else if (verb === "find") {
    appendFileSync("finds", "found\\n");
    const beside = (name, text) => writeFileSync(request.replace("request.json", name), text, { mode: 0o600 });
    const team = { key: "DOC", name: "Docs" };
    if (existsSync("not-found"))
      beside("found.json", JSON.stringify({ ok: false, code: "team_not_found", matches: [team] }));
    else {
      beside("draft.yaml", readFileSync("draft", "utf8").replace("${id(2)}", projectId));
      beside("found.json", JSON.stringify({ ok: true, repository: "octo/repo2", account: "octo", baseBranch: "main",
        team, profile: "main", model: "claude-test", effort: "high", workType: "ticket_with_review", allowedHosts: [],
        skippedPaths: [] }));
      if (once("crash-find")) kill();
    }
  } else if (verb === "edit") {
    const { effort, linearTeams } = JSON.parse(readFileSync(request)).change;
    const beside = (name, text) => writeFileSync(request.replace("request.json", name), text, { mode: 0o600 });
    const text = readFileSync(request.replace("request.json", "earlier.yaml"), "utf8");
    if (linearTeams) beside("found.json", JSON.stringify({ ok: false, code: "team_not_found" }));
    else {
      const { changeProjectFile, machineDefaults } = await import(${source("features/projects/src/api")});
      const { loadPacks } = await import(${source("platform/packs/src")});
      const defaults = machineDefaults({ image: "none", dataRoot: "/" }, await loadPacks());
      beside("draft.yaml", changeProjectFile(text, { effort }, process.argv.slice(5), defaults).value.text);
      beside("found.json", JSON.stringify({ ok: true }));
      if (once("crash-edit")) kill();
    }
  } else if (verb === "control") {
    const { variant, projectId, bootId } = JSON.parse(readFileSync(request));
    if (env.FACTORY_BOOT_ID !== bootId || env.FACTORY_PROJECTS !== projectId || !env.FACTORY_TOKEN) process.exit(1);
    store({ ...rows().find((r) => r.projectId === projectId), lifecycle: variant === "suspend" ? "suspended" : "active" });
    writeFileSync("stopping", "");
    if (once("fill-disk")) writeFileSync("disk-full", "");
    if (once("lost-answer")) process.exit(1);
    if (once("new-checkout")) writeFileSync("head", "b".repeat(40));
  } else if (verb === "abandon") {
    store({ ...rows().find((r) => r.projectId === request), lifecycle: "provisioning_failed", step: "access", unused: true });
  } else if (verb === "setup" && !added && once("fail-first-setup")) process.exit(1);
  else if (verb === "setup" && !added)
    store({ ...rows().find((r) => r.projectId === "${PROJECT}"), places: Number(env.FACTORY_AGENT_PLACES) });
  else if (verb === "setup") {
    appendFileSync("setups", env.FACTORY_PROJECTS + "\\n");
    writeFileSync("setup-pid", String(process.pid));
    while (existsSync("slow-setup")) await new Promise((done) => setTimeout(done, 20));
    const text = readFileSync(request, "utf8");
    const effort = /effort: low/.test(text) ? "low" : "high";
    const before = rows().find((r) => r.projectId === env.FACTORY_PROJECTS);
    const failed = existsSync("fail-setup") || existsSync("fail-" + effort);
    const version = (before?.version ?? 0) + (before?.effort === effort ? 0 : 2);
    const claims = { repositories: ["github.com/octo/" + /externalRepoId: octo:(\\w+)/.exec(text)[1]],
      teams: [JSON.stringify(["org", /allowedTeamIds: \\[ *(\\w+)/.exec(text)[1]])] };
    const lifecycle = failed ? "provisioning_failed" : existsSync("unfinished-setup") ? "provisioning" : "active";
    store({ projectId: env.FACTORY_PROJECTS, claims, version, effort, lifecycle, places: before?.places ?? 2, ...(failed && { step: "repository_copy", unused: true }) });
    if (once("crash-setup")) kill();
    // The activation is what counts, not how the program ends after it.
    if (failed || existsSync("late-failure")) process.exit(1);
  } else if (!command) {
    writeFileSync("api", JSON.stringify(env));
    const { startHttp } = await import(${binding("http")});
    const { instanceProjects } = await import(${binding("instance-projects")});
    const { projectReadiness } = await import(${binding("readiness")});
    const { clientAuth, logins } = await import(${binding("logins")});
    const readiness = projectReadiness(env);
    await startHttp({ host: "127.0.0.1", port: Number(env.FACTORY_API_PORT), clientAuth,
      checks: { protectedValues: [], scanner: { scan: async () => ({ ok: true, value: [] }) } } },
      instanceProjects({ owner: logins.owner, readiness, folder: env.FACTORY_PROJECT_REQUESTS,
        ownsInstance: async () => true, listProjects: async () => readiness.served() }));
    last("Listening on loopback");
  }`;

const program = (role: "Worker" | "Runner") => `${helpers}
  const role = "${role.toLowerCase()}";
  appendFileSync("started", role + " " + env.FACTORY_PROJECTS + " " + process.pid + "\\n");
  if (role === "runner") writeFileSync("places-" + env.FACTORY_PROJECTS, String(env.FACTORY_AGENT_PLACES));
  if (added && once("crash-" + role)) kill();
  if (added && role === "runner") {
    writeFileSync("runner-served", readFileSync(env.HOME + "/.factory/readiness.json"));
    writeFileSync("runner-proxy", env.FACTORY_PROXY_SETTINGS);
    setInterval(() => {
      if (!once("end-runner")) return;
      writeFileSync(env.FACTORY_PROXY_SETTINGS, '{"version":1,"runs":["a grant"]}');
      process.exit(3);
    }, 20);
  }
  if (!added && role === "worker") setInterval(() => { if (once("end-first")) process.exit(4); }, 20);
  last("${role} ready for " + env.FACTORY_PROJECTS + " on host " + env.FACTORY_HOST_ID);
  if (role === "runner") {
    if (existsSync("no-checks")) console.log("No program checks remain for " + env.FACTORY_PROJECTS + ". New tickets are closed.");
    else if (!existsSync("silent-checks")) console.log("API confirmed program checks for " + env.FACTORY_PROJECTS + ": 1 passed.");
  }`;

/** What a test can't wait for or can't bring about from outside: a long time limit, and a disk that is full. */
const conditions = `
  import fs from "node:fs";
  import { syncBuiltinESMExports } from "node:module";
  const { setTimeout } = globalThis;
  globalThis.setTimeout = (run, ms, ...args) => setTimeout(run, ms === 30_000 ? 500 : ms, ...args);
  const { now } = Date;
  Date.now = () => now() + (fs.existsSync("a-minute-later") ? 60_000 : 0);
  const { writeFileSync, openSync } = fs;
  fs.openSync = (file, ...args) => {
    if (fs.existsSync("disk-broken") && String(file).endsWith("readiness.json")) throw new Error("Read-only disk");
    return openSync(file, ...args);
  };
  // The name of a new file still fits on a full disk. Its text doesn't.
  fs.writeFileSync = (file, text, ...args) => {
    const broken = fs.existsSync("disk-broken") && String(file).includes("readiness.json");
    const full = broken || (fs.existsSync("disk-full") && !fs.existsSync(file));
    writeFileSync(file, full ? "" : text, ...args);
    if (full) throw new Error("No space left");
  };
  syncBuiltinESMExports();`;

async function until(done: () => boolean, what: () => string) {
  const end = Date.now() + 20_000;
  while (!done()) {
    if (Date.now() > end) assert.fail(`Waited too long.\n${what()}`);
    await pause(20);
  }
}

async function factory(t: TestContext) {
  const first = await freePorts(4);
  const launchers: ChildProcess[] = [];
  // Before the home, which removes its folder and with it the list of the running programs.
  t.after(async () => {
    for (const child of launchers) child.kill("SIGKILL");
    await clean();
  });
  const home = recoveryHome(t);
  const { at, root, env, put, putJson, projectFile } = home;
  env.FACTORY_PORT = String(first);
  const logins = deviceLogins(at.logins, fileSecretStore);
  const token = (await logins.create("test"))();
  const as = (token: string) => createClient({ baseUrl: `http://127.0.0.1:${first}`, token, projectId: PROJECT });
  const client = as(token);
  const instanceId = (await logins.owner())?.instanceId;
  assert.ok(instanceId);
  put("bin/ps", '#!/bin/sh\nexec /bin/ps "$@"\n');
  /** What a lookup makes of the first project's file. */
  const draft = (change = (text: string) => text) => {
    projectFile(2, change);
    const folder = join(at.home, "projects");
    put("draft", readFileSync(join(folder, "repo2.yaml"), "utf8"));
    rmSync(folder, { recursive: true });
  };
  draft();
  const claims = (n: number) => ({ repositories: [`github.com/octo/repo${n}`], teams: [`["org","team${n}"]`] });
  putJson("rows", [{ projectId: PROJECT, lifecycle: "active", claims: claims(1) }]);
  put("conditions.mjs", conditions);
  put("apps/api/src/main.ts", api);
  put("apps/worker/src/main.ts", program("Worker"));
  put("apps/runner/src/main.ts", program("Runner"));
  // The check of the draft asks Git, and the record after the new file asks Docker.
  for (const [name, effect, evidence] of [
    ["git", "checkSet", "project-requests/*.draft.yaml"],
    ["docker", "place", "projects/*.yaml"],
  ]) {
    const crash = `if test -f crash-${effect} && grep -q '"open":true' "$HOME/.factory/readiness.json" 2>/dev/null && ls "$HOME"/.factory/${evidence} >/dev/null 2>&1; then
  rm crash-${effect}; kill -9 $PPID; exit 1
fi`;
    const slow = `while kill -0 ${process.pid} 2>/dev/null && test -f slow-record && ls "$HOME"/.factory/projects/*.yaml >/dev/null 2>&1; do
  : > recording; sleep 0.05
done`;
    const more = `${crash}\n${slow.replaceAll("slow-record", `slow-${name}`)}`;
    put(`bin/${name}`, readFileSync(join(root, `bin/${name}`), "utf8").replace("|| exit 1\n", `|| exit 1\n${more}\n`));
  }

  const lines = (name: string) =>
    existsSync(join(root, name)) ? readFileSync(join(root, name), "utf8").split("\n").filter(Boolean) : [];
  const readiness = (): Readiness => JSON.parse(readFileSync(join(at.home, "readiness.json"), "utf8"));

  /** After a crash the programs live on. The owner ends them before the next start. */
  async function clean() {
    const recorded: { pid: number }[] = existsSync(at.running) ? JSON.parse(readFileSync(at.running, "utf8")) : [];
    for (const { pid } of recorded)
      for (const target of [-pid, pid])
        try {
          process.kill(target, "SIGKILL");
        } catch {
          // It is gone.
        }
    // It says that the queue is open. The next start must not be taken for that.
    rmSync(join(at.home, "readiness.json"), { force: true });
    await pause(100);
  }

  async function launch(verb = "up") {
    const child = spawn(
      process.execPath,
      ["--import", join(root, "conditions.mjs"), join(root, "deploy/local/factory.ts"), verb],
      { cwd: root, env },
    );
    launchers.push(child);
    let text = "";
    for (const stream of [child.stdout, child.stderr])
      stream.on("data", (chunk) => {
        text += chunk;
      });
    const closed = once(child, "exit");
    const ended = () => child.exitCode !== null || child.signalCode !== null;
    await until(
      () => ended() || text.includes("The factory runs"),
      () => text,
    );
    // The queue opens a moment after that line. Until then the API sends every request away.
    const starting = ({ additions: queue }: Readiness) =>
      queue?.open === false && queue.because === "maintenance" && !queue.holdSince;
    await until(
      () => ended() || !starting(readiness()),
      () => text,
    );
    return {
      text: () => text,
      ended,
      async stop() {
        child.kill("SIGINT");
        const [code] = await closed;
        assert.equal(code, 0, text);
      },
    };
  }

  const progress = (request: Pick<ProjectRequest, "instanceId" | "principalScopeId" | "requestId">) => {
    const { state: file } = requestPaths(join(at.home, "project-requests"), requestKey(request));
    return {
      read: () => readState(file),
      async to(wanted: ProjectRequestState["state"], text: () => string) {
        await until(
          () => readState(file)?.state === wanted,
          () => `${JSON.stringify(readState(file))}\n${text()}`,
        );
        const reached = readState(file);
        assert.ok(reached);
        return reached;
      },
    };
  };
  /** As the owner's terminal asks. */
  async function ask(name = "docs", linearTeam = "Docs") {
    const requestId = randomUUID();
    await client.requestProject({ requestId, repository: "octo/repo2", linearTeam, name });
    return progress({ instanceId: instanceId ?? "", principalScopeId: "owner", requestId });
  }
  /** As a chat of the owner asks. */
  async function askInChat() {
    const token = (await logins.create("chat", undefined, undefined, true))();
    const login = await logins.clientAuth(token).authenticate();
    assert.ok(login.ok);
    const requestId = randomUUID();
    await as(token).requestProject({ requestId, repository: "octo/repo2", linearTeam: "Docs", name: "docs" });
    return progress({ instanceId: instanceId ?? "", principalScopeId: login.value.principalScopeId, requestId });
  }
  /** A request that is there although the API would take none now. */
  async function leave(more: Partial<AdditionRequest> = {}) {
    const request: ProjectRequest = {
      instanceId: instanceId ?? "",
      principalScopeId: "owner",
      requestId: randomUUID(),
      repository: "octo/repo2",
      linearTeam: "Docs",
      name: "docs",
      since: new Date().toISOString(),
      ...more,
    };
    await store(join(at.home, "project-requests"), request);
    return progress(request);
  }
  /** A change of project 2's settings, as the API stores it. */
  async function change(more: Partial<ProjectSettingsChange> = { effort: "low" }) {
    const projectId = id(2);
    assert.ok(validateProjectId(projectId));
    const request: ProjectRequest = {
      instanceId: instanceId ?? "",
      principalScopeId: "owner",
      requestId: randomUUID(),
      name: "repo2",
      change: { projectId, ...more },
      since: new Date().toISOString(),
    };
    await store(join(at.home, "project-requests"), request);
    const { draft, earlier, found } = requestPaths(join(at.home, "project-requests"), requestKey(request));
    return { ...progress(request), versions: { draft, earlier, found } };
  }
  /** As the API stores the owner's command. It returns once the launcher has carried it out. */
  async function control(projectId: string, variant: "suspend" | "resume", text: () => string) {
    const file = join(at.home, "project-requests", `${projectId}.control.json`);
    const { FACTORY_BOOT_ID: bootId } = home.read("api");
    const commandId = randomUUID();
    writePrivate(
      file,
      JSON.stringify({ variant, projectId, bootId, channel: "cli", instanceId, commandId, expectedRevision: "2" }),
    );
    await until(() => !existsSync(file), text);
  }
  const files = () => (existsSync(join(at.home, "projects")) ? readdirSync(join(at.home, "projects")) : []);
  const rows = () => home.read("rows") as { projectId: string; lifecycle: string }[];
  const stored = () => rows().map(({ projectId }) => projectId);
  const remove = (name: string) => rmSync(join(root, name));
  return {
    ...home,
    claims,
    draft,
    lines,
    readiness,
    clean,
    launch,
    client,
    ask,
    askInChat,
    leave,
    change,
    control,
    files,
    rows,
    stored,
    remove,
  };
}

const running = (started: readonly string[]) => {
  for (const line of started) process.kill(Number(line.split(" ")[2]), 0);
};

suite("projects that are asked for later", { concurrency: 4 }, () => {
  test("the last project stays readable across a stop and reboot, then starts with fresh checks", async (t) => {
    const { launch, readiness, lines, rows, read, put, putJson, control } = await factory(t);
    const up = await launch();
    const before = lines("started");
    assert.equal(before.length, 2);
    assert.deepEqual(lines(`places-${PROJECT}`), ["6"]);
    put("lost-answer", "");
    await control(PROJECT, "suspend", up.text);
    assert.equal(rows()[0]?.lifecycle, "suspended");
    assert.deepEqual([readiness().served, readiness().ready], [[PROJECT], []]);
    for (const program of before) assert.throws(() => running([program]), /ESRCH/);
    await up.stop();
    // An earlier version installed two. The start skips the setup, so the resume has to bring what it planned.
    putJson("rows", [{ ...rows()[0], places: 2 }]);
    const next = await launch();
    assert.deepEqual(lines("started"), before);
    assert.deepEqual([readiness().served, readiness().ready], [[PROJECT], []]);
    assert.ok(read("api").FACTORY_RUNNER_PORT);
    assert.equal(read("api").FACTORY_PROJECTS, PROJECT);
    assert.match(next.text(), /Starting board/);
    await control(PROJECT, "resume", next.text);
    assert.equal(rows()[0]?.lifecycle, "active");
    assert.deepEqual(readiness().ready, [PROJECT], next.text());
    assert.equal(lines("started").length, 4);
    assert.deepEqual(lines(`places-${PROJECT}`), ["6"]);
    running(lines("started").slice(2));
    await next.stop();
  });

  // Why: the projects share the API, the proxy and the launcher. A stop may cost only the project that it names.
  test("another project's programs stay up while the first one is stopped and started", async (t) => {
    const { at, launch, readiness, lines, ask, control, put, putJson, snapshot } = await factory(t);
    const up = await launch();
    const { projectId } = await (await ask()).to("ready", up.text);
    const [first, other] = [lines("started").slice(0, 2), lines("started").slice(2)];
    await control(PROJECT, "suspend", up.text);
    for (const program of first) assert.throws(() => running([program]), /ESRCH/);
    running(other);
    assert.deepEqual([readiness().served, readiness().ready], [[PROJECT, projectId], [projectId]]);
    await control(PROJECT, "resume", up.text);
    assert.deepEqual(readiness().ready.toSorted(), [PROJECT, projectId].toSorted(), up.text());
    running(other);
    assert.equal(lines("started").length, 6);
    running(lines("started").slice(4));

    // A resume keeps the stopped project readable, doesn't start it and doesn't call it broken.
    await control(PROJECT, "suspend", up.text);
    await up.stop();
    put("mounted", "");
    const inventory = [PROJECT, projectId].flatMap((each) => snapshot({ projectId: each }).projects);
    putJson("inventory", {
      state: "complete",
      projects: inventory.map((p) => (p.projectId === PROJECT ? { ...p, lifecycle: "suspended" } : p)),
    });
    const since = new Date().toISOString();
    writePrivate(join(at.home, "project-requests/hold.json"), JSON.stringify({ kind: "update", since, projects: [] }));
    const resumed = await launch("resume");
    assert.deepEqual(readiness().served.toSorted(), [PROJECT, projectId].toSorted(), resumed.text());
    assert.deepEqual(readiness().ready, [projectId], resumed.text());
    assert.match(resumed.text(), /The update is not finished/);
    assert.doesNotMatch(resumed.text(), /Not running/);
    await resumed.stop();
  });

  // Why: the command is stored by then. Forgetting it would leave the programs running and say that all is well.
  test("a stop whose checkout changes meanwhile asks for a restart, which follows what was stored", async (t) => {
    const { launch, readiness, lines, put, control } = await factory(t);
    const up = await launch();
    put("new-checkout", "");
    void control(PROJECT, "suspend", up.text).catch(() => {});
    await until(() => JSON.stringify(readiness().additions).includes("restart_needed"), up.text);
    await up.stop();
    const next = await launch();
    assert.deepEqual([readiness().served, readiness().ready, lines("started").length], [[PROJECT], [], 2]);
    await next.stop();
  });

  // Each project has its own worker, so both reviews can approve, and the owner must hear about both.
  test("startup names every project where a passed review approves", async (t) => {
    const { launch, projectFile } = await factory(t);
    projectFile(2);
    const up = await launch();
    for (const project of [PROJECT, id(2)]) {
      const notices = up
        .text()
        .split("\n")
        .filter((line) => line.includes(project) && line.includes("reviewApproval: false"));
      assert.equal(notices.length, 1, up.text());
      assert.match(notices[0] ?? "", /passed review by another provider approves changes without you/);
    }
    await up.stop();
  });

  // Why: the switch stands in the file of one project, and the API must learn which one, wherever it stands in the list.
  test("one project may let a program approve beside others, and two may not", async (t) => {
    const { root, launch, projectFile, putJson, claims, lines, readiness } = await factory(t);
    const on = (text: string) => text.replace("passthrough: false", "passthrough: true");
    projectFile(1);
    projectFile(2, on);
    putJson("rows", [
      { projectId: PROJECT, lifecycle: "active", claims: claims(1) },
      { projectId: id(2), lifecycle: "suspended", claims: claims(2) },
    ]);
    const up = await launch();
    assert.deepEqual(readiness().served.toSorted(), [PROJECT, id(2)].toSorted(), up.text());
    const { FACTORY_PASSTHROUGH: named } = JSON.parse(readFileSync(join(root, "api"), "utf8"));
    assert.equal(named, id(2));
    await up.stop();
    const before = lines("started");
    projectFile(1, on);
    const refused = await launch();
    assert.match(refused.text(), /Set passthrough: true in one project at most/);
    assert.deepEqual(lines("started"), before);
  });

  // Why: the first look at what was stored can fail too. By the second one the checkout may be another.
  test("a stop that is looked at again only follows what was stored", async (t) => {
    const { launch, readiness, put, control } = await factory(t);
    const up = await launch();
    put("no-inventory", "");
    void control(PROJECT, "suspend", up.text).catch(() => {});
    await until(() => up.text().includes("Will check again"), up.text);
    put("head", "b".repeat(40));
    put("a-minute-later", "");
    await until(() => JSON.stringify(readiness().additions).includes("restart_needed"), up.text);
    await up.stop();
  });

  // Why: its programs run by then. Without the second try nobody could start a ticket before the next full start.
  test("a started project becomes ready once its readiness can be written again", async (t) => {
    const { launch, readiness, lines, put, remove, control } = await factory(t);
    const up = await launch();
    await control(PROJECT, "suspend", up.text);
    put("disk-broken", "");
    const started = control(PROJECT, "resume", up.text);
    await until(() => up.text().includes("Will check again"), up.text);
    assert.deepEqual(readiness().ready, []);
    remove("disk-broken");
    put("a-minute-later", "");
    await started;
    assert.deepEqual(readiness().ready, [PROJECT], up.text());
    assert.equal(lines("started").length, 4);
    await up.stop();
  });

  // Why: once the stop is stored, the API may not go on calling the project ready.
  test("a stop is carried out although the disk is full by then", async (t) => {
    const { launch, readiness, lines, put, remove, control } = await factory(t);
    const up = await launch();
    put("fill-disk", "");
    await control(PROJECT, "suspend", up.text);
    assert.deepEqual([readiness().served, readiness().ready], [[PROJECT], []], up.text());
    for (const program of lines("started")) assert.throws(() => running([program]), /ESRCH/);
    remove("disk-full");
    await up.stop();
  });

  // Why: a resume starts what the record names. A project whose setup failed was not checked with this build.
  test("a start whose setup fails stays out of the record", async (t) => {
    const { at, launch, readiness, put, control } = await factory(t);
    // An earlier start left it, and it isn't even readable.
    const stale = join(at.home, "project-requests", `${PROJECT}.control.json`);
    mkdirSync(dirname(stale), { mode: 0o700 });
    writePrivate(stale, "{");
    const recorded = () => JSON.parse(readFileSync(join(at.home, "installation.json"), "utf8")).projectId;
    const up = await launch();
    assert.ok(!existsSync(stale));
    await control(PROJECT, "suspend", up.text);
    await up.stop();
    const next = await launch();
    put("fail-first-setup", "");
    await control(PROJECT, "resume", next.text);
    assert.match(next.text(), /is active but down/);
    assert.deepEqual([readiness().ready, recorded()], [[], ""]);
    await next.stop();
  });

  // Why: this is what the queue is for. The owner asks once, and nobody edits a file or starts anything again.
  test("a request becomes a served project while the open one goes on, and a resume accepts both", async (t) => {
    const { at, put, putJson, snapshot, lines, readiness, launch, client, askInChat, ask, leave, files, read } =
      await factory(t);
    put("late-failure", "");
    const up = await launch();
    await until(() => readiness().additions.open, up.text);
    assert.equal(read("api").FACTORY_PROJECT_REQUESTS, join(at.home, "project-requests"));
    assert.deepEqual(readiness().names, { [PROJECT]: "factory" });
    const before = lines("started");
    const foreign = await leave({ instanceId: "local", name: "foreign" });
    const { projectId, found } = await (await askInChat()).to("ready", up.text);
    assert.equal(found?.repository, "octo/repo2");
    assert.deepEqual(readiness().ready, [PROJECT, projectId]);
    assert.deepEqual(readiness().names, { [PROJECT]: "factory", [projectId]: "docs" });
    // Its runner asks the API before it is ready, so the API must serve the project by then.
    const early: Readiness = read("runner-served");
    assert.deepEqual([early.served, early.ready], [[PROJECT, projectId], [PROJECT]]);
    const after = lines("started").map((line) => line.split(" ").slice(0, 2).join(" "));
    assert.deepEqual(after.slice(2), [`worker ${projectId}`, `runner ${projectId}`]);
    running(before);
    assert.equal(foreign.read(), undefined, "a request of another installation was taken");
    assert.deepEqual(files(), ["docs.yaml"]);
    const { acceptsProjects, projects } = await client.listInstanceProjects();
    assert.equal(acceptsProjects, true);
    assert.deepEqual(
      projects.map(({ name, projectId: each, state }) => [name, each, state]),
      [
        ["factory", PROJECT, "ready"],
        ["docs", projectId, "ready"],
      ],
    );
    const again = await (await ask("again")).to("refused", up.text);
    assert.deepEqual(again.problem, {
      step: "checking",
      code: "repository_in_use",
      subject: "docs",
      subjectId: projectId,
    });
    assert.notEqual(again.projectId, projectId);
    assert.deepEqual(readiness().ready, [PROJECT, projectId]);
    await up.stop();
    assert.deepEqual(readiness().ready, []);
    assert.deepEqual(readiness().additions, { open: false, because: "maintenance" });

    // The record names both projects now. A resume has no login for a setup, so it leaves a request alone.
    put("mounted", "");
    putJson("inventory", {
      state: "complete",
      projects: [PROJECT, projectId].flatMap((each) => snapshot({ projectId: each }).projects),
    });
    const resumed = await launch("resume");
    assert.deepEqual(readiness().ready.toSorted(), [PROJECT, projectId].toSorted(), resumed.text());
    assert.deepEqual(readiness().additions, { open: false, because: "restart_needed" });
    await assert.rejects(ask("later"), (e) => e instanceof ApiError && e.problem.code === "POLICY_STORE_UNAVAILABLE");
    assert.equal((await client.listInstanceProjects()).closedBecause, "restart_needed");
    const waiting = await leave({ name: "later" });
    await pause(700);
    assert.equal(waiting.read(), undefined);
    // It has no queue, and maintenance still waits for an answer to its own hold.
    const since = new Date().toISOString();
    const hold = join(at.home, "project-requests/hold.json");
    writePrivate(hold, JSON.stringify({ kind: "update", since, projects: [PROJECT] }));
    const held = JSON.stringify({ open: false, because: "maintenance", busy: false, holdSince: since });
    await until(() => JSON.stringify(readiness().additions) === held, resumed.text);
    rmSync(hold);
    await until(() => readiness().additions.open === false && !("holdSince" in readiness().additions), resumed.text);
    assert.deepEqual(readiness().additions, { open: false, because: "restart_needed" });
    await resumed.stop();
    assert.deepEqual(lines("setups"), [projectId]);
  });

  // Why: a crash can come between any two steps. The queue must finish what it began, under the ID it chose first.
  for (const effects of [["find", "checkSet", "setup", "inventory", "place"], ["worker"], ["runner"]])
    test(`one project is left after a launcher was killed at ${effects.join(", then ")}`, async (t) => {
      const { put, lines, readiness, clean, launch, ask, files, stored, remove } = await factory(t);
      // A program takes the launcher away only while the queue is open, so never during the start.
      put(`crash-${effects[0]}`, "");
      let up = await launch();
      const request = await ask();
      let chosen: string | undefined;
      for (const [at, effect] of effects.entries()) {
        await until(up.ended, up.text);
        assert.throws(() => remove(`crash-${effect}`), up.text());
        chosen ??= request.read()?.projectId;
        assert.ok(chosen, up.text());
        assert.equal(request.read()?.projectId, chosen);
        await clean();
        put("started", "");
        if (effects[at + 1]) put(`crash-${effects[at + 1]}`, "");
        up = await launch();
      }
      const { projectId } = await request.to("ready", up.text);
      assert.equal(projectId, chosen);
      assert.deepEqual(files(), ["docs.yaml"]);
      assert.deepEqual(stored(), [PROJECT, projectId]);
      assert.deepEqual(readiness().served, [PROJECT, projectId]);
      assert.deepEqual(readiness().ready, [PROJECT, projectId]);
      assert.equal(lines("started").filter((line) => line.startsWith(`worker ${projectId}`)).length, 1);
      await up.stop();
    });

  // Why: a refusal is an answer, not a half-made project that the next start would trip over.
  test("a refused request leaves no project, and the next one is taken", async (t) => {
    const { at, put, draft, lines, readiness, launch, ask, files, stored, remove, projectFile } = await factory(t);
    projectFile(1, (text) => text.replace("passthrough: false", "passthrough: true"));
    const up = await launch();
    const record = () => readFileSync(join(at.home, "installation.json"), "utf8");
    const before = record();
    const refused = async (code: string, more: object = {}, name?: string) => {
      const { problem } = await (await ask(name)).to("refused", up.text);
      assert.deepEqual(problem, { step: "checking", code, ...more });
    };
    put("not-found", "");
    await refused("team_not_found", { matches: [{ key: "DOC", name: "Docs" }] });
    remove("not-found");
    await refused("name_in_use", { subject: "factory" }, "factory");
    draft((text) => text.replace("team2", "team1"));
    await refused("team_in_use", { subject: "factory", subjectId: PROJECT });
    draft((text) => text.replace("passthrough: false", "passthrough: true"));
    await refused("passthrough_on");
    draft((text) => text.replace("approvalCode: false", "approvalCode: true"));
    await refused("project_files_invalid");
    draft();
    put("head", "b".repeat(40));
    const found = lines("finds");
    await refused("factory_outdated");
    assert.deepEqual(lines("finds"), found, "another build looked the project up with the owner's login");
    put("head", "a".repeat(40));
    assert.deepEqual(lines("setups"), [], "a refused request reached setup");
    assert.deepEqual(stored(), [PROJECT]);

    put("fail-setup", "");
    const failed = await (await ask()).to("refused", up.text);
    assert.deepEqual(failed.problem, { step: "repository_copy", code: "setup_failed" });
    assert.deepEqual(files(), []);
    assert.equal(record(), before);
    assert.deepEqual(readiness().served, [PROJECT]);
    assert.equal(lines("started").length, 2);

    remove("fail-setup");
    const { projectId } = await (await ask()).to("ready", up.text);
    // What failed was never active and has no work. It stays behind and stands in nobody's way.
    assert.deepEqual(stored(), [PROJECT, failed.projectId, projectId]);
    await up.stop();
  });

  // Why: an update or a backup looks at a set of projects and must not get another one meanwhile.
  test("a held queue says so and takes nothing until the hold is gone", async (t) => {
    const { at, readiness, launch, client, ask, leave } = await factory(t);
    const up = await launch();
    const since = new Date().toISOString();
    const hold = join(at.home, "project-requests/hold.json");
    writePrivate(hold, JSON.stringify({ kind: "update", since, projects: [PROJECT] }));
    await assert.rejects(ask(), (e) => e instanceof ApiError && e.problem.code === "POLICY_STORE_UNAVAILABLE");
    const request = await leave();
    const held = JSON.stringify({ open: false, because: "maintenance", busy: false, holdSince: since });
    await until(() => JSON.stringify(readiness().additions) === held, up.text);
    await pause(700);
    assert.equal(request.read(), undefined);
    assert.equal((await client.listInstanceProjects()).closedBecause, "maintenance");
    rmSync(hold);
    await request.to("ready", up.text);
    await up.stop();
  });

  // Why: setup can take a quarter of an hour. A stop may neither wait for it nor leave its program behind.
  test("a stop ends a running setup and leaves its request to the next start", async (t) => {
    const { put, lines, readiness, launch, ask, files, remove } = await factory(t);
    put("slow-setup", "");
    const up = await launch();
    const request = await ask();
    await until(() => lines("setup-pid").length === 1, up.text);
    assert.deepEqual(readiness().additions, { open: true });
    await up.stop();
    assert.match(up.text(), /\nThe factory is stopped\./);
    assert.throws(() => process.kill(Number(lines("setup-pid")[0]), 0), { code: "ESRCH" });
    assert.deepEqual([readiness().ready, files()], [[], []]);
    assert.equal(request.read()?.state, "setting_up");
    remove("slow-setup");
    // The stopped setup had not claimed the project yet. The request was accepted, so it is carried out all the same.
    const { projectId } = request.read() ?? {};
    const next = await launch();
    assert.equal((await request.to("ready", next.text)).projectId, projectId);
    assert.equal(lines("setups").length, 2);
    await next.stop();
  });

  // Why: the next start and a backup go ahead as soon as the lock is free. Nothing may still be written then.
  // The launcher still does everything else, however long a program takes to answer.
  for (const program of ["git", "docker"])
    test(`a stop closes the factory at once and waits until the new project is recorded, with a slow ${program}`, async (t) => {
      const { at, root, put, readiness, launch, ask, remove } = await factory(t);
      put(`slow-${program}`, "");
      const up = await launch();
      await ask();
      await until(() => existsSync(join(root, "recording")), up.text);
      const stopped = up.stop();
      await until(() => !readiness().ready.length, up.text);
      await pause(500);
      assert.doesNotMatch(up.text(), /Stopping|The factory is stopped/);
      remove(`slow-${program}`);
      await stopped;
      assert.match(readFileSync(join(at.home, "installation.json"), "utf8"), /projects\/docs\.yaml/);
    });

  // Why: a new project is the least proven one. Its end may cost its own readiness and its grants, nothing else.
  for (const full of [false, true])
    test(`the end of a later runner withdraws its project and its grants${full ? " on a full disk" : ""}, and the factory goes on`, async (t) => {
      const { at, put, lines, readiness, launch, ask, root, remove } = await factory(t);
      const up = await launch();
      const { projectId } = await (await ask()).to("ready", up.text);
      if (full) put("disk-full", "");
      put("end-runner", "");
      await until(() => !readiness().ready.includes(projectId), up.text);
      assert.deepEqual([readiness().served, readiness().ready], [[PROJECT, projectId], [PROJECT]]);
      const grants = readFileSync(join(root, "runner-proxy"), "utf8");
      assert.ok(grants.endsWith(`/${projectId}.json`));
      if (full) assert.ok(!existsSync(grants));
      else assert.deepEqual(JSON.parse(readFileSync(grants, "utf8")), { version: 1, runs: [] });
      await pause(300);
      assert.equal(up.ended(), false, up.text());
      assert.deepEqual(
        readdirSync(at.home, { recursive: true }).filter((name) => String(name).endsWith(".new")),
        [],
      );
      running(lines("started").slice(0, 2));
      if (full) remove("disk-full");
      await up.stop();
    });

  // Why: with one project at the start, its end used to be the end of the factory. Now another one can depend on it.
  test("the end of the first project leaves a later one running", async (t) => {
    const { put, readiness, launch, ask } = await factory(t);
    const up = await launch();
    const { projectId } = await (await ask()).to("ready", up.text);
    put("end-first", "");
    await until(() => !readiness().ready.includes(PROJECT), up.text);
    await pause(300);
    assert.equal(up.ended(), false, up.text());
    assert.deepEqual(readiness().ready, [projectId]);
    await up.stop();
  });

  // Why: one request at a time. One that never ends would keep every later one waiting.
  test("a projects folder that turns into a file ends the request, and the next one gets its turn", async (t) => {
    const { at, put, lines, launch, ask, remove } = await factory(t);
    put("slow-setup", "");
    const up = await launch();
    const request = await ask();
    await until(() => lines("setups").length === 1, up.text);
    const folder = join(at.home, "projects");
    writeFileSync(folder, "", { mode: 0o600 });
    remove("slow-setup");
    assert.equal((await request.to("refused", up.text)).problem?.code, "project_files_invalid");
    const next = await ask("other");
    assert.equal((await next.to("refused", up.text)).problem?.code, "project_files_invalid");
    assert.equal(readFileSync(folder, "utf8"), "");
    await up.stop();
  });

  // Why: the owner's own files come first. An addition never replaces one, whenever it appeared.
  for (const mode of [0o600, 0])
    test(`a file with mode ${mode.toString(8)} that appears during setup is kept, and the project keeps its repository`, async (t) => {
      const { at, put, lines, readiness, launch, ask, stored, remove } = await factory(t);
      put("slow-setup", "");
      const up = await launch();
      const request = await ask();
      await until(() => lines("setups").length === 1, up.text);
      const own = join(at.home, "projects/docs.yaml");
      mkdirSync(join(at.home, "projects"), { mode: 0o700 });
      writeFileSync(own, "mine", { mode });
      remove("slow-setup");
      const { projectId, problem } = await request.to("down", up.text);
      assert.equal(problem?.code, "name_in_use");
      chmodSync(own, 0o600);
      assert.equal(readFileSync(own, "utf8"), "mine");
      assert.deepEqual(readiness().served, [PROJECT]);
      // It is active all the same. A second project would work on the same repository and team, however one asks.
      rmSync(own);
      const again = await (await ask("again", "DOC")).to("refused", up.text);
      const inTheWay = { subject: "docs", subjectId: projectId };
      assert.deepEqual(again.problem, { step: "checking", code: "repository_in_use", ...inTheWay });
      assert.deepEqual(stored(), [PROJECT, projectId]);
      await up.stop();
    });

  // Why: the API refuses a list of projects that don't fit together, so a wrong one would take the first one along.
  test("a project that no longer fits after a crash stays out, and the first one is served", async (t) => {
    const { at, put, draft, projectFile, readiness, clean, launch, ask, files, stored } = await factory(t);
    const on = (text: string) => text.replace("passthrough: false", "passthrough: true");
    draft(on);
    put("crash-inventory", "");
    const up = await launch();
    const request = await ask();
    await until(up.ended, up.text);
    await clean();
    projectFile(1, on);
    const changed = await launch();
    const { projectId, problem } = await request.to("refused", changed.text);
    assert.deepEqual(problem, { step: "checking", code: "passthrough_on" });
    assert.deepEqual([files(), readiness().served, readiness().ready], [[], [PROJECT], [PROJECT]]);
    await changed.stop();
    projectFile(1);
    // It belongs to the owner now. Its draft is the file that serves it.
    const folder = join(at.home, "project-requests");
    const [left] = readdirSync(folder).filter((name) => name.endsWith(".draft.yaml"));
    mkdirSync(join(at.home, "projects"), { mode: 0o700 });
    renameSync(join(folder, left ?? ""), join(at.home, "projects/docs.yaml"));
    const next = await launch();
    assert.deepEqual(readiness().ready, [PROJECT, projectId], next.text());
    assert.deepEqual(stored(), [PROJECT, projectId]);
    await next.stop();
  });

  // Why: what runs was started with the old file. The new project would be checked against settings that don't run.
  test("a running project's file that changes during setup keeps the new project out", async (t) => {
    const { put, lines, projectFile, readiness, launch, ask, files, remove } = await factory(t);
    put("slow-setup", "");
    const up = await launch();
    const request = await ask();
    await until(() => lines("setups").length === 1, up.text);
    projectFile(1, (text) => `${text}# edited\n`);
    remove("slow-setup");
    assert.equal((await request.to("refused", up.text)).problem?.code, "project_files_invalid");
    assert.deepEqual([files(), readiness().served, readiness().ready], [[], [PROJECT], [PROJECT]]);
    await up.stop();
  });

  // Why: two projects would push to one repository or take the tickets of one team, also when one has no file now.
  test("what any project ever worked on is refused, and what never came to life is not in the way", async (t) => {
    const { putJson, rows, claims, launch, ask, stored } = await factory(t);
    const up = await launch();
    const first = rows();
    const other = id(5);
    const team = { repositories: ["github.com/octo/elsewhere"], teams: claims(2).teams };
    for (const [row, code] of [
      [{ lifecycle: "active", claims: claims(2) }, "repository_in_use"],
      [{ lifecycle: "archived", claims: team }, "team_in_use"],
      [{ lifecycle: "provisioning_failed", step: "settings", claims: claims(2) }, "repository_in_use"],
      [{ lifecycle: "active" }, "setup_failed"],
    ] as const) {
      putJson("rows", [...first, { projectId: other, ...row }]);
      const { problem } = await (await ask()).to("refused", up.text);
      assert.deepEqual([problem?.code, problem?.step], [code, "checking"]);
    }
    // Only the owner knows whether somebody still finishes it.
    putJson("rows", [...first, { projectId: other, lifecycle: "provisioning" }]);
    await (await ask()).to("refused", up.text);
    // The answer and the output come by two ways, so the line may follow a moment later.
    const wayOut = `run: node deploy/local/factory.ts project abandon ${other}`;
    await until(() => up.text().includes(wayOut), up.text);
    putJson("rows", [
      ...first,
      { projectId: other, lifecycle: "provisioning_failed", unused: true, claims: claims(2) },
    ]);
    const { projectId } = await (await ask()).to("ready", up.text);
    assert.deepEqual(stored(), [PROJECT, other, projectId]);
    await up.stop();
  });

  // Why: a project in provisioning holds up every update and recovery, and nobody would ever finish this one.
  test("an interrupted setup that can't be finished is marked as failed", async (t) => {
    const { at, put, lines, launch, ask, rows, remove } = await factory(t);
    for (const name of ["slow-setup", "unfinished-setup"]) put(name, "");
    const up = await launch();
    const request = await ask();
    await until(() => lines("setups").length === 1, up.text);
    mkdirSync(join(at.home, "projects"), { mode: 0o700 });
    writeFileSync(join(at.home, "projects/docs.yaml"), "mine", { mode: 0o600 });
    remove("slow-setup");
    assert.equal((await request.to("refused", up.text)).problem?.code, "name_in_use");
    assert.deepEqual(
      rows().map(({ lifecycle }) => lifecycle),
      ["active", "provisioning_failed"],
    );
    await up.stop();
  });

  // Why: a setup that is repeated opens the project. Two would then work on one repository.
  for (const began of [true, false])
    test(`a repository taken while the launcher was away is refused, ${began ? "with" : "without"} a row of its own`, async (t) => {
      const { put, putJson, lines, rows, claims, clean, launch, ask, remove } = await factory(t);
      for (const name of ["unfinished-setup", "crash-setup"]) put(name, "");
      const up = await launch();
      const request = await ask();
      await until(up.ended, up.text);
      assert.equal(request.read()?.state, "setting_up");
      await clean();
      remove("unfinished-setup");
      const left = rows().filter(({ projectId }) => began || projectId === PROJECT);
      putJson("rows", [...left, { projectId: id(5), lifecycle: "active", claims: claims(2) }]);
      const next = await launch();
      const { problem, projectId } = await request.to("refused", next.text);
      assert.equal(problem?.code, "repository_in_use");
      assert.equal(lines("setups").length, 1);
      const own = rows().find((row) => row.projectId === projectId);
      assert.equal(own?.lifecycle, began ? "provisioning_failed" : undefined);
      await next.stop();
    });

  // Why: the name belongs to project.yaml. In provisioning it would hold up every update and backup, and no start could finish it.
  test("an interrupted setup whose name was taken meanwhile is given up", async (t) => {
    const { at, put, rows, clean, launch, ask, remove } = await factory(t);
    const own = join(at.home, "project.yaml");
    const named = join(at.home, "projects/first.yaml");
    mkdirSync(join(at.home, "projects"), { mode: 0o700 });
    renameSync(own, named);
    for (const name of ["unfinished-setup", "crash-setup"]) put(name, "");
    const up = await launch();
    const request = await ask("factory");
    await until(up.ended, up.text);
    await clean();
    remove("unfinished-setup");
    renameSync(named, own);
    const next = await launch();
    const { problem, projectId } = await request.to("refused", next.text);
    assert.equal(problem?.code, "name_in_use");
    assert.equal(rows().find((row) => row.projectId === projectId)?.lifecycle, "provisioning_failed");
    await next.stop();
  });

  // Why: "ready" tells the owner that tickets can start, and the API takes none before the checks are confirmed.
  for (const checks of ["no-checks", "silent-checks"])
    test(`a project with ${checks} is down, and its programs are gone`, async (t) => {
      const { put, lines, readiness, launch, ask, stored } = await factory(t);
      const up = await launch();
      put(checks, "");
      await (await ask()).to("down", up.text);
      assert.deepEqual([readiness().served, readiness().ready], [stored(), [PROJECT]]);
      const [first, second, ...later] = lines("started");
      running([first ?? "", second ?? ""]);
      assert.equal(later.length, 2);
      for (const line of later) assert.throws(() => running([line]), { code: "ESRCH" });
      await up.stop();
    });

  // Why: the next start publishes readiness before its runners have checks. The request still says ready only after them.
  test("a project whose checks stay silent after a crash is down, and its programs are gone", async (t) => {
    const { put, lines, readiness, clean, launch, ask } = await factory(t);
    put("crash-worker", "");
    const up = await launch();
    const request = await ask();
    await until(up.ended, up.text);
    assert.equal(request.read()?.state, "starting");
    await clean();
    put("started", "");
    put("silent-checks", "");
    const next = await launch();
    const { projectId } = await request.to("down", next.text);
    assert.deepEqual(readiness().ready, [PROJECT]);
    const its = lines("started").filter((line) => line.includes(projectId));
    assert.equal(its.length, 2);
    for (const line of its) assert.throws(() => running([line]), { code: "ESRCH" });
    await next.stop();
  });

  // Why: the programs come from the checkout. Those of another build may not join the ones that run.
  for (const during of ["setup", "record"])
    test(`a checkout that changes during ${during} starts no program of the new project`, async (t) => {
      const { root, put, lines, readiness, launch, ask, remove } = await factory(t);
      const slow = during === "record" ? "slow-git" : "slow-setup";
      put(slow, "");
      const up = await launch();
      const request = await ask();
      await until(() => existsSync(join(root, during === "setup" ? "setup-pid" : "recording")), up.text);
      put("head", "b".repeat(40));
      remove(slow);
      if (during === "record") await request.to("down", up.text);
      else await until(() => JSON.stringify(readiness().additions).includes("restart_needed"), up.text);
      assert.equal(lines("started").length, 2);
      await up.stop();
      if (during === "record") return;
      // The project is half made, so the build that began it goes on with it.
      put("head", "a".repeat(40));
      const next = await launch();
      await request.to("ready", next.text);
      await next.stop();
    });
});

suite("a change of a project's settings", { concurrency: 4 }, () => {
  async function two(t: TestContext) {
    const f = await factory(t);
    f.projectFile(2);
    const up = await f.launch();
    await until(() => f.readiness().additions.open && f.readiness().ready.length === 2, up.text);
    const file = join(f.at.home, "projects/repo2.yaml");
    const text = () => readFileSync(file, "utf8");
    const gone = ({ versions }: Awaited<ReturnType<typeof f.change>>) =>
      assert.deepEqual(
        Object.values(versions).filter((path) => existsSync(path)),
        [],
      );
    /** The programs that were started since, by role and project. */
    const since = (before: number) =>
      f
        .lines("started")
        .slice(before)
        .map((line) => line.split(" ").slice(0, 2).join(" "));
    return { ...f, up, file, text, gone, since, before: text() };
  }
  const pair = [`worker ${id(2)}`, `runner ${id(2)}`];

  // Why: this is what the owner asks for. No file to edit, nothing to start again, and no other project notices.
  test("takes effect without a restart, and the other project's programs stay up", async (t) => {
    const { at, up, change, readiness, lines, rows, putJson, text, gone, since } = await two(t);
    putJson(
      "rows",
      rows().map((row) => ({ ...row, places: 3 })),
    );
    const asked = await change();
    await asked.to("ready", up.text);
    assert.deepEqual(lines(`places-${id(2)}`), ["3"]);
    assert.match(text(), /p-11111111:\n +provider: claude\n.*\n +effort: low/);
    assert.deepEqual(readiness().ready.toSorted(), [PROJECT, id(2)].toSorted());
    assert.deepEqual(since(4), pair);
    running(lines("started").filter((line) => line.includes(PROJECT)));
    assert.match(readFileSync(join(at.home, "installation.json"), "utf8"), new RegExp(id(2)));
    await until(() => !Object.values(asked.versions).some((path) => existsSync(path)), up.text);
    // Asking for what is there already ends nothing.
    await (await change()).to("ready", up.text);
    assert.deepEqual(since(6), []);
    gone(asked);
    await up.stop();
  });

  // Why: a ticket goes on with the settings that it began with, and the owner must know which one is in the way.
  test("is refused before anything is touched", async (t) => {
    const { up, change, rows, putJson, readiness, lines, text, before, gone, since, control } = await two(t);
    const setups = lines("setups");
    const refused = async (problem: object, more?: Partial<ProjectSettingsChange>) => {
      const asked = await change(more);
      assert.deepEqual((await asked.to("refused", up.text)).problem, { step: "checking", ...problem });
      await until(() => !Object.values(asked.versions).some((path) => existsSync(path)), up.text);
      gone(asked);
    };
    const quiet = rows();
    const withTicket = (ticket: string) => quiet.map((r) => (r.projectId === id(2) ? { ...r, ticket } : r));
    putJson("rows", withTicket("DOC-12"));
    await refused({ code: "ticket_open", ticket: "DOC-12" });
    // Work without a ticket of the tracker has only an ID of its own.
    putJson("rows", withTicket(id(9)));
    await refused({ code: "ticket_open" });
    putJson("rows", quiet);
    await refused({ code: "team_not_found" }, { linearTeams: ["Nobody"] });
    assert.deepEqual(readiness().ready.toSorted(), [PROJECT, id(2)].toSorted());
    assert.deepEqual([since(4), lines("setups"), text()], [[], setups, before]);
    await control(id(2), "suspend", up.text);
    await refused({ code: "project_stopped" });
    await up.stop();
  });

  // Why: a wrong model must cost minutes, not the project.
  test("that fails in setup leaves the earlier settings in force", async (t) => {
    const { up, change, put, readiness, text, before, gone, since } = await two(t);
    put("fail-low", "");
    const asked = await change();
    const { problem } = await asked.to("refused", up.text);
    assert.deepEqual(problem, { step: "repository_copy", code: "setup_failed" });
    assert.equal(text(), before);
    assert.deepEqual(readiness().ready.toSorted(), [PROJECT, id(2)].toSorted());
    assert.deepEqual(since(4), pair);
    await until(() => !Object.values(asked.versions).some((path) => existsSync(path)), up.text);
    gone(asked);
    await up.stop();
  });

  // Why: GitHub can be away for hours. That is one project's trouble, and the owner must be told whose.
  test("that can't be taken back yet holds up neither other projects nor a stop", async (t) => {
    const { at, up, ask, change, put, readiness, remove, launch, text, before, gone } = await two(t);
    const third = before.replace("octo:repo2", "octo:repo3").replace("team2", "team3");
    put("draft", third);
    put("fail-low", "");
    put("fail-high", "");
    const asked = await change();
    await until(() => asked.read()?.restoring === true && up.text().includes("Will try again"), up.text);
    remove("fail-high");
    const added = await (await ask()).to("ready", up.text);
    assert.deepEqual(readiness().ready.toSorted(), [PROJECT, added.projectId].toSorted());
    assert.equal(asked.read()?.restoring, true);
    const problem = additionProblem(at.home);
    assert.match(problem ?? "", /^Project repo2 is going back .*setup_failed, repository_copy/);
    assert.equal(additionProblem(at.home, true), undefined);
    await up.stop();
    assert.equal(asked.read()?.state, "setting_up");
    const next = await launch();
    await asked.to("refused", next.text);
    assert.equal(text(), before);
    assert.ok(readiness().ready.includes(id(2)));
    await until(() => !Object.values(asked.versions).some((path) => existsSync(path)), next.text);
    gone(asked);
    await next.stop();
  });

  test("that can't be taken back is tried again a minute later", async (t) => {
    const { up, change, put, readiness, remove, text, before } = await two(t);
    put("fail-low", "");
    put("fail-high", "");
    const asked = await change();
    await until(() => asked.read()?.restoring === true && up.text().includes("Will try again"), up.text);
    remove("fail-high");
    put("a-minute-later", "");
    await asked.to("refused", up.text);
    assert.equal(text(), before);
    assert.ok(readiness().ready.includes(id(2)));
    await up.stop();
  });

  // Why: nobody tries it again before the next start, so the owner must learn which file counts then.
  test("that can't be taken back by the next start either names the file that counts", async (t) => {
    const { up, change, put, launch, readiness, file, text, before } = await two(t);
    put("fail-low", "");
    put("fail-high", "");
    const asked = await change();
    await until(() => asked.read()?.restoring === true && up.text().includes("Will try again"), up.text);
    await up.stop();
    const next = await launch();
    await asked.to("refused", next.text);
    assert.ok(next.text().includes(`Its settings are those in ${file} again`), next.text());
    assert.match(next.text(), /The next start of the factory tries again/);
    assert.deepEqual([readiness().ready, text()], [[PROJECT], before]);
    await next.stop();
  });

  // Why: the API refuses a list that names a project twice, and then takes no ticket for any project.
  test("that couldn't be published at once is published once", async (t) => {
    const { up, change, put, remove, readiness, lines } = await two(t);
    put("slow-setup", "");
    const count = lines("setups").length;
    const asked = await change();
    await until(() => lines("setups").length > count, up.text);
    put("disk-broken", "");
    remove("slow-setup");
    await until(() => up.text().includes("Will try again"), up.text);
    assert.equal(asked.read()?.state, "starting");
    remove("disk-broken");
    put("a-minute-later", "");
    await asked.to("ready", up.text);
    assert.deepEqual(readiness().ready, [PROJECT, id(2)]);
    await up.stop();
  });

  // Why: what the owner writes by hand wins, always.
  test("never overwrites an edit that was made meanwhile", async (t) => {
    const { up, change, put, remove, file, text, before, lines } = await two(t);
    put("slow-setup", "");
    const count = lines("setups").length;
    const asked = await change();
    await until(() => lines("setups").length > count, up.text);
    const { earlier, draft } = asked.versions;
    assert.equal(readFileSync(earlier, "utf8"), before);
    for (const path of [earlier, draft]) assert.equal(statSync(path).mode & 0o7777, 0o600);
    const edited = `${before}\n# mine\n`;
    writeFileSync(file, edited);
    remove("slow-setup");
    const { problem } = await asked.to("refused", up.text);
    assert.deepEqual(problem, { step: "checking", code: "project_files_invalid" });
    assert.equal(text(), edited);
    await up.stop();
  });

  // Why: the same holds when the launcher was killed in between. The start has taken the edited file by then.
  for (const step of ["setup", "worker"])
    test(`gives way to an edit that was made after the launcher was killed in ${step}`, async (t) => {
      const { up, change, put, clean, launch, readiness, file, text, before } = await two(t);
      put(`crash-${step}`, "");
      const asked = await change();
      await until(up.ended, up.text);
      await clean();
      const edited = before.replace("effort: high", "effort: high # mine");
      writeFileSync(file, edited);
      const next = await launch();
      const { problem } = await asked.to("refused", next.text);
      assert.deepEqual(problem, { step: "checking", code: "project_files_invalid" });
      assert.equal(text(), edited);
      assert.ok(readiness().ready.includes(id(2)), next.text());
      await next.stop();
    });

  // Why: the launcher can be killed at any step. One of the two versions must be in force after the next start.
  for (const [step, wanted] of [
    ["edit", "ready"],
    ["setup", "ready"],
    ["worker", "ready"],
  ] as const)
    test(`goes on after the launcher was killed in ${step}`, async (t) => {
      const { up, change, put, clean, launch, readiness, text, gone } = await two(t);
      put(`crash-${step}`, "");
      const asked = await change();
      await until(up.ended, up.text);
      await clean();
      const next = await launch();
      await asked.to(wanted, next.text);
      assert.match(text(), /p-11111111:\n +provider: claude\n.*\n +effort: low/);
      assert.ok(readiness().ready.includes(id(2)), next.text());
      await until(() => !Object.values(asked.versions).some((path) => existsSync(path)), next.text);
      gone(asked);
      await next.stop();
    });
});

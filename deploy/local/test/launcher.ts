// Projects that are asked for while the factory runs: the real launcher, queue and files, with small programs in place
// of the real ones. The API's part is its own handlers over HTTP, with a stand-in for the database.
import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import { hash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { TestContext } from "node:test";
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
import { createClient } from "../../../packages/contracts/src/sdk.ts";
import { writePrivate } from "../factory.ts";
import { freePorts } from "./free-ports.ts";
import { id, PROJECT, recoveryHome } from "./home.ts";

export interface Readiness {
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
    console.log(JSON.stringify({ projects: rows().map(row => row.projectId === request ? row : {...row, ticket: undefined}) }));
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
  } else if (verb === "setup" && !added) {
    const text = readFileSync(request, "utf8");
    const review = text.includes("codex-review-");
    const attempt = projectOrProfile === "--attempt";
    const digest = (await import("node:crypto")).hash("sha256", text);
    const row = rows().find((r) => r.projectId === env.FACTORY_PROJECTS);
    const changed = row.digest !== digest;
    const tracker = existsSync("tracker-down") && (attempt || changed || row.lifecycle !== "active");
    if (review && !readFileSync(env.FACTORY_ACCOUNT_FILE, "utf8").includes("codex: ")) process.exit(1);
    appendFileSync("first-setup", JSON.stringify({ review, attempt, draft: env.FACTORY_ACCOUNT_FILE.endsWith("account.draft") }) + "\\n");
    if (review && once("ticket-during-setup")) {
      store({...row, ticket: "T-2"});
      process.exit(1);
    }
    const failed = tracker || once("fail-first-setup") || (review && once("fail-review"));
    if (failed && attempt) process.exit(1);
    if (changed) store({...row, lifecycle: "provisioning", digest});
    if (failed) {
      if (changed || row.lifecycle !== "active")
        store({...row, lifecycle: "provisioning_failed", digest, step: tracker ? "ticket_tracker" : "repository_copy"});
      process.exit(1);
    }
    store({...row, digest, lifecycle: "active", step: undefined, places: Number(env.FACTORY_AGENT_PLACES)});
    if (attempt && once("crash-trial")) kill();
  }
  else if (verb === "setup" && added) {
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
  if (!added && role === "runner") writeFileSync("first-profiles", env.FACTORY_PROFILES ?? "{}");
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
  const rename = fs.renameSync;
  fs.renameSync = (from, to) => {
    rename(from, to);
    if (String(to).endsWith("/runner/account") && fs.existsSync("crash-account")) process.kill(process.pid, "SIGKILL");
  };
  syncBuiltinESMExports();`;

export async function until(done: () => boolean, what: () => string, checking?: () => boolean) {
  const end = Date.now() + 20_000;
  while (!done()) {
    if (Date.now() > end && (!checking?.() || Date.now() > end + 40_000)) assert.fail(`Waited too long.\n${what()}`);
    await pause(20);
  }
}

export async function factory(t: TestContext) {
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
  const digest = hash("sha256", readFileSync(join(at.home, "project.yaml")));
  putJson("rows", [{ projectId: PROJECT, lifecycle: "active", claims: claims(1), digest }]);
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

  async function launch(verb = "up", checking?: () => boolean) {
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
      checking,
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

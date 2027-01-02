import { expect, jest, spyOn } from "bun:test";
import { hash, randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import fs, { appendFileSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import { PassThrough, Readable } from "node:stream";

import { httpHandler } from "../../../apps/api/src/bindings/http.ts";
import { instanceProjects } from "../../../apps/api/src/bindings/instance-projects.ts";
import { operator } from "../../../apps/api/src/bindings/logins.ts";
import { editProject } from "../../../apps/api/src/bindings/project-edit.ts";
import { modelDiscovery, readProjectModelChoices } from "../../../apps/api/src/bindings/project-models.ts";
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
import { type Publication, projectReadiness } from "../../../apps/api/src/bindings/readiness.ts";
import type { TrackerEntry } from "../../../apps/api/src/bindings/trackers.ts";
import { deviceLogins } from "../../../packages/connectors/client-auth-file/src/index.ts";
import { fileSecretStore } from "../../../packages/connectors/secrets-file/src/index.ts";
import { err, ok } from "../../../packages/contracts/kernel/src/index.ts";
import { validateProjectId } from "../../../packages/contracts/src/index.ts";
import { createClient } from "../../../packages/contracts/src/sdk.ts";
import {
  changeProjectFile,
  machineDefaults,
  modelProfiles,
  parseProjectFile,
} from "../../../packages/features/projects/src/api/index.ts";
import { lifecycle } from "../../../packages/platform-db/src/directory.ts";
import { openRepositoriesFor } from "../../../packages/platform-db/src/repositories/activity.ts";
import { projectStatus } from "../../../packages/platform-db/src/statements/project-active.ts";
import { type ProjectSetup, placeChoice, readSetup } from "../../../packages/platform-db/src/statements/projects.ts";
import { type StartSystem, up, writePrivate, writeReadiness } from "../factory.ts";
import { storageChecks } from "../recovery.ts";
import type { Program, SupervisorSystem } from "../supervisor.ts";

import {
  additionsStarting,
  fixturePacks,
  IMAGE,
  id,
  PROJECT,
  recoveryHome,
  registerHomeCleanup,
  repository,
} from "./home.ts";

export interface Readiness {
  readonly served: string[];
  readonly ready: string[];
  readonly names: Record<string, string>;
  readonly down?: Publication["down"];
  readonly additions: ProjectAdditions;
}

type Row = NonNullable<
  Awaited<ReturnType<NonNullable<StartSystem["inventory"]>>> extends Map<string, infer Value> ? Value : never
> & {
  projectId: string;
  digest?: string;
  effort?: string;
  setup?: ProjectSetup;
};

const running = new Set<number>();
let nextPid = 1;

export function assertRunning(pid: number) {
  if (!running.has(pid)) throw Object.assign(new Error("ESRCH"), { code: "ESRCH" });
}

export async function advance(ms: number) {
  for (let elapsed = 0; elapsed < ms; elapsed += 20) {
    jest.advanceTimersByTime(Math.min(20, ms - elapsed));
    await readFile(import.meta.filename);
  }
}

export async function until(done: () => boolean, what: () => string) {
  const deadline = performance.now() + 30_000;
  while (!done()) {
    if (performance.now() >= deadline) expect.unreachable(`Waited too long.\n${what()}`);
    await advance(20);
  }
}

class Handle extends EventEmitter {
  stdin = new PassThrough();
  stdout = new PassThrough();
  stderr = new PassThrough();
  exitCode: number | null = null;
  pid = nextPid++;
  stop = new AbortController();
  cleanup?: () => void;

  finish(code: number) {
    if (this.exitCode !== null) return;
    this.exitCode = code;
    running.delete(this.pid);
    this.stop.abort();
    this.cleanup?.();
    this.emit("exit", code);
    this.emit("close");
  }

  line(text: string) {
    this.stdout.write(`${text}\n`);
  }
}

export { cleanHomes as cleanLaunchers } from "./home.ts";

const offeredModels = ["claude", "codex"].map((id) => ({
  id,
  title: id,
  program: `/${id}`,
  models: [
    {
      model: `${id}-pool`,
      effort: "medium",
      efforts: ["medium", "high"],
      tier: "strong" as const,
      strengths: ["coding", "review"] as const,
      description: "",
      beyondPlan: false,
    },
  ],
}));

export async function factory({ settingsReadback = false, machinePool = false } = {}) {
  jest.useFakeTimers({ doNotFake: ["performance"] });
  registerHomeCleanup(() => {
    jest.useRealTimers();
  });
  const first = 8080;
  const baseUrl = "http://127.0.0.1:8080";
  const home = recoveryHome();
  const compose = JSON.stringify(home.compose, (key, value: unknown) =>
    key === "ports" && Array.isArray(value) ? value.map((port: object) => ({ ...port, protocol: "tcp" })) : value,
  );
  home.put("config", compose);
  const { at, root, env, put, putJson, projectFile } = home;
  env.FACTORY_PORT = String(first);
  for (const program of ["gh", "claude"]) put(`bin/${program}`, "");
  put("head", "a".repeat(40));
  put("board/main.js", "/* stand-in */");
  putJson("board/factory-client.json", {
    client: "web",
    version: "1.0.0",
    program: "main.js",
    start: 1,
    contract: "1.0.0",
  });
  const logins = deviceLogins(at.logins, fileSecretStore);
  const token = (await logins.create("test"))();
  const as = (token: string) => createClient({ baseUrl, token, projectId: PROJECT });
  const client = as(token);
  const instanceId = (await logins.owner())?.instanceId;
  if (!instanceId) expect.unreachable();
  const path = (name: string) => join(root, name);
  put("client-release.json", readFileSync(join(repository, "packages/contracts/client-release.json"), "utf8"));
  const has = (name: string) => existsSync(path(name));
  const read = (name: string) => readFileSync(path(name), "utf8");
  const originalWrite = writeFileSync;
  const disk = spyOn(fs, "writeFileSync").mockImplementation((file, contents, options) => {
    if (typeof file === "string" && file.startsWith(`${at.home}/`) && !existsSync(file) && has("disk-full")) {
      originalWrite(file, "", options);
      throw new Error("No space left");
    }
    originalWrite(file, contents, options);
  });
  syncBuiltinESMExports();
  registerHomeCleanup(() => {
    disk.mockRestore();
    syncBuiltinESMExports();
  });
  const once = (name: string) => {
    if (!has(name)) return false;
    rmSync(path(name));
    return true;
  };
  const append = (name: string, value: string) => appendFileSync(path(name), `${value}\n`);
  const lines = (name: string) => (has(name) ? read(name).split("\n").filter(Boolean) : []);
  const readyFile = join(at.home, "readiness.json");
  const readiness = (): Readiness => JSON.parse(readFileSync(readyFile, "utf8"));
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
  const rows = (): Row[] => home.read("rows");
  const storeRow = (row: Row) => putJson("rows", [...rows().filter((old) => old.projectId !== row.projectId), row]);
  const tracker: TrackerEntry = {
    id: "connector-linear",
    title: "Linear",
    connect: () => () => undefined,
    async find(query) {
      if (has("tracker-down")) throw new Error("Tracker unavailable");
      const teams = [
        { id: "team2", key: "DOC", name: "Documentation" },
        { id: "newTeam", key: "OPS", name: "Operations" },
        { id: "laterTeam", key: "WEB", name: "Website" },
      ];
      const team = teams.find(({ id, name }) => id === query || name === query);
      if (!team) return { ok: false, code: "team_not_found", matches: [] };
      return {
        ok: true,
        team,
        settings: {
          connector: "connector-linear",
          connectorInstanceId: "linear:agent:org:address",
          allowedTeamIds: [team.id],
        },
      };
    },
  };
  const db = settingsReadback
    ? openRepositoriesFor({
        async close() {},
        async withMachineTx() {
          throw new Error("Unexpected machine transaction");
        },
        isOwner: () => true,
        async resolveScope(_actor, projectId) {
          return validateProjectId(projectId) && rows().some((row) => row.projectId === projectId)
            ? ok({ projectId })
            : err("not_found");
        },
        async listProjects() {
          return rows()
            .map(({ projectId }) => projectId)
            .filter(validateProjectId);
        },
        async withProjectTx({ projectId }, work) {
          const row = rows().find((row) => row.projectId === projectId);
          if (!row) throw new Error("Unknown project");
          return work({
            async query(statement, ..._values) {
              if (Object.is(statement, projectStatus))
                return [statement.decode({ lifecycle: lifecycle[row.lifecycle], version: row.version ?? 1 })];
              if (Object.is(statement, readSetup))
                return row.setup
                  ? [
                      statement.decode({
                        setup: row.setup,
                        digest: "0".repeat(64),
                        failed_step: null,
                        snapshot: null,
                        owner_layer: null,
                      }),
                    ]
                  : [];
              if (Object.is(statement, placeChoice)) return [];
              throw new Error("Unexpected project statement");
            },
            async duringWrite() {
              throw new Error("Unexpected write");
            },
          });
        },
      })
    : undefined;
  const stop = new Set<AbortController>();
  const handles = new Set<Handle>();
  const launches = new Set<Promise<unknown>>();
  let current: AbortController | undefined;
  let crashed = false;
  let stackRunning = false;

  async function clean() {
    for (const handle of handles) handle.finish(1);
    await until(
      () => launches.size === 0,
      () => "waiting for the launcher to end",
    );
    rmSync(readyFile, { force: true });
  }
  const flagReleased = new EventEmitter();
  registerHomeCleanup(async () => {
    for (const name of flagReleased.eventNames()) flagReleased.emit(name);
    for (const controller of stop) controller.abort();
    for (const handle of handles) handle.finish(1);
    if (launches.size > 0) {
      // The HTTP fixture may already have restored real timers.
      try {
        jest.getTimerCount();
      } catch {
        jest.useFakeTimers({ doNotFake: ["performance"] });
      }
      await advance(1000);
    }
  });

  function crash(name: string) {
    if (!once(`crash-${name}`)) return false;
    crashed = true;
    current?.abort();
    return true;
  }
  async function waitForFlag(name: string, signal?: AbortSignal) {
    if (!has(name) || signal?.aborted) return;
    await new Promise<void>((resolve) => {
      const release = () => {
        signal?.removeEventListener("abort", release);
        flagReleased.off(name, release);
        resolve();
      };
      flagReleased.on(name, release);
      signal?.addEventListener("abort", release, { once: true });
    });
  }
  const projectsOnDisk = () =>
    existsSync(join(at.home, "projects")) &&
    readdirSync(join(at.home, "projects")).some((file) => file.endsWith(".yaml"));
  async function slowRecord(name: string) {
    if (has(`slow-${name}`) && projectsOnDisk()) {
      put("recording", "");
      await waitForFlag(`slow-${name}`);
    }
  }

  async function api(program: Program, handle: Handle) {
    const {
      env: settings,
      command: [, , command, verb, request, , requestedId],
    } = program;
    const projectId = settings.FACTORY_PROJECTS ?? "";
    const added = projectId !== PROJECT;
    const before = rows().find((row) => row.projectId === projectId);
    if (!command) {
      putJson("api", settings);
      const projectState = projectReadiness(settings);
      const dispatch = httpHandler(
        {
          clientAuth: logins.clientAuth,
          checks: { protectedValues: [], scanner: { scan: async () => ({ ok: true, value: [] }) } },
        },
        instanceProjects({
          ...(settingsReadback && {
            trackers: [tracker],
            data: settings.FACTORY_DATA_ROOT,
            teamSignal: handle.stop.signal,
          }),
          ...(machinePool && {
            modelChoices: readProjectModelChoices(
              settings,
              modelDiscovery(settings, async () => offeredModels),
            ),
          }),
          owner: logins.owner,
          readiness: projectState,
          folder: settings.FACTORY_PROJECT_REQUESTS,
          ownsInstance: async () => true,
          listProjects: async () => projectState.served?.() ?? [],
          ...(db && { db }),
        }),
      );
      async function send(input: URL | RequestInfo, init: RequestInit = {}) {
        const url = new URL(input instanceof Request ? input.url : input);
        const headers = new Headers(init.headers);
        headers.set("host", url.host);
        const body = typeof init.body === "string" ? init.body : "";
        if (body) headers.set("content-length", String(Buffer.byteLength(body)));
        const request = Object.assign(Readable.from(body ? [Buffer.from(body)] : []), {
          method: init.method ?? "GET",
          url: url.pathname + url.search,
          socket: { localAddress: "127.0.0.1", localPort: first },
          headers: Object.fromEntries(headers),
          headersDistinct: Object.fromEntries(Array.from(headers, ([key, value]) => [key, [value]])),
          trailers: {},
        });
        const output = new Headers();
        let reply: Response | undefined;
        const response = Object.assign(new EventEmitter(), {
          destroyed: false,
          headersSent: false,
          destroy() {
            this.destroyed = true;
          },
          writeContinue() {},
          setHeader(name: string, value: string) {
            output.set(name, value);
          },
          writeHead(status: number, fields: Record<string, string>) {
            this.headersSent = true;
            for (const [key, value] of Object.entries(fields)) output.set(key, value);
            return {
              end(text: string, done?: () => void) {
                reply = new Response(text, { status, headers: output });
                done?.();
              },
            };
          },
        });
        await dispatch(request, response);
        if (!reply) throw new Error("Connection closed");
        return reply;
      }
      const transport = spyOn(globalThis, "fetch").mockImplementation(
        Object.assign(send, { preconnect: fetch.preconnect }),
      );
      handle.cleanup = () => transport.mockRestore();
      handle.line("Listening on loopback");
      return;
    }
    if (!request) return handle.finish(1);
    const beside = (name: string, text: string) =>
      originalWrite(request.replace("request.json", name), text, { mode: 0o600 });
    switch (verb) {
      case "find": {
        append("finds", "found");
        const team = { key: "DOC", name: "Docs" };
        if (has("not-found"))
          beside("found.json", JSON.stringify({ ok: false, code: "team_not_found", matches: [team] }));
        else {
          beside("draft.yaml", read("draft").replace(id(2), requestedId ?? ""));
          beside(
            "found.json",
            JSON.stringify({
              ok: true,
              repository: "octo/repo2",
              account: "octo",
              baseBranch: "main",
              team,
              profile: "main",
              model: "claude-test",
              effort: "high",
              workType: "ticket_with_review",
              allowedHosts: [],
              skippedPaths: [],
            }),
          );
          if (crash("find")) return;
        }
        break;
      }
      case "edit": {
        const { change }: { change: ProjectSettingsChange } = JSON.parse(readFileSync(request, "utf8"));
        if (change.modelSelection !== undefined && settings) {
          const discovery = modelDiscovery(settings, async () => offeredModels);
          await editProject(program.command.slice(4), settings, (file) => readFile(file, "utf8"), {}, discovery);
        } else if (settingsReadback && (change.teams || change.linearTeams)) {
          await editProject(program.command.slice(4), settings, (file) => readFile(file, "utf8"), {
            trackers: [tracker],
          });
        } else if (change.linearTeams) beside("found.json", JSON.stringify({ ok: false, code: "team_not_found" }));
        else {
          const earlier = readFileSync(request.replace("request.json", "earlier.yaml"), "utf8");
          const defaults = machineDefaults({ image: "none", dataRoot: "/" }, await fixturePacks());
          const edited = changeProjectFile(
            earlier,
            {
              ...(change.effort && { effort: change.effort }),
              ...(change.workType && { workType: change.workType }),
            },
            program.command.slice(5),
            defaults,
          );
          if (!edited.ok) return handle.finish(1);
          beside("draft.yaml", edited.value.text);
          beside("found.json", JSON.stringify({ ok: true }));
          if (crash("edit")) return;
        }
        break;
      }
      case "control": {
        const input = JSON.parse(readFileSync(request, "utf8"));
        if (
          !before ||
          settings.FACTORY_BOOT_ID !== input.bootId ||
          projectId !== input.projectId ||
          !settings.FACTORY_TOKEN
        )
          return handle.finish(1);
        if (input.variant === "place") {
          append("moved", `${projectId} ${input.choice.place}`);
          break;
        }
        storeRow({ ...before, lifecycle: input.variant === "suspend" ? "suspended" : "active" });
        put("stopping", "");
        if (once("fill-disk")) put("disk-full", "");
        if (once("lost-answer")) return handle.finish(1);
        if (once("new-checkout")) put("head", "b".repeat(40));
        break;
      }
      case "abandon": {
        const row = rows().find((entry) => entry.projectId === request);
        if (row) storeRow({ ...row, lifecycle: "provisioning_failed", step: "access", unused: true });
        break;
      }
      case "setup": {
        if (added) {
          append("setups", projectId);
          put("setup-pid", String(handle.pid));
          await waitForFlag("slow-setup", handle.stop.signal);
          if (handle.stop.signal.aborted) return;
        }
        const text = readFileSync(request, "utf8");
        if (!added) {
          if (!before) return handle.finish(1);
          const digest = hash("sha256", text);
          const changed = before.digest !== digest;
          const tracker = has("tracker-down") && (changed || before.lifecycle !== "active");
          put("first-models", settings.FACTORY_MODELS ?? "");
          const failed = tracker || once("fail-first-setup");
          if (changed) storeRow({ ...before, lifecycle: "provisioning", digest });
          if (failed) {
            if (changed || before.lifecycle !== "active")
              storeRow({
                ...before,
                lifecycle: "provisioning_failed",
                digest,
                step: tracker ? "ticket_tracker" : "repository_copy",
              });
            return handle.finish(1);
          }
          const { step: _step, ...working } = before;
          storeRow({ ...working, digest, lifecycle: "active", places: Number(settings.FACTORY_AGENT_PLACES) });
        } else {
          const effort = /effort: low/.test(text) ? "low" : "high";
          const failed = has("fail-setup") || has(`fail-${effort}`);
          const version = (before?.version ?? 0) + (before?.effort === effort ? 0 : 2);
          const claims = {
            repositories: [`github.com/octo/${/externalRepoId: octo:(\w+)/.exec(text)?.[1]}`],
            teams: [JSON.stringify(["org", /allowedTeamIds: \[ *(\w+)/.exec(text)?.[1]])],
          };
          const lifecycle = failed ? "provisioning_failed" : has("unfinished-setup") ? "provisioning" : "active";
          let setup: ProjectSetup | undefined;
          if (settingsReadback) {
            const parsed = parseProjectFile(
              text,
              machineDefaults({ image: "none", dataRoot: "/" }, await fixturePacks()),
            );
            if (!parsed.ok) expect.unreachable();
            const { provider, profileId, workType, allowedTeamIds, configuration } = parsed.value;
            setup = { provider, profileId, workType, allowedTeamIds, configuration };
          }
          storeRow({
            ...(setup && { setup }),
            projectId,
            claims,
            version,
            effort,
            lifecycle,
            places: before?.places ?? 2,
            ...(failed && { step: "repository_copy", unused: true }),
          });
          if (crash("setup")) return;
          if (failed || has("late-failure")) return handle.finish(1);
        }
        break;
      }
    }
    handle.finish(0);
  }

  const supervisor: SupervisorSystem = {
    start(program) {
      const handle = new Handle();
      handles.add(handle);
      running.add(handle.pid);
      handle.stdin.on("data", () => {
        void runProgram(program, handle).catch((error: unknown) => {
          handle.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
          handle.finish(1);
        });
      });
      return handle;
    },
    send(child) {
      if (child instanceof Handle) child.finish(1);
    },
    timer(ms) {
      const deadline = Promise.withResolvers<"late">();
      const timer = setTimeout(() => deadline.resolve("late"), ms);
      return { done: deadline.promise, clear: () => clearTimeout(timer) };
    },
  };

  async function runProgram(program: Program, handle: Handle) {
    const {
      command: [, entry],
      env: settings,
      name,
    } = program;
    if (entry?.endsWith("apps/api/src/main.ts")) return api(program, handle);
    const role = name.split(" ")[0];
    if (role === "runner" || role === "worker") {
      const id = settings.FACTORY_PROJECTS ?? "";
      const added = id !== PROJECT;
      append("started", `${role} ${id} ${handle.pid}`);
      if (role === "worker" && (once("fail-worker") || (!added && has("broken-worker")))) {
        handle.stderr.write("Temporal did not accept this worker\n");
        return handle.finish(1);
      }
      if (added && role === "runner" && once("fail-added-runner")) {
        handle.stderr.write("No connection\n");
        return handle.finish(1);
      }
      if (!added && role === "worker") await waitForFlag("slow-worker", handle.stop.signal);
      if (handle.stop.signal.aborted) return;
      if (role === "runner") {
        put(`places-${id}`, String(settings.FACTORY_AGENT_PLACES));
        put(`profiles-${id}`, settings.FACTORY_PROFILES ?? "{}");
      }
      if (!added && role === "runner") put("first-profiles", settings.FACTORY_PROFILES ?? "{}");
      if (added && crash(role)) return;
      if (added && role === "runner") {
        put("runner-served", readFileSync(readyFile, "utf8"));
        put("runner-proxy", settings.FACTORY_PROXY_SETTINGS ?? "");
      }
      const timer = setInterval(() => {
        if (added && role === "runner" && once("end-runner")) {
          originalWrite(settings.FACTORY_PROXY_SETTINGS ?? "", '{"version":1,"runs":["a grant"]}');
          handle.finish(3);
        }
        if (!added && role === "worker" && once("end-first")) handle.finish(4);
        if (!added && role === "runner" && once("end-first-runner")) handle.finish(4);
      }, 20);
      handle.cleanup = () => clearInterval(timer);
      handle.line(`${role === "runner" ? "Runner" : "Worker"} ready for ${id} on host ${settings.FACTORY_HOST_ID}`);
      if (role === "runner") {
        if (has("no-checks")) handle.line(`No program checks remain for ${id}. New tickets are closed.`);
        else if (!has("silent-checks")) handle.line(`API confirmed program checks for ${id}: 1 passed.`);
      }
    } else if (name.startsWith("resume ") || name === "local stack") {
      stackRunning = program.command[1] !== "down";
      handle.finish(0);
    } else if (name === "proxy") handle.line('{"settings":"applied","runs":0,"closed":0,"ready":true}');
    else if (name === "board") handle.line("Board ready: loopback");
    else if (name === "recovery check") {
      for (const row of rows()) if (row.lifecycle === "suspended") handle.line(`Suspended project ${row.projectId}`);
      handle.finish(0);
    } else handle.finish(0);
  }

  const lookup: NonNullable<StartSystem["inventory"]> = async (program) => {
    if (has("stopping") && once("no-inventory")) throw new Error("Could not check the project inventory.");
    const entries = rows().map(
      ({ projectId, ticket, ...row }) =>
        [projectId, { ...row, ...(program.command.at(-1) === projectId && ticket && { ticket }) }] as const,
    );
    if (entries.length > 1 && existsSync(readyFile) && readiness().additions.open) crash("inventory");
    return new Map(entries);
  };

  async function launch(verb = "up", progress?: StartSystem["progress"]) {
    crashed = false;
    stackRunning = false;
    const controller = new AbortController();
    current = controller;
    stop.add(controller);
    let text = "";
    let finished = false;
    let issue: unknown;
    const write = (line: string) => {
      text += `${line}\n`;
    };
    const system: StartSystem = {
      platform: "linux",
      signal: controller.signal,
      supervisor,
      output: { log: write, error: write },
      repository: root,
      packs: fixturePacks,
      boardContractFile: path("client-release.json"),
      nodeVersion: "26",
      image: () => async () => ({ ok: true, stdout: IMAGE, output: "" }),
      checkProject: async () => [],
      previousStart: async () => [],
      inventory: lookup,
      directory: async () => new Map(rows().map((row) => [row.projectId, row])),
      refreshModels: async () => ({ kept: {}, ...(machinePool && { latest: modelProfiles(offeredModels) }) }),
      tickets: async () => undefined,
      ...(progress && { progress }),
      now: () => Date.now() + (has("a-minute-later") ? 60_000 : 0),
      writeReadiness(file, contents) {
        if (crashed) return;
        if (has("disk-broken") || (has("disk-full") && !existsSync(file))) throw new Error("No space left");
        writeReadiness(file, contents);
      },
      async storage(config, dockerEnv, state) {
        const checks = storageChecks(config, state);
        let step = checks.next();
        while (!step.done) {
          const output = await system.run?.("docker", step.value, {
            ...Object.fromEntries(
              Object.entries(dockerEnv).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
            ),
          });
          if (output === undefined) throw new Error("Docker did not answer.");
          step = checks.next(output);
        }
        return step.value;
      },
      async run(file, args) {
        const words = args.join(" ");
        if (file === "git") {
          if (
            existsSync(readyFile) &&
            readiness().additions.open &&
            readdirSync(join(at.home, "project-requests")).some((name) => name.endsWith(".draft.yaml"))
          )
            crash("checkSet");
          await slowRecord("git");
          return args.includes("rev-parse") ? read("head") : "";
        }
        if (file === "ps") return "today";
        if (file === "docker") {
          if (args[0] === "info") return "test 15032385536 16";
          if (args[0] === "context") return "unix:///socket";
          if (args[0] === "volume") {
            if (projectsOnDisk() && existsSync(readyFile) && readiness().additions.open) crash("place");
            await slowRecord("docker");
            return read("volumes");
          }
          if (args[0] === "inspect")
            return args[1] === "--format" ? home.compose.volumes["postgres-data"].name : read("containers");
          if (args[0] === "ps") return args.includes("--no-trunc") && (stackRunning || !has("mounted")) ? "db" : "";
          if (words === "compose ps -q postgres") return "db";
          if (words === "compose ps -q") return home.containers.map(({ Id }) => Id).join("\n");
          if (words === "compose ps --format json") return "";
          if (args[1] === "config") return read("config");
          return "";
        }
        if (args[0]?.endsWith("fetch-gitleaks.ts")) {
          put("bin/gitleaks", "");
          return join(root, "bin/gitleaks");
        }
        if (args[1] === "login") {
          let output = "";
          await operator(args.slice(1), {
            devices: logins,
            env: {},
            write: (line) => {
              output += line;
            },
          });
          return output.trimEnd();
        }
      },
    };
    const promise = up(at, env, undefined, verb === "resume" ? "resume" : "start", false, system)
      .catch((error) => {
        issue = error;
        write(error instanceof Error ? error.message : String(error));
      })
      .finally(() => {
        finished = true;
        stop.delete(controller);
      });
    launches.add(promise);
    void promise.then(() => launches.delete(promise));
    await until(
      () => finished || text.includes("The factory runs"),
      () => text,
    );
    await until(
      () => finished || !additionsStarting(readiness().additions),
      () => text,
    );
    return {
      text: () => text,
      ended: () => finished || crashed,
      async stop() {
        controller.abort();
        await until(
          () => finished,
          () => text,
        );
        expect(issue, text).toBeUndefined();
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
        if (!reached) expect.unreachable();
        return reached;
      },
    };
  };
  /** As the owner's terminal asks. */
  async function ask(name = "docs", linearTeam = "Docs", providers?: string[]) {
    const requestId = randomUUID();
    await client.requestProject({
      requestId,
      repository: "octo/repo2",
      linearTeam,
      name,
      ...(providers && { providers }),
    });
    return progress({ instanceId: instanceId ?? "", principalScopeId: "owner", requestId });
  }
  const chatToken = async () => (await logins.create("chat", undefined, undefined, true))();
  /** As a chat of the owner asks. */
  async function askInChat() {
    const token = await chatToken();
    const login = await logins.clientAuth(token).authenticate();
    if (!login.ok) expect.unreachable();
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
    if (!validateProjectId(projectId)) expect.unreachable();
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
  async function control(projectId: string, variant: "suspend" | "resume" | "place", text: () => string) {
    const file = join(at.home, "project-requests", `${projectId}.control.json`);
    const { FACTORY_BOOT_ID: bootId } = home.read("api");
    const commandId = randomUUID();
    const command = { variant, projectId, bootId, instanceId, commandId };
    const confirmed = {
      principal: {
        kind: "client",
        actor: { kind: "human", instanceId, actorId: "owner" },
        principalScopeId: "owner",
        sessionId: "login",
        accountId: "owner",
        clientId: "desk",
        origin: "human",
        verifiedOwnerChannel: true,
        channel: "api",
      },
      choice: { place: "machine" },
      challengeId: crypto.randomUUID(),
      digest: `sha256:${"a".repeat(64)}`,
    };
    const asked = variant === "place" ? confirmed : { channel: "cli", expectedRevision: "2" };
    writePrivate(file, JSON.stringify({ ...command, ...asked }));
    await until(() => !existsSync(file), text);
  }
  const files = () => (existsSync(join(at.home, "projects")) ? readdirSync(join(at.home, "projects")) : []);
  const stored = () => rows().map(({ projectId }) => projectId);
  const remove = (name: string) => {
    rmSync(join(root, name));
    flagReleased.emit(name);
  };
  return {
    ...home,
    claims,
    draft,
    lines,
    readiness,
    clean,
    launch,
    client,
    chatClient: async () => as(await chatToken()),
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

import { afterEach, describe, expect, it, jest, mock, spyOn } from "bun:test";
import * as files from "node:fs";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import fs from "node:fs/promises";
import { join, posix, resolve } from "node:path";
import { setImmediate } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import {
  validateAssemblyReceipt,
  validateFence,
  validateItemId,
  validateJournalRequest,
} from "@acharapakha/factory-contracts";
import { canonicalJson } from "@acharapakha/factory-contracts/digest";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import { createRunFolder, faultsOf, HostProblem, openTurn } from "@acharapakha/factory-platform/host-program";
import { RuntimeFault } from "@acharapakha/factory-ports/worker-runtime";
import { aRelease } from "@acharapakha/factory-testkit";
import { temporalLog } from "@acharapakha/factory-testkit/temporal-log";
import { ApplicationFailure, CancelledFailure } from "@temporalio/activity";
import { MockActivityEnvironment } from "@temporalio/testing";
import {
  agentFiles,
  canAbandonTurn,
  createSessionHost,
  hostClean,
  Refusal,
  requestEnvironment,
  serveEnvironments,
  ticketEnvironment,
} from "../src/activities/host/index.ts";
import {
  askTools,
  callTool,
  closeHostFixtures,
  email,
  execution,
  fixtureHost,
  hash,
  lookup,
  raw,
  scope,
  secondEmail,
  teardown,
  turn,
} from "./host-fixture.ts";

const firstOperation = hash(
  JSON.stringify([
    scope.projectId,
    scope.runId,
    scope.assignmentId,
    execution.fence.attemptId,
    execution.fence.generation,
  ]),
).slice(7);
const firstMarker = (root: string) => join(root, `active-${firstOperation}.json`);
const firstScratch = (root: string) => join(root, `turns-${firstOperation}`);

function lost(reason: string) {
  return (error: unknown) =>
    error instanceof ApplicationFailure &&
    error.type === "turn_lost" &&
    typeof error.details?.[0] === "object" &&
    error.details[0] !== null &&
    "reason" in error.details[0] &&
    error.details[0].reason === reason;
}

async function direct() {
  const f = fixtureHost();
  const create = f.options.createRuntime;
  f.options.createRuntime = (options) => {
    const { probe: _, ...runtime } = create(options);
    return runtime;
  };
  const withdrawn: string[] = [];
  f.options.onInvalidated = (id) => withdrawn.push(id);
  const host = await f.open(false);
  return { f, host, withdrawn };
}

const exposed = {
  fileRead: "blocked",
  shell: "exposed",
  web: "blocked",
  patch: "blocked",
  attachment: "blocked",
  projectRules: "blocked",
  hooks: "blocked",
  toolServers: "blocked",
  skills: "blocked",
  environment: "blocked",
  memory: "blocked",
} as const;
const fault = (reason: string) => ({ checkFault: new RuntimeFault("fatal", reason) });
const causes: readonly (readonly [
  name: string,
  state: Partial<ReturnType<typeof fixtureHost>["state"]>,
  code: string,
])[] = [
  ["no login", fault("login_missing"), "not_logged_in"],
  ["a refused login", fault("login_refused"), "not_logged_in"],
  ["the plan's limit", fault("provider_limit"), "plan_limit"],
  ["no program", { pinsFault: new RuntimeFault("fatal", "program_missing") }, "program_unusable"],
  ["another program", fault("program_version_unknown"), "program_unusable"],
  ["an unavailable provider", fault("provider_unavailable"), "no_answer"],
  ["the time limit", { check: "timeout" }, "no_answer"],
  ["an own tool that answered", fault("host_tool_answered"), "own_tools_on"],
  ["an open route", { check: "failed", evidence: { routeResults: exposed } }, "own_tools_on"],
  ["a tool that isn't ours", { check: "failed", evidence: { reportedTools: ["Read"] } }, "own_tools_on"],
  ["a tool that is missing", { check: "failed", evidence: { reportedTools: [] } }, "check_failed"],
  ["a check that saw nothing", { check: "failed", evidence: { positiveControl: "missed" } }, "check_failed"],
  ["no verdict", { check: "inconclusive" }, "check_failed"],
  ["another code", fault("program_changed"), "check_failed"],
];

// Both providers return a handle before preparing the program.
function failingTurn(
  f: ReturnType<typeof fixtureHost>,
  prepare: Parameters<typeof openTurn<never, never>>[0]["prepare"],
) {
  const { createRuntime } = f.options;
  const handle = openTurn<never, never>({
    prepare,
    format: () => "",
    read: () => expect.unreachable("program started"),
  });
  f.options.createRuntime = (options) => ({
    ...createRuntime(options),
    start: async () => faultsOf(RuntimeFault).handle(handle),
  });
}

/** The command `print` writes this text. */
function printing(f: ReturnType<typeof fixtureHost>, text: () => string) {
  const { exec } = f.options.containers;
  f.options.containers.exec = async (id, owner, command, ...rest) => {
    const done = await exec(id, owner, command, ...rest);
    if (!done.ok || !command.argv.includes("print")) return done;
    const stdout = (async function* () {
      yield Buffer.from(text());
    })();
    return { ok: true, value: { ...done.value, stdout } };
  };
}

/** Keeps what the engine holds, so that a second create of the same name is refused as the real one refuses it. */
function engine(f: ReturnType<typeof fixtureHost>) {
  const { containers } = f.options;
  const live = { network: "", container: "" };
  const { createNetwork, removeNetwork, createSandbox, remove } = containers;
  const item = {
    name: "old",
    projectId: scope.projectId,
    labels: { "factory.run_id": scope.runId, "factory.assignment_id": scope.assignmentId },
    createdAtMs: 0,
  };
  Object.assign(containers, {
    createNetwork: async (spec) => {
      if (live.network) return err({ kind: "conflict", resource: "network", name: "network" });
      live.network = spec.operationId;
      return createNetwork(spec);
    },
    removeNetwork: async (id, owner, opts) => {
      live.network = "";
      return removeNetwork(id, owner, opts);
    },
    createSandbox: async (spec) => {
      if (live.container) return err({ kind: "conflict", resource: "container", name: "container" });
      live.container = spec.operationId;
      return createSandbox(spec);
    },
    remove: async (id, owner, opts) => {
      live.container = "";
      return remove(id, owner, opts);
    },
    listManaged: async () =>
      ok({
        containers: live.container ? [{ ...item, id: "sandbox", kind: "sandbox", operationId: live.container }] : [],
        networks: live.network ? [{ ...item, id: "network", kind: "sandbox-network", operationId: live.network }] : [],
      }),
  } satisfies Partial<typeof containers>);
  return live;
}

function proxyHost(settingsFile: string, proxyAddress: string, hosts: readonly string[], onInspect?: () => void) {
  const f = fixtureHost();
  f.options.proxy = { containerId: "proxy", settingsFile };
  f.options.repository = async () => ({ path: f.workspace, hosts });
  f.launch.workspace = { repository: "repo", baseRevision: "1".repeat(40) };
  f.options.containers.inspectNetwork = async () => {
    onInspect?.();
    return ok({
      id: "network",
      name: "network",
      internal: true,
      isolatedGateway: true,
      endpoints: [{ containerId: "proxy", ipv4: proxyAddress }],
      labels: {},
    });
  };
  return f;
}

function proxyEntry(f: ReturnType<typeof fixtureHost>, index = 0) {
  const proxy = f.sandboxes[index]?.env?.HTTPS_PROXY;
  if (!proxy) expect.unreachable();
  const url = new URL(proxy);
  return { tokenSha256: hash(url.username).slice(7), proxyAddress: url.hostname };
}

// Pause one replacement. From inspection to calling publish there is only promise work, so by the next
// event loop turn a second writer without the lock would already have called readFile.
function settingsWrites(file: string) {
  const reads = spyOn(fs, "readFile");
  const { rename } = fs;
  let hold: (() => Promise<void>) | undefined;
  spyOn(fs, "rename").mockImplementation(async (...args: Parameters<typeof rename>) => {
    if (hold && resolve(String(args[1])) === file) await hold();
    return rename(...args);
  });
  return () => {
    const entered = Promise.withResolvers<void>();
    const gate = Promise.withResolvers<void>();
    reads.mockClear();
    hold = () => {
      hold = undefined;
      entered.resolve();
      return gate.promise;
    };
    return {
      entered: entered.promise,
      async queued(inspected: Promise<void>) {
        await inspected;
        await setImmediate();
        const calls = reads.mock.calls.filter(([path]) => resolve(String(path)) === file);
        expect(calls.length, "the second writer read before the first finished").toBe(1);
      },
      release: gate.resolve,
      fail: () => gate.reject(new Error("disk")),
    };
  };
}

describe("host", () => {
  afterEach(async () => {
    try {
      await closeHostFixtures();
    } finally {
      mock.restore();
      jest.useRealTimers();
    }
  });

  it("prepares and finishes a writer on this machine without calling the container engine", async () => {
    const f = fixtureHost();
    f.launch.writer = true;
    f.launch.workspace = { repository: "repo", baseRevision: "a".repeat(40) };
    f.state.head = f.launch.workspace.baseRevision;
    f.options.repository = async () => ({ path: f.workspace, hosts: ["packages.example.org"] });
    f.options.proxy = { port: 8081, settingsFile: join(f.root, "settings.json") };
    const { containers } = f.options;
    const runtime = {
      exec: mock(containers.exec),
      stop: mock(containers.stop),
      endAll: mock(async () => true),
      usage: async () => undefined,
    };
    const end = mock(async (_scratch: string) => true);
    f.options.machine = { open: async () => ({ runtime, containerId: "local" }), end };
    const open = spyOn(f.options.machine, "open");
    const engineCall = mock(() => expect.unreachable("container engine called"));
    f.options.containers = new Proxy(containers, { get: () => engineCall });
    const host = await f.open();
    await host.ready();
    const locked = join(f.workspace, "private");
    const outside = join(f.root, "outside");
    try {
      expect(open).toHaveBeenCalledWith({
        workspace: f.workspace,
        skills: join(f.root, "skills"),
        scratch: firstScratch(f.root),
        proxyPort: 8081,
        env: expect.objectContaining({ HTTPS_PROXY: expect.stringMatching(/^http:\/\/[a-f0-9]+:@127\.0\.0\.1:8081$/) }),
      });
      expect(runtime.exec).toHaveBeenCalledWith(
        "local",
        { kind: "sandbox", ...scope },
        { argv: ["sh", "-ec", expect.stringContaining("git config")], workdir: f.workspace },
      );
      expect(runtime.endAll).toHaveBeenCalled();
      mkdirSync(locked, { recursive: true });
      mkdirSync(outside, { mode: 0o500 });
      await fs.symlink(outside, join(locked, "link"));
      chmodSync(locked, 0);
      expect(await host.run(execution)).toMatchObject({ variant: "completed", turnOutcome: "result" });
      expect(runtime.stop).toHaveBeenCalledWith("local", { kind: "sandbox", ...scope }, { timeoutMs: 0 });
      expect(end).toHaveBeenCalledWith(firstScratch(f.root));
      expect(statSync(outside).mode & 0o700).toBe(0o500);
      expect(existsSync(f.workspace)).toBe(false);
      expect(existsSync(firstScratch(f.root))).toBe(false);
      expect(existsSync(firstMarker(f.root))).toBe(false);
      expect(JSON.parse(readFileSync(f.options.proxy.settingsFile, "utf8")).runs).toEqual([]);
      expect(engineCall).not.toHaveBeenCalled();
    } finally {
      if (existsSync(locked)) chmodSync(locked, 0o700);
      await host.end();
    }
  });

  // Why: a folder that only exists in a container would leave the agent without its skills.
  it("without a container a tool reads a skill where the prompt says and can't change it", async () => {
    const f = fixtureHost();
    const [skill] = aRelease({ skills: { sample: "How to work" } }).manifest.skills;
    if (!skill) expect.unreachable();
    f.launch.skills = [{ skillId: "sample", digest: skill.digest }];
    f.options.skill = async () => [{ path: "SKILL.md", bytes: Buffer.from("How to work"), executable: false }];
    f.launch.writer = true;
    f.launch.workspace = { repository: "repo", baseRevision: "a".repeat(40) };
    f.state.head = f.launch.workspace.baseRevision;
    mkdirSync(f.workspace, { recursive: true });
    const { exec, stop } = f.options.containers;
    const runtime: Awaited<ReturnType<NonNullable<typeof f.options.machine>["open"]>>["runtime"] = {
      stop,
      endAll: async () => true,
      usage: async () => undefined,
      async exec(id, target, spec) {
        const { argv, stdin } = spec;
        const started = await exec(id, target, spec);
        if (!started.ok || argv[0] !== "node" || !(stdin instanceof Uint8Array)) return started;
        // Run the file tool's real source here. Only its standard streams are stand-ins.
        let reply = "";
        const readFileSync = (fd: number) => (fd === 0 ? Buffer.from(stdin).toString() : files.readFileSync(fd));
        // Reading and refusing a change start no process, so that module stays empty.
        const modules = { "node:fs": { ...files, readFileSync }, "node:path": { posix }, "node:child_process": {} };
        const load = async (name: keyof typeof modules) => modules[name];
        const process = { stdout: { write: (text: string) => (reply = text) } };
        const source = String(argv[2]).replaceAll("import(", "load(");
        await runInNewContext(source, { process, Buffer, Error, TextDecoder, load });
        async function* stdout() {
          yield Buffer.from(reply);
        }
        return ok({ ...started.value, stdout: stdout() });
      },
    };
    f.options.machine = { open: async () => ({ runtime, containerId: "local" }), end: async () => true };
    const answers: string[] = [];
    let told = "";
    f.state.turn = async function* () {
      yield { type: "session.started", nativeSessionId: "native", cliVersion: f.pins.cliVersion };
      told =
        /^Read the SKILL\.md in each of these folders before you start: (.*)\.$/m.exec(f.specs[0]?.prompt ?? "")?.[1] ??
        "";
      const path = join(told, "SKILL.md");
      for (const [name, args] of [
        ["read_file", { path }],
        ["write_file", { path, content: "changed" }],
        ["edit_file", { path, old_text: "How", new_text: "changed" }],
      ] as const)
        answers.push(await askTools(f, "tools/call", { name, arguments: args }));
      yield { type: "turn.completed", stopReason: "end" };
    };
    const host = await f.open();
    await host.ready();
    await host.run(execution);
    expect(told).toBe(join(f.root, "skills/sample"));
    expect(answers).toEqual([
      expect.stringContaining("How to work"),
      expect.stringMatching(/Error: .*outside/),
      expect.stringMatching(/Error: .*outside/),
    ]);
    expect(readFileSync(join(told, "SKILL.md"), "utf8")).toBe("How to work");
    await host.end();
  });

  for (const kind of ["review", "research"] as const) {
    it(`opens a ${kind} on this machine as a reader without a network`, async () => {
      const f = fixtureHost();
      f.launch.workspace = { repository: "repo", baseRevision: "a".repeat(40) };
      f.state.head = f.launch.workspace.baseRevision;
      if (kind === "review")
        f.launch.review = {
          baseRevision: f.state.head,
          diffDigest: hash("diff"),
          journalId: `journal-${"c".repeat(64)}`,
        };
      else {
        const itemId = "item";
        if (!validateItemId(itemId)) expect.unreachable();
        f.launch.research = { kind: "brief", itemId, traversalId: "visit" };
      }
      f.options.repository = async () => ({
        path: f.workspace,
        hosts: ["packages.example.org"],
        npmRegistry: { url: "https://registry.example.org/", credential: "registry-login", privateNetwork: false },
      });
      f.options.proxy = { port: 8081, settingsFile: join(f.root, "settings.json") };
      const { containers } = f.options;
      const runtime = {
        exec: containers.exec,
        stop: containers.stop,
        endAll: async () => true,
        usage: async () => undefined,
      };
      const end = mock(async (_scratch: string) => true);
      f.options.machine = { open: async () => ({ runtime, containerId: "local" }), end };
      const open = spyOn(f.options.machine, "open");
      f.options.containers = new Proxy(containers, { get: () => () => expect.unreachable("container engine called") });
      const read = f.options.readLaunch;
      f.options.readLaunch = async (receipt) => ({ ...(await read(receipt)), brief: "test: swift test" });
      const host = await f.open();
      await host.ready();
      if (kind === "review") {
        await host.run(execution);
        expect(f.specs[0]?.prompt).toContain("test: swift test");
      }
      expect(open).toHaveBeenCalledWith({
        workspace: f.workspace,
        kept: f.workspace,
        skills: join(f.root, "skills"),
        scratch: firstScratch(f.root),
        env: {},
      });
      await host.end();
      expect(end).toHaveBeenCalled();
    });
  }

  // Why: admission alone may choose the image, even for later sessions with a different checkout.
  it("keeps the target image and project commands across a runner restart", async () => {
    const f = fixtureHost();
    const settingsFile = join(f.root, "settings.json");
    f.options.proxy = { containerId: "proxy", settingsFile };
    const baseRevision = "a".repeat(40);
    const target = { repository: "repo", baseRevision, itemId: "work" };
    const image = `project@${hash("built")}`;
    const exported: string[] = [];
    const clone = f.options.workspace.prepare;
    f.options.workspace.prepare = async (input) => {
      if (input.repository) exported.push(input.repository.baseRevision);
      const result = await clone(input);
      await fs.mkdir(join(f.workspace, ".git"), { recursive: true });
      return result;
    };
    f.options.repository = async () => ({ path: f.workspace, hosts: ["packages.example.org"] });
    const grants = () => JSON.parse(readFileSync(settingsFile, "utf8")).runs;
    {
      await using _service = await serveEnvironments(f.options, "test: cargo test", async ({ repository, network }) => {
        await setImmediate();
        expect(existsSync(repository)).toBe(true);
        expect(existsSync(join(repository, ".git"))).toBe(false);
        expect(network.env.HTTPS_PROXY).toContain("@172.19.0.2");
        expect(grants()).toMatchObject([{ hosts: ["packages.example.org"] }]);
        return image;
      });
      expect(await requestEnvironment(f.root, target)).toBe(true);
      expect(await requestEnvironment(f.root, target)).toBe(true);
      expect(await requestEnvironment(f.root, { ...target, baseRevision: "b".repeat(40) })).toBe(false);
    }
    expect(exported).toEqual([baseRevision]);
    expect(grants()).toEqual([]);
    expect(f.steps).toContain("network");
    const read = f.options.readLaunch;
    f.options.readLaunch = async (receipt) => {
      const pin = await ticketEnvironment(f.root, target.itemId);
      if (!pin) expect.unreachable();
      return {
        ...(await read(receipt)),
        environment: {
          ...pin,
          containers: {
            ...f.options.containers,
            inspectImage: async () =>
              ok({ id: hash("built"), repoDigests: [image], os: "linux", architecture: "arm64" }),
            createSandbox: async (spec) => {
              const made = await f.options.containers.createSandbox(spec);
              return made.ok ? ok({ ...made.value, imageId: hash("built") }) : made;
            },
          },
        },
      };
    };
    f.launch.workspace = { repository: "repo", baseRevision: "c".repeat(40) };
    f.launch.writer = true;
    f.state.head = f.launch.workspace.baseRevision;
    const host = await f.open();
    await host.ready();
    expect(f.sandboxes[0]?.image).toBe(image);
    await host.run(execution);
    expect(f.specs[0]?.prompt).toContain("test: cargo test");
    await host.end();
  });

  // Why: a refused build must leave no access or ticket pin that would prevent a corrected start.
  it("retires the build grant even when the builder refuses", async () => {
    const f = fixtureHost();
    const settingsFile = join(f.root, "settings.json");
    f.options.proxy = { containerId: "proxy", settingsFile };
    await using _service = await serveEnvironments(f.options, "", async () => undefined);
    expect(await requestEnvironment(f.root, { itemId: "work", repository: "repo", baseRevision: "a".repeat(40) })).toBe(
      false,
    );
    expect(JSON.parse(readFileSync(settingsFile, "utf8")).runs).toEqual([]);
    expect(f.steps).toContain("network");
    expect(await ticketEnvironment(f.root, "work")).toBeUndefined();
  });

  it("omits a finished program while releasing its transcript", async () => {
    const f = fixtureHost();
    f.state.processInfo = () => ({ pid: 7, startedAt: 1, alive: false });
    const { output } = f.options;
    f.options.output = (receipt) => ({
      ...output(receipt),
      release: async (kind) => {
        if (kind === "transcript") await host.observeAgents(() => {}, new AbortController().signal);
      },
    });
    const host = await f.open();
    await host.ready();
    await host.run(execution);
    const agent = (await agentFiles(f.root).inventory.read())?.agents[0];
    expect(agent?.working).toBe(true);
    expect(agent?.process).toBeUndefined();
  });

  it("reports cleanup as idle and ignores a stale loss order", async () => {
    const f = fixtureHost();
    const files = agentFiles(f.root);
    const reports: string[] = [];
    const host = await f.open();
    const observe = () => host.observeAgents((line) => reports.push(line), new AbortController().signal);
    await host.ready();
    await observe();
    const { epoch, observedAt, agents } = (await files.inventory.read()) ?? expect.unreachable();
    const agent = agents[0] ?? expect.unreachable();
    const run = { ...agent, itemId: "item", revision: 1, ended: false, working: true, held: true };
    await files.orders.write({
      epoch,
      observedAt,
      corrections: [{ kind: "lose", agent, run, reason: "container gone" }],
    });
    let working: boolean | undefined;
    f.options.containers.removeNetwork = async () => {
      await observe();
      working = (await files.inventory.read())?.agents[0]?.working;
      return ok(undefined);
    };
    await host.run(execution);
    expect([working, reports]).toEqual([false, []]);
  });

  it("continues after a failed removal and stops when the runner stops during an order", async () => {
    const f = fixtureHost();
    const host = await createSessionHost(f.options);
    const stop = new AbortController();
    const observe = () => host.observeAgents(() => stop.abort(), stop.signal);
    const files = agentFiles(f.root);
    const labels = { "factory.run_id": scope.runId, "factory.assignment_id": scope.assignmentId };
    f.options.containers.listManaged = async () =>
      ok({
        networks: [],
        containers: ["broken", "first", "second"].map((id) => ({
          id,
          name: id,
          projectId: scope.projectId,
          kind: "sandbox" as const,
          operationId: id,
          createdAtMs: 1,
          labels,
        })),
      });
    spyOn(f.options.containers, "remove").mockRejectedValueOnce(new Error("unavailable"));
    await observe();
    const { epoch, observedAt, containers } = (await files.inventory.read()) ?? expect.unreachable();
    await files.orders.write({
      epoch,
      observedAt,
      corrections: containers.map((container) => ({ kind: "remove", container })),
    });
    await observe();
    expect(f.steps.filter((step) => step.startsWith("remove-"))).toEqual(["remove-first"]);
  });

  it("a runtime without a probe starts work with its installed start options", async () => {
    const { host } = await direct();
    if ((await host.ready()).credentialIsolationEvidenceRef !== "claude-adapter") expect.unreachable();
    if ((await host.run(execution)).variant !== "completed") expect.unreachable();
  });

  // Why: the report is what new tickets are admitted on. A program that updated itself would refuse each of them.
  it("an updated program without a probe withdraws its report", async () => {
    const { f, host, withdrawn } = await direct();
    await host.pins("profile");
    expect(withdrawn).toStrictEqual([]);
    f.pins.cliVersion = "2.2";
    if ((await host.calls["session.provision.v1"](f.receipt)).variant !== "provision_failed") expect.unreachable();
    expect(withdrawn).toStrictEqual(["profile"]);
  });

  // Why: another login wouldn't help here, and trying again would only repeat the refusal.
  it("a login with an API key ends the turn for good and says so", async () => {
    const { f, host } = await direct();
    f.state.turn = async function* () {
      yield { type: "error", errorClass: "auth", detail: "account_kind_unsupported" };
    };
    await host.ready();
    await expect(host.run(execution)).rejects.toSatisfy(lost("account_kind_unsupported"));
    expect(f.advice[0] ?? "").toMatch(/API key/);
  });

  it("a login refused during work tells the owner how to sign in", async () => {
    const { f, host } = await direct();
    f.state.turn = async function* () {
      yield { type: "error", errorClass: "auth", detail: "login_refused" };
    };
    await host.ready();
    await expect(host.run(execution)).rejects.toSatisfy(lost("provider_unavailable"));
    expect(f.errors).toStrictEqual(["incomplete", "not_logged_in"]);
    expect(f.advice[0] ?? "").toMatch(/Claude.*refused.*\/login/);
  });

  // The owner sees only what is reported. Without the cause, a missing login looks like a broken program.
  for (const [name, state, code] of causes)
    it(`a check that fails for ${name} reports ${code} once, with what to do`, async () => {
      const f = fixtureHost();
      const a = await f.open(false);
      const { pinsFault, ...rest } = state;
      Object.assign(f.state, rest);
      // The installed program goes away after the request was built.
      const answer = await a.check(1, "profile", () => Object.assign(f.state, { pinsFault }));
      expect(answer.outcome).not.toBe("isolated");
      expect(f.errors).toStrictEqual([code]);
      expect(f.advice[0] ?? "").toMatch(/start again/i);
      expect(f.advice[0]?.includes("Code: program_changed.")).toBe(name === "another code");
    });

  // The program compares its startup tools with discovery. A probe covers more than an ordinary writer gets.
  it("launch uses just the factory tools pinned for this run", async () => {
    const f = fixtureHost();
    f.options.factoryTools = ["delegate", "record_evidence"];
    const a = await f.open();
    await a.ready();
    await a.run(execution);
    if (!f.pins.expectedTools.includes("mcp__factory__delegate")) expect.unreachable();
    // Only a reviewer can ask for the writer's reasons.
    const absent = ["mcp__factory__delegate", "mcp__sandbox__handoff_reasons"];
    expect(f.specs[0]?.tools).toStrictEqual(f.pins.expectedTools.filter((name) => !absent.includes(name)));
    await a.end();
  });

  // Why: the owner has to remove a file of their own. "The check failed" would let them search in the factory.
  for (const [reason, said] of [
    ["user_hooks_present", /hooks.*~\/\.gemini\/config/],
    ["user_tool_servers_present", /tool servers.*~\/\.gemini\/config/],
    ["user_plugins_present", /plugins.*~\/\.gemini\/config/],
    ["user_programs_unknown", /agy mcp list/],
    ["program_too_old", /1\.6\.1/],
    ["curl_missing", /\/usr\/bin\/curl/],
    ["login_missing", /`agy`/],
  ] as const)
    it(`Antigravity's ${reason} says what to do`, async () => {
      const f = fixtureHost();
      const create = f.options.createRuntime;
      f.pins.provider = "agy";
      f.options.profiles = {
        profile: { model: "test-model", effort: "high", provider: "agy", providerAccountRef: "agy" },
      };
      f.options.createRuntime = (options) => ({ ...create(options), provider: "agy" });
      Object.assign(f.state, fault(reason));
      await (await f.open(false)).check();
      expect(f.advice[0] ?? "").toMatch(said);
      expect(f.advice[0] ?? "").toMatch(/start again/);
    });

  // The program is read before the first check, so a missing one is met there.
  it("reading a missing program reports the cause", async () => {
    const f = fixtureHost();
    const a = await f.open(false);
    f.state.pinsFault = new RuntimeFault("fatal", "program_missing");
    await expect(a.check()).rejects.toMatchObject({ type: "program_unavailable" });
    expect(f.errors).toStrictEqual(["program_unusable"]);
    expect(f.advice[0] ?? "").toMatch(/claude --version/);
  });

  // An error can hold the program's output, and with it the account's address.
  it("a report about a failed check holds nothing from the error", async () => {
    const f = fixtureHost();
    f.state.checkFault = new Error(email);
    if ((await (await f.open(false)).check()).outcome !== "inconclusive") expect.unreachable();
    expect(f.errors).toStrictEqual(["check_failed"]);
    expect(f.advice[0] ?? "").toMatch(/report it\.$/);
  });

  it("a check that passes reports nothing", async () => {
    const f = fixtureHost();
    await f.open();
    expect(f.errors).toStrictEqual([]);
  });

  // A verdict must cover exactly the current executable, settings and tool set.
  for (const field of ["cliDigest", "configDigest", "cliVersion", "expectedTools"] as const)
    it(`a change to ${field} withdraws the pass`, async () => {
      const f = fixtureHost();
      const withdrawn: string[] = [];
      f.options.onInvalidated = (id) => withdrawn.push(id);
      const a = await f.open();
      if (field === "expectedTools") f.pins.expectedTools.pop();
      else if (field === "cliVersion") f.pins.cliVersion = "2.2";
      else f.pins[field] = hash("new");
      const answer = await a.calls["session.provision.v1"](f.receipt);
      if (answer.variant !== "provision_failed") expect.unreachable();
      if (f.sandboxes.length !== 0) expect.unreachable();
      expect(withdrawn).toStrictEqual(["profile"]);
      if (field !== "expectedTools") if ((await a.check(2)).outcome !== "isolated") expect.unreachable();
    });

  // A connector can lose its pass even when the program file hasn't changed.
  it("a host tool takes back the profile's check", async () => {
    const f = fixtureHost();
    const withdrawn: string[] = [];
    f.options.onInvalidated = (id) => withdrawn.push(id);
    const create = f.options.createRuntime;
    let answered: () => void = () => expect.unreachable("no runtime");
    f.options.createRuntime = (options) => {
      answered = options.onHostTool;
      return create(options);
    };
    const a = await f.open();
    answered();
    expect(withdrawn).toStrictEqual(["profile"]);
    const result = await a.calls["session.provision.v1"](f.receipt);
    if ((result.variant === "provision_failed" && result.failingCheck) !== "check_missing") expect.unreachable();
  });

  // A failed or inconclusive check cannot leave a previous pass usable.
  for (const check of ["failed", "inconclusive", "timeout", "isolated"] as const)
    it(`no evidence for ${check} blocks preparation`, async () => {
      const f = fixtureHost();
      const withdrawn: string[] = [];
      f.options.onInvalidated = (id) => withdrawn.push(id);
      const a = await f.open();
      f.state.check = check;
      expect((await a.check(2)).outcome).not.toBe("isolated");
      expect(withdrawn).toStrictEqual(["profile"]);
      if ((await a.calls["session.provision.v1"](f.receipt)).variant !== "provision_failed") expect.unreachable();
    });

  // Authentication modes are refused before any local resource is made.
  for (const [kind, code] of [
    ["google_cloud", "google_cloud_unsupported"],
    ["api_key", "api_key_unsupported"],
    ["unknown", "account_kind_unsupported"],
  ] as const)
    it(`closed start: ${code}`, async () => {
      const f = fixtureHost();
      f.options.accountKind = kind;
      const a = await f.open(false);
      const result = await a.calls["session.provision.v1"](f.receipt);
      if ((result.variant === "provision_failed" && result.failingCheck) !== code) expect.unreachable();
      expect(f.steps).toStrictEqual([]);
    });

  // Why: the run's outcome names only the step, so without this the owner never learns what the container runtime said.
  for (const [call, code] of [
    ["createNetwork", "network_failed"],
    ["createSandbox", "sandbox_failed"],
    ["start", "start_failed"],
  ] as const)
    it(`a refused ${call} tells the owner the kind of the answer once, and none of its words`, async () => {
      const f = fixtureHost();
      f.options.containers = {
        ...f.options.containers,
        [call]: async () => err({ kind: "io", statusCode: 400, message: raw }),
      };
      const a = await f.open();
      const result = await a.calls["session.provision.v1"](f.receipt);
      if ((result.variant === "provision_failed" && result.failingCheck) !== code) expect.unreachable();
      const at = f.errors.indexOf(code);
      expect(f.advice[at]).toStartWith("The container engine's answer: io with status 400");
      expect(f.errors.lastIndexOf(code)).toBe(at);
      expect(JSON.stringify([result, f.advice])).not.toContain(raw);
    });

  // Why: an outage passes by itself, but a missing image has to be corrected. The first was named like the second.
  for (const [call, error, code] of [
    ["inspectImage", { kind: "image_not_found", image: "sandbox" }, "image_missing"],
    ["inspectImage", { kind: "io", statusCode: 503, message: raw }, "engine_unavailable"],
    ["inspectImage", { kind: "unavailable", reason: raw }, "engine_unavailable"],
    ["createSandbox", { kind: "timeout", operation: "createContainer", timeoutMs: 1 }, "engine_unavailable"],
    ...(["createNetwork", "connectNetwork", "inspectNetwork", "createSandbox", "start"] as const).map(
      (call) => [call, { kind: "io", statusCode: 503, message: raw }, "engine_unavailable"] as const,
    ),
    ["start", { kind: "unavailable", reason: raw }, "engine_unavailable"],
    // The runner may not use the engine's socket. That lasts until somebody changes the rights.
    ["inspectImage", { kind: "unavailable", reason: "EACCES" }, "image_unreadable"],
    ["createNetwork", { kind: "unavailable", reason: "EACCES" }, "network_failed"],
    // Any other answer can last until somebody repairs the runner, so it counts under the name of its check.
    ["createNetwork", { kind: "io", statusCode: 201, message: raw }, "network_failed"],
    ["createNetwork", { kind: "io", statusCode: 502, message: raw }, "network_failed"],
    ["createNetwork", { kind: "io", statusCode: 500, message: raw }, "network_failed"],
    ["inspectImage", { kind: "io", statusCode: 500, message: raw }, "image_unreadable"],
    ["connectNetwork", { kind: "io", statusCode: 400, message: raw }, "proxy_connection_failed"],
  ] as const)
    it(`${error.kind}${"statusCode" in error ? ` ${error.statusCode}` : ""} from ${call} is refused as ${code}`, async () => {
      const f = fixtureHost();
      // With a host to reach, the preparation connects the proxy, too.
      f.options.proxy = { containerId: "proxy", settingsFile: join(f.root, "settings.json") };
      f.options.repository = async () => ({ path: f.workspace, hosts: ["registry.npmjs.org"] });
      f.launch.workspace = { repository: "repo", baseRevision: "1".repeat(40) };
      f.options.containers = { ...f.options.containers, [call]: async () => err(error) };
      const a = await f.open();
      const result = await a.calls["session.provision.v1"](f.receipt);
      const steps = { inspectImage: "image", createNetwork: "network", createSandbox: "sandbox", start: "sandbox" };
      const step = call in steps ? steps[call as keyof typeof steps] : "proxy";
      expect(result).toMatchObject({ variant: "provision_failed", failingCheck: code, step });
      expect(JSON.stringify([result, f.advice])).not.toContain(raw);
    });

  // Why: the text of such an error names the user's own skill.
  it("a skill that can't be read is refused without the text of its error", async () => {
    const f = fixtureHost();
    f.launch.skills = [{ skillId: "sample", digest: hash("skill") }];
    f.options.skill = async () => {
      throw new Error(raw);
    };
    const a = await f.open();
    const result = await a.calls["session.provision.v1"](f.receipt);
    expect(result).toMatchObject({ variant: "provision_failed", failingCheck: "skill_unreadable" });
    expect(f.advice.at(-1)).toEndWith("The kind of failure: skill_unreadable. The step: skills");
    expect(JSON.stringify([result, f.advice])).not.toContain(raw);
  });

  // Why: after a restart nobody could say why a preparation had failed, and the error's own text can hold private data.
  for (const [error, kind, code] of [
    [Object.assign(new Error(raw), { code: "EACCES" }), "EACCES", "unexpected_workspace_eacces"],
    [new TypeError(`${raw}\n    at secret (${email}:1:1)`), "TypeError", "unexpected_workspace_typeerror"],
    [Object.assign(new Error(raw), { name: email }), "unknown", "unexpected_workspace_unknown"],
  ] as const)
    it(`an unexpected ${kind} in the preparation is logged with its kind and step, and none of its text`, async () => {
      const f = fixtureHost();
      f.options.workspace.prepare = async () => {
        throw error;
      };
      const a = await f.open();
      const result = await a.calls["session.provision.v1"](f.receipt);
      expect(result).toMatchObject({ variant: "provision_failed", failingCheck: code });
      expect(f.errors).toStrictEqual(["preparation_failed"]);
      expect(f.advice).toStrictEqual([`Run ${f.receipt.runId}. The kind of failure: ${kind}. The step: workspace`]);
      for (const text of [raw, email]) expect(JSON.stringify([result, f.advice])).not.toContain(text);
    });

  it("a host marker read error reaches recovery", async () => {
    await expect(hostClean(import.meta.filename)).rejects.toMatchObject({ code: "ENOTDIR" });
  });

  // A reproduction has a sandbox but no session, so its own marker has to keep the ticket's slot.
  it("a host with an unfinished reproduction is not clean", async () => {
    const { root } = fixtureHost();
    const folder = join(root, "reproductions-mac-1");
    mkdirSync(folder, { recursive: true });
    expect(await hostClean(root)).toBe(true);
    writeFileSync(join(folder, "run-1"), "");
    expect(await hostClean(root)).toBe(false);
  });

  // A stop can commit while the host checks the program, before recovery can see the marker.
  it("a fenced launch cannot start a sandbox after the host was judged clean", async () => {
    const f = fixtureHost();
    f.options.binding = async () => (existsSync(firstMarker(f.root)) ? "attempt_superseded" : "unbound");
    const a = await f.open();
    const result = await a.calls["session.provision.v1"](f.receipt);
    if ((result.variant === "provision_failed" && result.failingCheck) !== "attempt_superseded") expect.unreachable();
    expect(f.sandboxes).toStrictEqual([]);
  });

  // A valid isolation check does not authorize a different CLI or unexpected configuration.
  it("CLI pins and settings for the same adapter must match before a sandbox is made", async () => {
    const f = fixtureHost();
    const read = f.options.readLaunch;
    let changed: Record<string, string> = {};
    f.options.readLaunch = async (receipt) => ({ ...(await read(receipt)), ...changed });
    const a = await f.open();
    for (const field of ["cliVersion", "cliDigest", "configDigest"]) {
      changed = { [field]: field.endsWith("Digest") ? hash("other") : "other" };
      const result = await a.calls["session.provision.v1"](f.receipt);
      expect(result.variant === "provision_failed" && result.failingCheck, field).toBe("program_changed");
    }
    expect(f.sandboxes).toStrictEqual([]);
  });

  it("a stored assembly reaches sandbox startup on the freshly checked adapter", async () => {
    const f = fixtureHost();
    const read = f.options.readLaunch;
    f.options.readLaunch = async (receipt) => ({
      ...(await read(receipt)),
      adapterVersion: "earlier-adapter",
      configDigest: hash("earlier-config"),
    });
    const a = await f.open();
    const before = f.sandboxes.length;
    const start = spyOn(f.options.containers, "start").mockImplementation(async (id) =>
      err({ kind: "not_found", resource: "container", id }),
    );
    const result = await a.calls["session.provision.v1"](f.receipt);
    expect(result).toMatchObject({ variant: "provision_failed", failingCheck: "start_failed" });
    expect(start).toHaveBeenCalled();
    expect(f.sandboxes.length).toBeGreaterThan(before);
  });

  it("worker status withdraws a changed check and gives no program output", async () => {
    const f = fixtureHost();
    const a = await f.open();
    const status = a.calls["session.workerStatus.v1"];
    const request = { projectId: scope.projectId, hostId: f.options.hostId };
    await expect(status({ ...request, hostId: "other" })).rejects.toThrow(/invalid_request/);
    const { expectedTools, ...pins } = f.pins;
    expect(await status(request)).toStrictEqual({
      ...request,
      profiles: [{ ...pins, variant: "ready", profileId: "profile", providerAccountRef: "account", pollQuota: false }],
    });
    f.state.pinsFault = new Error(raw);
    expect((await status(request)).profiles).toStrictEqual([
      { variant: "refused", profileId: "profile", reason: "program_unavailable" },
    ]);
    delete f.state.pinsFault;
    f.pins.configDigest = hash("changed");
    expect((await status(request)).profiles).toStrictEqual([
      { variant: "refused", profileId: "profile", reason: "program_changed" },
    ]);
    f.pins.configDigest = pins.configDigest;
    expect((await status(request)).profiles).toStrictEqual([
      { variant: "refused", profileId: "profile", reason: "check_missing" },
    ]);
    expect(f.sandboxes).toStrictEqual([]);
  });

  // Two profile pools still have just one host, and a failed check of one can't withdraw the other's pass.
  for (const provider of ["codex", "agy"])
    it(`the assembly selects ${provider} even when Claude is unavailable`, async () => {
      const f = fixtureHost();
      const other = fixtureHost();
      const profile = { model: "test-model", effort: "high" };
      const providerAccountRef = "other-login";
      f.options.profiles = { ...f.options.profiles, second: { ...profile, provider, providerAccountRef } };
      const create = f.options.createRuntime;
      other.pins.provider = provider;
      other.pins.configDigest = hash(provider);
      f.options.createRuntime = (options) =>
        options.provider === "claude"
          ? create(options)
          : {
              ...other.options.createRuntime(options),
              pollQuota: async () => null,
              provider,
              capabilities: () => ({ runsOn: "host", resume: false }),
            };
      Object.assign(f.launch, profile);
      f.receipt.provider = provider;
      const read = f.options.readLaunch;
      let profileId = "second";
      f.options.readLaunch = async (receipt) => ({ ...(await read(receipt)), ...other.pins, profileId, receipt });
      const a = await f.open(false);
      if ((await a.check(1, "second")).outcome !== "isolated") expect.unreachable();
      f.state.check = "timeout";
      if ((await a.check()).outcome !== "timeout") expect.unreachable();
      const poll = a.calls["session.pollQuota.v1"];
      const { profiles } = await a.calls["session.workerStatus.v1"]({
        projectId: scope.projectId,
        hostId: f.options.hostId,
      });
      if (profiles[0]?.variant !== "refused") expect.unreachable();
      if (
        !(
          profiles[1]?.variant === "ready" &&
          profiles[1].pollQuota &&
          profiles[1].providerAccountRef === providerAccountRef
        )
      )
        expect.unreachable();
      const query = { projectId: scope.projectId, provider, providerAccountRef };
      if ((await poll(query)).variant !== "unavailable") expect.unreachable();
      await expect(poll({ ...query, providerAccountRef: "account" })).rejects.toThrow(/access_denied/);
      const provision = a.calls["session.provision.v1"];
      if ((await provision({ ...f.receipt, provider: "claude" })).variant !== "provision_failed") expect.unreachable();
      profileId = "unknown";
      if ((await provision(f.receipt)).variant !== "provision_failed") expect.unreachable();
      profileId = "second";
      if ((await a.ready()).nativeResume !== false) expect.unreachable();
      const launch = { ...f.receipt, runId: "another", provider: "claude" };
      if (!validateAssemblyReceipt(launch)) expect.unreachable();
      const result = await provision(launch);
      if ((result.variant === "provision_failed" && result.failingCheck) !== "host_busy") expect.unreachable();
      if ((await a.run(execution)).variant !== "completed") expect.unreachable();
      expect(other.specs.map((s) => s.profile)).toStrictEqual([profile]);
      expect(f.specs).toStrictEqual([]);
      expect(f.sandboxes.map((s) => s.provider)).toStrictEqual([provider, provider]);
    });

  // Even identical configurations can have different check outcomes.
  it("a second profile on the same login cannot borrow a pass", async () => {
    const f = fixtureHost();
    const configured = f.options.profiles.profile;
    if (!configured) expect.unreachable();
    f.options.profiles = { profile: configured, other: configured };
    const read = f.options.readLaunch;
    let profileId = "other";
    f.options.readLaunch = async (receipt) => ({ ...(await read(receipt)), profileId });
    const a = await f.open();
    f.state.check = "timeout";
    if ((await a.check(1, "other")).outcome !== "timeout") expect.unreachable();
    const result = await a.calls["session.provision.v1"](f.receipt);
    if ((result.variant === "provision_failed" && result.failingCheck) !== "check_missing") expect.unreachable();
    profileId = "profile";
    await a.ready();
    await a.end();
  });

  it("native resume stays with the profile that started the session", async () => {
    const f = fixtureHost();
    const configured = f.options.profiles.profile;
    if (!configured) expect.unreachable();
    f.options.profiles = { profile: configured, other: configured };
    const read = f.options.readLaunch;
    let profileId = "profile";
    f.options.readLaunch = async (receipt) => ({ ...(await read(receipt)), profileId });
    const a = await f.open();
    if ((await a.check(1, "other")).outcome !== "isolated") expect.unreachable();

    for (const [sequence, selected, resumes] of [
      [1, "profile", 0],
      [2, "other", 0],
      [3, "profile", 1],
    ] as const) {
      profileId = selected;
      const fence = { ...execution.fence, attemptId: `attempt-${sequence}`, generation: sequence };
      if (!validateFence(fence)) expect.unreachable();
      Object.assign(f.receipt, fence);
      if ((await a.ready()).nativeResume !== true) expect.unreachable();
      if ((await a.run({ ...execution, fence, logicalTurn: turn(sequence) })).variant !== "completed")
        expect.unreachable();
      await a.end();
      if (f.specs.length !== sequence) expect.unreachable();
      expect(f.steps.filter((step) => step === "resume").length, selected).toBe(resumes);
    }
  });

  // The workflow cannot substitute any part of the authenticated receipt or its pinned content.
  it("receipt fields and launch bytes are all pinned", async () => {
    const f = fixtureHost();
    const a = await f.open();
    for (const [field, value] of Object.entries(f.receipt)) {
      const changed =
        typeof value === "number" ? value + 1 : value.startsWith("sha256:") ? hash("replacement") : "changed";
      expect((await a.calls["session.provision.v1"]({ ...f.receipt, [field]: changed })).variant, field).toBe(
        "provision_failed",
      );
    }
    f.launch.rules = "changed";
    if ((await a.calls["session.provision.v1"](f.receipt)).variant !== "provision_failed") expect.unreachable();
    expect(f.steps).toStrictEqual([]);
  });

  // A version process may be running before a handle exists or while the host releases the token.
  for (const [stage, reason, expected] of [
    ["before start", "program_version_unknown", undefined],
    ["before start with failed cleanup", "process_left_behind", lost("process_left_behind")],
    ["at token release", "program_version_unknown", lost("program_version_unknown")],
  ] as const)
    it(`teardown stops the version check ${stage}`, async () => {
      const f = fixtureHost();
      const { createRuntime } = f.options;
      const checking = Promise.withResolvers<AbortSignal | undefined>();
      f.options.createRuntime = (options) => {
        const runtime = createRuntime(options);
        return {
          ...runtime,
          pins: async (signal) => {
            const releasing = f.specs.length > 0;
            if (f.state.bound && releasing === (stage === "at token release")) {
              checking.resolve(signal);
              if (signal) await new Promise<void>((done) => signal.addEventListener("abort", () => done()));
              throw new RuntimeFault(reason === "process_left_behind" ? "fatal" : "adapter_incompatible", reason);
            }
            return runtime.pins();
          },
        };
      };
      const host = await f.open();
      await host.ready();
      const rejected = expect(host.run(execution)).rejects;
      const run = expected === undefined ? rejected.toBeInstanceOf(CancelledFailure) : rejected.toSatisfy(expected);
      const signal = await checking.promise;
      const end = host.end();
      await Promise.all([
        reason === "process_left_behind" ? expect(end).rejects.toMatchObject({ type: "cleanup_failed" }) : end,
        run,
      ]);
      if (!signal?.aborted) expect.unreachable();
      if (f.state.token !== undefined) expect.unreachable();
    });

  // A failed start gives the host no handle with which to prove that the program cleaned up.
  it("a folder left by start blocks teardown and recovery even after restart", async () => {
    const f = fixtureHost();
    const create = f.options.createRuntime;
    f.options.createRuntime = (options) => ({
      ...create(options),
      async start() {
        throw new RuntimeFault("fatal", "run_folder_left_behind");
      },
    });
    const host = await f.open();
    await host.ready();
    await expect(host.run(execution)).rejects.toSatisfy(lost("run_folder_left_behind"));
    await expect(host.end()).rejects.toMatchObject({ type: "cleanup_failed" });
    await expect(f.open()).rejects.toMatchObject({ type: "host_recovery_failed" });
    expect(f.errors.at(-1)).toBe("run_folder_left_behind");
    rmSync(firstMarker(f.root));
    if ((await host.end()).disposition !== "absent") expect.unreachable();
  });

  // A repeat provision runs the version command again, without a turn handle.
  it("a failed version cleanup stays pending until the owner can clear a saved marker", async () => {
    const f = fixtureHost();
    const host = await f.open();
    await host.ready();
    f.state.pinsFault = new RuntimeFault("fatal", "process_left_behind");
    const marker = firstMarker(f.root);
    chmodSync(f.root, 0o500);
    try {
      if ((await host.calls["session.provision.v1"](f.receipt)).variant !== "provision_failed") expect.unreachable();
      await expect(host.end()).rejects.toMatchObject({ type: "cleanup_failed" });
    } finally {
      chmodSync(f.root, 0o700);
    }
    rmSync(marker);
    await expect(host.end()).rejects.toMatchObject({ type: "cleanup_failed" });
    await expect(f.open()).rejects.toMatchObject({ type: "host_recovery_failed" });
    rmSync(marker);
    if ((await host.end()).disposition !== "absent") expect.unreachable();
  });

  // A version process is outside the turn's group. Repeating close cannot check it.
  it("the owner can clear what a short command left during a turn", async () => {
    const f = fixtureHost();
    failingTurn(f, async () => {
      throw new HostProblem("fatal", "process_left_behind");
    });
    const host = await f.open();
    await host.ready();
    await expect(host.run(execution)).rejects.toSatisfy(lost("process_left_behind"));
    await expect(f.open()).rejects.toMatchObject({ type: "host_recovery_failed" });
    rmSync(firstMarker(f.root));
    if ((await host.end()).disposition !== "absent") expect.unreachable();
  });

  // Why: a capped ticket stops at a turn whose tokens nobody knows. Only the turn's handle knows that nothing was started.
  for (const started of [false, true])
    it(`a turn that failed ${started ? "at" : "before"} the start of its program says so in its journal`, async () => {
      const f = fixtureHost();
      if (started)
        f.state.turn = () => {
          throw new RuntimeFault("transient", "start_failed");
        };
      else
        failingTurn(f, async () => {
          throw new HostProblem("transient", "tool_server_unavailable");
        });
      const host = await f.open();
      await host.ready();
      await expect(host.run(execution)).rejects.toMatchObject({ type: "turn_lost" });
      const journal = await host.read();
      if (!(journal.variant === "found" && journal.phase === "lost")) expect.unreachable();
      expect(journal.loss?.submissionPhase).toBe(started ? "unknown" : "before_input");
      await host.end();
    });

  for (const interruption of ["none", "stop", "deadline"])
    it(`a folder left during turn preparation survives restart (${interruption})`, async () => {
      const f = fixtureHost();
      const parent = join(f.root, "program");
      const path = join(parent, "turn");
      mkdirSync(parent, { mode: 0o700 });
      const activity = new MockActivityEnvironment({
        startToCloseTimeoutMs: interruption === "deadline" ? 15_500 : 60_000,
      });
      if (interruption === "deadline") jest.useFakeTimers();
      failingTurn(f, async (signal, keep) => {
        keep(await createRunFolder(path, {}));
        chmodSync(parent, 0o500);
        if (interruption === "deadline") jest.advanceTimersByTime(600);
        if (interruption === "stop") activity.cancel("CANCELLED");
        if (interruption !== "none" && !signal.aborted)
          await new Promise<void>((done) => signal.addEventListener("abort", () => done()));
        throw new HostProblem("transient", "preparation_ended");
      });
      const host = await f.open();
      await host.ready();
      try {
        await expect(activity.run(host.run, execution)).rejects.toSatisfy(lost("run_folder_left_behind"));
        const journal = await host.calls["session.readJournal.v1"](lookup);
        if (!(journal.variant === "found" && journal.loss?.errorClass === "fatal")) expect.unreachable();
        if (journal.loss.reason !== "run_folder_left_behind") expect.unreachable();
        if (!existsSync(path)) expect.unreachable();
        await expect(f.open()).rejects.toMatchObject({ type: "host_recovery_failed" });
      } finally {
        chmodSync(parent, 0o700);
      }
      if (interruption === "none") {
        // The folder goes, but the first attempt to clear the warning cannot reach disk.
        chmodSync(f.root, 0o500);
        try {
          await expect(host.end()).rejects.toMatchObject({ type: "cleanup_failed" });
          if (existsSync(path)) expect.unreachable();
        } finally {
          chmodSync(f.root, 0o700);
        }
      }
      if ((await host.end()).disposition !== "absent") expect.unreachable();
      if (existsSync(path)) expect.unreachable();
      await f.open();
    });

  // Neither a stale attempt nor an uncommitted token may reach the program.
  it("binding, generation and presentation are checked before start", async () => {
    for (const reason of ["token_unbound", "attempt_superseded", "turn_content_mismatch"]) {
      const f = fixtureHost();
      const a = await f.open();
      const disposition = await a.ready();
      expect(await a.calls["session.provision.v1"](f.receipt)).toStrictEqual(disposition);
      if (reason === "token_unbound") delete f.state.bound;

      const request =
        reason === "attempt_superseded"
          ? { ...execution, fence: lookup.fence }
          : reason === "turn_content_mismatch"
            ? { ...execution, turnContentDigest: hash("foreign") }
            : execution;
      await expect(a.run(request)).rejects.toSatisfy(lost(reason));
      if (f.specs.length !== 0) expect.unreachable();
      await a.end();
    }
  });

  // Only a checked transcript is released. The journal and all workflow values remain content-free.
  it("fresh turn directories, native resume, sealed replay and cleanup", async () => {
    const f = fixtureHost();
    f.options.facts = async ({ logicalTurn }) => ({
      waiting: logicalTurn.logicalTurnSeq === 1,
      stagedRequests: [],
      failureObservations: [],
    });
    const a = await f.open();
    const prepared = await a.ready();
    if (prepared.nativeResume !== true) expect.unreachable();
    const result = await a.run(execution);
    if (result.variant !== "completed") expect.unreachable();
    if (result.turnOutcome !== "waiting_for") expect.unreachable();
    expect(await a.run(execution)).toStrictEqual(result);
    if (f.specs.length !== 1) expect.unreachable();
    if (
      !(
        f.state.token &&
        Buffer.from(f.state.token, "base64url").length === 32 &&
        hash(f.state.token) === prepared.tokenHash
      )
    )
      expect.unreachable();
    const found = await a.read();
    if (!(found.variant === "found" && found.phase === "completed")) expect.unreachable();
    expect(found.resumeRef).toBe(prepared.sessionId);
    expect(found.result).toStrictEqual(result);
    const next = await a.run({ ...execution, logicalTurn: turn(2) });
    if (next.variant !== "completed") expect.unreachable();
    if (!f.steps.includes("resume")) expect.unreachable();
    expect(f.specs[0]?.runDir).not.toBe(f.specs[1]?.runDir);
    expect(f.released).toStrictEqual([raw, raw]);
    expect(f.sandboxes[0]?.env).toStrictEqual({});
    expect(f.steps.slice(-5)).toStrictEqual(["remove-sandbox", "empty", "remove-empty", "network", "workspace"]);
    if (existsSync(firstScratch(f.root))) expect.unreachable();
    for (const secret of [f.state.token, email, raw, f.root])
      if (JSON.stringify([prepared, found, next, f.errors]).includes(secret)) expect.unreachable();
    if ((await a.end()).disposition !== "absent") expect.unreachable();
  });

  // Why: a commit in the sealed turn makes control refuse the question, and the run would end over the writer's order.
  it("a writer that committed before asking still waits, without the commit", async () => {
    const f = fixtureHost();
    f.options.repository = async () => ({ path: f.workspace, hosts: [] });
    f.launch.workspace = { repository: "repo", baseRevision: "1".repeat(40) };
    f.state.head = "2".repeat(40);
    f.options.facts = async () => ({ waiting: true, stagedRequests: [], failureObservations: [] });
    const a = await f.open();
    await a.ready();
    const result = await a.run(execution);
    if (!(result.variant === "completed")) expect.unreachable();
    if (result.turnOutcome !== "waiting_for") expect.unreachable();
    if (result.wipCommit !== undefined) expect.unreachable();
    await a.end();
  });

  it("the host refuses a runtime that promises resume without a session reference", async () => {
    const f = fixtureHost();
    const { createRuntime } = f.options;
    f.options.createRuntime = (options) => {
      const { sessionRef: _sessionRef, ...runtime } = createRuntime(options);
      return runtime;
    };
    await expect((await f.open(false)).check()).rejects.toMatchObject({ type: "runtime_configuration_invalid" });
  });

  it("a fresh-only runtime starts each turn without a native reference", async () => {
    const f = fixtureHost();
    const { createRuntime } = f.options;
    f.options.createRuntime = (options) => {
      const { sessionRef: _sessionRef, ...runtime } = createRuntime(options);
      return {
        ...runtime,
        capabilities: () => ({ runsOn: "host", resume: false }),
        resume: async () => expect.unreachable("the host must start a fresh turn"),
      };
    };
    f.options.facts = async ({ logicalTurn }) => ({
      waiting: logicalTurn.logicalTurnSeq === 1,
      stagedRequests: [],
      failureObservations: [],
    });
    const a = await f.open();
    if ((await a.ready()).nativeResume !== false) expect.unreachable();
    if ((await a.run(execution)).variant !== "completed") expect.unreachable();
    const found = await a.read();
    if (!(found.variant === "found" && found.phase === "completed")) expect.unreachable();
    if ("resumeRef" in found) expect.unreachable();
    if ((await a.run({ ...execution, logicalTurn: turn(2) })).variant !== "completed") expect.unreachable();
    if (f.specs.length !== 2) expect.unreachable();
  });

  // Wrong provenance, changed contents and interrupted replacement cannot be mistaken for a completion.
  // A completion may be on disk before control has adopted the journal and stored its seal.
  it("recovery waits for the host and keeps a completion from an earlier attempt", async () => {
    const f = fixtureHost();
    const a = await f.open();
    const check = () => canAbandonTurn(f.root, execution.logicalTurn, [execution.fence, lookup.fence]);
    expect(await check()).toBe(true);
    await a.ready();
    expect(await check()).toBe(false);
    if ((await a.run(execution)).variant !== "completed") expect.unreachable();
    expect(await hostClean(f.root)).toBe(true);
    expect(await check()).toBe(false);
    expect(await canAbandonTurn(f.root, turn(2), [execution.fence])).toBe(true);
  });

  // A corrupt journal cannot prove that the turn has no sealed result.
  it("recovery rejects a corrupt journal from an earlier attempt", async () => {
    const f = fixtureHost();
    const a = await f.open();
    await a.ready();
    await a.run(execution);
    const found = await a.read();
    if (!(found.variant === "found")) expect.unreachable();
    writeFileSync(join(f.root, `${found.journalId}.json`), "{");
    await expect(canAbandonTurn(f.root, execution.logicalTurn, [execution.fence, lookup.fence])).rejects.toMatchObject({
      message: "journal_invalid",
    });
  });

  it("journal reads check the seal, ignore partial files and refuse a different attempt", async () => {
    const f = fixtureHost();
    const a = await f.open();
    if ((await a.read()).variant !== "missing") expect.unreachable();
    await a.ready();
    await a.run(execution);
    const found = await a.read();
    if (!(found.variant === "found")) expect.unreachable();
    const file = join(f.root, `${found.journalId}.json`);
    writeFileSync(`${file}.partial`, "{");
    expect(await a.read()).toStrictEqual(found);
    await expect(
      a.calls["session.readJournal.v1"]({ ...lookup, originalAttemptId: lookup.fence.attemptId }),
    ).rejects.toMatchObject({
      type: "journal_unavailable",
    });
    writeFileSync(file, readFileSync(file, "utf8").replace('"turnOutcome":"result"', '"turnOutcome":"continue"'));
    await expect(a.read()).rejects.toMatchObject({ type: "journal_invalid" });
    writeFileSync(file, "{");
    await expect(a.read()).rejects.toMatchObject({ type: "journal_invalid" });
  });

  // Why: control can refuse the live attempt or simply be down. Only the latter should keep recovery waiting.
  it("journal reads distinguish unreachable control from a superseded attempt", async () => {
    const f = fixtureHost();
    let offline = true;
    f.options.original = async () => {
      if (offline) throw new Error("no_live_answer");
      throw new Refusal("attempt_superseded");
    };
    const a = await f.open();
    await expect(a.read()).rejects.toMatchObject({ type: "journal_unavailable" });
    offline = false;
    await expect(a.read()).rejects.toMatchObject({ type: "attempt_superseded" });
  });

  // Control stores neither mark of the presentation, so after a crash only the sealed file knows them.
  it("a journal is found by what control stores about its turn", async () => {
    const f = fixtureHost();
    const a = await f.open();
    await a.ready();
    const result = await a.run({
      ...execution,
      possiblySeen: true,
      abandonedStagedRequests: [{ logicalTurn: turn(1), publicationSlot: 0 }],
    });
    await a.end();
    const b = await f.open(false);
    const found = await b.read();
    if (!(found.variant === "found")) expect.unreachable();
    expect(found.result).toStrictEqual(result);
  });

  // A valid seal only shows that the file is whole. It must also be the record of the turn, attempt and content asked for.
  it("a whole journal of another turn, attempt, batch or content is refused", async () => {
    const f = fixtureHost();
    const { original } = f.options;
    let answer = original;
    f.options.original = (request) => answer(request);
    const a = await f.open();
    await a.ready();
    await a.run(execution);
    const found = await a.read();
    if (!(found.variant === "found")) expect.unreachable();
    const refused = (request: typeof lookup, why: string, type = "journal_scope") =>
      expect(a.calls["session.readJournal.v1"](request), why).rejects.toMatchObject({ type });
    for (const [why, facts] of [
      ["batch", { batchId: "other", turnContentDigest: execution.turnContentDigest }],
      ["content", { batchId: execution.batchId, turnContentDigest: hash("other") }],
      ["never presented", undefined],
    ] as const) {
      answer = async () => facts;
      await refused(lookup, why);
    }
    answer = original;
    // A live fence that is not newer can't have replaced the attempt that wrote the journal.
    await refused({ ...lookup, fence: { ...lookup.fence, generation: execution.fence.generation } }, "generation");
    // The file of this turn under the name that another turn, or the same turn of another run, would have.
    const run = { runId: "run-2", attemptId: execution.fence.attemptId };
    for (const [logicalTurn, { runId, attemptId }] of [
      [turn(2), execution.fence],
      [execution.logicalTurn, run],
    ] as const) {
      const name = hash(canonicalJson({ logicalTurn: { ...logicalTurn }, runId, attemptId })).slice(7);
      copyFileSync(join(f.root, `${found.journalId}.json`), join(f.root, `journal-${name}.json`));
      const request = { ...lookup, logicalTurn, runId, fence: { ...lookup.fence, runId } };
      if (!validateJournalRequest(request)) expect.unreachable();
      await refused(request, "another turn's file", "journal_conflict");
    }
    expect(await a.read()).toStrictEqual(found);
  });

  // The scanner still knows private settings and earlier bearers with no provider credentials. The agent has the value,
  // so another try would only show it again.
  for (const [name, secret] of [
    ["account address", email],
    ["second account address", secondEmail.toUpperCase()],
    ["previous bearer", "previous-bearer"],
    ["current bearer", "current"],
  ] as const)
    it(`withhold ${name}`, async () => {
      const f = fixtureHost();
      f.state.turn = async function* () {
        yield { type: "session.started", nativeSessionId: "native", cliVersion: f.pins.cliVersion };
        yield { type: "assistant.text", text: secret === "current" ? (f.state.token ?? "") : secret };
        yield { type: "turn.completed", stopReason: "end" };
      };
      const a = await f.open();
      await a.ready();
      await expect(a.run(execution)).rejects.toSatisfy(lost("protected_value_shown"));
      expect(f.released).toStrictEqual([]);
      expect(f.errors).toStrictEqual(["protected_value_shown", "exact_match"]);
    });

  // Why: the login of the run's own proxy is in the container's environment, so the agent may know it. And a turn that
  // broke off after it wrote the address must not be repeated.
  for (const [written, end, reason] of [
    ["the proxy's login", "completes", "output_withheld"],
    ["the account address", "fails", "protected_value_shown"],
  ] as const)
    it(`a turn that ${end} after its text held ${written} ends with ${reason}`, async () => {
      const f = fixtureHost();
      f.options.proxy = { containerId: "proxy", settingsFile: join(f.root, "settings.json") };
      f.options.repository = async () => ({ path: f.workspace, hosts: ["registry.npmjs.org"] });
      f.launch.workspace = { repository: "repo", baseRevision: "1".repeat(40) };
      f.state.turn = async function* () {
        yield { type: "session.started", nativeSessionId: "native", cliVersion: f.pins.cliVersion };
        yield { type: "assistant.text", text: end === "fails" ? email : JSON.stringify(f.sandboxes[0]?.env) };
        yield end === "fails"
          ? { type: "error", errorClass: "transient", detail: "output_cut_off" }
          : { type: "turn.completed", stopReason: "end" };
      };
      const a = await f.open();
      await a.ready();
      await expect(a.run(execution)).rejects.toSatisfy(lost(reason));
    });

  // Why: control reads the journal once it has given the turn up, while the host may still wait for Docker. "Started"
  // would let the run try again before the host has found the protected value.
  it("a journal read during a turn that still ends waits for how it ends", async () => {
    const f = fixtureHost();
    const stopped = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const printed = Promise.withResolvers<void>();
    const { exec } = f.options.containers;
    f.options.containers.exec = async (id, owner, command, ...rest) => {
      const done = await exec(id, owner, command, ...rest);
      if (!done.ok || !command.argv.includes("print")) return done;
      const stdout = (async function* () {
        yield Buffer.from(email);
        printed.resolve();
        await release.promise;
      })();
      return { ok: true, value: { ...done.value, stdout } };
    };
    f.state.interrupted = stopped.resolve;
    f.state.turn = async function* () {
      yield { type: "session.started", nativeSessionId: "native", cliVersion: f.pins.cliVersion };
      void callTool(f, "print").catch(() => {});
      await stopped.promise;
      yield { type: "error", errorClass: "transient", detail: "output_cut_off" };
    };
    const a = await f.open();
    await a.ready();
    const run = expect(a.run(execution)).rejects.toMatchObject({ name: "CancelledFailure" });
    await printed.promise;
    const ended = a.end();
    await stopped.promise;
    const reading = a.read();
    release.resolve();
    const found = await reading;
    if (!(found.variant === "found")) expect.unreachable();
    expect([found.phase, found.loss?.reason]).toStrictEqual(["lost", "protected_value_shown"]);
    await Promise.all([run, ended]);
  });

  // Why: clearing a sandbox away can take longer than a run waits for the journal, and the turn has ended well before.
  it("a sealed journal is read while its turn is still cleared away", async () => {
    const f = fixtureHost();
    const clearing = Promise.withResolvers<void>();
    const cleared = Promise.withResolvers<void>();
    const { remove } = f.options.containers;
    f.options.containers.remove = async (id, ...rest) => {
      if (id === "sandbox") {
        clearing.resolve();
        await cleared.promise;
      }
      return remove(id, ...rest);
    };
    const a = await f.open();
    await a.ready();
    let over = false;
    const run = a.run(execution).finally(() => {
      over = true;
    });
    await clearing.promise;
    const found = await a.read();
    if (!(found.variant === "found")) expect.unreachable();
    expect([found.phase, over]).toStrictEqual(["completed", false]);
    cleared.resolve();
    await run;
  });

  // Why: a stop asks while the turn still ends, so before its journal is sealed. A run that waited for the clearing would
  // give up, and miss a protected value that stands in the journal by then.
  it("a journal read before the turn ends doesn't wait until the turn is cleared away", async () => {
    const f = fixtureHost();
    const cleared = Promise.withResolvers<void>();
    const { remove } = f.options.containers;
    f.options.containers.remove = async (id, ...rest) => {
      if (id === "sandbox") await cleared.promise;
      return remove(id, ...rest);
    };
    const a = await f.open();
    const reading = Promise.withResolvers<Awaited<ReturnType<typeof a.read>>>();
    f.state.turn = async function* () {
      yield { type: "session.started", nativeSessionId: "native", cliVersion: f.pins.cliVersion };
      a.read().then(reading.resolve, reading.reject);
      await Promise.resolve();
      yield { type: "error", errorClass: "transient", detail: "output_cut_off" };
    };
    await a.ready();
    let over = false;
    const run = expect(a.run(execution))
      .rejects.toThrow()
      .finally(() => {
        over = true;
      });
    const found = await reading.promise;
    if (!(found.variant === "found")) expect.unreachable();
    expect([found.phase, over]).toStrictEqual(["lost", false]);
    cleared.resolve();
    await run;
  });

  // Why: the cancel of the activity comes with a heartbeat, so many seconds late. Until then the agent would work on. A
  // recovery reads under a new attempt, and may still take over a turn that finishes.
  for (const reader of ["stop", "recovery"] as const)
    it(`a journal read for a ${reader} ${reader === "stop" ? "ends" : "leaves"} the turn that still works`, async () => {
      const f = fixtureHost();
      const interrupted = Promise.withResolvers<void>();
      f.state.interrupted = interrupted.resolve;
      const a = await f.open();
      const read = () =>
        reader === "stop" ? a.calls["session.readJournal.v1"]({ ...lookup, fence: execution.fence }) : a.read();
      let reading: ReturnType<typeof read> | undefined;
      f.state.turn = async function* () {
        yield { type: "session.started", nativeSessionId: "native", cliVersion: f.pins.cliVersion };
        reading = read();
        // Without the end that is tested here, the turn completes and the test fails.
        if (reader === "stop") await interrupted.promise;
        yield { type: "turn.completed", stopReason: "end" };
      };
      await a.ready();
      const run = a.run(execution);
      if (reader === "stop") await expect(run).rejects.toThrow(CancelledFailure);
      else if ((await run).variant !== "completed") expect.unreachable();
      const found = await reading;
      if (!(found?.variant === "found")) expect.unreachable();
      expect(found.phase).toBe(reader === "stop" ? "lost" : "completed");
    });

  it("a poll uses only a checked account and discards a different account's reply", async () => {
    const f = fixtureHost();
    const create = f.options.createRuntime;
    const query = { projectId: scope.projectId, provider: "claude", providerAccountRef: "account" };
    const polled: string[] = [];
    f.options.createRuntime = (options) => ({
      ...create(options),
      async pollQuota(account) {
        polled.push(account);
        if (polled.length === 2) throw new Error(raw);
        return {
          variant: "observed",
          observedAt: new Date().toISOString(),
          provider: "claude",
          providerAccountRef: polled.length === 1 ? account : "other",
          origin: "rpc",
          windows: [{ kind: "week", unit: "percent", remaining: 75, limitReached: false }],
          measurementQuality: "reported",
          evidenceRef: "poll",
        };
      },
    });
    const a = await f.open(false);
    const poll = a.calls["session.pollQuota.v1"];
    if ((await poll(query)).variant !== "unavailable") expect.unreachable();
    expect(polled).toStrictEqual([]);
    if ((await a.check()).outcome !== "isolated") expect.unreachable();
    const reading = await poll(query);
    if (!(reading.variant === "observed" && reading.windows[0]?.remaining === 75)) expect.unreachable();
    if ((await poll(query)).variant !== "unavailable") expect.unreachable();
    if ((await poll(query)).variant !== "unavailable") expect.unreachable();
    f.pins.configDigest = hash("changed");
    if ((await poll(query)).variant !== "unavailable") expect.unreachable();
    expect(polled).toStrictEqual(["account", "account", "account"]);
    expect(f.sandboxes).toStrictEqual([]);
  });

  // A quota poll is independent of both a run and a login, while a provider limit is a normal result.
  it("quota unavailable never starts Claude, rate limit keeps its own disposition", async () => {
    const f = fixtureHost();
    const createRuntime = f.options.createRuntime;
    let runtimeAccount = "host-login";
    f.options.createRuntime = (options) => {
      runtimeAccount = options.providerAccountRef ?? runtimeAccount;
      return createRuntime(options);
    };
    f.state.turn = async function* () {
      yield { type: "session.started", nativeSessionId: "native", cliVersion: f.pins.cliVersion };
      yield {
        type: "rate_limit_observed",
        observation: {
          variant: "observed",
          provider: "claude",
          providerAccountRef: runtimeAccount,
          origin: "stream",
          observedAt: "2000-01-01T00:00:00.000Z",
          measurementQuality: "reported",
          evidenceRef: "limit",
          windows: [{ kind: "five_hour", unit: "unknown", limitReached: true }],
        },
      };
      yield { type: "turn.limit", kind: "rate", resetsAt: null, detail: raw };
    };
    const a = await f.open();
    const reading = await a.calls["session.pollQuota.v1"]({
      projectId: scope.projectId,
      provider: "claude",
      providerAccountRef: "account",
    });
    if (reading.variant !== "unavailable") expect.unreachable();
    if (f.specs.length !== 0) expect.unreachable();
    await a.ready();
    const result = await a.run(execution);
    if (result.variant !== "limit_hit") expect.unreachable();
    expect(result.quotaObservation?.providerAccountRef).toBe(f.options.profiles.profile?.providerAccountRef);
    if (JSON.stringify(result).includes(raw)) expect.unreachable();
    await a.end();
    expect(await canAbandonTurn(f.root, execution.logicalTurn, [execution.fence])).toBe(false);
  });

  // Cancellation and a deadline have different meanings to the workflow.
  it("stop interrupts the handle and a deadline reports timeout", async () => {
    jest.useFakeTimers();
    for (const reason of ["CANCELLED", "WORKER_SHUTDOWN", "TIMED_OUT", "NOT_FOUND", "deadline"] as const) {
      const deadline = reason === "deadline";
      const f = fixtureHost();
      // The host keeps 15 seconds of the activity's time for the clean-up.
      const activity = new MockActivityEnvironment(
        { startToCloseTimeoutMs: deadline ? 15_200 : 60_000 },
        { logger: temporalLog },
      );
      const interrupted = Promise.withResolvers<void>();
      f.state.interrupted = interrupted.resolve;
      f.state.turn = async function* () {
        if (deadline) jest.advanceTimersByTime(600);
        else activity.cancel(reason);
        await interrupted.promise;
        yield { type: "error", errorClass: "fatal", detail: raw };
      };
      const a = await f.open();
      await a.ready();
      const rejected = expect(activity.run(a.run, execution)).rejects;
      if (deadline) await rejected.toSatisfy(lost("deadline"));
      else await rejected.toBeInstanceOf(CancelledFailure);
      const stopped = reason === "CANCELLED" || reason === "WORKER_SHUTDOWN";
      const loss = stopped ? "stopped" : reason === "NOT_FOUND" ? "turn_lost" : "deadline";
      expect(await a.read()).toMatchObject({ phase: "lost", loss: { reason: loss } });
      if (!(f.steps.includes("interrupt") && f.steps.includes("workspace"))) expect.unreachable();
    }
  });

  // Cleanup must keep going even after a thrown connector error and a failed Result.
  it("all failures are reported without exception details", async () => {
    const f = fixtureHost();
    const fail = async () => {
      throw new Error(f.root + email + raw);
    };
    f.options.containers.remove = fail;
    f.options.containers.wait = fail;
    f.options.containers.removeNetwork = fail;
    f.options.workspace.remove = async () => ({ ok: false, error: { kind: "not_emptied" } });
    const a = await f.open();
    await a.ready();
    await expect(a.end()).rejects.toThrow(
      expect.toSatisfy(
        (e: unknown) =>
          e instanceof ApplicationFailure &&
          e.type === "cleanup_failed" &&
          ![f.root, email, raw].some((s) => JSON.stringify(e).includes(s)),
      ),
    );
    expect(f.errors).toStrictEqual(["container_remove_failed"]);
  });

  // Only the verified bytes and executable bit go into a skill mount.
  it("read-only skills in byte order, mismatches never reach Docker", async () => {
    for (const changed of [true, false]) {
      const f = fixtureHost();
      f.launch.skills = [
        { skillId: "sample", digest: hash(`${hash("a").slice(7)} - SKILL.md\n${hash("b").slice(7)} x bin/go\n`) },
      ];
      f.options.skill = async () => [
        { path: "bin/go", bytes: Buffer.from("b"), executable: true },
        { path: "SKILL.md", bytes: Buffer.from(changed ? "c" : "a"), executable: false },
      ];
      const a = await f.open();
      const result = await a.calls["session.provision.v1"](f.receipt);
      expect(result.variant).toBe(changed ? "provision_failed" : "ready");
      expect(f.sandboxes.length).toBe(changed ? 0 : 1);
      if (!changed) if ((statSync(join(f.root, "skills/sample/bin/go")).mode & 0o777) !== 0o555) expect.unreachable();
      await a.end();
    }
  });

  // A release built for tests has to pass the check a real one passes.
  it("a test release's skill mounts", async () => {
    const f = fixtureHost();
    const [skill] = aRelease({ skills: { sample: "text" } }).manifest.skills;
    if (!skill) expect.unreachable();
    f.launch.skills = [{ skillId: "sample", digest: skill.digest }];
    f.options.skill = async () => [{ path: "SKILL.md", bytes: Buffer.from("text"), executable: false }];
    const a = await f.open();
    if ((await a.calls["session.provision.v1"](f.receipt)).variant !== "ready") expect.unreachable();
    await a.end();
  });

  // The agent reads a skill only if it is told to.
  it("the prompt tells the agent to read its skills, and says nothing without one", async () => {
    for (const skills of [["sample"], []]) {
      const f = fixtureHost();
      const { manifest } = aRelease({ skills: Object.fromEntries(skills.map((name) => [name, "text"])) });
      f.launch.skills = manifest.skills.map(({ family, digest }) => ({ skillId: family, digest }));
      f.options.skill = async () => [{ path: "SKILL.md", bytes: Buffer.from("text"), executable: false }];
      const a = await f.open();
      await a.ready();
      await a.run(execution);
      const prompt = f.specs[0]?.prompt ?? "";
      const sentence = "Read the SKILL.md in each of these folders before you start: /etc/factory/skills/sample.";
      expect(prompt.split("\n").includes(sentence)).toBe(skills.length > 0);
      expect(prompt.includes("/etc/factory/skills")).toBe(skills.length > 0);
      await a.end();
    }
  });

  it("a program reporting stopped without a cancellation still loses the turn", async () => {
    const f = fixtureHost();
    f.state.turn = async function* () {
      yield { type: "error", errorClass: "transient", detail: "stopped" };
    };
    const host = await f.open();
    await host.ready();
    await expect(host.run(execution)).rejects.toSatisfy(lost("runtime_error"));
    expect(await host.read()).toMatchObject({ loss: { reason: "runtime_error" } });
  });

  it("journal recovery sees the original stop even if the queued turn never ran", async () => {
    const f = fixtureHost();
    const first = await f.open();
    await first.ready();
    await first.stopping();
    const next = await f.open();
    const read = next.calls["session.readJournal.v1"];
    expect(await read({ ...lookup, originalGeneration: execution.fence.generation })).toMatchObject({
      variant: "missing",
      stoppedByFactory: true,
    });
    await first.end();
  });

  it("a preparation that finishes as the worker shuts down cannot promise a live session", async () => {
    const f = fixtureHost();
    const activity = new MockActivityEnvironment({}, { logger: temporalLog });
    const prepare = f.options.workspace.prepare;
    f.options.workspace.prepare = async (input) => {
      activity.cancel("WORKER_SHUTDOWN");
      return prepare(input);
    };
    const host = await f.open();
    await expect(activity.run(host.calls["session.provision.v1"], f.receipt)).rejects.toMatchObject({
      message: "WORKER_SHUTDOWN",
    });
    await host.end();
  });

  // After process loss the new worker cannot turn an old provision into a fresh dispatch.
  it("restart removes stale folders and never guesses a token", async () => {
    const f = fixtureHost();
    const a = await f.open();
    await a.ready();
    const spec = f.sandboxes[0];
    if (!spec) expect.unreachable();
    const item = { operationId: spec.operationId, name: "old", projectId: scope.projectId, labels: {}, createdAtMs: 0 };
    f.options.containers.listManaged = async () => ({
      ok: true,
      value: {
        containers: [{ ...item, id: "old", kind: "sandbox" }],
        networks: [{ ...item, id: "old-network", kind: "sandbox-network" }],
      },
    });
    writeFileSync(join(firstScratch(f.root), "old"), "orphan");
    const b = await f.open();
    if (existsSync(firstScratch(f.root))) expect.unreachable();
    if (!(f.steps.includes("remove-old") && f.steps.includes("network"))) expect.unreachable();
    await expect(b.run(execution)).rejects.toSatisfy(lost("turn_lost"));
    if ((await b.calls["session.provision.v1"](f.receipt)).variant !== "provision_failed") expect.unreachable();
    await a.end();
  });

  // An updated executable or withdrawn binding between provisioning and dispatch must stop the turn.
  for (const reason of ["check_missing", "attempt_superseded"]) {
    it(`dispatch rechecks ${reason}`, async () => {
      const f = fixtureHost();
      if (reason === "attempt_superseded")
        f.options.binding = async () => (f.state.bound ? "attempt_superseded" : "unbound");
      const a = await f.open();
      await a.ready();
      if (reason === "check_missing") f.pins.cliDigest = hash("update");
      await expect(a.run(execution)).rejects.toSatisfy(lost(reason));
      if (f.specs.length !== 0) expect.unreachable();
      if (!f.steps.includes("remove-sandbox")) expect.unreachable();
    });
  }

  // A failure contains neither an arbitrary provider diagnostic nor an exception from private storage.
  it("host exceptions and provider diagnostics stay out of activity failures and journals", async () => {
    for (const source of ["runtime", "storage"]) {
      const f = fixtureHost();
      const privateText = () => [f.root, email, raw, f.state.token].join("/");
      if (source === "runtime")
        f.state.turn = async function* () {
          yield { type: "error", errorClass: "auth", detail: privateText() };
        };
      else
        f.options.facts = async () => {
          throw new Error(privateText());
        };
      const a = await f.open();
      await a.ready();
      await expect(a.run(execution)).rejects.toThrow(
        expect.toSatisfy((error: unknown) => {
          const serialized = JSON.stringify(error);
          return (
            error instanceof ApplicationFailure &&
            error.type === "turn_lost" &&
            ![f.root, email, raw, f.state.token ?? ""].some((s) => serialized.includes(s) || error.stack?.includes(s))
          );
        }),
      );
      const journal = await a.read();
      if (!(journal.variant === "found" && journal.phase === "lost")) expect.unreachable();
      for (const value of [email, raw, f.root, f.state.token ?? ""])
        if (JSON.stringify([journal, f.errors]).includes(value)) expect.unreachable();
    }
  });

  // The trusted check, never the assistant's text, contributes failure observations.
  it("the result carries the failures that the host observed", async () => {
    const f = fixtureHost();
    const finding = {
      logicalTurn: execution.logicalTurn,
      checkId: "tests",
      targetId: "target",
      failureClass: "failed",
      resultRef: "result",
    };
    f.options.facts = async () => ({ failureObservations: [finding], stagedRequests: [] });
    const a = await f.open();
    await a.ready();
    const result = await a.run(execution);
    if (result.variant !== "completed") expect.unreachable();
    expect(result.failureObservations).toStrictEqual([finding]);
    expect(await a.run(execution)).toStrictEqual(result);
    if (f.specs.length !== 1) expect.unreachable();
  });

  // An unconfirmed stop from the tool server must lead to forced removal, even when the CLI ends normally.
  it("a lost tool command forces removal and reports the failed close", async () => {
    const f = fixtureHost();
    const broken = { ok: false, error: { kind: "io", statusCode: null, message: raw } } as const;
    f.options.containers.exec = async () => broken;
    f.options.containers.stop = async () => broken;
    f.state.turn = async function* () {
      yield { type: "session.started", nativeSessionId: "native", cliVersion: f.pins.cliVersion };
      await callTool(f, "true");
      yield { type: "turn.completed", stopReason: "end" };
    };
    const a = await f.open();
    await a.ready();
    await expect(a.run(execution)).rejects.toSatisfy(lost("tools_close_failed"));
    expect(f.errors).toStrictEqual(["tools_close_failed"]);
    expect(f.steps.slice(-5)).toStrictEqual(["remove-sandbox", "empty", "remove-empty", "network", "workspace"]);
  });

  // Why: the program can end while the host still checks what a command wrote. A turn that is sealed then would keep
  // its result although it showed a protected value, and one that failed would be repeated.
  for (const end of ["waits", "fails"])
    it(`a turn that ${end} during a check of an answer ends by what the check finds`, async () => {
      const f = fixtureHost();
      printing(f, () => email);
      const checking = Promise.withResolvers<void>();
      const gone = Promise.withResolvers<void>();
      const { output } = f.options;
      let contained = 0;
      f.options.output = (receipt) => ({
        ...output(receipt),
        // The first call is for the answer. A failed turn also withholds its transcript.
        contain: async () => {
          if (contained++ > 0) return;
          checking.resolve();
          await gone.promise;
        },
      });
      f.state.turn = async function* () {
        yield { type: "session.started", nativeSessionId: "native", cliVersion: f.pins.cliVersion };
        void callTool(f, "print")
          .finally(gone.resolve)
          .catch(() => {});
        await checking.promise;
        yield end === "waits"
          ? { type: "turn.completed", stopReason: "waiting" }
          : { type: "error", errorClass: "transient", detail: "output_cut_off" };
      };
      const a = await f.open();
      await a.ready();
      await expect(a.run(execution).finally(gone.resolve)).rejects.toSatisfy(lost("protected_value_shown"));
      const found = await a.read();
      if (!(found.variant === "found" && found.loss?.reason === "protected_value_shown")) expect.unreachable();
      await a.end();
    });

  // Why: whoever printed a protected value has it in the container and could write it into a commit in another form. The
  // login of the run's own proxy is in the container's environment, so listing that must not cost the whole turn.
  it("an answer with a protected value ends the turn, and the proxy's login is only withheld", async () => {
    for (const [printed, ends] of [
      [() => email, true],
      [() => Buffer.from(secondEmail).toString("base64"), true],
      [(env: Record<string, string>) => JSON.stringify(env), false],
      // The middle is dropped, so the two ends are checked one by one.
      [(env: Record<string, string>) => `${JSON.stringify(env)}${"x ".repeat(500_000)}${email}`, true],
    ] as const) {
      const f = fixtureHost();
      f.options.proxy = { containerId: "proxy", settingsFile: join(f.root, "settings.json") };
      f.options.repository = async () => ({ path: f.workspace, hosts: ["registry.npmjs.org"] });
      f.launch.workspace = { repository: "repo", baseRevision: "1".repeat(40) };
      f.state.head = "1".repeat(40);
      printing(f, () => printed({ ...f.sandboxes[0]?.env }));
      let answer = "";
      f.state.turn = async function* () {
        yield { type: "session.started", nativeSessionId: "native", cliVersion: f.pins.cliVersion };
        answer = await callTool(f, "print");
        yield { type: "turn.completed", stopReason: "end" };
      };
      const a = await f.open();
      await a.ready();
      if (ends) await expect(a.run(execution)).rejects.toSatisfy(lost("protected_value_shown"));
      else if ((await a.run(execution)).variant !== "completed") expect.unreachable();
      expect(answer).toMatch(/withheld because it contains a protected value/);
      expect(f.steps.includes("interrupt")).toBe(ends);
      expect(f.errors.slice(0, ends ? 2 : 1).toSorted()).toStrictEqual(
        ends ? ["exact_match", "protected_value_shown"] : ["exact_match"],
      );
      await a.end();
    }
  });

  // A new attempt on the same worker continues the session. A session the runtime no longer knows is never resumed:
  // a new one starts, and it is told that the messages may have been seen.
  for (const fault of [undefined, "session_unknown", "session_changed", "check_missing"])
    it(`a new attempt after ${fault ?? "a known session"}`, async () => {
      const f = fixtureHost();
      const a = await f.open();
      await a.ready();
      await a.run(execution);
      const next = { ...execution, logicalTurn: turn(2), fence: lookup.fence };
      Object.assign(f.receipt, lookup.fence);
      await a.ready();
      if (fault) f.state.resumeFault = fault;
      if (fault === "check_missing") return expect(a.run(next)).rejects.toSatisfy(lost(fault));
      if ((await a.run(next)).variant !== "completed") expect.unreachable();
      expect(f.steps.includes("resume")).toBe(!fault);
      expect(f.inputs[1]?.possiblySeen).toBe(!!fault);
    });

  // The turn is sealed and the workflow can commit it. What is left behind is reported and retried, never paid for
  // with finished work.
  it("a completed turn keeps its result when the clean-up fails", async () => {
    const f = fixtureHost();
    const { removeNetwork } = f.options.containers;
    f.options.containers.removeNetwork = async (id) => err({ kind: "network_in_use", id });
    const a = await f.open();
    await a.ready();
    const result = await a.run(execution);
    if (result.variant !== "completed") expect.unreachable();
    expect(f.errors).toStrictEqual(["network_remove_failed"]);
    const operationId = f.sandboxes[0]?.operationId ?? "";
    const network = { id: "network", name: "network", projectId: scope.projectId, labels: {}, createdAtMs: 0 };
    f.options.containers.listManaged = async () =>
      ok({ containers: [], networks: [{ ...network, kind: "sandbox-network", operationId }] });
    await expect(a.end()).rejects.toMatchObject({ type: "cleanup_failed" });
    f.options.containers.removeNetwork = removeNetwork;
    if ((await a.end()).disposition !== "absent") expect.unreachable();
    if (existsSync(firstMarker(f.root))) expect.unreachable();
  });

  // A failure after the seal must leave both the launch and the stored result intact.
  it("a cleanup exception cannot turn a sealed result into a failure before input", async () => {
    const f = fixtureHost();
    // Connector errors are contained. Fail the host itself as it sets the next cleanup timer.
    const { removeNetwork } = f.options.containers;
    f.options.containers.removeNetwork = async (...args) => {
      spyOn(globalThis, "setTimeout").mockImplementationOnce(
        Object.assign(
          (): never => {
            throw new Error("cleanup interrupted");
          },
          { __promisify__: globalThis.setTimeout.__promisify__ },
        ),
      );
      return removeNetwork(...args);
    };
    const host = await f.open();
    await host.ready();
    await expect(host.run(execution)).rejects.toMatchObject({
      type: "turn_lost",
      details: [
        { kind: "runtime_error", errorClass: "transient", submissionPhase: "unknown", reason: "host_failure" },
        [],
      ],
    });
    // The log says what kind of error it was, and nothing of its message.
    expect(f.errors).toContain("host_failure");
    expect(f.advice).toContain("The kind of error: Error");
    expect(JSON.stringify(f.advice)).not.toContain("cleanup interrupted");
    const journal = await host.read();
    if (!(journal.variant === "found")) expect.unreachable();
    if (journal.phase !== "completed") expect.unreachable();
    await host.end();
  });

  // A stalled connector can hold the serial queue even after the workflow has given up.
  it("a stalled cleanup warns without letting the next session through", async () => {
    const f = fixtureHost();
    const a = await f.open();
    await a.ready();
    const entered = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    const { remove } = f.options.workspace;
    f.options.workspace.remove = async (owner) => {
      entered.resolve();
      await resume.promise;
      return remove(owner);
    };
    jest.useFakeTimers();
    const ending = a.end();
    await entered.promise;
    Object.assign(f.receipt, lookup.fence);
    const next = a.ready();
    jest.advanceTimersByTime(10 * 60_000);
    await setImmediate();
    expect(f.errors).toStrictEqual(["cleanup_pending"]);
    expect(f.advice[0] ?? "").toMatch(/workspace/);
    if (!existsSync(firstMarker(f.root))) expect.unreachable();
    if (f.steps.filter((step) => step === "sandbox").length !== 1) expect.unreachable();
    resume.resolve();
    await Promise.all([ending, next]);
    await a.calls["session.teardown.v1"]({ ...teardown, fence: lookup.fence });
  });

  // A recovered disk plan knows nothing of live handles in the same worker.
  it("a failed program close blocks the next session until it succeeds", async () => {
    const f = fixtureHost();
    let broken = true;
    const close = async () => {
      if (broken) throw new Error("busy");
    };
    {
      const create = f.options.createRuntime;
      f.options.createRuntime = (options) => {
        const runtime = create(options);
        return { ...runtime, start: async (spec) => ({ ...(await runtime.start(spec)), close }) };
      };
    }
    const host = await f.open();
    await host.ready();
    await expect(host.run(execution)).rejects.toMatchObject({ type: "turn_lost" });
    await expect(host.end()).rejects.toMatchObject({ type: "cleanup_failed" });
    Object.assign(f.receipt, lookup.fence);
    const refused = await host.calls["session.provision.v1"](f.receipt);
    if ((refused.variant === "provision_failed" && refused.failingCheck) !== "cleanup_failed") expect.unreachable();
    if (!existsSync(firstMarker(f.root))) expect.unreachable();

    // Losing the marker cannot reopen the slot while this worker still owns a handle.
    rmSync(firstMarker(f.root));
    f.errors.length = 0;
    await expect(host.end()).rejects.toMatchObject({ type: "cleanup_failed" });
    expect(f.errors).toStrictEqual(["cleanup_marker_missing", "handle_close_failed"]);
    broken = false;
    f.errors.length = 0;
    await host.ready();
    expect(f.errors).toStrictEqual(["cleanup_marker_missing"]);
    await host.calls["session.teardown.v1"]({ ...teardown, fence: lookup.fence });
  });

  // Marker removal can fail even though all handles are closed.
  it("a missing marker with no open handles confirms absence", async () => {
    const f = fixtureHost();
    const marker = firstMarker(f.root);
    const { listManaged, removeNetwork } = f.options.containers;
    f.options.containers.removeNetwork = async () => {
      throw new Error("busy");
    };
    const host = await f.open();
    await host.ready();
    await expect(host.end()).rejects.toMatchObject({ type: "cleanup_failed" });
    // The next try has no more to store before it removes the marker.
    f.options.containers.removeNetwork = removeNetwork;
    f.options.containers.listManaged = async (...args) => {
      rmSync(marker);
      mkdirSync(marker);
      return listManaged(...args);
    };
    f.errors.length = 0;
    await expect(host.end()).rejects.toMatchObject({ type: "cleanup_failed" });
    expect(f.errors).toStrictEqual(["cleanup_marker_failed"]);
    rmSync(marker, { recursive: true });
    f.options.containers.listManaged = listManaged;
    if ((await host.end()).disposition !== "absent") expect.unreachable();
  });

  // Teardown may reach the host before a delayed provision. Its answer must survive a restart.
  it("an absent session cannot be opened by a late provision", async () => {
    const f = fixtureHost();
    const a = await f.open();
    if ((await a.end()).disposition !== "absent") expect.unreachable();
    const b = await f.open();
    if ((await b.calls["session.provision.v1"](f.receipt)).variant !== "provision_failed") expect.unreachable();
    expect(f.sandboxes).toStrictEqual([]);
  });

  // A killed worker leaves half a clone. Without its removal every later attempt of the run would be refused.
  it("a worker killed while it cloned leaves no folder", async () => {
    const f = fixtureHost();
    const { prepare } = f.options.workspace;
    const cloning = Promise.withResolvers<void>();
    f.options.workspace.prepare = () => {
      cloning.resolve();
      return new Promise(() => {});
    };
    const a = await f.open();
    void a.calls["session.provision.v1"](f.receipt);
    await cloning.promise;
    f.options.workspace.prepare = prepare;
    await f.open();
    expect(f.steps).toStrictEqual(["workspace"]);
  });

  // No container used these folders. A restart during or after removal must never try to mount them.
  for (const during of [true, false])
    it(`failed preparation recovers ${during ? "during workspace removal" : "after a later cleanup failure"}`, async () => {
      const f = fixtureHost();
      const host = await f.open();
      const turns = firstScratch(f.root);
      f.options.containers.createSandbox = async () => err({ kind: "unavailable", reason: "busy" });
      const removed = Promise.withResolvers<void>();
      f.options.workspace.remove = async () => {
        rmSync(join(f.root, "skills"), { recursive: true });
        removed.resolve();
        if (during) return new Promise(() => {});
        writeFileSync(join(turns, "file"), "");
        chmodSync(turns, 0o500);
        return ok(undefined);
      };
      const provisioning = host.calls["session.provision.v1"](f.receipt);
      await removed.promise;
      if (!during) {
        await provisioning;
        chmodSync(turns, 0o700);
        if (!f.errors.includes("run_folder_failed")) expect.unreachable();
      }
      let removals = 0;
      f.options.workspace.remove = async () => {
        removals++;
        return ok(undefined);
      };
      await f.open();
      expect(removals).toBe(during ? 1 : 0);
    });

  // Folders of a run that this worker did not make are not its own to delete.
  it("folders that were there before are refused and stay", async () => {
    const f = fixtureHost();
    f.options.workspace.prepare = async () => err({ kind: "already_prepared" });
    const { removeNetwork } = f.options.containers;
    f.options.containers.removeNetwork = async (...args) => {
      await removeNetwork(...args);
      return err({ kind: "unavailable", reason: "busy" });
    };
    const a = await f.open();
    const result = await a.calls["session.provision.v1"](f.receipt);
    if ((result.variant === "provision_failed" && result.failingCheck) !== "already_prepared") expect.unreachable();
    await f.open();
    expect(f.steps).toStrictEqual(["network"]);
  });

  // The container that empties the folders has the run's one name, so a left-over one would block every retry.
  it("a worker killed while it emptied the folders can clean up again", async () => {
    const f = fixtureHost();
    const a = await f.open();
    await a.ready();
    const item = {
      name: "old",
      projectId: scope.projectId,
      labels: { "factory.run_id": scope.runId, "factory.assignment_id": scope.assignmentId },
      createdAtMs: 0,
    };
    const operationId = f.sandboxes[0]?.operationId ?? "";
    f.options.containers.listManaged = async () =>
      ok({
        containers: [{ ...item, id: "old", kind: "sandbox", operationId: "empty-folders" }],
        networks: [{ ...item, id: "network", kind: "sandbox-network", operationId }],
      });
    f.steps.length = 0;
    await f.open();
    expect(f.steps).toStrictEqual(["remove-old", "empty", "remove-empty", "network", "workspace"]);
    await a.end();
  });

  // Only the host knows that the program was started, so it must not say that nothing was sent.
  it("a turn that was started before a restart may have been seen", async () => {
    const f = fixtureHost();
    const started = Promise.withResolvers<void>();
    const interrupted = Promise.withResolvers<void>();
    f.state.interrupted = interrupted.resolve;
    f.state.turn = async function* () {
      started.resolve();
      await interrupted.promise;
      yield { type: "error", errorClass: "transient", detail: "interrupted_stop" };
    };
    const a = await f.open();
    await a.ready();
    const running = expect(a.run(execution)).rejects.toThrow();
    await started.promise;
    const b = await f.open();
    await expect(b.run(execution)).rejects.toThrow(
      expect.toSatisfy(
        (error: unknown) => lost("turn_lost")(error) && JSON.stringify(error).includes('"submissionPhase":"unknown"'),
      ),
    );
    await Promise.all([running, a.end()]);
  });

  // One host holds one run. Neither call may touch the session of the other run.
  it("another run is told that the host is busy, and its teardown finds nothing", async () => {
    const f = fixtureHost();
    const a = await f.open();
    await a.ready();
    const { runId } = { ...scope, runId: "run-2" };
    const other = { ...f.receipt, runId };
    if (!validateAssemblyReceipt(other)) expect.unreachable();
    const refused = await a.calls["session.provision.v1"](other);
    if ((refused.variant === "provision_failed" && refused.failingCheck) !== "host_busy") expect.unreachable();
    const gone = await a.calls["session.teardown.v1"]({
      ...teardown,
      runId: other.runId,
      fence: { ...teardown.fence, runId: other.runId },
    });
    if (gone.disposition !== "absent") expect.unreachable();
    if ((await a.run(execution)).variant !== "completed") expect.unreachable();
  });

  // The connector's codes are fixed words. They name what the owner has to do, so they are passed on.
  it("a fixed code of the connector is the reason of the loss", async () => {
    const f = fixtureHost();
    f.state.turn = async function* () {
      yield { type: "error", errorClass: "transient", detail: "tool_server_unavailable" };
    };
    const a = await f.open();
    await a.ready();
    await expect(a.run(execution)).rejects.toSatisfy(lost("tool_server_unavailable"));
  });

  // The result goes into the workflow's history, so what the checks report is scanned too.
  it("another account address in a failure observation withholds the result", async () => {
    const f = fixtureHost();
    const { logicalTurn } = execution;
    const targetId = secondEmail;
    f.options.facts = async () => ({
      stagedRequests: [],
      failureObservations: [{ logicalTurn, checkId: "tests", targetId, failureClass: "failed", resultRef: "result" }],
    });
    const a = await f.open();
    await a.ready();
    await expect(a.run(execution)).rejects.toSatisfy(lost("protected_value_shown"));
    expect(f.errors).toStrictEqual(["protected_value_shown", "exact_match"]);
  });

  // JSON writes a quote or a line end as two characters, so the exact scan needs the text itself too.
  it("a private value that JSON escapes withholds the result", async () => {
    const f = fixtureHost();
    const secret = 'first "part"\nsecond part';
    const { logicalTurn } = execution;
    const { output } = f.options;
    f.options.output = (receipt) => ({
      ...output(receipt),
      rotated: () => [Buffer.from(secret)],
    });
    f.options.facts = async () => ({
      stagedRequests: [],
      failureObservations: [
        { logicalTurn, checkId: "tests", targetId: "target", failureClass: secret, resultRef: "result" },
      ],
    });
    const a = await f.open();
    await a.ready();
    await expect(a.run(execution)).rejects.toSatisfy(lost("protected_value_shown"));
    expect(f.errors).toStrictEqual(["protected_value_shown", "exact_match"]);
  });

  // A run folder holds the token. It goes at the start of the worker, even when no other trace of the run is left.
  it("a left-over run folder is removed before anything else", async () => {
    const f = fixtureHost();
    mkdirSync(join(f.root, "turns", "old"), { recursive: true });
    writeFileSync(join(f.root, "turns", "old", "servers.json"), "token");
    await f.open(false);
    if (existsSync(join(f.root, "turns"))) expect.unreachable();
  });

  it("losing the marker after failed removal still requires the whole inventory cleanup", async () => {
    const f = proxyHost("", "172.19.0.2", ["registry.npmjs.org"]);
    const file = join(f.root, "settings.json");
    f.options.proxy = { containerId: "proxy", settingsFile: file };
    const live = engine(f);
    const host = await f.open();
    await host.ready();
    const { remove } = f.options.containers;
    f.options.containers.remove = async () => err({ kind: "unavailable", reason: "busy" });
    chmodSync(f.root, 0o500);
    try {
      await expect(host.end()).rejects.toMatchObject({ type: "cleanup_failed" });
      if (!readFileSync(file, "utf8").includes(proxyEntry(f).tokenSha256)) expect.unreachable();
    } finally {
      chmodSync(f.root, 0o700);
    }
    rmSync(firstMarker(f.root));
    await expect(host.end()).rejects.toMatchObject({ type: "cleanup_failed" });
    expect(JSON.parse(readFileSync(file, "utf8"))).toStrictEqual({ version: 1, runs: [] });
    f.options.containers.remove = remove;
    f.steps.length = 0;
    if ((await host.end()).disposition !== "absent") expect.unreachable();
    expect(f.steps).toStrictEqual(["remove-sandbox", "empty", "remove-empty", "disconnect", "network", "workspace"]);
    expect(live).toStrictEqual({ network: "", container: "" });
  });

  // Emptying needs the run's network and its folders. Without one of them, no later try could empty what is left.
  it("a failed emptying can be repeated", async () => {
    const f = fixtureHost();
    const live = engine(f);
    const { wait } = f.options.containers;
    let broken = true;
    f.options.containers.wait = async (...args) =>
      broken ? err({ kind: "io", statusCode: null, message: "broken" }) : wait(...args);
    const a = await f.open();
    await a.ready();
    f.steps.length = 0;
    await expect(a.end()).rejects.toMatchObject({ type: "cleanup_failed" });
    if (!live.network) expect.unreachable();
    if (f.steps.includes("workspace")) expect.unreachable();
    broken = false;
    f.steps.length = 0;
    if ((await a.end()).disposition !== "absent") expect.unreachable();
    expect(f.steps).toStrictEqual(["empty", "remove-empty", "network", "workspace"]);
    expect(live).toStrictEqual({ network: "", container: "" });
    if (existsSync(firstMarker(f.root))) expect.unreachable();
  });

  // A worker can die while the disk still says that recovery must mount these folders.
  it("folders stay until the host can save that they are empty", async () => {
    const f = fixtureHost();
    engine(f);
    const host = await f.open();
    await host.ready();
    chmodSync(f.root, 0o500);
    try {
      await expect(host.end()).rejects.toMatchObject({ type: "cleanup_failed" });
    } finally {
      chmodSync(f.root, 0o700);
    }
    if (f.steps.includes("workspace")) expect.unreachable();
    await f.open();
    expect(f.steps.at(-1)).toBe("workspace");
  });

  // The run's network may well be there. A second one would be refused, and the folders are not empty yet.
  it("an inventory that can't be read changes nothing, and the next start cleans up", async () => {
    const f = fixtureHost();
    engine(f);
    const a = await f.open();
    await a.ready();
    const { listManaged } = f.options.containers;
    f.options.containers.listManaged = async () => err({ kind: "unavailable", reason: "busy" });
    f.steps.length = 0;
    await expect(f.open()).rejects.toMatchObject({ type: "host_recovery_failed" });
    expect([f.steps, f.errors]).toStrictEqual([[], ["inventory_failed"]]);
    f.options.containers.listManaged = listManaged;
    await f.open();
    expect(f.steps).toStrictEqual(["remove-sandbox", "empty", "remove-empty", "network", "workspace"]);
    await a.end();
  });

  // The network has no container after a crash, so a clean-up of the engine takes it. The agent's private folders are still
  // there then, and only the sandbox user can delete them.
  it("a restarted worker empties the folders without the run's container and network", async () => {
    const f = fixtureHost();
    const live = engine(f);
    const a = await f.open();
    await a.ready();
    Object.assign(live, { network: "", container: "" });
    const { remove } = f.options.workspace;
    const removing = Promise.withResolvers<void>();
    f.options.workspace.remove = async () => {
      removing.resolve();
      return new Promise(() => {});
    };
    f.steps.length = 0;
    void f.open();
    await removing.promise;
    expect(f.steps).toStrictEqual(["empty", "remove-empty", "network"]);
    expect(live).toStrictEqual({ network: "", container: "" });

    // Killed again while the host removed them, the next worker must not mount folders that may be gone.
    f.options.workspace.remove = remove;
    f.steps.length = 0;
    await f.open();
    expect(f.steps).toStrictEqual(["workspace"]);
    if (existsSync(firstMarker(f.root))) expect.unreachable();
    expect(f.errors).toStrictEqual([]);
    await a.end();
  });

  // Without a proxy nothing could take the entry back either, and the host would refuse every later run.
  it("a repository with allowed hosts needs a proxy before anything is made", async () => {
    const f = fixtureHost();
    f.options.repository = async () => ({ path: f.workspace, hosts: ["registry.npmjs.org"] });
    f.launch.workspace = { repository: "repo", baseRevision: "1".repeat(40) };
    const a = await f.open();
    const result = await a.calls["session.provision.v1"](f.receipt);
    if ((result.variant === "provision_failed" && result.failingCheck) !== "proxy_missing") expect.unreachable();
    expect([f.steps, f.errors]).toStrictEqual([[], ["preparation_failed"]]);
    if (existsSync(firstMarker(f.root))) expect.unreachable();
  });

  // The workflow repeats a provision that a killed worker didn't answer. Before a token exists, that is a fresh start.
  for (const point of ["clone", "container", "token"])
    it(`provision again after a kill at the ${point}`, async () => {
      const f = fixtureHost();
      const live = engine(f);
      const { createSandbox } = f.options.containers;
      const { prepare, remove } = f.options.workspace;
      const { output } = f.options;
      const killed = Promise.withResolvers<void>();
      const never = () => {
        killed.resolve();
        return new Promise<never>(() => {});
      };
      const folder = join(f.root, "clone");
      f.options.workspace.prepare = async (spec) => {
        if (existsSync(folder)) return err({ kind: "already_prepared" });
        mkdirSync(folder);
        return point === "clone" ? never() : prepare(spec);
      };
      f.options.workspace.remove = async (owner) => {
        rmSync(folder, { recursive: true, force: true });
        return remove(owner);
      };
      if (point === "container")
        f.options.containers.createSandbox = async (spec) => {
          await createSandbox(spec);
          return never();
        };
      // The first scan runs after the token is issued, before the tools listen.
      if (point === "token")
        f.options.output = (receipt) => {
          const sink = output(receipt);
          return { ...sink, store: { ...sink.store, list: never } };
        };
      const a = await f.open();
      void a.calls["session.provision.v1"](f.receipt);
      await killed.promise;
      f.options.containers.createSandbox = createSandbox;
      f.options.output = output;
      if (point === "clone")
        f.options.workspace.prepare = async (spec) => {
          if (existsSync(folder)) expect.unreachable();
          return prepare(spec);
        };
      const b = await f.open();
      if (existsSync(folder)) expect.unreachable();
      expect(live).toStrictEqual({ network: "", container: "" });
      const again = await b.calls["session.provision.v1"](f.receipt);
      await b.end();
      expect(again.variant).toBe(point === "token" ? "provision_failed" : "ready");
      expect(live).toStrictEqual({ network: "", container: "" });
      if (existsSync(folder)) expect.unreachable();
    });

  // Why: several project hosts in one runner share the proxy settings file. Without serialization, two concurrent
  // attaches read the same version and the second rename drops the first run's token, address and host list.
  it("concurrent proxy attaches serialize and preserve separate tokens, addresses and host lists", async () => {
    const first = proxyHost("", "172.19.0.2", ["registry.npmjs.org"]);
    const file = join(first.root, "settings.json");
    first.options.proxy = { containerId: "proxy", settingsFile: file };
    const secondAtAttach = Promise.withResolvers<void>();
    const second = proxyHost(`${first.root}/./settings.json`, "172.19.0.3", ["api.github.com"], () =>
      secondAtAttach.resolve(),
    );
    const [a, b] = await Promise.all([first.open(), second.open()]);

    const write = settingsWrites(file)();
    const one = a.calls["session.provision.v1"](first.receipt);
    await write.entered;
    const two = b.calls["session.provision.v1"](second.receipt);
    await write.queued(secondAtAttach.promise);
    write.release();
    const [r1, r2] = await Promise.all([one, two]);
    if (r1.variant !== "ready") expect.unreachable();
    if (r2.variant !== "ready") expect.unreachable();

    const stored = JSON.parse(readFileSync(file, "utf8")) as {
      version: number;
      runs: { tokenSha256: string; proxyAddress: string; hosts: string[] }[];
    };
    const e1 = proxyEntry(first);
    const e2 = proxyEntry(second);
    expect(e1.tokenSha256).not.toBe(e2.tokenSha256);
    expect(stored).toStrictEqual({
      version: 1,
      runs: [
        { ...e1, hosts: ["registry.npmjs.org"] },
        { ...e2, hosts: ["api.github.com"] },
      ],
    });
    await Promise.all([a.end(), b.end()]);
    expect(JSON.parse(readFileSync(file, "utf8"))).toStrictEqual({ version: 1, runs: [] });
  });

  // Why: teardown and crash recovery revoke from the same settings file as live attaches. Interleaving them either
  // resurrects a revoked token or drops the new run's entry.
  it("proxy revoke during teardown and crash recovery serializes with concurrent attach", async () => {
    const first = proxyHost("", "172.19.0.2", ["registry.npmjs.org"]);
    const file = join(first.root, "settings.json");
    first.options.proxy = { containerId: "proxy", settingsFile: file };
    const secondAtAttach = Promise.withResolvers<void>();
    const thirdAtAttach = Promise.withResolvers<void>();
    const second = proxyHost(file, "172.19.0.3", ["api.github.com"], () => secondAtAttach.resolve());
    const third = proxyHost(file, "172.19.0.4", ["pypi.org"], () => thirdAtAttach.resolve());
    const [a, b, c] = await Promise.all([first.open(), second.open(), third.open()]);
    await a.ready();

    const pause = settingsWrites(file);
    const write = pause();
    const revoking = a.end();
    await write.entered;
    const attaching = b.calls["session.provision.v1"](second.receipt);
    await write.queued(secondAtAttach.promise);
    write.release();
    const [, r2] = await Promise.all([revoking, attaching]);
    if (r2.variant !== "ready") expect.unreachable();
    expect(JSON.parse(readFileSync(file, "utf8"))).toStrictEqual({
      version: 1,
      runs: [{ ...proxyEntry(second), hosts: ["api.github.com"] }],
    });

    // Crash recovery revoke racing with a third project's attach.
    const recovery = pause();
    const recovering = second.open();
    await recovery.entered;
    const attachingThird = c.calls["session.provision.v1"](third.receipt);
    await recovery.queued(thirdAtAttach.promise);
    recovery.release();
    const [, r3] = await Promise.all([recovering, attachingThird]);
    if (r3.variant !== "ready") expect.unreachable();
    expect(JSON.parse(readFileSync(file, "utf8"))).toStrictEqual({
      version: 1,
      runs: [{ ...proxyEntry(third), hosts: ["pypi.org"] }],
    });
    await Promise.all([b.end(), c.end()]);
  });

  // Why: a failed replacement must release the per-file queue, or cleanup, other projects and retries hang or keep failing.
  it("a failed proxy settings replace releases the queue for cleanup, concurrent hosts and retry", async () => {
    const first = proxyHost("", "172.19.0.2", ["registry.npmjs.org"]);
    const file = join(first.root, "settings.json");
    first.options.proxy = { containerId: "proxy", settingsFile: file };
    const kept = { tokenSha256: "1".repeat(64), proxyAddress: "172.20.0.2", hosts: ["example.org"] };
    writeFileSync(file, JSON.stringify({ version: 1, runs: [kept] }));
    const secondAtAttach = Promise.withResolvers<void>();
    const second = proxyHost(file, "172.19.0.3", ["api.github.com"], () => secondAtAttach.resolve());
    const [a, b] = await Promise.all([first.open(), second.open()]);

    const write = settingsWrites(file)();
    const failed = a.calls["session.provision.v1"](first.receipt);
    await write.entered;
    const other = b.calls["session.provision.v1"](second.receipt);
    await write.queued(secondAtAttach.promise);
    write.fail();
    const [r1, r2] = await Promise.all([failed, other]);
    if (r1.variant !== "provision_failed") expect.unreachable();
    if (r2.variant !== "ready") expect.unreachable();
    if (first.errors.includes("proxy_revoke_failed")) expect.unreachable();

    const retried = await a.calls["session.provision.v1"](first.receipt);
    if (retried.variant !== "ready") expect.unreachable();
    expect(JSON.parse(readFileSync(file, "utf8"))).toStrictEqual({
      version: 1,
      runs: [
        kept,
        { ...proxyEntry(second), hosts: ["api.github.com"] },
        { ...proxyEntry(first), hosts: ["registry.npmjs.org"] },
      ],
    });
    await Promise.all([a.end(), b.end()]);
    expect(JSON.parse(readFileSync(file, "utf8"))).toStrictEqual({ version: 1, runs: [kept] });
  });

  // Why: an earlier credential must not survive the next successful attach, even if its owner never runs again.
  it("a queued proxy attach retries the failed removal of a published credential", async () => {
    const first = proxyHost("", "172.19.0.2", ["registry.npmjs.org"]);
    const file = join(first.root, "settings.json");
    first.options.proxy = { containerId: "proxy", settingsFile: file };
    const inspected = Promise.withResolvers<void>();
    const second = proxyHost(file, "172.19.0.3", ["api.github.com"], inspected.resolve);
    const [a, b] = await Promise.all([first.open(), second.open()]);
    await a.ready();
    if (!readFileSync(file, "utf8").includes(proxyEntry(first).tokenSha256)) expect.unreachable();
    const write = settingsWrites(file)();
    const failed = expect(a.end()).rejects.toThrow(/cleanup_failed/);
    await write.entered;
    const attaching = b.ready();
    await write.queued(inspected.promise);
    write.fail();
    await Promise.all([failed, attaching]);
    if (!first.errors.includes("proxy_revoke_failed")) expect.unreachable();
    const stored = JSON.parse(readFileSync(file, "utf8"));
    await b.end();
    expect(stored).toStrictEqual({ version: 1, runs: [{ ...proxyEntry(second), hosts: ["api.github.com"] }] });
  });

  // Why: a rename already in the kernel cannot be cancelled. No newer settings may be written under it.
  it("a stalled proxy rename stops queued and later writes until runner recovery", async () => {
    const first = proxyHost("", "172.19.0.2", ["registry.npmjs.org"]);
    const file = join(first.root, "settings.json");
    first.options.proxy = { containerId: "proxy", settingsFile: file };
    const inspected = Promise.withResolvers<void>();
    const second = proxyHost(file, "172.19.0.3", ["api.github.com"], inspected.resolve);
    const [a, b] = await Promise.all([first.open(), second.open()]);
    await a.ready();
    jest.useFakeTimers();
    const write = settingsWrites(file)();
    const failed = expect(a.end()).rejects.toThrow(/cleanup_failed/);
    await write.entered;
    const attaching = b.calls["session.provision.v1"](second.receipt);
    await write.queued(inspected.promise);
    jest.advanceTimersByTime(30_000);
    await failed;
    if (!first.errors.includes("proxy_writer_stopped")) expect.unreachable();
    const result = await attaching;
    if (!(result.variant === "provision_failed" && result.failingCheck === "proxy_writer_stopped"))
      expect.unreachable();
    write.release();
    await expect(first.open()).rejects.toThrow(/host_recovery_failed/);
    for (const host of [second, first]) {
      const messages = host.advice.filter((_, i) => host.errors[i] === "proxy_writer_stopped");
      if (messages.length !== 2) expect.unreachable();
      for (const message of messages) expect(message ?? "").toMatch(/stop the factory and start it again/i);
    }
  });
});

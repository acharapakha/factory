import "@acharapakha/factory-testkit-processes";
import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { proveProjectChange } from "../apps/api/src/bindings/project-proof.ts";
import * as machines from "../apps/runner/src/bindings/machine.ts";
import { parseHostSettings, parseRunnerConfig } from "../apps/runner/src/bindings/runner.ts";
import { openSessionHost } from "../apps/runner/src/bindings/session.ts";
import { ACCOUNT, KEY, machineFiles } from "../apps/runner/tests/machine-programs.ts";
import "../apps/runner/tests/machine.ts";
import * as timers from "node:timers/promises";
import { standInFor } from "@acharapakha/factory-testkit-processes";
import { fsArtifactStore, nodeArtifactFileSystem } from "../packages/connectors/artifacts-fs/src/index.ts";
import * as docker from "../packages/connectors/container-docker/src/index.ts";
import { claudeRuntime } from "../packages/connectors/runtime-claude/src/index.ts";
import { ok } from "../packages/contracts/kernel/src/index.ts";
import { canonicalJson, digestBytes, type JsonValue } from "../packages/contracts/src/digest.ts";
import {
  type ClientPrincipal,
  type LaunchContent,
  registerActivities,
  type SessionAssembly,
  type TurnContent,
  type TurnExecution,
  validateCommandId,
  validateDigest,
  validateFence,
  validateItemId,
  validateLogicalTurn,
} from "../packages/contracts/src/index.ts";
import { SERVED_TOOLS, switchPlace } from "../packages/features/projects/src/api/index.ts";
import { createSessionHost, WORKSPACE_TOOL_NAMES } from "../packages/features/session/src/activities/host/index.ts";
import { type HostQuestions, serveHostQuestions } from "../packages/features/session/src/api/index.ts";
import { git as answerGit, runGit } from "../packages/features/session/tests/git.ts";
import { fixtureHost } from "../packages/features/session/tests/host-fixture.ts";
import { readTicketPlace, StorageRefusal } from "../packages/platform-db/src/index.ts";
import {
  memoryRepositories,
  openMemoryProject,
  setUpMemoryProject,
} from "../packages/platform-db/src/test-support/started-service-store.ts";
import {
  askWorkspace,
  closeSessionHostStandIns,
  engine,
  execAnswer,
  exited,
  gitAnswer,
  gitPrograms,
  memoryHttp,
  nodeReport,
  put as putFile,
  reproductionPrograms,
} from "./session-host-stand-ins.ts";

let cleanups: AsyncDisposableStack;

const secondAccount = "other@example.invalid";
const json = (value: object): JsonValue => JSON.parse(JSON.stringify(value));

const write = "echo done > done.txt && git add done.txt && git commit -qm done";
const shortHandoff = { typeOfWork: "question", result: "done", smooth: "yes" };

/** One run with stored content and an API that says the run is live, with in-memory program and transport answers. */
async function run(
  answer: string | ((token: string) => string),
  {
    release,
    research = false,
    report = false,
    reproduce = false,
    version,
    programVersion,
    extra,
    ...change
  }: Partial<HostQuestions> & {
    release?: string;
    research?: boolean;
    report?: boolean;
    reproduce?: boolean;
    version?: string;
    programVersion?: string;
    /** Settings of the runner, for the folder that stands in for the factory's. */
    extra?: (home: string) => Record<string, string>;
  } = {},
) {
  gitPrograms();
  const { env, data, home } = machineFiles(cleanups);
  const program = env.FACTORY_CLAUDE_PROGRAM ?? expect.unreachable();
  let installed = programVersion ?? "2.1.356";
  const setVersion = (version: string) => {
    installed = version;
  };
  standInFor({
    [program]: ({ args }) => {
      // A short question, and then the same conversation taken up again for the handoff.
      if (args.includes("--system-prompt")) {
        expect(args).toContain("json");
        const session_id = "00000000-0000-4000-8000-000000000001";
        const result = args.includes("--resume") ? JSON.stringify(shortHandoff) : '{"extra":false}';
        const ended = { type: "result", subtype: "success", is_error: false, usage: { output_tokens: 3 } };
        return { stdout: JSON.stringify({ ...ended, result, session_id }) };
      }
      expect(args).toStrictEqual(["--version"]);
      return { stdout: `${installed} (Claude Code)\n` };
    },
  });
  writeFileSync(join(home, "account"), `claude: ${ACCOUNT}\ncodex: ${secondAccount}\n`);
  const named = env.FACTORY_SANDBOX_IMAGE ?? expect.unreachable();
  const image = named.slice(named.indexOf("@") + 1);
  const source = join(data, "sources", env.FACTORY_PROJECTS ?? "", "sample");
  mkdirSync(source, { recursive: true });
  const git = (...args: string[]) => answerGit(source, ...args);
  git("init", "--template=", "--initial-branch=main");
  if (research) {
    writeFileSync(join(source, "notes"), "sample\n");
    git("add", "notes");
    if (reproduce) {
      mkdirSync(join(source, "tests"));
      writeFileSync(join(source, "tests", "sum.mjs"), "export const total = a => a[0];");
      git("add", "tests");
    }
  }
  git("commit", "--quiet", "--allow-empty", "--message=initial");

  const fence = { runId: "run-1", attemptId: "attempt-1", generation: 1 };
  const itemId = "item";
  if (!(validateFence(fence) && validateItemId(itemId) && validateDigest(image))) expect.unreachable();
  const { projectIds, hostId } = parseRunnerConfig({ ...env, FACTORY_HOST_ID: `live-${crypto.randomUUID()}` });
  const [projectId] = projectIds;
  if (!projectId) expect.unreachable();
  const logicalTurn = { projectId, assignmentId: "assignment", logicalTurnSeq: 1 };
  if (!validateLogicalTurn(logicalTurn)) expect.unreachable();
  const { assignmentId } = logicalTurn;
  const launch: LaunchContent = {
    model: "claude-haiku-5-5",
    effort: "low",
    sandboxImageDigest: image,
    skills: [],
    rules: "Use the tools.",
    ...(research && {
      research: {
        kind: reproduce ? ("test" as const) : report ? ("report" as const) : ("brief" as const),
        itemId,
        traversalId: "traversal",
      },
    }),
    workspace: { repository: "sample", baseRevision: git("rev-parse", "HEAD") },
  };
  const { adapterVersion, configDigest, cliVersion, cliDigest } = await claudeRuntime({
    program,
    profile: launch,
    tools: [
      ...SERVED_TOOLS.map((name) => `mcp__factory__${name}`),
      ...WORKSPACE_TOOL_NAMES.map((name) => `mcp__sandbox__${name}`),
    ],
    runToken: async () => expect.unreachable("only reading the release"),
  }).pins();
  const releaseDigest = release ? digestBytes(Buffer.from(release)) : cliDigest;
  const component = (kind: string, version: string, digest: SessionAssembly["cliDigest"]) => ({
    kind,
    family: kind,
    version,
    digest,
    sourceRevision: "source",
    provenanceRef: "provenance",
    contractRefs: [],
  });
  const identity = { projectId, assignmentId, sessionId: "session", runId: fence.runId, provider: "claude" };
  const assembly: SessionAssembly = {
    ...identity,
    itemId,
    traversalId: "traversal",
    attemptId: fence.attemptId,
    profileId: "profile",
    runtimeManifestRef: "runtime",
    machineId: "machine",
    itemManifestRef: "manifest",
    resolvedComponents: [
      component("sandbox_image", "1", image),
      component("cli", version ?? cliVersion, releaseDigest),
      component("adapter", adapterVersion, configDigest),
    ],
    toolSchemaRefs: [],
    toolDigests: [],
    skillDigests: [],
    sandboxImageDigest: image,
    cliDigest: releaseDigest,
    adapterDigest: configDigest,
    contractVersions: {},
    policyRevision: "policy",
    authorityCeilingRef: "ceiling",
    credentialProbeRef: "probe",
    credentialIsolationEvidenceRef: "isolated",
  };
  const content: TurnContent = { objective: "Write done.txt", messages: [] };
  const files = fsArtifactStore({ root: join(data, "artifacts") });
  const put = async (value: object) => {
    const bytes = Buffer.from(canonicalJson(json(value)));
    const kept = await files.put(projectId, bytes, digestBytes(bytes));
    if (!kept.ok) expect.unreachable();
    return digestBytes(bytes);
  };
  const receipt = {
    ...identity,
    ...fence,
    authorityCeilingRef: "ceiling",
    launchContentDigest: await put(launch),
    assemblyDigest: await put(assembly),
  };
  const execution: TurnExecution = {
    logicalTurn,
    fence,
    batchId: "batch",
    objectiveRef: "objective",
    deliveryIds: [],
    turnContentDigest: await put(content),
    possiblySeen: false,
  };
  const others = new Map<string, TurnExecution>();
  /** Another run of the project beside the first, on the same host. */
  const beside = async (n: number, itemId = "item", writer = false) => {
    const own = { assignmentId: `assignment-${n}`, sessionId: `session-${n}`, runId: `run-${n}` };
    const other = { runId: own.runId, attemptId: `attempt-${n}`, generation: 1 };
    const turn = { ...logicalTurn, assignmentId: own.assignmentId };
    if (!(validateFence(other) && validateLogicalTurn(turn))) expect.unreachable();
    const work: TurnExecution = { ...execution, logicalTurn: turn, fence: other };
    others.set(other.runId, work);
    const pinned = await put({ ...assembly, ...own, itemId, attemptId: other.attemptId });
    const scope = { projectId, assignmentId: turn.assignmentId, runId: other.runId, sessionId: own.sessionId };
    return {
      execution: work,
      receipt: {
        ...receipt,
        ...own,
        ...other,
        assignmentId: turn.assignmentId,
        assemblyDigest: pinned,
        ...(writer && { launchContentDigest: await put({ ...launch, writer }) }),
      },
      scope: { ...scope, fence: other },
    };
  };
  const questions: HostQuestions = {
    binding: async () => "bound",
    original: async () => ({ batchId: execution.batchId, turnContentDigest: execution.turnContentDigest }),
    policy: async () => ({
      protectedPaths: [".github/**"],
      labels: { untrusted: true, sensitive: false, uSources: ["ticket"], sSources: [] },
      branch: "factory/item",
    }),
    turn: async ({ fence: { runId } }) => others.get(runId) ?? execution,
    staged: async () => [],
    ended: async () => [],
    open: async () => false,
    used: async () => true,
    recordConversation: async () => true,
    place: async () => null,
    ...change,
  };
  const api = await serveHostQuestions(new Map([[projectId, questions]]), KEY);
  cleanups.defer(() => api.close());
  const reports: string[] = [];
  const settings = parseHostSettings({
    ...env,
    ...extra?.(home),
    FACTORY_RUNNER_URL: api.url,
    FACTORY_SANDBOX_IMAGE: named,
  });
  const f = fixtureHost(undefined, undefined, undefined, cleanups);
  const e = engine(data, image, f.options.containers);
  const runtime = spyOn(docker, "dockerRuntime").mockReturnValue(ok(e.runtime));
  cleanups.defer(() => {
    runtime.mockRestore();
  });
  const exec = e.runtime.exec;
  e.runtime.exec = async (id, scope, request) => {
    const file = request.argv.at(-1);
    if (scope.kind !== "sandbox") expect.unreachable();
    const workspace = join(e.folder(scope), "workspace");
    if (request.argv[0] === "node" && file?.startsWith("/workspace/"))
      return nodeReport(readFileSync(join(workspace, file.slice("/workspace/".length)), "utf8"), file, workspace);
    if (request.argv[0] === "node" && request.argv[1] === "-e" && request.stdin instanceof Uint8Array) {
      expect(JSON.parse(Buffer.from(request.stdin).toString())).toMatchObject({ tool: "read_file", path: "notes" });
      const text = readFileSync(join(workspace, "notes"), "utf8");
      return execAnswer(JSON.stringify({ ok: true, text, cut: false }));
    }
    if (file === write) {
      putFile(join(workspace, "done.txt"), "finished");
      answerGit(workspace, "commit", "-m", "finished");
      return execAnswer();
    }
    return exec(id, scope, request);
  };
  const lifetime = new AsyncDisposableStack();
  cleanups.defer(() => lifetime.disposeAsync());
  const started: string[] = [];
  const open = async () =>
    registerActivities(
      await openSessionHost(settings, projectId, hostId, (line) => reports.push(line), undefined, lifetime, undefined, {
        observer: () => {
          throw new Error("No observer in memory");
        },
        checkMachine: async () => null,
        platform: "darwin",
        createHost: (options) => {
          const { createRuntime, output } = options;
          return createSessionHost({
            ...options,
            output: (receipt) => ({ ...output(receipt), runGit }),
            createRuntime(input) {
              const real = createRuntime(input);
              const simulated = f.options.createRuntime(input);
              return {
                ...simulated,
                pins: async (signal) => {
                  const value = await real.pins(signal);
                  Object.assign(f.pins, value);
                  return value;
                },
                start: async (spec) => {
                  started.push(spec.fence.runId);
                  const release = await input.runToken(spec.fence, new AbortController().signal);
                  const token = await release();
                  const url = spec.workspaceToolsUrl ?? expect.unreachable();
                  if (research) {
                    expect(await askWorkspace(url, token, "read_file", { path: "notes" })).toMatchObject({
                      result: { isError: false },
                    });
                    expect(
                      await askWorkspace(url, token, "write_file", { path: "notes", content: "changed" }),
                    ).toMatchObject({ error: { code: -32602 } });
                    expect(await askWorkspace(url, token, "run", { command: "pwd" })).toMatchObject({
                      error: { code: -32602 },
                    });
                  } else {
                    expect(await askWorkspace(url, token, "run", { command: write })).toMatchObject({
                      result: { isError: false },
                    });
                  }
                  const reply = typeof answer === "function" ? answer(token) : answer;
                  return {
                    close: async () => {},
                    interrupt: async () => {},
                    turn: async function* () {
                      yield {
                        type: "session.started",
                        nativeSessionId: "native",
                        cliVersion: (await real.pins()).cliVersion,
                      };
                      yield { type: "assistant.text", text: reply };
                      yield {
                        type: "usage",
                        inputTokens: 6742,
                        cachedTokens: 4346,
                        cacheWriteTokens: 2392,
                        outputTokens: 39,
                        quality: "exact",
                      };
                      yield { type: "turn.completed", stopReason: "end" };
                    },
                  };
                },
              };
            },
          });
        },
      }),
    );
  const calls = await open();
  let newest = calls;
  const launches = () => started.join("\n");
  const ready = await calls["session.provision.v1"](receipt);
  if (!release && version === undefined) expect(ready.variant, JSON.stringify(ready)).toBe("ready");
  cleanups.defer(async () => {
    const { runId } = fence;
    // The one that "crashed" lives on in this process. It only has to close its server.
    if (newest !== calls)
      await calls["session.teardown.v1"]({ projectId, assignmentId, runId, sessionId: "session", fence }).catch(
        () => {},
      );
    await newest["session.teardown.v1"]({ projectId, assignmentId, runId, sessionId: "session", fence });
    expect([e.boxes.size, e.networks.size]).toStrictEqual([0, 0]);
  });
  const host = join(data, projectId, "host");
  const list = (folder: string) => (existsSync(join(host, folder)) ? readdirSync(join(host, folder)) : []);
  /** Another start of the runner on the same machine. */
  const again = async () => {
    newest = await open();
  };
  return {
    again,
    e,
    setVersion,
    api,
    beside,
    calls,
    execution,
    files,
    host,
    hostId,
    launches,
    list,
    program,
    projectId,
    ready,
    reports,
    settings,
  };
}

const lost = { type: "turn_lost" };

describe("runner session", () => {
  beforeEach(() => {
    cleanups = new AsyncDisposableStack();
    cleanups.defer(closeSessionHostStandIns);
    memoryHttp();
    reproductionPrograms();
  });
  afterEach(() => cleanups.disposeAsync());

  // Why: even a program that calls unlisted tools directly must be unable to write or run a command.
  it("a research sandbox reads the pinned source on an internal network and seals only the brief", async () => {
    const body = {
      summary: "Read notes",
      questions: ["What comes next?"],
      directions: ["Trace reads", "Trace writes"],
    };
    const { calls, execution, files, host, e, projectId } = await run(JSON.stringify(body), {
      research: true,
    });
    const [box] = e.boxes.values();
    expect(box?.workspace).toBe("read_only_clone");
    expect(e.networks.size).toBe(1);
    expect([...e.boxes.values()].filter((other) => other.networkId === box?.networkId)).toHaveLength(1);
    expect(e.networks.get(box?.networkId ?? expect.unreachable())?.scope).toEqual({
      kind: "sandbox-network",
      projectId,
      runId: execution.fence.runId,
    });
    const turn = await calls["session.runTurn.v1"](execution);
    if (turn.variant !== "completed") expect.unreachable();
    const journal = JSON.parse(readFileSync(join(host, `${turn.journalRef}.json`), "utf8"));
    if (journal.answerDigest !== undefined) expect.unreachable();
    const kept = await files.get(projectId, journal.resultDigest);
    if (!kept.ok) expect.unreachable();
    expect(JSON.parse(Buffer.from(kept.value).toString()).body).toStrictEqual(body);
  });

  // The host must run the sealed bytes on the original commit after releasing the read-only agent.
  it("a sealed test yields an untrusted failure report only for its own traversal", async () => {
    const path = "tests/sum.test.mjs";
    const source =
      'import { test } from "node:test"; import { total } from "./sum.mjs";\ntest("sum", t => t.assert.strictEqual(total([1, 2]), 3));';
    const { calls, execution, host, hostId, projectId } = await run(JSON.stringify({ path, source }), {
      research: true,
      reproduce: true,
    });
    const result = await calls["session.runTurn.v1"](execution);
    if (result.variant !== "completed") expect.unreachable();
    const { resultDigest } = JSON.parse(readFileSync(join(host, `${result.journalRef}.json`), "utf8"));
    const {
      fence,
      logicalTurn: { assignmentId },
    } = execution;
    await calls["session.teardown.v1"]({ projectId, assignmentId, runId: fence.runId, sessionId: "session", fence });
    const itemId = "item";
    if (!(validateItemId(itemId) && validateDigest(resultDigest))) expect.unreachable();
    const request = { projectId, itemId, hostId, repository: "sample", traversalId: "traversal", resultDigest };
    const reproduce = calls["session.reproduce.v1"];
    expect((await reproduce({ ...request, traversalId: "old" })).outcome).toStrictEqual({
      variant: "refused",
      reason: "invalid_test",
    });
    // An outage says nothing about the test. Retry the read before running untrusted code.
    const failRead = async () => {
      throw new Error("temporary");
    };
    const pause = spyOn(timers, "setTimeout").mockImplementation(
      async <T = void>(_delay?: number, value?: T): Promise<T> => value as T,
    );
    cleanups.defer(() => {
      pause.mockRestore();
    });
    const outage = spyOn(nodeArtifactFileSystem, "open").mockImplementation(failRead);
    try {
      expect((await reproduce(request)).outcome).toStrictEqual({ variant: "refused", reason: "unavailable" });
    } finally {
      outage.mockRestore();
    }
    const open = nodeArtifactFileSystem.open;
    let attempt = 0;
    const retry = spyOn(nodeArtifactFileSystem, "open").mockImplementation((...args) =>
      ++attempt === 1 ? failRead() : open(...args),
    );
    cleanups.defer(() => {
      retry.mockRestore();
    });
    const { outcome } = await reproduce(request);
    if (outcome.variant !== "red") expect.unreachable();
    expect([outcome.path, outcome.name, outcome.line, outcome.testDigest]).toStrictEqual([
      path,
      "sum",
      2,
      digestBytes(Buffer.from(source)),
    ]);
  });

  // The line must exist in the pinned file. A final newline does not add another line.
  for (const line of [1, 2])
    it(`research report citing notes line ${line}`, async () => {
      const body = {
        findings: "Sample",
        references: [{ path: "notes", line }],
        unverified: "None",
        recommendations: "Read notes",
        followUps: "None",
      };
      const { calls, execution, files, host, projectId } = await run(JSON.stringify(body), {
        research: true,
        report: true,
      });
      const turn = calls["session.runTurn.v1"](execution);
      if (line === 2) {
        await expect(turn).rejects.toMatchObject({ type: "turn_lost" });
        expect(
          JSON.stringify(
            readdirSync(host)
              .filter((n) => n.endsWith(".json"))
              .map((n) => readFileSync(join(host, n), "utf8")),
          ),
        ).toMatch(/invalid_report/);
        return;
      }
      const done = await turn;
      if (done.variant !== "completed") expect.unreachable();
      const journal = JSON.parse(readFileSync(join(host, `${done.journalRef}.json`), "utf8"));
      const file = await files.get(projectId, journal.resultDigest);
      if (!file.ok) expect.unreachable();
      expect(JSON.parse(Buffer.from(file.value).toString()).body).toStrictEqual(body);
    });

  // Why: the worker reads the change from the file store and the commit from the mirror, and nothing else tells it.
  it("a finished turn leaves its commit, its summary and its diff where the worker reads them", async () => {
    const conversations: unknown[] = [];
    const { calls, execution, files, host, list, projectId, reports } = await run("finished", {
      recordConversation: async (question) => {
        conversations.push(question);
        return true;
      },
    });
    const result = await calls["session.runTurn.v1"](execution);
    if (!(result.variant === "completed" && result.wipCommit)) expect.unreachable();
    expect(conversations).toMatchObject([
      { execution: { logicalTurn: execution.logicalTurn, fence: execution.fence }, decision: "started" },
    ]);
    const { summaryDigest, handoffs } = JSON.parse(readFileSync(join(host, `${result.journalRef}.json`), "utf8"));
    expect(handoffs.questions).toMatchObject([{ result: "done", revision: result.wipCommit, handoff: shortHandoff }]);
    const summary = await files.get(projectId, summaryDigest);
    if (!summary.ok) expect.unreachable();
    const { diffDigest, headRevision } = JSON.parse(Buffer.from(summary.value).toString());
    expect(headRevision).toBe(result.wipCommit);
    const diff = await files.get(projectId, diffDigest);
    if (!(diff.ok && Buffer.from(diff.value).includes("done.txt"))) expect.unreachable();
    const mirror = join(host, `${result.journalRef}.git`);
    expect(answerGit(mirror, "cat-file", "-t", result.wipCommit)).toBe("commit");
    // The count was sent, so no copy of it waits here.
    const waiting = readdirSync(join(host, "usage"), { recursive: true, withFileTypes: true });
    expect(waiting.filter((entry) => entry.isFile())).toStrictEqual([]);
    expect(list("quarantine")).toStrictEqual([]);
    expect(reports).toStrictEqual([
      `Run run-1, attempt attempt-1, program ${handoffs.programStart} tool inventory: ${JSON.stringify([
        "mcp__sandbox__read_file",
        "mcp__sandbox__write_file",
        "mcp__sandbox__edit_file",
        "mcp__sandbox__search",
        "mcp__sandbox__run",
        "mcp__sandbox__handoff",
      ])}`,
      "Session host: short_question_answered lean_look no",
    ]);
  });

  // Why: two agents of a project share the host, its proxy and its login. Neither may see, stop or remove the other.
  it("two agents work in their own sandboxes at the same time, and the end of one leaves the other", async () => {
    const { beside, calls, execution, e, list, reports } = await run("finished");
    const boxes = () => [...e.boxes.keys()];
    const start = async (n: number) => {
      const next = await beside(n);
      const ready = await calls["session.provision.v1"](next.receipt);
      expect(ready.variant, JSON.stringify(ready)).toBe("ready");
      const both = boxes();
      if (both.length !== 2) expect.unreachable();
      expect(new Set([...e.boxes.values()].map(({ networkId }) => networkId)).size).toBe(2);
      expect(new Set([...e.boxes.values()].map(({ scope }) => e.folder(scope))).size).toBe(2);
      return next;
    };
    const first = boxes();
    await calls["session.teardown.v1"]((await start(2)).scope);
    expect(boxes()).toStrictEqual(first);
    const third = await start(3);
    const results = await Promise.all([execution, third.execution].map((each) => calls["session.runTurn.v1"](each)));
    expect<unknown>(results.map((result) => [result.variant, result.fence.runId])).toStrictEqual([
      ["completed", "run-1"],
      ["completed", "run-3"],
    ]);
    expect(boxes()).toStrictEqual([]);
    expect(list("quarantine")).toStrictEqual([]);
    expect(reports.toSorted()).toStrictEqual([
      expect.stringMatching(/^Run run-1, attempt attempt-1, program [0-9a-f-]{36} tool inventory: /),
      expect.stringMatching(/^Run run-3, attempt attempt-3, program [0-9a-f-]{36} tool inventory: /),
      "Session host: short_question_answered lean_look no",
      "Session host: short_question_answered lean_look no",
    ]);
  });

  // Why: the owner confirms the move while the factory runs, what they confirmed has
  // to run there, and a ticket must never change its place halfway.
  it("the ticket after the owner's move to the Mac runs its commands there, and the open one stays in its sandbox", async () => {
    let store: ReturnType<typeof memoryRepositories> | undefined;
    const owner = {
      kind: "client",
      actor: { instanceId: "local", kind: "human", actorId: "owner" },
      principalScopeId: "owner",
      clientId: "desk",
      accountId: "owner",
      sessionId: "login",
      origin: "human",
      verifiedOwnerChannel: true,
      channel: "cli",
    } as const satisfies ClientPrincipal;
    const opened: string[] = [];
    const commands: string[][] = [];
    const machineHost = spyOn(machines, "machineHost").mockImplementation(({ readable }) => ({
      async open({ workspace }) {
        opened.push(...(readable ?? []));
        return {
          containerId: "on-the-mac",
          runtime: {
            async exec(_id, _scope, { argv }) {
              commands.push([...argv]);
              if (argv.at(-1) !== write) return gitAnswer(workspace, argv) ?? execAnswer();
              putFile(join(workspace, "done.txt"), "finished");
              answerGit(workspace, "commit", "-m", "finished");
              return execAnswer();
            },
            stop: async () => ok(exited),
            endAll: async () => true,
            usage: async () => undefined,
          },
        };
      },
      end: async () => true,
    }));
    cleanups.defer(() => machineHost.mockRestore());
    const { again, beside, calls, execution, e, projectId, settings } = await run("finished", {
      async place({ projectId, itemId }) {
        const scope = await store?.database.resolveScope(owner.actor, projectId);
        return scope?.ok ? ((await readTicketPlace(scope.value, itemId)) ?? null) : null;
      },
      pendingSplit: async () => ({ missing: [] }),
      roundScope: async () => null,
      extra(home) {
        writeFileSync(join(home, "proxy.id"), "proxy");
        writeFileSync(join(home, "proxy.port"), "9123");
        return {
          FACTORY_HOME: home,
          FACTORY_ALLOWED_HOSTS: "registry.example",
          FACTORY_PROXY_ID_FILE: join(home, "proxy.id"),
          FACTORY_PROXY_PORT_FILE: join(home, "proxy.port"),
          FACTORY_PROXY_SETTINGS: join(home, "proxy.json"),
        };
      },
    });
    const sandboxes = [...e.boxes.keys()];
    expect(sandboxes).toHaveLength(1);

    const project = openMemoryProject(projectId);
    setUpMemoryProject(
      project,
      "owner",
      JSON.parse(
        readFileSync(
          new URL("../packages/contracts/fixtures/valid/settings/SettingsSnapshotResult/machine.json", import.meta.url),
          "utf8",
        ),
      ).value,
    );
    project.intakes.set("item", {} as never);
    const repositories = memoryRepositories("owner", project, []);
    repositories.grant(1);
    repositories.grantInstance();
    const { database, directory } = repositories;
    store = repositories;
    const commandId = "move";
    if (!validateCommandId(commandId)) expect.unreachable();
    const wish = {
      projectId,
      commandId,
      place: "machine" as const,
      readable: ["/opt/jdk"],
      commands: { test: "make test" },
    };
    const file = async () => ({ projectId, environment: undefined, npmRegistry: false });
    let words = "";
    /** One call of the terminal command, first to read the words and then with their digest. */
    const move = (yes?: string) =>
      switchPlace(
        database,
        directory,
        owner,
        wish,
        async (change) => {
          const terminal = {
            isTTY: false,
            write: (text: string) => {
              words = text;
            },
            readHidden: async () => expect.unreachable("no terminal"),
          };
          const proof = await proveProjectChange(change, database, {}, { approvalCode: false, yes }, terminal);
          return { proof, approvalCode: false };
        },
        file,
        { platform: "darwin", exists: () => true },
      );
    await expect(move()).rejects.toThrow(/--command-id move --yes/);
    expect(words).toContain('test: "make test"');
    await move(/Digest: (\S+)/.exec(words)?.[1]);

    const next = await beside(2, "later", true);
    const ready = await calls["session.provision.v1"](next.receipt);
    expect(ready.variant, JSON.stringify(ready)).toBe("ready");
    expect([...e.boxes.keys()]).toStrictEqual(sandboxes);
    expect((await calls["session.runTurn.v1"](next.execution)).variant).toBe("completed");
    expect(opened).toContain("/opt/jdk");
    expect(commands.map((argv) => argv.at(-1))).toContain(write);
    expect(commands.some((argv) => argv.includes("make test"))).toBe(true);

    const before = commands.length;
    expect((await calls["session.runTurn.v1"](execution)).variant).toBe("completed");
    expect(commands).toHaveLength(before);

    // A crash leaves a run on the Mac with its access to the internet. The next start ends both.
    const grants = () => JSON.parse(readFileSync(settings.proxy?.settingsFile ?? expect.unreachable(), "utf8")).runs;
    await calls["session.teardown.v1"](next.scope);
    const cut = await beside(3, "crashed", true);
    expect((await calls["session.provision.v1"](cut.receipt)).variant).toBe("ready");
    expect(grants()).not.toStrictEqual([]);
    await again();
    expect(grants()).toStrictEqual([]);
  });

  // Why: the runner has no secret store, so these are all the values it can look for. One that is not looked for leaves.
  for (const [name, value] of [
    ["the run's token", (token: string) => token],
    ["the digest of the run's token", (token: string) => digestBytes(Buffer.from(token)).slice(7)],
    ["the runner's key", () => KEY],
    ["the account's address", () => ACCOUNT],
    ["the other provider's address", () => secondAccount.toUpperCase()],
  ] as const)
    it(`an answer with ${name} is withheld`, async () => {
      const canary = "withheld-transcript";
      const { calls, execution, host, list, reports } = await run((token) => `${canary} ${value(token)}`);
      await expect(calls["session.runTurn.v1"](execution)).rejects.toMatchObject({ type: "turn_lost" });
      for (const file of readdirSync(host, { recursive: true, withFileTypes: true })) {
        if (file.isFile()) if (readFileSync(join(file.parentPath, file.name)).includes(canary)) expect.unreachable();
      }
      expect(list("quarantine")).toStrictEqual([]);
      expect(list("outputs")).toStrictEqual([]);
      const [inventory, ...diagnostics] = reports;
      expect(inventory).toMatch(/^Run run-1, attempt attempt-1, program [0-9a-f-]{36} tool inventory: /);
      expect(inventory).not.toContain(canary);
      expect(diagnostics).toStrictEqual([
        "Session host: protected_value_shown. The agent had a value that no output may contain. The turn failed",
        "Output of run run-1 was withheld: exact_match",
      ]);
    });

  // Why: a turn that another attempt took over, or a request with another batch or content than the reserved one, would
  // run work that nobody asked this attempt to do.
  it("only the turn that is stored for this attempt starts", async () => {
    const over = async () => {
      throw new StorageRefusal("attempt_superseded");
    };
    for (const change of [
      { turn: over },
      { turn: async (asked: TurnExecution) => ({ ...asked, batchId: "reserved" }) },
      { turn: async (asked: TurnExecution) => ({ ...asked, objectiveRef: "reserved" }) },
    ]) {
      const { calls, execution, launches } = await run("finished", change);
      await expect(calls["session.runTurn.v1"](execution)).rejects.toMatchObject(lost);
      expect(launches()).toBe("");
    }
  });

  // Why: a host that can't ask whether its run is the live one must not start the agent.
  it("no turn starts while the API does not answer", async () => {
    const { api, calls, execution, launches } = await run("finished");
    await api.close();
    await expect(calls["session.runTurn.v1"](execution)).rejects.toMatchObject(lost);
    expect(launches()).toBe("");
  });

  // Why: the program updates itself, and only the version that was released is known to be closed.
  it("a program that changed since the release does not start, and the owner is told what to do", async () => {
    const updated = await run("finished");
    appendFileSync(updated.program, "// newer\n");
    await expect(updated.calls["session.runTurn.v1"](updated.execution)).rejects.toMatchObject(lost);
    // A small program that starts the real one stays the same file when the real one is updated.
    const behind = await run("finished", { programVersion: "2.1.355" });
    behind.setVersion("2.1.357");
    await expect(behind.calls["session.runTurn.v1"](behind.execution)).rejects.toMatchObject(lost);
    const released = await run("finished", { release: "another version" });
    const older = await run("finished", { version: "2.1.355" });
    for (const { ready } of [released, older])
      if (!(ready.variant === "provision_failed" && ready.failingCheck === "program_changed")) expect.unreachable();
    for (const { launches, reports } of [updated, behind, released, older]) {
      expect(launches()).toBe("");
      expect(reports.join()).toMatch(/Start the factory again/);
    }
  });

  // Why: Docker lets the runner use one image. A crash before an update of the image would end every later start.
  it("what a crash left is removed also after the sandbox image was updated", async () => {
    const { again, e, host } = await run("finished");
    const left = join(host, readdirSync(host).find((name) => name.startsWith("active-")) ?? expect.unreachable());
    const marker = JSON.parse(readFileSync(left, "utf8"));
    if (marker.folders !== "made") expect.unreachable();
    writeFileSync(left, JSON.stringify({ ...marker, image: `sandbox-base@sha256:${"0".repeat(64)}` }));
    const create = e.runtime.createSandbox;
    e.runtime.createSandbox = async (spec) => {
      expect(spec.image).toBe(`sandbox-base@sha256:${"a".repeat(64)}`);
      return create(spec);
    };
    await again();
    expect(e.made).toContain("empty-folders");
    if (existsSync(left)) expect.unreachable();
  });
});

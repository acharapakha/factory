// Run with node --test scripts/runner-session.live.ts after building sandbox-base:local. It needs Docker.
import { afterEach, expect, mock, onTestFinished, spyOn, test } from "bun:test";
import "./runner-reproduction.live.ts";
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { parseHostSettings, parseRunnerConfig } from "../apps/runner/src/bindings/runner.ts";
import { openSessionHost } from "../apps/runner/src/bindings/session.ts";
import { ACCOUNT, KEY, machine } from "../apps/runner/tests/machine.ts";
import { fsArtifactStore, nodeArtifactFileSystem } from "../packages/connectors/artifacts-fs/src/index.ts";
import { claudeRuntime } from "../packages/connectors/runtime-claude/src/index.ts";
import { canonicalJson, digestBytes, type JsonValue } from "../packages/contracts/src/digest.ts";
import {
  type LaunchContent,
  registerActivities,
  type SessionAssembly,
  type TurnContent,
  type TurnExecution,
  validateDigest,
  validateFence,
  validateItemId,
  validateLogicalTurn,
} from "../packages/contracts/src/index.ts";
import { SERVED_TOOLS } from "../packages/features/projects/src/api/index.ts";
import { WORKSPACE_TOOL_NAMES } from "../packages/features/session/src/activities/host/index.ts";
import { type HostQuestions, serveHostQuestions } from "../packages/features/session/src/api/index.ts";
import { StorageRefusal } from "../packages/platform-db/src/index.ts";

afterEach(() => {
  mock.restore();
});

const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8" }).trim();
const socket =
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: This live proof uses the Docker endpoint of its caller.
  process.env.DOCKER_HOST?.replace(/^unix:\/\//, "") ??
  (process.platform === "darwin" ? join(homedir(), ".orbstack/run/docker.sock") : "/var/run/docker.sock");
const secondAccount = "other@example.invalid";
const json = (value: object): JsonValue => JSON.parse(JSON.stringify(value));

/** One run with stored content and an API that says the run is live, on real containers. */
async function run(
  says: string,
  {
    release,
    research = false,
    report = false,
    reproduce = false,
    version,
    programVersion,
    ...change
  }: Partial<HostQuestions> & {
    release?: string;
    research?: boolean;
    report?: boolean;
    reproduce?: boolean;
    version?: string;
    programVersion?: string;
  } = {},
) {
  // Hooks run in the order they are added. The teardown writes to the folder that machine() removes, so it goes first.
  let teardown = async () => {};
  onTestFinished(() => teardown());
  const { env, data, home } = machine({ says, research, ...(programVersion && { version: programVersion }) });
  writeFileSync(join(home, "account"), `claude: ${ACCOUNT}\ncodex: ${secondAccount}\n`);
  const program = env.FACTORY_CLAUDE_PROGRAM ?? "";
  // An image can have another ID than the digest it is named by.
  const named = docker("image", "inspect", "sandbox-base:local", "--format", "{{index .RepoDigests 0}}");
  const image = named.slice(named.indexOf("@") + 1);
  const source = join(data, "sources", env.FACTORY_PROJECTS ?? "", "sample");
  mkdirSync(source);
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.invalid", ...args], {
      cwd: source,
      env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
      encoding: "utf8",
    }).trim();
  git("init", "--template=", "--initial-branch=main");
  if (research) {
    writeFileSync(join(source, "notes"), "sample");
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
  const beside = async (n: number) => {
    const own = { assignmentId: `assignment-${n}`, sessionId: `session-${n}`, runId: `run-${n}` };
    const other = { runId: own.runId, attemptId: `attempt-${n}`, generation: 1 };
    const turn = { ...logicalTurn, assignmentId: own.assignmentId };
    if (!(validateFence(other) && validateLogicalTurn(turn))) expect.unreachable();
    const work: TurnExecution = { ...execution, logicalTurn: turn, fence: other };
    others.set(other.runId, work);
    const pinned = await put({ ...assembly, ...own, attemptId: other.attemptId });
    const scope = { projectId, assignmentId: turn.assignmentId, runId: other.runId, sessionId: own.sessionId };
    return {
      execution: work,
      receipt: { ...receipt, ...own, ...other, assignmentId: turn.assignmentId, assemblyDigest: pinned },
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
    ...change,
  };
  const api = await serveHostQuestions(new Map([[projectId, questions]]), KEY);
  onTestFinished(() => api.close());
  const reports: string[] = [];
  const settings = parseHostSettings({
    ...env,
    FACTORY_DOCKER_SOCKET: socket,
    FACTORY_RUNNER_URL: api.url,
    FACTORY_SANDBOX_IMAGE: named,
  });
  const open = async () =>
    registerActivities(await openSessionHost(settings, projectId, hostId, (line) => reports.push(line)));
  const calls = await open();
  let newest = calls;
  const launches = () => (existsSync(join(home, "launches")) ? readFileSync(join(home, "launches"), "utf8") : "");
  const ready = await calls["session.provision.v1"](receipt);
  if (!release && version === undefined) expect(ready.variant, JSON.stringify(ready)).toBe("ready");
  teardown = async () => {
    const { runId } = fence;
    // The one that "crashed" lives on in this process. It only has to close its server.
    if (newest !== calls)
      await calls["session.teardown.v1"]({ projectId, assignmentId, runId, sessionId: "session", fence }).catch(
        () => {},
      );
    await newest["session.teardown.v1"]({ projectId, assignmentId, runId, sessionId: "session", fence });
    expect(docker("ps", "-aq", "--filter", `label=factory.instance=factory-${hostId}`)).toBe("");
  };
  const host = join(data, projectId, "host");
  const list = (folder: string) => (existsSync(join(host, folder)) ? readdirSync(join(host, folder)) : []);
  /** Another start of the runner on the same machine. */
  const again = async () => {
    newest = await open();
  };
  return {
    again,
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
  };
}

// Why: even a program that calls unlisted tools directly must be unable to write or run a command.
test("a research sandbox reads the pinned source on an internal network and seals only the brief", async () => {
  const body = { summary: "Read notes", questions: ["What comes next?"], directions: ["Trace reads", "Trace writes"] };
  const { calls, execution, files, host, hostId, projectId } = await run(JSON.stringify(JSON.stringify(body)), {
    research: true,
  });
  const id = docker("ps", "-q", "--filter", `label=factory.instance=factory-${hostId}`);
  expect(
    docker("inspect", id, "--format", '{{range .Mounts}}{{if eq .Destination "/workspace"}}{{.RW}}{{end}}{{end}}'),
  ).toBe("false");
  const network = docker("inspect", id, "--format", "{{.HostConfig.NetworkMode}}");
  expect(docker("network", "inspect", network, "--format", "{{.Internal}} {{len .Containers}}")).toBe("true 1");
  const turn = await calls["session.runTurn.v1"](execution);
  if (turn.variant !== "completed") expect.unreachable();
  const journal = JSON.parse(readFileSync(join(host, `${turn.journalRef}.json`), "utf8"));
  if (journal.answerDigest !== undefined) expect.unreachable();
  const kept = await files.get(projectId, journal.resultDigest);
  if (!kept.ok) expect.unreachable();
  expect(JSON.parse(Buffer.from(kept.value).toString()).body).toStrictEqual(body);
});

// The host must run the sealed bytes on the original commit after releasing the read-only agent.
test("a sealed test yields an untrusted failure report only for its own traversal", async () => {
  const path = "tests/sum.test.mjs";
  const source =
    'import { test } from "node:test"; import { total } from "./sum.mjs";\ntest("sum", t => t.assert.strictEqual(total([1, 2]), 3));';
  const { calls, execution, host, hostId, projectId } = await run(JSON.stringify(JSON.stringify({ path, source })), {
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
  const outage = spyOn(nodeArtifactFileSystem, "open").mockImplementation(failRead);
  expect((await reproduce(request)).outcome).toStrictEqual({ variant: "refused", reason: "unavailable" });
  outage.mockRestore();
  spyOn(nodeArtifactFileSystem, "open").mockImplementation(failRead);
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
  test(`research report citing notes line ${line}`, async () => {
    const body = {
      findings: "Sample",
      references: [{ path: "notes", line }],
      unverified: "None",
      recommendations: "Read notes",
      followUps: "None",
    };
    const { calls, execution, files, host, projectId } = await run(JSON.stringify(JSON.stringify(body)), {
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
test("a finished turn leaves its commit, its summary and its diff where the worker reads them", async () => {
  const { calls, execution, files, host, list, projectId, reports } = await run('"finished"');
  const result = await calls["session.runTurn.v1"](execution);
  if (!(result.variant === "completed" && result.wipCommit)) expect.unreachable();
  const { summaryDigest } = JSON.parse(readFileSync(join(host, `${result.journalRef}.json`), "utf8"));
  const summary = await files.get(projectId, summaryDigest);
  if (!summary.ok) expect.unreachable();
  const { diffDigest, headRevision } = JSON.parse(Buffer.from(summary.value).toString());
  expect(headRevision).toBe(result.wipCommit);
  const diff = await files.get(projectId, diffDigest);
  if (!(diff.ok && Buffer.from(diff.value).includes("done.txt"))) expect.unreachable();
  const mirror = join(host, `${result.journalRef}.git`);
  expect(execFileSync("git", ["-C", mirror, "cat-file", "-t", result.wipCommit]).toString().trim()).toBe("commit");
  // The count was sent, so no copy of it waits here.
  const waiting = readdirSync(join(host, "usage"), { recursive: true, withFileTypes: true });
  expect(waiting.filter((entry) => entry.isFile())).toStrictEqual([]);
  expect(list("quarantine")).toStrictEqual([]);
  expect(reports).toStrictEqual([]);
});

// Why: two agents of a project share the host, its proxy and its login. Neither may see, stop or remove the other.
test("two agents work in their own sandboxes at the same time, and the end of one leaves the other", async () => {
  const { beside, calls, execution, hostId, list, reports } = await run('"finished"');
  const boxes = () => docker("ps", "-q", "--filter", `label=factory.instance=factory-${hostId}`).split("\n");
  const start = async (n: number) => {
    const next = await beside(n);
    const ready = await calls["session.provision.v1"](next.receipt);
    expect(ready.variant, JSON.stringify(ready)).toBe("ready");
    const both = boxes();
    if (both.length !== 2) expect.unreachable();
    for (const what of [
      "{{.HostConfig.NetworkMode}}",
      '{{range .Mounts}}{{if eq .Destination "/workspace"}}{{.Source}}{{end}}{{end}}',
    ])
      expect(new Set(both.map((id) => docker("inspect", id, "--format", what))).size, what).toBe(2);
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
  expect(boxes()).toStrictEqual([""]);
  expect(list("quarantine")).toStrictEqual([]);
  expect(reports).toStrictEqual([]);
});

// Why: the runner has no secret store, so these are all the values it can look for. One that is not looked for leaves.
for (const [name, says] of [
  ["the run's token", "token"],
  ["the digest of the run's token", 'createHash("sha256").update(token).digest("hex")'],
  ["the runner's key", JSON.stringify(KEY)],
  ["the account's address", JSON.stringify(ACCOUNT)],
  ["the other provider's address", JSON.stringify(secondAccount.toUpperCase())],
] as const)
  test(`an answer with ${name} is withheld`, async () => {
    const canary = "withheld-transcript";
    const { calls, execution, host, list, reports } = await run(`"${canary} " + ${says}`);
    await expect(calls["session.runTurn.v1"](execution)).rejects.toMatchObject({ type: "turn_lost" });
    for (const file of readdirSync(host, { recursive: true, withFileTypes: true })) {
      if (file.isFile()) if (readFileSync(join(file.parentPath, file.name)).includes(canary)) expect.unreachable();
    }
    expect(list("quarantine")).toStrictEqual([]);
    expect(list("outputs")).toStrictEqual([]);
    expect(reports).toStrictEqual([
      "Session host: protected_value_shown. The agent had a value that no output may contain. The turn failed",
      "Output of run run-1 was withheld: exact_match",
    ]);
  });

const lost = { type: "turn_lost" };

// Why: a turn that another attempt took over, or a request with another batch or content than the reserved one, would
// run work that nobody asked this attempt to do.
test("only the turn that is stored for this attempt starts", async () => {
  const over = async () => {
    throw new StorageRefusal("attempt_superseded");
  };
  for (const change of [
    { turn: over },
    { turn: async (asked: TurnExecution) => ({ ...asked, batchId: "reserved" }) },
    { turn: async (asked: TurnExecution) => ({ ...asked, objectiveRef: "reserved" }) },
  ]) {
    const { calls, execution, launches } = await run('"finished"', change);
    await expect(calls["session.runTurn.v1"](execution)).rejects.toMatchObject(lost);
    expect(launches()).toBe("");
  }
});

// Why: a host that can't ask whether its run is the live one must not start the agent.
test("no turn starts while the API does not answer", async () => {
  const { api, calls, execution, launches } = await run('"finished"');
  await api.close();
  await expect(calls["session.runTurn.v1"](execution)).rejects.toMatchObject(lost);
  expect(launches()).toBe("");
});

// Why: the program updates itself, and only the version that was released is known to be closed.
test("a program that changed since the release does not start, and the owner is told what to do", async () => {
  const updated = await run('"finished"');
  appendFileSync(updated.program, "// newer\n");
  await expect(updated.calls["session.runTurn.v1"](updated.execution)).rejects.toMatchObject(lost);
  // A small program that starts the real one stays the same file when the real one is updated.
  const behind = await run('"finished"', { programVersion: "2.1.355" });
  writeFileSync(join(dirname(behind.program), "control.json"), JSON.stringify({ version: "2.1.357", leaks: [] }));
  await expect(behind.calls["session.runTurn.v1"](behind.execution)).rejects.toMatchObject(lost);
  const released = await run('"finished"', { release: "another version" });
  const older = await run('"finished"', { version: "2.1.355" });
  for (const { ready } of [released, older])
    if (!(ready.variant === "provision_failed" && ready.failingCheck === "program_changed")) expect.unreachable();
  for (const { launches, reports } of [updated, behind, released, older]) {
    expect(launches()).toBe("");
    expect(reports.join()).toMatch(/Start the factory again/);
  }
});

// Why: Docker lets the runner use one image. A crash before an update of the image would end every later start.
test("what a crash left is removed also after the sandbox image was updated", async () => {
  const { again, host } = await run('"finished"');
  const left = join(host, readdirSync(host).find((name) => name.startsWith("active-")) ?? expect.unreachable());
  const marker = JSON.parse(readFileSync(left, "utf8"));
  if (marker.folders !== "made") expect.unreachable();
  writeFileSync(left, JSON.stringify({ ...marker, image: `sandbox-base@sha256:${"0".repeat(64)}` }));
  await again();
  if (existsSync(left)) expect.unreachable();
});

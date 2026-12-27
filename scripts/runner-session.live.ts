// Run with node --test scripts/runner-session.live.ts after building sandbox-base:local. It needs Docker.
import "./runner-reproduction.live.ts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { type TestContext, test } from "node:test";
import {
  hostRegistrations,
  parseHostSettings,
  parseRunnerConfig,
  runRunner,
} from "../apps/runner/src/bindings/runner.ts";
import { openSessionHost } from "../apps/runner/src/bindings/session.ts";
import { ACCOUNT, KEY, machine, PROJECT, runnerAnswers } from "../apps/runner/tests/machine.ts";
import { fsArtifactStore, nodeArtifactFileSystem } from "../packages/connectors/artifacts-fs/src/index.ts";
import { claudeRuntime } from "../packages/connectors/runtime-claude/src/index.ts";
import { canonicalJson, digestBytes, type JsonValue } from "../packages/contracts/src/digest.ts";
import {
  type ActivityHandler,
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

const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8" }).trim();
const socket =
  process.env.DOCKER_HOST?.replace(/^unix:\/\//, "") ??
  (process.platform === "darwin" ? join(homedir(), ".orbstack/run/docker.sock") : "/var/run/docker.sock");
const secondAccount = "other@example.invalid";
const json = (value: object): JsonValue => JSON.parse(JSON.stringify(value));

/** One run with stored content and an API that says the run is live, on real containers. */
async function run(
  t: TestContext,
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
  const { env, data, home } = machine(t, { says, research, ...(programVersion && { version: programVersion }) });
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
  assert.ok(validateFence(fence) && validateItemId(itemId) && validateDigest(image));
  const { projectIds, hostId } = parseRunnerConfig({ ...env, FACTORY_HOST_ID: `live-${crypto.randomUUID()}` });
  const [projectId] = projectIds;
  assert.ok(projectId);
  const logicalTurn = { projectId, assignmentId: "assignment", logicalTurnSeq: 1 };
  assert.ok(validateLogicalTurn(logicalTurn));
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
    checkFolder: home,
    runToken: async () => assert.fail("only reading the release"),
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
    assert.ok(kept.ok);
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
  const questions: HostQuestions = {
    binding: async () => "bound",
    original: async () => ({ batchId: execution.batchId, turnContentDigest: execution.turnContentDigest }),
    policy: async () => ({
      protectedPaths: [".github/**"],
      labels: { untrusted: true, sensitive: false, uSources: ["ticket"], sSources: [] },
      branch: "factory/item",
    }),
    turn: async () => execution,
    staged: async () => [],
    ended: async () => [],
    open: async () => false,
    used: async () => true,
    ...change,
  };
  const api = await serveHostQuestions(new Map([[projectId, questions]]), KEY);
  t.after(() => api.close());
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
  if (!release && version === undefined) assert.equal(ready.variant, "ready", JSON.stringify(ready));
  t.after(async () => {
    const { runId } = fence;
    // The one that "crashed" lives on in this process. It only has to close its server.
    if (newest !== calls)
      await calls["session.teardown.v1"]({ projectId, assignmentId, runId, sessionId: "session", fence }).catch(
        () => {},
      );
    await newest["session.teardown.v1"]({ projectId, assignmentId, runId, sessionId: "session", fence });
    assert.equal(docker("ps", "-aq", "--filter", `label=factory.instance=factory-${hostId}`), "");
  });
  const host = join(data, projectId, "host");
  const list = (folder: string) => (existsSync(join(host, folder)) ? readdirSync(join(host, folder)) : []);
  /** Another start of the runner on the same machine. */
  const again = async () => {
    newest = await open();
  };
  return { again, api, calls, execution, files, host, hostId, launches, list, program, projectId, ready, reports };
}

// Why: even a program that calls unlisted tools directly must be unable to write or run a command.
test("a research sandbox reads the pinned source on an internal network and seals only the brief", async (t) => {
  const body = { summary: "Read notes", questions: ["What comes next?"], directions: ["Trace reads", "Trace writes"] };
  const { calls, execution, files, host, hostId, projectId } = await run(t, JSON.stringify(JSON.stringify(body)), {
    research: true,
  });
  const id = docker("ps", "-q", "--filter", `label=factory.instance=factory-${hostId}`);
  assert.equal(
    docker("inspect", id, "--format", '{{range .Mounts}}{{if eq .Destination "/workspace"}}{{.RW}}{{end}}{{end}}'),
    "false",
  );
  const network = docker("inspect", id, "--format", "{{.HostConfig.NetworkMode}}");
  assert.equal(docker("network", "inspect", network, "--format", "{{.Internal}} {{len .Containers}}"), "true 1");
  const turn = await calls["session.runTurn.v1"](execution);
  assert.equal(turn.variant, "completed");
  const journal = JSON.parse(readFileSync(join(host, `${turn.journalRef}.json`), "utf8"));
  assert.equal(journal.answerDigest, undefined);
  const kept = await files.get(projectId, journal.resultDigest);
  assert.ok(kept.ok);
  assert.deepEqual(JSON.parse(Buffer.from(kept.value).toString()).body, body);
});

// The host must run the sealed bytes on the original commit after releasing the read-only agent.
test("a sealed test yields an untrusted failure report only for its own traversal", async (t) => {
  const path = "tests/sum.test.mjs";
  const source =
    'import { test } from "node:test"; import { total } from "./sum.mjs";\ntest("sum", t => t.assert.strictEqual(total([1, 2]), 3));';
  const { calls, execution, host, hostId, projectId } = await run(t, JSON.stringify(JSON.stringify({ path, source })), {
    research: true,
    reproduce: true,
  });
  const result = await calls["session.runTurn.v1"](execution);
  assert.equal(result.variant, "completed");
  const { resultDigest } = JSON.parse(readFileSync(join(host, `${result.journalRef}.json`), "utf8"));
  const {
    fence,
    logicalTurn: { assignmentId },
  } = execution;
  await calls["session.teardown.v1"]({ projectId, assignmentId, runId: fence.runId, sessionId: "session", fence });
  const itemId = "item";
  assert.ok(validateItemId(itemId) && validateDigest(resultDigest));
  const request = { projectId, itemId, hostId, repository: "sample", traversalId: "traversal", resultDigest };
  const reproduce = calls["session.reproduce.v1"];
  assert.deepEqual((await reproduce({ ...request, traversalId: "old" })).outcome, {
    variant: "refused",
    reason: "invalid_test",
  });
  // An outage says nothing about the test. Retry the read before running untrusted code.
  const failRead = async () => {
    throw new Error("temporary");
  };
  const outage = t.mock.method(nodeArtifactFileSystem, "open", failRead);
  assert.deepEqual((await reproduce(request)).outcome, { variant: "refused", reason: "unavailable" });
  outage.mock.restore();
  t.mock.method(nodeArtifactFileSystem, "open", failRead, { times: 1 });
  const { outcome } = await reproduce(request);
  assert.equal(outcome.variant, "red");
  assert.deepEqual(
    [outcome.path, outcome.name, outcome.line, outcome.testDigest],
    [path, "sum", 2, digestBytes(Buffer.from(source))],
  );
});

// The line must exist in the pinned file. A final newline does not add another line.
for (const line of [1, 2])
  test(`research report citing notes line ${line}`, async (t) => {
    const body = {
      findings: "Sample",
      references: [{ path: "notes", line }],
      unverified: "None",
      recommendations: "Read notes",
      followUps: "None",
    };
    const { calls, execution, files, host, projectId } = await run(t, JSON.stringify(JSON.stringify(body)), {
      research: true,
      report: true,
    });
    const turn = calls["session.runTurn.v1"](execution);
    if (line === 2) {
      await assert.rejects(turn, { type: "turn_lost" });
      assert.match(
        JSON.stringify(
          readdirSync(host)
            .filter((n) => n.endsWith(".json"))
            .map((n) => readFileSync(join(host, n), "utf8")),
        ),
        /invalid_report/,
      );
      return;
    }
    const done = await turn;
    assert.equal(done.variant, "completed");
    const journal = JSON.parse(readFileSync(join(host, `${done.journalRef}.json`), "utf8"));
    const file = await files.get(projectId, journal.resultDigest);
    assert.ok(file.ok);
    assert.deepEqual(JSON.parse(Buffer.from(file.value).toString()).body, body);
  });

// Why: the worker reads the change from the file store and the commit from the mirror, and nothing else tells it.
test("a finished turn leaves its commit, its summary and its diff where the worker reads them", async (t) => {
  const { calls, execution, files, host, list, projectId, reports } = await run(t, '"finished"');
  const result = await calls["session.runTurn.v1"](execution);
  assert.ok(result.variant === "completed" && result.wipCommit);
  const { summaryDigest } = JSON.parse(readFileSync(join(host, `${result.journalRef}.json`), "utf8"));
  const summary = await files.get(projectId, summaryDigest);
  assert.ok(summary.ok);
  const { diffDigest, headRevision } = JSON.parse(Buffer.from(summary.value).toString());
  assert.equal(headRevision, result.wipCommit);
  const diff = await files.get(projectId, diffDigest);
  assert.ok(diff.ok && Buffer.from(diff.value).includes("done.txt"));
  const mirror = join(host, `${result.journalRef}.git`);
  assert.equal(execFileSync("git", ["-C", mirror, "cat-file", "-t", result.wipCommit]).toString().trim(), "commit");
  // The count was sent, so no copy of it waits here.
  const waiting = readdirSync(join(host, "usage"), { recursive: true, withFileTypes: true });
  assert.deepEqual(
    waiting.filter((entry) => entry.isFile()),
    [],
  );
  assert.deepEqual(list("quarantine"), []);
  assert.deepEqual(reports, []);
});

// Why: the runner has no secret store, so these are all the values it can look for. One that is not looked for leaves.
for (const [name, says] of [
  ["the run's token", "token"],
  ["the digest of the run's token", 'createHash("sha256").update(token).digest("hex")'],
  ["the runner's key", JSON.stringify(KEY)],
  ["the account's address", JSON.stringify(ACCOUNT)],
  ["the other provider's address", JSON.stringify(secondAccount.toUpperCase())],
] as const)
  test(`an answer with ${name} is withheld`, async (t) => {
    const canary = "withheld-transcript";
    const { calls, execution, host, list, reports } = await run(t, `"${canary} " + ${says}`);
    await assert.rejects(calls["session.runTurn.v1"](execution), { type: "turn_lost" });
    for (const file of readdirSync(host, { recursive: true, withFileTypes: true })) {
      if (file.isFile()) assert.ok(!readFileSync(join(file.parentPath, file.name)).includes(canary));
    }
    assert.deepEqual(list("quarantine"), []);
    assert.deepEqual(list("outputs"), []);
    assert.deepEqual(reports, [
      "Session host: protected_value_shown. The agent had a value that no output may contain. The turn failed",
      "Output of run run-1 was withheld: exact_match",
    ]);
  });

const lost = { type: "turn_lost" };

// Why: a turn that another attempt took over, or a request with another batch or content than the reserved one, would
// run work that nobody asked this attempt to do.
test("only the turn that is stored for this attempt starts", async (t) => {
  const over = async () => {
    throw new StorageRefusal("attempt_superseded");
  };
  for (const change of [
    { turn: over },
    { turn: async (asked: TurnExecution) => ({ ...asked, batchId: "reserved" }) },
    { turn: async (asked: TurnExecution) => ({ ...asked, objectiveRef: "reserved" }) },
  ]) {
    const { calls, execution, launches } = await run(t, '"finished"', change);
    await assert.rejects(calls["session.runTurn.v1"](execution), lost);
    assert.equal(launches(), "");
  }
});

// Why: a host that can't ask whether its run is the live one must not start the agent.
test("no turn starts while the API does not answer", async (t) => {
  const { api, calls, execution, launches } = await run(t, '"finished"');
  await api.close();
  await assert.rejects(calls["session.runTurn.v1"](execution), lost);
  assert.equal(launches(), "");
});

// Why: the program updates itself, and only the version that was checked and released is known to be closed.
test("a program that changed since the check or the release does not start, and the owner is told what to do", async (t) => {
  const updated = await run(t, '"finished"');
  appendFileSync(updated.program, "// newer\n");
  await assert.rejects(updated.calls["session.runTurn.v1"](updated.execution), lost);
  // A small program that starts the real one stays the same file when the real one is updated.
  const behind = await run(t, '"finished"', { programVersion: "2.1.355" });
  writeFileSync(join(dirname(behind.program), "control.json"), JSON.stringify({ version: "2.1.357", leaks: [] }));
  await assert.rejects(behind.calls["session.runTurn.v1"](behind.execution), lost);
  const released = await run(t, '"finished"', { release: "another version" });
  const older = await run(t, '"finished"', { version: "2.1.355" });
  for (const { ready } of [released, older])
    assert.ok(ready.variant === "provision_failed" && ready.failingCheck === "program_changed");
  for (const { launches, reports } of [updated, behind, released, older]) {
    assert.equal(launches(), "");
    assert.match(reports.join(), /Start the factory again/);
  }
});

// Why: Docker lets the runner use one image. A crash before an update of the image would end every later start.
test("what a crash left is removed also after the sandbox image was updated", async (t) => {
  const { again, host } = await run(t, '"finished"');
  const left = join(host, "active.json");
  const marker = JSON.parse(readFileSync(left, "utf8"));
  assert.equal(marker.folders, "made");
  writeFileSync(left, JSON.stringify({ ...marker, image: `sandbox-base@sha256:${"0".repeat(64)}` }));
  await again();
  assert.ok(!existsSync(left));
});

const second = "22222222-aaaa-4111-8111-111111111111";

const confirmed = `Runner ready for ${PROJECT} on host mac-1`;

// One explicit role needs a pass too. Neither the initial clear nor a failed send confirms it.
test("readiness waits for the API even when the first two reports fail", async (t) => {
  const { env } = machine(t);
  const counts: number[] = [];
  const lines: string[] = [];
  let elapsed = 0;
  t.mock.method(performance, "now", () => elapsed);
  env.FACTORY_RUNNER_URL = await runnerAnswers(t, [PROJECT], assert.fail, async ({ passed }) => {
    counts.push(passed.length);
    if (counts.length === 1) throw new Error("busy");
    if (passed.length && elapsed < 29_000) {
      elapsed += 14_500;
      throw new Error("busy");
    }
    return true;
  });
  const log = (line: string) => {
    assert.equal(counts.length, 5);
    lines.push(line);
  };
  await runRunner(parseRunnerConfig(env), parseHostSettings(env), log, log, async (_, _config, connected) => {
    assert.deepEqual(counts, [0, 0]);
    await connected?.();
    assert.deepEqual(counts, [0, 0, 1, 1, 1]);
    assert.deepEqual(lines, [confirmed]);
  });
  assert.deepEqual(counts, [0, 0, 1, 1, 1, 0]);
});

// The launcher takes only the first line. A new start must get a fresh answer from the new API.
test("unconfirmed checks leave open work running and a restart can admit tickets again", async (t) => {
  const { env } = machine(t);
  const config = parseRunnerConfig(env);
  let elapsed = 0;
  t.mock.method(performance, "now", () => elapsed);
  for (const available of [false, true]) {
    const reports: number[] = [];
    const warnings: string[] = [];
    const lines: string[] = [];
    env.FACTORY_RUNNER_URL = await runnerAnswers(t, [PROJECT], assert.fail, async ({ passed }) => {
      reports.push(passed.length);
      if (passed.length && !available) {
        elapsed += 10_000;
        throw new Error("busy");
      }
      return true;
    });
    await runRunner(
      config,
      parseHostSettings(env),
      (line) => warnings.push(line),
      (line) => lines.push(line),
      async (_, { registrations }, connected) => {
        await connected?.();
        if (available) {
          assert.deepEqual(reports, [0, 1]);
          assert.deepEqual(lines, [confirmed]);
          return;
        }
        assert.equal(elapsed, 30_000);
        assert.deepEqual(lines, [`${confirmed}, checks not confirmed`]);
        assert.match(warnings.join(), /Restart the factory/);
        const [worker] = registrations;
        assert.ok(worker);
        const calls = registerActivities(worker.activities);
        const status = calls["session.workerStatus.v1"] as ActivityHandler<"session.workerStatus.v1">;
        const { profiles } = await status({ projectId: worker.projectId, hostId: config.hostId });
        assert.equal(profiles[0]?.variant, "ready");
      },
    );
    assert.equal(reports.at(-1), 0);
  }
});

// A reply may already be in flight when the deadline expires. It cannot confirm this start.
test("a confirmation that arrives after the deadline cannot open admission", async (t) => {
  const { env } = machine(t);
  let elapsed = 0;
  t.mock.method(performance, "now", () => elapsed);
  env.FACTORY_RUNNER_URL = await runnerAnswers(t, [PROJECT], assert.fail, async ({ passed }) => {
    if (passed.length) elapsed = 30_001;
    return true;
  });
  const lines: string[] = [];
  await runRunner(
    parseRunnerConfig(env),
    parseHostSettings(env),
    () => {},
    (line) => lines.push(line),
    async (_, _config, connected) => {
      await connected?.();
    },
  );
  assert.deepEqual(lines, [`${confirmed}, checks not confirmed`]);
});

// Exercise the registered worker and the API together. A replacement probe invalidates only its own earlier pass.
test("the API loses one pass on a new probe and the remaining pass on shutdown", { timeout: 30_000 }, async (t) => {
  const { env } = machine(t);
  const reports: (readonly string[])[] = [];
  const withdrawn = Promise.withResolvers<void>();
  env.FACTORY_RUNNER_URL = await runnerAnswers(t, [PROJECT], assert.fail, async ({ passed }) => {
    reports.push(passed);
    if (passed.length === 1) withdrawn.resolve();
    return true;
  });
  env.FACTORY_PROFILES = JSON.stringify({
    reviewer: { provider: "claude", model: env.FACTORY_CLAUDE_MODEL, effort: "low", modelClass: "review" },
  });
  const ignore = () => {};
  await runRunner(parseRunnerConfig(env), parseHostSettings(env), ignore, ignore, async (_, config, connected) => {
    assert.deepEqual(reports, [[]]);
    await connected?.();
    const [worker] = config.registrations;
    assert.ok(worker);
    const probe = registerActivities(worker.activities)["session.probe.v1"] as ActivityHandler<"session.probe.v1">;
    const changed = `sha256:${"1".repeat(64)}` as const;
    await probe({
      projectId: worker.projectId,
      requestId: "again",
      profileId: "reviewer",
      provider: "claude",
      cliDigest: changed,
      configDigest: changed,
      adapterVersion: "1",
      cliVersion: "1",
      expectedTools: ["other"],
      probeGeneration: 2,
      trigger: "material_change",
    });
    await withdrawn.promise;
  });
  // The runner checks the extra profile first, then the primary one.
  const both = reports[1];
  assert.ok(both && new Set(both).size === 2);
  assert.deepEqual(reports, [[], both, [both[1]], []]);
});

// Why: both workers answer the same activity names. Only the host of the registered project may answer its calls.
test("each project has its own host activities", async (t) => {
  const { env } = machine(t);
  const config = parseRunnerConfig({ ...env, FACTORY_PROJECTS: `${PROJECT},${second}` });
  const registrations = await hostRegistrations(config, parseHostSettings(env), assert.fail);
  assert.deepEqual(
    registrations.map(({ projectId }) => projectId),
    [PROJECT, second],
  );
  for (const { activities, projectId } of registrations) {
    const poll = registerActivities(activities)["session.pollQuota.v1"];
    const request = { projectId, provider: "claude", providerAccountRef: "host-login" };
    assert.equal((await poll(request)).variant, "unavailable");
    const other = config.projectIds.find((id) => id !== projectId);
    assert.ok(other);
    await assert.rejects(poll({ ...request, projectId: other }), /access_denied/);
  }
});

// Why: an unreadable cleanup plan belongs to one project. The next project can still take work.
test("only the host that could not recover is left out of the runner", async (t) => {
  const { env, data } = machine(t);
  const root = join(data, PROJECT, "host");
  mkdirSync(root, { recursive: true, mode: 0o700 });
  writeFileSync(join(root, "active.json"), "{");
  const config = parseRunnerConfig({ ...env, FACTORY_PROJECTS: `${PROJECT},${second}` });
  const reports: string[] = [];
  const registrations = await hostRegistrations(config, parseHostSettings(env), (line) => reports.push(line));
  assert.deepEqual(
    registrations.map(({ projectId }) => projectId),
    [second],
  );
  const warning = reports.find((line) => line.includes(PROJECT));
  assert.match(warning ?? "", /stop the factory and start it again/i);
});

// Why: another project's API can accept the same attempt numbers. Its acknowledgement would erase our checkpoint.
test("old usage stays pending when only the other project answers for the same run", { timeout: 60_000 }, async (t) => {
  const { env, data } = machine(t);
  const {
    hostId,
    projectIds: [id],
  } = parseRunnerConfig(env);
  assert.ok(id);
  const folder = join(data, id, "host", "usage", "pending", hostId);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const file = join(folder, `journal-${"1".repeat(64)}.json`);
  const attempt = { runId: "shared", generation: 1, turn: 1 };
  writeFileSync(file, JSON.stringify({ ...attempt, newInputTokens: 1, cachedInputTokens: 2, outputTokens: 3 }));
  const outcome = Promise.withResolvers<string>();
  const unasked = async () => assert.fail("not asked at a start");
  const other: HostQuestions = {
    binding: unasked,
    original: unasked,
    policy: unasked,
    turn: unasked,
    staged: unasked,
    open: unasked,
    ended: async () => [],
    used: async ({ runId, generation, turn, outputTokens }) => {
      assert.deepEqual({ runId, generation, turn }, attempt);
      outcome.resolve(`credited ${outputTokens} tokens to the other project`);
      return true;
    },
  };
  const api = await serveHostQuestions(new Map([[second, other]]), KEY);
  t.after(() => api.close());
  await openSessionHost(parseHostSettings({ ...env, FACTORY_RUNNER_URL: api.url }), id, hostId, (line) =>
    outcome.resolve(line),
  );
  assert.match(await outcome.promise, /usage_store_failed/);
  assert.ok(existsSync(file));
});

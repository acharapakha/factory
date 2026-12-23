// Run with node --test scripts/runner-session.live.ts after building sandbox-base:local. It needs Docker.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { parseHostSettings, parseRunnerConfig } from "../apps/runner/src/bindings/runner.ts";
import { openSessionHost } from "../apps/runner/src/bindings/session.ts";
import { ACCOUNT, KEY, machine } from "../apps/runner/tests/machine.ts";
import { fsArtifactStore } from "../packages/connectors/artifacts-fs/src/index.ts";
import { canonicalJson, digest, digestBytes, type JsonValue } from "../packages/contracts/src/digest.ts";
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
import { type HostQuestions, serveHostQuestions } from "../packages/features/session/src/api/index.ts";
import { StorageRefusal } from "../packages/platform-db/src/index.ts";

const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8" }).trim();
const socket =
  process.env.DOCKER_HOST?.replace(/^unix:\/\//, "") ??
  (process.platform === "darwin" ? join(homedir(), ".orbstack/run/docker.sock") : "/var/run/docker.sock");
const json = (value: object): JsonValue => JSON.parse(JSON.stringify(value));

/** One run with stored content and an API that says the run is live, on real containers. */
async function run(t: TestContext, says: string, staged: HostQuestions["staged"] = async () => []) {
  const { env, data } = machine(t, { says });
  const image = docker("image", "inspect", "sandbox-base:local", "--format", "{{.Id}}");
  const source = join(data, "sources", env.FACTORY_PROJECTS ?? "", "sample");
  mkdirSync(source);
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.invalid", ...args], {
      cwd: source,
      env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
      encoding: "utf8",
    }).trim();
  git("init", "--template=", "--initial-branch=main");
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
    workspace: { repository: "sample", baseRevision: git("rev-parse", "HEAD") },
  };
  const component = (kind: string) => ({
    kind,
    family: kind,
    version: "1",
    digest: digest([kind]),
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
    resolvedComponents: ["sandbox_image", "cli", "adapter"].map(component),
    toolSchemaRefs: [],
    toolDigests: [],
    skillDigests: [],
    sandboxImageDigest: digest(["sandbox_image"]),
    cliDigest: digest(["cli"]),
    adapterDigest: digest(["adapter"]),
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
  const api = await serveHostQuestions(
    {
      binding: async () => "bound",
      original: async () => ({ batchId: execution.batchId, turnContentDigest: execution.turnContentDigest }),
      policy: async () => ({
        protectedPaths: [".github/**"],
        labels: { untrusted: true, sensitive: false, uSources: ["ticket"], sSources: [] },
        branch: "factory/item",
      }),
      staged,
    },
    KEY,
  );
  t.after(() => api.close());
  const reports: string[] = [];
  const settings = parseHostSettings({
    ...env,
    FACTORY_DOCKER_SOCKET: socket,
    FACTORY_RUNNER_URL: api.url,
    FACTORY_SANDBOX_IMAGE: `sandbox-base@${image}`,
  });
  const calls = registerActivities(await openSessionHost(settings, projectId, hostId, (line) => reports.push(line)));
  const ready = await calls["session.provision.v1"](receipt);
  assert.equal(ready.variant, "ready", JSON.stringify(ready));
  t.after(async () => {
    const { runId } = fence;
    await calls["session.teardown.v1"]({ projectId, assignmentId, runId, sessionId: "session", fence });
    assert.equal(docker("ps", "-aq", "--filter", `label=factory.instance=factory-${hostId}`), "");
  });
  const host = join(data, projectId, "host");
  const list = (folder: string) => (existsSync(join(host, folder)) ? readdirSync(join(host, folder)) : []);
  return { api, calls, execution, files, host, list, projectId, reports };
}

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
  assert.deepEqual([list("usage"), list("quarantine")], [[`${result.journalRef}.json`], []]);
  assert.deepEqual(reports, []);
});

// Why: the runner has no secret store, so these are all the values it can look for. One that is not looked for leaves.
for (const [name, says] of [
  ["the run's token", "token"],
  ["the digest of the run's token", 'createHash("sha256").update(token).digest("hex")'],
  ["the runner's key", JSON.stringify(KEY)],
  ["the account's address", JSON.stringify(ACCOUNT)],
] as const)
  test(`an answer with ${name} is withheld`, async (t) => {
    const { calls, execution, list, reports } = await run(t, says);
    await assert.rejects(calls["session.runTurn.v1"](execution), { type: "turn_lost" });
    assert.equal(list("quarantine").length, 1);
    assert.deepEqual(list("outputs"), []);
    assert.deepEqual(reports, ["Output of run run-1 was withheld: exact_match"]);
  });

// Why: the files can't tell whether the turn is still this attempt's, so the runner has to ask before it reads them.
test("a turn that another attempt has taken over does not start", async (t) => {
  let asked = 0;
  const { calls, execution, list } = await run(t, '"finished"', async () => {
    asked += 1;
    if (asked === 1) throw new StorageRefusal("attempt_superseded");
    return [];
  });
  await assert.rejects(calls["session.runTurn.v1"](execution));
  assert.deepEqual([asked, list("outputs"), list("usage")], [1, [], []]);
});

// Why: a host that can't ask whether its run is the live one must not start the agent.
test("no turn starts while the API does not answer", async (t) => {
  const { api, calls, execution, list } = await run(t, '"finished"');
  await api.close();
  await assert.rejects(calls["session.runTurn.v1"](execution), { type: "turn_lost" });
  assert.deepEqual([list("outputs"), list("usage")], [[], []]);
});

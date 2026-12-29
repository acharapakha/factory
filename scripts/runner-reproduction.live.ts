// Run with node --test scripts/runner-reproduction.live.ts after building sandbox-base:local.
import { expect, onTestFinished, test } from "bun:test";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { parseHostSettings, parseRunnerConfig } from "../apps/runner/src/bindings/runner.ts";
import { openSessionHost } from "../apps/runner/src/bindings/session.ts";
import { openTestRunner } from "../apps/runner/src/bindings/test-runner.ts";
import { machine } from "../apps/runner/tests/machine.ts";
import { digestBytes } from "../packages/contracts/src/digest.ts";
import "../packages/testkit/src/leftovers.ts";
import { testRunnerConformance } from "../packages/ports/src/test-runner/conformance.ts";

const dockerSocket =
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: This live proof uses the Docker endpoint of its caller.
  process.env.DOCKER_HOST?.replace(/^unix:\/\//, "") ??
  (process.platform === "darwin" ? join(homedir(), ".orbstack/run/docker.sock") : "/var/run/docker.sock");
const image = execFileSync(
  "docker",
  ["image", "inspect", "sandbox-base:local", "--format", "{{index .RepoDigests 0}}"],
  { encoding: "utf8" },
).trim();
const scanner = execFileSync(process.execPath, ["packages/platform/scan/scripts/fetch-gitleaks.ts"], {
  encoding: "utf8",
}).trim();

async function open(timeoutMs?: number) {
  const dataRoot = realpathSync(mkdtempSync(join(tmpdir(), "reproduce-")));
  const projectId = crypto.randomUUID();
  const repository = join(dataRoot, "source");
  mkdirSync(repository);
  const runs = join(dataRoot, "projects", projectId, "runs");
  mkdirSync(runs, { recursive: true, mode: 0o700 });
  const binding = {
    dataRoot,
    projectId,
    repository,
    dockerSocket,
    image,
    scanner,
    hostId: crypto.randomUUID(),
    ...(timeoutMs && { timeoutMs }),
  };
  const runner = await openTestRunner({ ...binding, protectedValues: [Buffer.from("protected-value")] });
  const ids = (...args: string[]) =>
    execFileSync("docker", [...args, "--filter", `label=factory.project_id=${projectId}`], { encoding: "utf8" })
      .trim()
      .split("\n")
      .filter(Boolean);
  onTestFinished(() => {
    const boxes = ids("ps", "-aq", "--no-trunc");
    const networks = ids("network", "ls", "-q", "--no-trunc");
    // A regression in restart cleanup must not leave the hung test running.
    for (const id of boxes) {
      spawnSync("docker", ["kill", id]);
      execFileSync("docker", ["rm", id]);
    }
    for (const id of networks) execFileSync("docker", ["network", "rm", id]);
    expect({ boxes, networks, runs: readdirSync(runs) }).toStrictEqual({ boxes: [], networks: [], runs: [] });
  });
  onTestFinished(() => rmSync(dataRoot, { recursive: true, force: true }));
  return { runner, repository, runs, binding, ids };
}

testRunnerConformance("Docker, Node", open);

async function prepared(timeoutMs?: number) {
  const fixture = await open(timeoutMs);
  const { repository } = fixture;
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.invalid", ...args], {
      cwd: repository,
      encoding: "utf8",
      env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
    }).trim();
  git("init", "--template=", "--initial-branch=main");
  mkdirSync(join(repository, "tests"));
  writeFileSync(join(repository, "tests/other"), "");
  git("add", ".");
  git("commit", "--quiet", "-m", "Initial");
  return { ...fixture, base: git("rev-parse", "HEAD") };
}

// The runner digest includes the deadline. Compare the two configurations without sleeping.
test("ordinary live runs get the full ten-second deadline", async () => {
  const { runner, base, binding } = await prepared();
  const reference = await openTestRunner({
    ...binding,
    timeoutMs: 10_000,
    protectedValues: [Buffer.from("protected-value")],
  });
  const bytes = Buffer.from('import { test } from "node:test"; test("sum", t => t.assert.strictEqual(1, 3));');
  const file = { path: "tests/sum.test.mjs", bytes, digest: digestBytes(bytes) };
  const red = await runner.red(base, file);
  if (red.kind !== "red") expect.unreachable();
  expect<unknown>(red).toStrictEqual(await reference.red(base, file));
});

async function waitingTest() {
  const { runner, binding, runs, ids, base } = await prepared(60_000);
  const text = `import {test} from "node:test";
    import {writeFileSync} from "node:fs";
    test("waiting", () => { writeFileSync("/tmp/started", ""); while (true) {} });`;
  const bytes = Buffer.from(text);
  const file = { path: "tests/wait.test.mjs", bytes, digest: digestBytes(bytes) };
  const started = () =>
    t.waitFor(
      () => {
        const [id] = ids("ps", "-q", "--no-trunc");
        if (!id) expect.unreachable();
        execFileSync("docker", ["exec", id, "test", "-f", "/tmp/started"], { stdio: "ignore" });
        return id;
      },
      { timeout: 120_000, interval: 200 },
    );
  return { runner, binding, base, file, text, runs, started, ids };
}

test("the next host start cleans up a killed test runner without a session", async () => {
  const { binding, base, file, text, started, runs } = await waitingTest();
  const { env } = machine();
  const { dataRoot, hostId, projectId } = binding;
  mkdirSync(join(dataRoot, "artifacts"), { mode: 0o700 });
  const settings = parseHostSettings({
    ...env,
    FACTORY_DATA_ROOT: dataRoot,
    FACTORY_DOCKER_SOCKET: dockerSocket,
    FACTORY_SANDBOX_IMAGE: image,
  });
  const [project] = parseRunnerConfig({ ...env, FACTORY_PROJECTS: projectId }).projectIds;
  if (!project) expect.unreachable();
  const child = spawn(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
    import { openTestRunner } from "${new URL("../apps/runner/src/bindings/test-runner.ts", import.meta.url)}";
    const runner = await openTestRunner({... ${JSON.stringify(binding)}, protectedValues:[Buffer.from("protected-value")]});
    await runner.red("${base}", {path:"${file.path}",digest:"${file.digest}",bytes:Buffer.from(${JSON.stringify(text)})});
  `,
    ],
    { stdio: "inherit" },
  );
  const exit = once(child, "exit");
  try {
    await started();
    if (readdirSync(runs).length !== 1) expect.unreachable();
  } finally {
    child.kill("SIGKILL");
    const [, signal] = await exit;
    if (signal !== "SIGKILL") expect.unreachable();
    await openSessionHost(settings, project, hostId, () => {});
  }
});

for (const blockCleanup of [false, true]) {
  test(
    blockCleanup ? "failed removal takes precedence over cancellation" : "cancellation ends a running test",
    async () => {
      const { runner, base, file, started, runs, ids } = await waitingTest();
      const cancel = new AbortController();
      const result = runner.red(base, file, cancel.signal);
      try {
        await started();
        const [run] = readdirSync(runs);
        if (!run) expect.unreachable();
        if (blockCleanup) mkdirSync(join(runs, run, "home", "other"));
        cancel.abort();
        await t.waitFor(() => expect(ids("ps", "-q")).toStrictEqual([]), { timeout: 30_000, interval: 200 });
        expect(await result).toStrictEqual({ kind: "refused", reason: blockCleanup ? "cleanup_failed" : "cancelled" });
      } finally {
        cancel.abort();
        await result;
        if (blockCleanup)
          for (const run of readdirSync(runs)) rmSync(join(runs, run), { recursive: true, force: true });
      }
    },
  );
}

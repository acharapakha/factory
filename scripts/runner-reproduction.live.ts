// Run with node --test scripts/runner-reproduction.live.ts after building sandbox-base:local.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { openTestRunner } from "../apps/runner/src/bindings/test-runner.ts";
import { testRunnerConformance } from "../packages/ports/src/test-runner/conformance.ts";

const dockerSocket =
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

async function open(t: TestContext) {
  const dataRoot = realpathSync(mkdtempSync(join(tmpdir(), "reproduce-")));
  const projectId = crypto.randomUUID();
  const repository = join(dataRoot, "source");
  mkdirSync(repository);
  const runs = join(dataRoot, "projects", projectId, "runs");
  mkdirSync(runs, { recursive: true, mode: 0o700 });
  const runner = await openTestRunner({
    dataRoot,
    projectId,
    repository,
    dockerSocket,
    image,
    scanner,
    timeoutMs: 3000,
    protectedValues: [Buffer.from("protected-value")],
  });
  t.after(() => {
    assert.deepEqual(readdirSync(runs), []);
    for (const command of [
      ["ps", "-aq"],
      ["network", "ls", "-q"],
    ]) {
      const ids = execFileSync("docker", [...command, "--filter", `label=factory.project_id=${projectId}`]);
      assert.equal(ids.length, 0);
    }
  });
  t.after(() => rmSync(dataRoot, { recursive: true, force: true }));
  return { runner, repository };
}

testRunnerConformance("Docker, Node", open);

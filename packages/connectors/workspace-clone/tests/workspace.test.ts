// The port's suite on real repositories in a temporary folder, and what only this connector does.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { workspaceClone } from "@acharapakha/factory-connectors/workspace-clone";
import { workspaceConformance } from "@acharapakha/factory-ports/workspace/conformance";

function folders() {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "workspace-clone-")));
  const [dataRoot, scratch] = [join(base, "data"), join(base, "scratch")];
  for (const path of [dataRoot, scratch]) mkdirSync(path, { mode: 0o700 });
  return { dataRoot, scratch, dispose: async () => rmSync(base, { recursive: true, force: true }) };
}

workspaceConformance("workspace-clone", async () => {
  const { dataRoot, scratch, dispose } = folders();
  return { workspace: workspaceClone({ dataRoot }), scratch, dispose };
});

// Why: the machine's own Git settings can name a hook, which would run on the host for every run.
test("the machine's Git settings and hooks don't apply", async (t) => {
  const { dataRoot, scratch, dispose } = folders();
  t.after(dispose);
  const git = (...args: string[]) => execFileSync("git", ["-C", scratch, ...args], { encoding: "utf8" }).trim();
  git("init", "--quiet");
  git("-c", "user.name=a", "-c", "user.email=a@example.invalid", "commit", "--quiet", "--allow-empty", "-m", "one");
  const revision = git("rev-parse", "HEAD");
  const mark = join(scratch, "hook-ran");
  mkdirSync(join(scratch, "hooks"));
  writeFileSync(join(scratch, "hooks/reference-transaction"), `#!/bin/sh\ntouch "${mark}"\n`, { mode: 0o755 });
  writeFileSync(join(scratch, "settings"), `[core]\n\thooksPath = ${join(scratch, "hooks")}\n`);
  t.mock.property(process, "env", { ...process.env, GIT_CONFIG_GLOBAL: join(scratch, "settings") });
  const workspace = workspaceClone({ dataRoot });
  const scope = { projectId: "p", runId: "r", assignmentId: "a" };
  const made = await workspace.prepare({ scope, repository: { path: scratch, baseRevision: revision } });
  assert.ok(made.ok, JSON.stringify(made));
  assert.ok(!existsSync(mark));
  // The same hook runs for a Git that reads the settings.
  git("update-ref", "refs/heads/other", revision);
  assert.ok(existsSync(mark));
});

// Why: a folder that stays must be reported, or the agent's files stay on the host unnoticed.
test("a folder the host can't open is reported until it is emptied", async (t) => {
  const { dataRoot, dispose } = folders();
  t.after(dispose);
  const workspace = workspaceClone({ dataRoot });
  const scope = { projectId: "p", runId: "r", assignmentId: "a" };
  const made = await workspace.prepare({ scope });
  assert.ok(made.ok);
  const locked = join(made.value.home, "locked");
  mkdirSync(locked);
  writeFileSync(join(locked, "file"), "");
  chmodSync(locked, 0);
  assert.deepEqual(await workspace.remove(scope), { ok: false, error: { kind: "not_emptied" } });
  chmodSync(locked, 0o700);
  assert.deepEqual(await workspace.remove(scope), { ok: true, value: undefined });
  assert.ok(!existsSync(join(dataRoot, "projects/p/runs/r")));
});

test("cancelling the clone leaves no private copy", async (t) => {
  const { dataRoot, scratch, dispose } = folders();
  t.after(dispose);
  const git = (...args: string[]) => execFileSync("git", ["-C", scratch, ...args], { encoding: "utf8" }).trim();
  git("init", "--quiet", "--template=");
  git("-c", "user.name=a", "-c", "user.email=a@example.invalid", "commit", "--quiet", "--allow-empty", "-m", "one");
  const scope = { projectId: "p", runId: "r", assignmentId: "a" };
  const repository = { path: scratch, baseRevision: git("rev-parse", "HEAD") };
  const result = await workspaceClone({ dataRoot }).prepare({ scope, repository, signal: AbortSignal.abort() });
  assert.equal(result.ok, false);
  assert.ok(!existsSync(join(dataRoot, "projects/p/runs/r")));
});

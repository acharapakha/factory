// The port's suite on loose-object repositories in a temporary folder, and what only this connector does.
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { workspaceClone } from "@acharapakha/factory-connectors/workspace-clone";
import { workspaceConformance } from "@acharapakha/factory-ports/workspace/conformance";

import { executeGit } from "./git-fixture.ts";

function folders() {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "workspace-clone-")));
  const [dataRoot, scratch] = [join(base, "data"), join(base, "scratch")];
  for (const path of [dataRoot, scratch]) mkdirSync(path, { mode: 0o700 });
  return { dataRoot, scratch, dispose: async () => rmSync(base, { recursive: true, force: true }) };
}

describe("workspace", () => {
  workspaceConformance("workspace-clone", async () => {
    const { dataRoot, scratch, dispose } = folders();
    return { workspace: workspaceClone({ dataRoot }, executeGit), scratch, dispose };
  });

  describe("workspace operations", () => {
    let fixture: ReturnType<typeof folders>;
    beforeEach(() => {
      fixture = folders();
    });
    afterEach(() => fixture.dispose());

    // Why: the machine's own Git settings can name a hook, which would run on the host for every run.
    it("the machine's Git settings and hooks don't apply", async () => {
      const { dataRoot, scratch } = fixture;
      const revision = "a".repeat(40);
      const scope = { projectId: "p", runId: "r", assignmentId: "a" };
      const gitCalls: string[][] = [];
      const workspace = workspaceClone({ dataRoot }, async (file, args, options) => {
        if (file !== "git") return executeGit(file, args, options);
        expect(options.env.GIT_CONFIG_NOSYSTEM).toBe("1");
        expect(options.env.GIT_CONFIG_GLOBAL).toBe("/dev/null");
        expect(args).toContain("core.hooksPath=/dev/null");
        gitCalls.push(args);
        return { stdout: "" };
      });
      const made = await workspace.prepare({ scope, repository: { path: scratch, baseRevision: revision } });
      if (!made.ok) expect.unreachable(JSON.stringify(made));
      expect(gitCalls).toHaveLength(7);
    });

    // Why: a folder that stays must be reported, or the agent's files stay on the host unnoticed.
    it("a folder the host can't open is reported until it is emptied", async () => {
      const { dataRoot } = fixture;
      const workspace = workspaceClone({ dataRoot }, executeGit);
      const scope = { projectId: "p", runId: "r", assignmentId: "a" };
      const made = await workspace.prepare({ scope });
      if (!made.ok) expect.unreachable();
      const locked = join(made.value.home, "locked");
      mkdirSync(locked);
      writeFileSync(join(locked, "file"), "");
      chmodSync(locked, 0);
      expect(await workspace.remove(scope)).toStrictEqual({ ok: false, error: { kind: "not_emptied" } });
      chmodSync(locked, 0o700);
      expect(await workspace.remove(scope)).toStrictEqual({ ok: true, value: undefined });
      if (existsSync(join(dataRoot, "projects/p/runs/r"))) expect.unreachable();
    });

    it("cancelling the clone leaves no private copy", async () => {
      const { dataRoot, scratch } = fixture;
      const scope = { projectId: "p", runId: "r", assignmentId: "a" };
      const repository = { path: scratch, baseRevision: "a".repeat(40) };
      const result = await workspaceClone({ dataRoot }, executeGit).prepare({
        scope,
        repository,
        signal: AbortSignal.abort(),
      });
      if (result.ok !== false) expect.unreachable();
      if (existsSync(join(dataRoot, "projects/p/runs/r"))) expect.unreachable();
    });
  });
});

import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validateProjectId } from "@acharapakha/factory-contracts";
import { repositoryPath } from "@acharapakha/factory-features/projects/api";
import { standInFor } from "@acharapakha/factory-testkit-processes";
import { copies, type JoiningOptions, joinChange } from "../src/bindings/joining.ts";
import { gitHistory } from "./stand-ins/code-host-programs.ts";

describe("joining programs", () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "joining-"));
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it("the worker joins in its own folder, reports every file of a clash and removes only copies that were named", async () => {
    const projectId = "11111111-aaaa-4111-8111-111111111111";
    if (!validateProjectId(projectId)) expect.unreachable();
    const git = gitHistory(64);
    standInFor({ git: git.answer });
    const baseRevision = git.commit("base", { "a.ts": "base\n", "b.ts": "base\n" });
    const headRevision = git.commit("ours", { "a.ts": "ours\n", "b.ts": "ours\n" }, baseRevision);
    const revision = git.commit("theirs", { "a.ts": "theirs\n", "b.ts": "theirs\n" }, baseRevision);
    const mirrorPath = join(root, "change.git");
    git.directory(mirrorPath);
    git.directory(repositoryPath(root, projectId, "repo"));
    const folder = join(root, projectId, "joined");
    const [ended, open] = [`ended.1.${randomUUID()}`, `open.${randomUUID()}.work`];
    for (const name of [ended, open, "notes", "..x"]) mkdirSync(join(folder, name), { recursive: true });
    const before = new Date(Date.now() - 3 * 60 * 60_000);
    utimesSync(join(folder, ended), before, before);
    const labels = { untrusted: true, sensitive: false, uSources: ["text"], sSources: [] };
    const change = {
      itemId: "item",
      branch: "factory/item",
      mirrorPath,
      baseRevision,
      headRevision,
      labels,
      from: headRevision,
      pushed: false,
      protectedPaths: [],
    };
    const lines: string[] = [];
    const run = (latestBase: string, updateSource: JoiningOptions["updateSource"]) =>
      joinChange(
        {
          projectId,
          dataRoot: root,
          repository: { repoId: "repo", baseRef: "main" },
          files: { put: async () => expect.unreachable() },
          scanner: { scan: async () => ({ ok: true, value: [] }) },
          updateSource,
          report: (line) => lines.push(line),
        },
        { ...change, latestBase },
        [ended],
      );
    const moved: JoiningOptions["updateSource"] = async () => ({
      ok: true,
      value: { repository: "repo", baseRevision: revision },
    });
    const items = (await copies(root, projectId)).map(({ itemId, name, old }) => [itemId, name, old]).sort();
    const clash = await run(baseRevision, moved);
    const again = await run(revision, moved);
    const gone = await run(baseRevision, async () => ({ ok: false, error: "not_found" }));
    expect({ items, clash, lines, again, gone }).toStrictEqual({
      items: [
        ["ended.1", ended, true],
        ["open", open, false],
      ],
      clash: { variant: "refused", reason: "base_clash:a.ts:b.ts", files: ["a.ts", "b.ts"] },
      lines: ['item: main and the change clash in 2 files: "a.ts", "b.ts"'],
      again: { variant: "unmoved" },
      gone: { variant: "refused", reason: "join_failed" },
    });
    expect(readdirSync(folder).sort()).toStrictEqual(["..x", "notes", open].sort());
  });
});

import fs, { chmod, mkdir, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";
import type { LaunchContent } from "@acharapakha/factory-contracts";
import { digestBytes } from "@acharapakha/factory-contracts/digest";
import { SAFE_ID } from "@acharapakha/factory-ports/container-runtime";
import type { SessionHostOptions } from "./bindings.ts";
import { objectId } from "./git.ts";
import { compositionPath, mirrorPath } from "./mirrors.ts";
import { hash, requireHost } from "./private.ts";
import { commandRunner, type Sandbox } from "./workspace-tools/container.ts";

export class CompositionUnavailable extends Error {}

export async function localSource(host: SessionHostOptions, { workspace, review, research }: LaunchContent) {
  if (!workspace) return { hosts: [] };
  // A review reads the host's sealed copy of the finished change. It needs no network, so it gets none.
  if (review) {
    const path = mirrorPath(host.root, review.journalId);
    return { repository: { path, baseRevision: workspace.baseRevision }, hosts: [] };
  }
  const { path, hosts } = await host.repository(workspace.repository);
  requireHost(isAbsolute(path) && !path.startsWith("//"), "local_repository_required");
  const { baseRevision } = workspace;
  if (workspace.composed && !workspace.continueFrom) {
    const { itemId, key, headRevision } = workspace.composed;
    const combined = compositionPath(host.root, itemId, key);
    const info = await fs.lstat(combined).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw new CompositionUnavailable("composition_unavailable");
    });
    requireHost(info?.isDirectory(), "composition_missing");
    return { repository: { path: combined, baseRevision: headRevision }, hosts };
  }
  const start = workspace.continueFrom ?? workspace.start;
  // The repository never had the earlier commit. The mirror of the turn that made it has it with all before it.
  const repository = start
    ? { path: mirrorPath(host.root, start.journalId), baseRevision: start.headRevision }
    : { path, baseRevision };
  return { repository, hosts: research ? [] : hosts };
}

export async function stageSkills(host: SessionHostOptions, root: string, skills: LaunchContent["skills"]) {
  for (const { skillId, digest } of skills) {
    requireHost(SAFE_ID.test(skillId), "invalid_skill");
    const folder = join(root, skillId);
    await mkdir(folder, { mode: 0o755 });
    const lines = [];
    for (const file of await host.skill(skillId)) {
      const { path, executable } = file;
      requireHost(
        !/[\\\r\n\0]/.test(path) && path.split("/").every((p) => p && p !== "." && p !== ".."),
        "invalid_skill_path",
      );
      const bytes = Buffer.from(file.bytes);
      const target = join(folder, path);
      await mkdir(dirname(target), { recursive: true, mode: 0o755 });
      const mode = executable ? 0o555 : 0o444;
      await writeFile(target, bytes, { flag: "wx", mode });
      await chmod(target, mode);
      lines.push({
        path: Buffer.from(path),
        line: `${digestBytes(bytes).slice(7)} ${executable ? "x" : "-"} ${path}\n`,
      });
    }
    lines.sort((a, b) => a.path.compare(b.path));
    requireHost(hash(lines.map((l) => l.line).join("")) === digest, "skill_mismatch");
  }
}

async function git(box: Sandbox, argv: string[]) {
  const result = await commandRunner(box).run(
    { argv, workdir: "/workspace", limitMs: 15000, keep: { head: 128, tail: 0 } },
    AbortSignal.timeout(20000),
  );
  requireHost(result.kind === "exited" && result.exitCode === 0 && !result.output.dropped, "workspace_git_failed");
  return Buffer.from(result.output.head).toString().trim();
}
export async function author(box: Sandbox) {
  await git(box, [
    "sh",
    "-ec",
    "git config --local user.name Factory && git config --local user.email factory@example.invalid",
  ]);
}
export async function head(box: Sandbox, base: string) {
  const value = await git(box, ["git", "rev-parse", "--verify", "HEAD^{commit}"]);
  requireHost(objectId(value, base.length), "workspace_head_missing");
  return value;
}

import { chmod, mkdir, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";
import type { LaunchContent } from "@acharapakha/factory-contracts";
import { skillDigest } from "@acharapakha/factory-contracts/digest";
import { SAFE_ID } from "@acharapakha/factory-ports/container-runtime";
import type { JoinedCopy } from "../../questions.ts";
import type { SessionHostOptions } from "./bindings.ts";
import { objectId } from "./git.ts";
import { mirrorPath } from "./mirrors.ts";
import { requireHost } from "./private.ts";
import { commandRunner, type Sandbox } from "./workspace-tools/container.ts";

export async function localSource(
  host: SessionHostOptions,
  { workspace, review, research }: LaunchContent,
  copies: readonly JoinedCopy[],
) {
  if (!workspace) return { hosts: [] };
  // A review reads the host's sealed copy of the finished change, or the checked copy of its join. It needs no network, so it gets none.
  if (review) {
    const path = review.joinedMirror
      ? join(dirname(host.root), "joined", review.joinedMirror)
      : mirrorPath(host.root, review.journalId);
    return { repository: { path, baseRevision: workspace.baseRevision }, hosts: [] };
  }
  const { path, hosts } = await host.repository(workspace.repository);
  requireHost(isAbsolute(path) && !path.startsWith("//"), "local_repository_required");
  const { baseRevision } = workspace;
  const start = workspace.continueFrom ?? workspace.start;
  // A return pins the writer's journal even when only the checked copy has the joined head.
  const copy = !workspace.continueFrom && copies.find((c) => c.headRevision === start?.headRevision);
  const repository = start
    ? {
        path: copy ? join(dirname(host.root), "joined", copy.mirror) : mirrorPath(host.root, start.journalId),
        baseRevision: start.headRevision,
      }
    : { path, baseRevision };
  return { repository, hosts: research ? [] : hosts };
}

export async function stageSkills(host: SessionHostOptions, root: string, skills: LaunchContent["skills"]) {
  for (const { skillId, digest } of skills) {
    requireHost(SAFE_ID.test(skillId), "invalid_skill");
    const folder = join(root, skillId);
    await mkdir(folder, { mode: 0o755 });
    const files = await host.skill(skillId, digest);
    for (const file of files) {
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
    }
    requireHost(skillDigest(files) === digest, "skill_mismatch");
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

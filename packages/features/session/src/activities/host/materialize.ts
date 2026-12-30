import { chmod, mkdir, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";
import type { LaunchContent } from "@acharapakha/factory-contracts";
import { skillDigest } from "@acharapakha/factory-contracts/digest";
import { SAFE_ID } from "@acharapakha/factory-ports/container-runtime";
import type { SessionHostOptions } from "./bindings.ts";
import { mirror, objectId } from "./git.ts";
import { mirrorPath } from "./mirrors.ts";
import { requireHost } from "./private.ts";
import { commandRunner, type Sandbox } from "./workspace-tools/container.ts";

export async function localSource(host: SessionHostOptions, { workspace, review, research }: LaunchContent) {
  if (!workspace) return { hosts: [] };
  // Change reviews use the sealed mirror or a checked join. Plan reviews use the original revision.
  if (
    review &&
    (review.baseRevision !== workspace.baseRevision ||
      review.joinedMirror ||
      review.previousMirror ||
      review.fullBaseRevision)
  ) {
    const path = review.joinedMirror
      ? join(dirname(host.root), "joined", review.joinedMirror)
      : mirrorPath(host.root, review.journalId);
    return { repository: { path, baseRevision: workspace.baseRevision }, hosts: [] };
  }
  const { path, hosts } = await host.repository(workspace.repository);
  requireHost(isAbsolute(path) && !path.startsWith("//"), "local_repository_required");
  const { baseRevision } = workspace;
  if (review) return { repository: { path, baseRevision }, hosts: [] };
  const start = workspace.continueFrom ?? workspace.start;
  // The repository never had the earlier commit. The mirror of the turn that made it has it with all before it.
  const repository = start
    ? { path: mirrorPath(host.root, start.journalId), baseRevision: start.headRevision }
    : { path, baseRevision };
  return { repository, hosts: research ? [] : hosts };
}

export const LAST_PUSHED_REF = "refs/factory/last-pushed";

/** Import a trusted copy without running Git in the source or moving the writer's HEAD. */
export async function keepPushed(
  root: string,
  workspace: string,
  { headRevision, mirror: name, suggest }: NonNullable<NonNullable<LaunchContent["workspace"]>["pushed"]>,
  runGit: ReturnType<SessionHostOptions["output"]>["runGit"],
) {
  const path =
    name.startsWith("journal-") && /^journal-[0-9a-f]{64}$/.test(name)
      ? mirrorPath(root, name)
      : join(dirname(root), "joined", name);
  const git = mirror(join(workspace, ".git"), headRevision.length, runGit);
  await git.take(path, headRevision, 4 * 1024 ** 3);
  await git.updateRef(LAST_PUSHED_REF, headRevision);
  if (suggest)
    return `The carried change has fewer files than the last commit pushed to this ticket's open pull request. Inspect \`git show ${LAST_PUSHED_REF}\` for missing work and recover only the changes the ticket still needs.`;
}

function reviewSections(bytes: Uint8Array) {
  const sections = Buffer.from(bytes)
    .toString("utf8")
    .replaceAll("\r\n", "\n")
    .split(/(?=^## )/m);
  function section(heading: string, missing: string) {
    const text = sections.find((part) => part.startsWith(`${heading}\n`))?.trimEnd();
    requireHost(text && text !== heading, missing);
    return text;
  }
  return [
    section("## Four questions", "least_change_missing_four_questions"),
    section("## When you review a change", "least_change_missing_review_section"),
  ];
}

export async function stageSkills(host: SessionHostOptions, root: string, { skills, review }: LaunchContent) {
  const rules: string[] = [];
  const folders: string[] = [];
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
    if (review && skillId === "least-change") {
      const file = files.find(({ path }) => path === "SKILL.md");
      requireHost(file, "least_change_missing_skill_md");
      rules.push(...reviewSections(file.bytes));
    } else {
      folders.push(`/etc/factory/skills/${skillId}`);
    }
  }
  return { rules, folders };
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

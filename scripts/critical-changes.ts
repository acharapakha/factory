// critical-changes: whether a change needs its owner before a merge, by the same rules as the factory's own gate.
//   node scripts/critical-changes.ts <base> <head> [--repo <folder>] [--path <glob>]...
// Exit 0: no rule calls it critical. 1: critical, with the reasons. 2: unknown, so treat it as critical.
//
// It reads both commits with Git only. It runs nothing of the change and installs nothing, but its own rules come from
// the folder it stands in: run it from a checkout of the target branch, never from the change it judges.

import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { changedFiles } from "../packages/connectors/github/src/changed-files.ts";
import { contentMatters, criticalChange } from "../packages/domain/policy/src/critical.ts";

/** What only the factory's gate knows of a change. */
const NOT_CHECKED =
  "Not checked here: private text in the change, an earlier no of the owner, and open findings of a review.";

/** A file name comes from the change. In quotes and without signs that steer a screen it can't pass for a line here. */
export const quoted = (text: string) =>
  JSON.stringify(text).replace(
    /[\p{Cc}\p{Cf}\u2028\u2029]/gu,
    (sign) => `\\u{${sign.codePointAt(0)?.toString(16) ?? ""}}`,
  );

/** Plain Git questions about commits, without the settings of the person or the machine. */
function git(repository: string, ...args: string[]): string {
  return execFileSync("git", ["--no-replace-objects", "-c", "core.hooksPath=/dev/null", ...args], {
    cwd: repository,
    encoding: "utf8",
    env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_NO_LAZY_FETCH: "1" },
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
}

export async function judge(
  repository: string,
  base: string,
  head: string,
  criticalPaths: readonly string[] = [],
  system: { git: typeof git; changedFiles: typeof changedFiles } = { git, changedFiles },
) {
  const commit = (name: string) =>
    system.git(repository, "rev-parse", "--verify", "--end-of-options", `${name}^{commit}`);
  const headSha = commit(head);
  // What the target branch got in the meantime is not part of the change.
  const [baseSha = "", ...others] = system.git(repository, "merge-base", "--all", commit(base), headSha).split("\n");
  if (others.length > 0) throw new Error("The two commits have several common bases");
  const mirrorPath = resolve(repository, system.git(repository, "rev-parse", "--git-common-dir"));
  const files = await system.changedFiles({ mirrorPath, baseSha, headSha }, contentMatters);
  if (!files.ok) throw new Error("The changed files can't be read");
  if (files.value.length === 0) throw new Error("There is no change between the two commits, or it is merged already");
  return { baseSha, headSha, files: files.value.length, hits: criticalChange(files.value, criticalPaths) };
}

export async function criticalChanges(
  args: readonly string[],
  write = console.log,
  report = console.error,
  system?: Parameters<typeof judge>[4],
) {
  try {
    const { values, positionals } = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: { repo: { type: "string", default: "." }, path: { type: "string", multiple: true, default: [] } },
    });
    const [base, head, ...more] = positionals;
    if (!base || !head || more.length > 0) throw new Error("Give two commits: <base> <head>");
    const { baseSha, headSha, files, hits } = await judge(values.repo, base, head, values.path, system);
    write(`${hits.length > 0 ? "critical" : "not critical"}: ${files} files, ${baseSha}..${headSha}`);
    for (const { rule, reason, subjects, subjectCount } of hits) {
      write(`${rule}: ${reason}`);
      for (const subject of subjects) write(`  ${quoted(subject)}`);
      if (subjectCount > subjects.length) write(`  and ${subjectCount - subjects.length} more`);
    }
    write(NOT_CHECKED);
    return hits.length > 0 ? 1 : 0;
  } catch (error) {
    report(`unknown: ${error instanceof Error ? error.message.split("\n")[0] : "failed"}`);
    return 2;
  }
}

if (import.meta.main) process.exitCode = await criticalChanges(process.argv.slice(2));

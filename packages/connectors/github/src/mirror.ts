import { randomUUID } from "node:crypto";
import { lstat, mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { basename, dirname, isAbsolute, join } from "node:path";
import { type CodeHostRepo, type CodeHostResult, GIT_OBJECT_ID } from "@acharapakha/factory-ports/code-host";
import { type Access, authorization, environment, flags, validBranch } from "./git.ts";
import type { GitReply, gitRunner } from "./git-runner.ts";
import { authFailed, fail, invalid, ok, unavailable, validRepo } from "./http.ts";

export interface RepositoryMirror {
  readonly repo: CodeHostRepo;
  /** The one branch the copy holds. */
  readonly branch: string;
  /** Absolute path of the bare copy. Its folder belongs to this user alone. */
  readonly path: string;
}

// The content is untrusted. Refuse broken objects here, before a run starts from them. Upkeep would outlive the call.
const settings = [...flags, "-c", "fetch.fsckObjects=true", "-c", "gc.auto=0", "-c", "maintenance.auto=false"];

// What Git writes for a new copy. Anything else could send a fetch elsewhere or change what it does.
const ownKeys =
  /^(core\.(repositoryformatversion|filemode|bare|ignorecase|precomposeunicode|symlinks)|extensions\.(objectformat|refstorage)|remote\.origin\.(url|tagopt))$/;
/** Whether a listed configuration belongs to a plain copy of this one address. */
function plainCopy(listed: string, url: string) {
  const entries = listed.split("\0").slice(0, -1);
  const keys = entries.map((entry) => entry.split("\n", 1)[0] ?? "");
  return (
    keys.every((key) => ownKeys.test(key)) &&
    keys.filter((key) => key === "remote.origin.url").length === 1 &&
    entries.includes(`remote.origin.url\n${url}`)
  );
}

const absent = (error: unknown) => error instanceof Error && "code" in error && error.code === "ENOENT";

/**
 * Every answer comes from a fetch in this call. A failure is an error, never the state of an earlier call.
 * The copy keeps the public address of its repository, so another repository can't take its place.
 */
export async function mirrorRepository(
  access: Access,
  runner: ReturnType<typeof gitRunner>,
  hostname: string,
  { repo, branch, path }: RepositoryMirror,
): Promise<CodeHostResult<{ readonly revision: string }>> {
  if (!validRepo(repo.owner, repo.name)) return invalid("repo");
  if (!validBranch(branch)) return invalid("branch");
  if (typeof path !== "string" || !isAbsolute(path) || path.includes("\0")) return invalid("path");
  if (runner.signal.aborted) return authFailed("Connector disposed");
  const url = `https://${hostname}/${repo.owner}/${repo.name}.git`;
  const ref = `refs/heads/${branch}`;
  const failed = ({ timedOut }: GitReply) =>
    unavailable(timedOut ? "Copy of the repository timed out" : "Could not copy the repository");
  try {
    return await runner.run(async (execute) => {
      const granted = await access(repo, "read");
      if (!granted.ok) return granted;
      const remote = { ...environment, GIT_ALLOW_PROTOCOL: "https", ...authorization(hostname, granted.value.token) };

      /** Undefined: there is no copy yet. */
      async function update(): Promise<CodeHostResult<{ revision: string }> | undefined> {
        const found = await lstat(path).catch((error: unknown) => {
          if (absent(error)) return undefined;
          throw error;
        });
        if (!found) return undefined;
        if (!found.isDirectory()) return invalid("path");
        const git = [...settings, `--git-dir=${path}`];
        const configured = await execute([...git, "config", "--local", "--null", "--list"], environment);
        if (configured.code === null && !configured.tooLong) return failed(configured);
        if (configured.code !== 0 || !plainCopy(configured.stdout, url))
          return fail({
            kind: "precondition_failed",
            expected: url,
            actual: "different",
            reason: "The folder holds something else",
          });
        // A name of its own, so an update at the same time can't change what this call reports.
        const own = `refs/fetched/${randomUUID()}`;
        try {
          const fetched = await execute(
            [...git, "fetch", "--quiet", "--no-tags", "--no-write-fetch-head", "origin", `+${ref}:${own}`],
            remote,
          );
          if (fetched.code !== 0) return failed(fetched);
          const { code, stdout } = await execute([...git, "rev-parse", "--verify", `${own}^{commit}`], environment);
          const revision = stdout.trimEnd();
          if (code !== 0 || !GIT_OBJECT_ID.test(revision)) return unavailable("Could not read the copied branch");
          const moved = await execute([...git, "update-ref", ref, revision], environment);
          return moved.code === 0 ? ok({ revision }) : unavailable("Could not store the copied branch");
        } finally {
          await execute([...git, "update-ref", "-d", own], environment);
        }
      }

      const updated = await update();
      if (updated) return updated;
      // Git finds out the object format itself. The copy appears under its name only when it is complete.
      await mkdir(dirname(path), { recursive: true, mode: 0o700 });
      const partial = await mkdtemp(join(dirname(path), `.${basename(path)}-`));
      try {
        const copy = ["clone", "--quiet", "--bare", "--template=", "--no-tags", "--single-branch", "--branch", branch];
        const cloned = await execute([...settings, ...copy, "--", url, partial], remote);
        if (cloned.code !== 0) return failed(cloned);
        // Another call may have finished first. Its copy stays, and the fetch below checks it.
        await rename(partial, path).catch(() => {});
      } finally {
        await rm(partial, { recursive: true, force: true });
      }
      return (await update()) ?? unavailable("Could not store the copy");
    });
  } catch {
    return unavailable("Could not copy the repository");
  }
}

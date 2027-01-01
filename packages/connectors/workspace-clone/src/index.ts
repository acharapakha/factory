import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { lstat, mkdir, readdir, realpath, rm, rmdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { createInterface } from "node:readline";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import type {
  Workspace,
  WorkspaceError,
  WorkspaceFolders,
  WorkspaceRepository,
  WorkspaceResult,
  WorkspaceScope,
} from "@acharapakha/factory-ports/workspace";

export interface WorkspaceCloneOptions {
  /** The host's private data folder, the same one the container connector mounts from. */
  readonly dataRoot: string;
}

const run = promisify(execFile);
type Execute = (
  file: string,
  args: string[],
  options: { env: NodeJS.ProcessEnv; timeout: number; signal?: AbortSignal | undefined; maxBuffer?: number },
) => Promise<{ stdout: string }>;
const SAFE_SEGMENT = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;
const REVISION = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const timeout = 10 * 60_000;

// Only the local transport is allowed, and no configuration outside the new folder is read.
const env = {
  PATH: "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin",
  HOME: "/nonexistent",
  LC_ALL: "C",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_ATTR_NOSYSTEM: "1",
  GIT_TERMINAL_PROMPT: "0",
  GIT_ALLOW_PROTOCOL: "file",
  GIT_NO_REPLACE_OBJECTS: "1",
};
// The push check refuses broken objects at the end of a run, so refuse them before it starts.
const settings = [
  "core.hooksPath=/dev/null",
  "credential.helper=",
  "submodule.recurse=false",
  "fetch.fsckObjects=true",
  "core.protectHFS=true",
  "core.protectNTFS=true",
].flatMap((setting) => ["-c", setting]);

const fail = (error: WorkspaceError): { readonly ok: false; readonly error: WorkspaceError } => ({ ok: false, error });
const invalid = (field: string, reason: string) => fail({ kind: "invalid_spec", field, reason });
const codeOf = (error: unknown) =>
  error instanceof Error && "code" in error && typeof error.code === "string" ? error.code : "unknown";

/** On Linux the sandbox user is another user of the same files, so it gets access by name and nobody else does. */
async function privateFolder(path: string, run: Execute) {
  await mkdir(path, { mode: 0o700 });
  if (process.platform !== "linux") return;
  const acl = `u:10001:rwX,d:u:10001:rwX,d:u:${process.getuid?.()}:rwX,d:g::---,d:o::---`;
  await run("setfacl", ["-m", acl, path], { env, timeout });
}

/** Fill a fresh, private folder from an authorized local repository at an exact commit. */
export async function cloneAtRevision(
  target: string,
  { path, baseRevision: revision }: WorkspaceRepository,
  signal?: AbortSignal,
  execute: Execute = run,
): Promise<WorkspaceResult<void>> {
  if (!isAbsolute(target) || !isAbsolute(path) || path.includes("\0") || !REVISION.test(revision))
    return fail({ kind: "clone_failed" });
  const git = (...args: string[]) =>
    execute("git", [...settings, "-C", target, ...args], { env, timeout, signal, maxBuffer: 256 * 1024 * 1024 });
  const format = revision.length === 64 ? "sha256" : "sha1";
  try {
    await git("init", "--quiet", "--template=", "--initial-branch=work", `--object-format=${format}`);
    try {
      await git("ls-remote", "--quiet", "--", path);
    } catch {
      return fail({ kind: "source_unavailable" });
    }
    // Fetching by path packs the objects anew. A clone would link the files of a local source instead.
    const fetch = ["fetch", "--quiet", "--no-tags", "--no-write-fetch-head", "--no-auto-maintenance"];
    try {
      await git(...fetch, "--no-recurse-submodules", "--", path, revision);
    } catch (error) {
      const text = error instanceof Error && "stderr" in error ? String(error.stderr) : "";
      return fail({ kind: /not our ref|unadvertised object/.test(text) ? "revision_missing" : "clone_failed" });
    }
    await git("reset", "--quiet", "--hard", revision);
    const { stdout: entries } = await git("ls-files", "--stage");
    if (/^160000 /m.test(entries)) return fail({ kind: "unsupported", feature: "submodules" });
    const { stdout: large } = await git("ls-files", "--", ":(attr:filter=lfs)");
    if (large) return fail({ kind: "unsupported", feature: "large_file_storage" });
    // The agent would take a difference for its own change, and commit it.
    const { stdout: changed } = await git("status", "--porcelain");
    return changed ? fail({ kind: "unsupported", feature: "file_names_or_contents" }) : { ok: true, value: undefined };
  } catch {
    // Git's own text can quote the source, so only the kind is reported.
    return fail({ kind: "clone_failed" });
  }
}

function runPaths(dataRoot: string, projectId: string, runId: string) {
  if (![projectId, runId].every((id) => typeof id === "string" && SAFE_SEGMENT.test(id))) return;
  const root = join(dataRoot, "projects", projectId, "runs", runId);
  return { root, workspace: join(root, "workspace") };
}

export function workspaceClone({ dataRoot }: WorkspaceCloneOptions, execute: Execute = run): Workspace {
  if (!isAbsolute(dataRoot)) throw new TypeError("dataRoot must be an absolute path");

  /** The run's folder and what this connector owns in it. Other parts of the run, such as its journal, stay. */
  function locate({ projectId, runId, assignmentId }: WorkspaceScope) {
    const paths = runPaths(dataRoot, projectId, runId);
    if (!paths || typeof assignmentId !== "string" || !SAFE_SEGMENT.test(assignmentId)) return;
    const { root, workspace } = paths;
    const homes = join(root, "home");
    const folders = {
      workspace,
      home: join(homes, assignmentId),
      skills: join(root, "skills"),
    };
    return { root, homes, folders, owned: [folders.workspace, homes, folders.skills] };
  }
  const badScope = () => invalid("scope", "each ID must be one safe path segment");

  async function removeAll(root: string, paths: readonly string[]): Promise<WorkspaceResult<void>> {
    try {
      for (const path of paths) await rm(path, { recursive: true, force: true });
      // The run's own folder goes too, unless it holds something else.
      await rmdir(root).catch((error) => {
        if (!["ENOENT", "ENOTEMPTY", "EEXIST"].includes(codeOf(error))) throw error;
      });
      return { ok: true, value: undefined };
    } catch (error) {
      const code = codeOf(error);
      return fail(["EACCES", "EPERM", "ENOTEMPTY"].includes(code) ? { kind: "not_emptied" } : { kind: "io", code });
    }
  }

  return {
    capabilities: () => ({ port: "workspace", connector: "workspace-clone" }),

    async prepare({ scope, repository, signal }): Promise<WorkspaceResult<WorkspaceFolders>> {
      const place = locate(scope);
      if (!place) return badScope();
      if (repository && (!isAbsolute(repository.path) || repository.path.includes("\0")))
        return invalid("repository.path", "must be an absolute path on this host, network addresses are unsupported");
      if (repository && !REVISION.test(repository.baseRevision))
        return invalid("repository.baseRevision", "must be a full commit ID");
      const { root, homes, folders, owned } = place;
      for (const path of owned)
        if (await stat(path).then(Boolean, () => false)) return fail({ kind: "already_prepared" });
      let failed: ReturnType<typeof fail>;
      try {
        await mkdir(root, { recursive: true, mode: 0o700 });
        // Each of these fails if the folder appeared meanwhile, so two callers never share one.
        await mkdir(homes, { mode: 0o700 });
        for (const path of [folders.home, folders.skills]) await privateFolder(path, execute);
        if (!repository) return { ok: true, value: { ...folders, workspace: null } };
        await privateFolder(folders.workspace, execute);
        const cloned = await cloneAtRevision(folders.workspace, repository, signal, execute);
        if (cloned.ok) return { ok: true, value: folders };
        failed = cloned;
      } catch (error) {
        const code = codeOf(error);
        if (code === "EEXIST") return fail({ kind: "already_prepared" });
        failed = fail({ kind: "io", code });
      }
      const removed = await removeAll(root, owned);
      return removed.ok ? failed : removed;
    },

    async remove(scope) {
      const place = locate(scope);
      if (!place) return badScope();
      try {
        const homes = await readdir(place.homes);
        if (homes.some((home) => home !== scope.assignmentId))
          return invalid("scope.assignmentId", "the run was prepared for another assignment");
      } catch (error) {
        const code = codeOf(error);
        if (code !== "ENOENT") return fail({ kind: "io", code });
      }
      return removeAll(place.root, place.owned);
    },
  };
}

/** Read the installed target without fetching or checking out repository code. */
export async function branchRevision(repository: string, branch: string, signal?: AbortSignal, execute: Execute = run) {
  const { stdout } = await execute(
    "git",
    [...settings, "-C", repository, "rev-parse", "--verify", "--end-of-options", `refs/heads/${branch}^{commit}`],
    { env, timeout: 2000, maxBuffer: 4096, signal },
  );
  const revision = stdout.trim();
  if (!REVISION.test(revision)) throw new Error("Cannot read the target revision.");
  return revision;
}

/** The host keeps a bare copy. Inspect only regular files in its target tree, without checking out untrusted code. */
export async function branchDevcontainer(repository: string, branch: string, execute: Execute = run) {
  const paths = [".devcontainer/devcontainer.json", ".devcontainer.json"] as const;
  const { stdout } = await execute(
    "git",
    [...settings, "-C", repository, "ls-tree", "-z", `refs/heads/${branch}`, "--", ...paths],
    { env, timeout: 2000, maxBuffer: 4096 },
  );
  const files = stdout.split("\0").filter((line) => /^100(?:644|755) blob /.test(line));
  return paths.find((path) => files.some((line) => line.endsWith(`\t${path}`)));
}

/** Search the branch's files and commit history without putting private text in process arguments. */
export async function showsText(repository: string, branch: string, values: readonly string[]): Promise<boolean> {
  if (!values.length || values.some((text) => !text || /[\0\r\n]/.test(text)))
    throw new Error("Expected one or more single lines");
  const git = (...args: string[]) =>
    spawn("git", [...settings, "-C", repository, ...args], { env, timeout, stdio: ["pipe", "pipe", "ignore"] });
  const ref = `refs/heads/${branch}`;

  const files = git("grep", "--quiet", "--ignore-case", "--fixed-strings", "--text", "-f", "-", ref, "--");
  const [[code]] = await Promise.all([once(files, "close"), pipeline([`${values.join("\n")}\n`], files.stdin)]);
  if (code !== 0 && code !== 1) throw new Error("Git can't search the repository");
  if (code === 0) return true;

  const needles = values.map((value) => value.toLowerCase());
  const log = git("log", "--format=%an %ae %cn %ce %B", ref, "--");
  log.stdin.end();
  const logged = once(log, "close");
  let found = false;
  for await (const line of createInterface({ input: log.stdout })) {
    const lower = line.toLowerCase();
    found ||= needles.some((needle) => lower.includes(needle));
  }
  const [end]: unknown[] = await logged;
  if (end !== 0) throw new Error("Git can't read the history");
  return found;
}

/** Only on a fresh private clone, before it is mounted. A tag can resolve to a different object, and the
 * checked-out bytes can differ from the committed blob even on a clean tree. */
export async function matchesCheckout(
  root: string,
  revision: string,
  file?: { readonly path: string; readonly bytes: Uint8Array },
  signal?: AbortSignal,
): Promise<boolean> {
  const git = (...args: string[]) =>
    run("git", [...settings, "-C", root, ...args], {
      env,
      timeout,
      signal,
      encoding: "buffer",
      maxBuffer: Math.max(128, file?.bytes.length ?? 0),
    });
  if ((await git("rev-parse", "HEAD")).stdout.toString().trim() !== revision) return false;
  return !file || (await git("cat-file", "blob", `HEAD:${file.path}`)).stdout.equals(file.bytes);
}

/** Use the package boundary on the base so a new manifest cannot hide a changed helper. */
export async function changedPackageFiles(root: string, base: string, path: string, signal?: AbortSignal) {
  if (!REVISION.test(base) || isAbsolute(path)) throw new Error("Invalid package comparison");
  const git = async (...args: string[]) => {
    const { stdout } = await run("git", [...settings, "-C", root, ...args], {
      env,
      timeout,
      signal,
      encoding: "buffer",
      maxBuffer: 64 * 1024,
    });
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(stdout).split("\0").filter(Boolean);
  };
  const manifests = [];
  for (let folder = dirname(path); folder !== "."; folder = dirname(folder))
    manifests.push(join(folder, "package.json"));
  const found = await git("ls-tree", "-z", "--name-only", base, "--", ...manifests);
  const folder = dirname(manifests.find((name) => found.includes(name)) ?? "package.json");
  const files = await git("diff", "--no-renames", "--name-only", "-z", base, "HEAD", "--", folder);
  return files.filter((name) => name !== path);
}

const editors = [
  { name: "Visual Studio Code", aliases: ["code", "vscode"] },
  { name: "Cursor", aliases: [] },
];

/** Look only at the folder itself. The agent controls everything inside. */
export function workspaceEditor(
  dataRoot: string,
  {
    platform = process.platform,
    applications = ["/Applications", join(homedir(), "Applications")],
    execute = run,
  }: { platform?: NodeJS.Platform; applications?: string[]; execute?: Execute } = {},
) {
  if (!isAbsolute(dataRoot)) throw new TypeError("dataRoot must be an absolute path");
  const env = { HOME: homedir(), PATH: "/usr/bin:/bin" };
  async function folder(project: string, id: string) {
    const path = runPaths(dataRoot, project, id)?.workspace;
    if (!path) return;
    try {
      if ((await lstat(path)).isDirectory() && (await realpath(path)) === path) return path;
    } catch {
      // Cleanup can remove a run at any time.
    }
  }

  async function installed(choice?: string) {
    const found = [];
    for (const { name, aliases } of editors) {
      if (choice && ![name.toLowerCase(), ...aliases].includes(choice.toLowerCase())) continue;
      for (const root of applications) {
        const app = join(root, `${name}.app`);
        const bundle = await stat(app).catch(() => undefined);
        if (!bundle?.isDirectory()) continue;
        found.push({ name, app });
        break;
      }
    }
    if (found.length < 2) return found[0];
    const dated = await Promise.all(
      found.map(async (editor) => {
        const date = await execute("/usr/bin/mdls", ["-raw", "-name", "kMDItemLastUsedDate", editor.app], {
          env,
          timeout: 1500,
        }).then(
          ({ stdout }) => Date.parse(stdout) || 0,
          () => 0,
        );
        return { ...editor, date };
      }),
    );
    return dated.sort((a, b) => b.date - a.date)[0];
  }

  return {
    supported: platform === "darwin",
    async exists(project: string, id: string) {
      return !!(await folder(project, id));
    },
    async open(project: string, id: string, choice?: string) {
      if (platform !== "darwin") return { reason: "Opening an agent's folder is available only on macOS." };
      const editor = await installed(choice);
      if (choice && !editor) return { reason: "The selected editor is unknown or not installed." };
      const path = await folder(project, id);
      if (!path) return { reason: "This run has no workspace folder." };
      try {
        await execute("/usr/bin/open", ["-a", editor?.app ?? "Finder", path], { env, timeout: 5000 });
        return { editor: editor?.name ?? "Finder" };
      } catch {
        return { reason: "The workspace folder could not be opened." };
      }
    },
  };
}

import { execFile } from "node:child_process";
import { lstat, opendir } from "node:fs/promises";
import { join } from "node:path";
import { debuglog } from "node:util";
import type { ChangeSummary } from "@acharapakha/factory-contracts";
import { EXACT_LIMITS } from "@acharapakha/factory-platform/scan";
import { GIT_OBJECT_ID } from "@acharapakha/factory-ports/code-host";

const environment = {
  PATH: "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin",
  HOME: "/nonexistent",
  LC_ALL: "C",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_TERMINAL_PROMPT: "0",
  GIT_ATTR_NOSYSTEM: "1",
  GIT_ALLOW_PROTOCOL: "",
  GIT_NO_REPLACE_OBJECTS: "1",
};

const flags = [
  "-c",
  "core.hooksPath=/dev/null",
  "-c",
  "credential.helper=",
  "-c",
  "submodule.recurse=false",
  "-c",
  "core.commitGraph=false",
  "-c",
  "core.multiPackIndex=false",
];

export function objectId(value: unknown, length: number): value is string {
  return typeof value === "string" && value.length === length && GIT_OBJECT_ID.test(value) && !/^0+$/.test(value);
}

function requireValid(condition: unknown): asserts condition {
  if (!condition) throw new Error("Untrusted Git data");
}

function text(bytes: Buffer) {
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
}

export class ScanOverflow extends Error {
  readonly prefix: Buffer;

  constructor(prefix: Buffer) {
    super("Scan input too large");
    this.prefix = prefix;
  }
}

// Only the first pack operation sees the frozen clone's objects. Git always runs in a new bare repository.
export function mirror(cwd: string, length: number) {
  function git(args: string[], input?: Buffer, env: NodeJS.ProcessEnv = environment): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      requireValid(!debuglog("child_process").enabled);
      let writeFailed = false;
      const child = execFile(
        "git",
        [...flags, ...args],
        {
          cwd,
          env: { ...env, GIT_DIR: cwd },
          encoding: "buffer",
          timeout: 30000,
          killSignal: "SIGKILL",
          maxBuffer: EXACT_LIMITS.maxInputBytes,
        },
        (error, stdout) => {
          if (error?.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" && stdout.length === EXACT_LIMITS.maxInputBytes)
            reject(new ScanOverflow(stdout));
          else if (error || writeFailed) reject(new Error("Git failed"));
          else resolve(stdout);
        },
      );
      child.stdin
        ?.on("error", () => {
          writeFailed = true;
          child.kill("SIGKILL");
        })
        .end(input);
    });
  }

  async function fetch(runPath: string, base: string, head: string) {
    const dir = join(runPath, ".git");
    const objects = join(dir, "objects");
    for (const path of [runPath, dir, objects]) requireValid((await lstat(path)).isDirectory());
    for await (const entry of await opendir(objects, { recursive: true })) {
      requireValid((entry.isFile() || entry.isDirectory()) && !/^(http-)?alternates$/i.test(entry.name));
    }
    const format = length === 64 ? "sha256" : "sha1";
    await git(["init", "--bare", "--template=", `--object-format=${format}`]);
    await git(
      ["pack-objects", "--revs", "--no-reuse-object", "--no-reuse-delta", "objects/pack/pack"],
      Buffer.from(`${head}\n`),
      { ...environment, GIT_OBJECT_DIRECTORY: objects },
    );
    await git(["fsck", "--strict", "--full", "--no-dangling", head]);
    for (const revision of [base, head]) requireValid(text(await git(["cat-file", "-t", revision])) === "commit\n");
    await git(["merge-base", "--is-ancestor", base, head]);
    const lines = text(await git(["rev-list", "--parents", `${base}..${head}`, "--"])).trim();
    requireValid(lines);
    return lines.split("\n").map((line) => {
      const [id, parent, ...rest] = line.split(" ");
      requireValid(objectId(id, length) && objectId(parent, length) && rest.every((p) => objectId(p, length)));
      return { id, parent };
    });
  }

  // A diff omits empty subtrees. Ask Git for the empty tree ID in this mirror's object format.
  let emptyTree: string | undefined;
  async function treeNames(id: string) {
    emptyTree ??= text(await git(["hash-object", "-t", "tree", "--stdin"])).trim();
    // --format quotes unusual names even with -z. Raw entries separate the header and path with a tab.
    const entries = await git(["ls-tree", "-r", "-t", "-z", id]);
    const names: string[] = [];
    for (let start = 0; start < entries.length; ) {
      const end = entries.indexOf(0, start);
      const tab = entries.indexOf(9, start);
      requireValid(tab > start + length && end > tab + 1 && entries.toString("ascii", tab - length, tab) !== emptyTree);
      // Decode each path separately so retaining one name cannot pin the whole listing.
      names.push(text(entries.subarray(tab + 1, end)));
      start = end + 1;
    }
    return names;
  }

  const diff = ["diff", "--no-renames", "--no-ext-diff", "--no-textconv", "--ignore-submodules=none"];
  async function changes(base: string, head: string) {
    // With -z the raw entries precede the numstat entries. Names can include tabs and newlines.
    const fields = text(await git([...diff, "--no-abbrev", "--raw", "--numstat", "-z", base, head, "--"])).split("\0");
    requireValid(fields.pop() === "" && fields.length % 3 === 0);
    const files: ChangeSummary["files"] = [];
    const blobs = new Set<string>();
    const symlinks: { path: string; blob: string }[] = [];
    const count = fields.length / 3;
    for (let i = 0; i < count; i++) {
      const header = fields[2 * i];
      const path = fields[2 * i + 1];
      const stat = fields[2 * count + i];
      requireValid(header && path && stat && path.toLowerCase() !== ".gitmodules");
      // Only regular files and symlinks are data. In particular, refuse gitlinks on either side.
      const match =
        /^:(?:100644|100755|120000|000000) (100644|100755|120000|000000) [0-9a-f]+ ([0-9a-f]+) ([ADMT])$/.exec(header);
      const counts = /^(?:(\d+)\t(\d+)|-\t-)\t(.*)$/s.exec(stat);
      requireValid(match && counts && counts[3] === path);
      const [, mode, blob, kind] = match;
      if (kind !== "D") {
        requireValid(objectId(blob, length));
        if (mode === "120000") symlinks.push({ path, blob });
        blobs.add(blob);
      }
      files.push({
        path,
        status: kind === "A" ? "added" : kind === "D" ? "deleted" : "modified",
        additions: Number(counts[1] ?? 0),
        deletions: Number(counts[2] ?? 0),
        binary: counts[1] === undefined,
      });
    }
    const patch = await git([...diff, "--binary", "--full-index", base, head, "--"]);
    requireValid(Boolean(patch.length) === Boolean(files.length));
    return { files, blobs, symlinks, patch };
  }

  async function patchId(patch: Buffer) {
    if (!patch.length) return null;
    const [id, commit, ...extra] = text(await git(["patch-id", "--stable"], patch))
      .trim()
      .split(" ");
    requireValid(objectId(id, length) && commit === "0".repeat(length) && !extra.length);
    return id;
  }

  async function ancestry(head: string) {
    const ids = text(await git(["rev-list", head, "--"]))
      .trim()
      .split("\n");
    requireValid(ids.every((id) => objectId(id, length)));
    return new Set(ids);
  }

  return {
    fetch,
    treeNames,
    changes,
    patchId,
    ancestry,
    read: (type: "commit" | "blob", id: string) => git(["cat-file", type, id]),
  };
}

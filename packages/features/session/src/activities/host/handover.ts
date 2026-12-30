import { createHash } from "node:crypto";
import {
  chmod,
  copyFile,
  lstat,
  mkdir,
  readdir,
  readFile,
  readlink,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { mirror, objectId, type RunGit } from "./git.ts";
import { requireHost } from "./private.ts";
import { workLocation, workMember } from "./unfinished.ts";

function check(ok: unknown): asserts ok {
  requireHost(ok, "handover_unverified");
}
const decode = (data: Buffer) => new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(data);

// The sandbox has been removed. Read only plain files below real directories, including for symbolic HEAD.
async function plain(root: string, name: string) {
  let path = root;
  for (const part of name.split("/")) {
    check(/^[\w.-]+$/.test(part) && part !== "." && part !== ".." && (await lstat(path)).isDirectory());
    path = join(path, part);
  }
  check((await lstat(path)).isFile());
  return readFile(path);
}

type Writer = { projectId: string; assignmentId: string; runId: string; base: string; stopped: boolean };
export async function handoverCheckout(
  input: {
    folder: string;
    runs: string;
    writers: Writer[];
    repository: string;
    base: string;
    published?: { mirror: string; head: string };
    branch: string;
  },
  clean: (text: string) => Promise<boolean>,
  run?: RunGit,
) {
  const { folder, runs, repository, base, published, branch } = input;
  const candidates = [];
  for (const writer of input.writers) {
    const slot = workLocation(writer, join(runs, writer.runId, "workspace"), writer.base);
    check(slot);
    const name = await workMember(slot);
    if (name) {
      check(name.slice(0, -65) === writer.runId);
      candidates.push({ path: join(slot, name), writer });
    }
  }
  requireHost(candidates.length <= 1, "multiple_writers");
  const [source] = candidates;
  requireHost(
    input.writers.every((w) => !w.stopped || source?.writer === w),
    "missing_writer",
  );
  const start = source?.writer.base ?? base;
  let head = published?.head ?? base;
  let from = published?.mirror ?? repository;
  const work = join(folder, "work");
  const dir = join(folder, "repository");
  await mkdir(work, { mode: 0o700 });
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const git = mirror(dir, start.length, run);
  if (source) {
    check((await lstat(source.path)).isDirectory());
    from = join(source.path, ".git");
    const ref = decode(await plain(from, "HEAD")).trim();
    head = ref.startsWith("ref: refs/heads/") ? decode(await plain(from, ref.slice(5))).trim() : ref;
  }
  check(objectId(start, start.length) && objectId(head, start.length));
  await git.init();
  const url = decode(
    await mirror(repository, start.length, run).local(["config", "--local", "--get", "remote.origin.url"]),
  ).trim();
  check(/^https:\/\/[\w.-]+(?::\d+)?\/[\w.-]+\/[\w.-]+\.git$/.test(url) && (await clean(url)));
  await git.local(["remote", "add", "origin", url]);
  await git.local(["config", "core.bare", "false"]);
  await git.local(["symbolic-ref", "HEAD", `refs/heads/${branch}`]);
  await git.take(from, head);
  await git.verify([head], [start, head]);
  check(await git.isAncestor(start, head));
  await git.updateRef("HEAD", head);
  const local = (args: [string, ...string[]], bytes?: Buffer, index?: string) => git.local(args, bytes, work, index);
  const revision = async (arg: string) => decode(await local(["rev-parse", "--verify", arg])).trim();
  check((await revision("HEAD")) === head);
  const scanChange = async (before: string, after: string) => {
    const { files, blobs } = await git.changes(before, after);
    check(await clean(files.map((f) => f.path).join("\n")));
    const contents = new Map<string, Buffer>();
    await git.readBlobs(new Set(blobs.map((b) => b.id)), contents);
    for (const bytes of contents.values()) check(await clean(bytes.toString()));
  };
  if (head !== start)
    for (const { id, parent } of await git.commitsBetween(start, head)) {
      check(await clean((await git.read("commit", id)).toString()));
      await scanChange(parent, id);
    }
  if (!source) {
    await local(["reset", "--hard", head]);
    check(!(await local(["status", "--porcelain"])).length);
    await rename(dir, join(work, ".git"));
    return published ? "Last finished change" : "No change was recorded, starting from the ticket base";
  }

  // Read only the stage records of a private index copy. Rebuild without cached stats, flags or extensions.
  const index = join(folder, "index");
  await writeFile(index, await plain(from, "index"), { flag: "wx", mode: 0o600 });
  const ls: [string, ...string[]] = ["ls-files", "--stage", "-z"];
  const staged = await local(ls, undefined, index);
  await rm(index);
  const tracked = new Map<string, string>();
  for (const entry of decode(staged).split("\0").slice(0, -1)) {
    const [, mode, id, path] = /^(100644|100755|120000) ([a-f0-9]+) 0\t(.+)$/s.exec(entry) ?? [];
    check(path && objectId(id, start.length));
    tracked.set(path, `${mode} ${id}`);
  }
  await local(["update-index", "-z", "--index-info"], staged);
  const ids = [...tracked.values()].map((entry) => entry.slice(7));
  if (ids.length) await git.take(from, ids.join("\n"));
  const tree = decode(await local(["write-tree"])).trim();
  await git.verify([head, tree], [head]);
  check((await local(ls)).equals(staged));
  await scanChange(head, tree);

  // Let Git interpret ignore rules only in the new checkout. Never give Git the original work tree or its config.
  const root = source.path;
  const paths: string[] = [];
  async function walk(prefix: string) {
    for (const bytes of await readdir(join(root, prefix), { encoding: "buffer" })) {
      const name = decode(bytes);
      if (!prefix && name === ".git") continue;
      check(name.toLowerCase() !== ".git");
      const path = join(prefix, name);
      const entry = await lstat(join(root, path));
      if (entry.isDirectory()) await walk(path);
      else {
        check(entry.isFile() || entry.isSymbolicLink());
        paths.push(path);
      }
    }
  }
  await walk("");
  const copy = async (path: string) => {
    const src = join(source.path, path),
      dest = join(work, path);
    await mkdir(dirname(dest), { recursive: true, mode: 0o700 });
    const info = await lstat(src);
    const link = info.isSymbolicLink();
    const bytes = link ? await readlink(src, { encoding: "buffer" }) : await readFile(src);
    const mode = link ? "120000" : info.mode & 0o100 ? "100755" : "100644";
    const oid = createHash(head.length === 40 ? "sha1" : "sha256")
      .update(`blob ${bytes.length}\0`)
      .update(bytes)
      .digest("hex");
    if (tracked.get(path) !== `${mode} ${oid}`) check(await clean(`${path}\n${bytes.toString()}`));
    if (link) await symlink(bytes, dest);
    else {
      await copyFile(src, dest, 1);
      await chmod(dest, info.mode & 0o777);
    }
    check(
      (await lstat(dest)).mode === info.mode &&
        (link ? await readlink(dest, { encoding: "buffer" }) : await readFile(dest)).equals(bytes),
    );
  };
  for (const path of paths) if (basename(path) === ".gitignore") await copy(path);
  const ignored = new Set(
    decode(
      await local(["check-ignore", "-z", "--stdin"], Buffer.from(paths.join("\0") + (paths.length ? "\0" : ""))),
    ).split("\0"),
  );
  for (const path of paths) {
    if (ignored.has(path)) {
      if (basename(path) === ".gitignore") await rm(join(work, path));
    } else if (basename(path) !== ".gitignore") await copy(path);
  }
  check((await local(ls)).equals(staged) && (await revision("HEAD")) === head);
  await rename(dir, join(work, ".git"));
  return "Interrupted writer, including staged and local edits";
}

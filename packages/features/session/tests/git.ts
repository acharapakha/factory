// Model object reads at the Git command boundary. No fixture code, hooks or filters are executed.
import { afterEach, expect } from "bun:test";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import type { PushHost } from "../src/activities/host/index.ts";

type Entry = { id: string; mode: string };
type Tree = Map<string, Entry>;
type Commit = { tree: string; parents: string[]; message: string };
const blobs = new Map<string, Buffer>(),
  trees = new Map<string, Tree>(),
  commits = new Map<string, Commit>();
/** The index files other than a repository's own. */
const indexes = new Map<string, Tree>();
class Repo {
  head = "";
  branch = "main";
  refs = new Map<string, string>();
  staged: Tree = new Map();
  length = 40;
  badDiff = false;
  conflict = "";
}
const repos = new Map<string, Repo>();
let observe = (args: readonly string[]) => {
  void args;
};
export function observeGit(record: typeof observe) {
  observe = record;
}
let fault: ((command: string) => { code: number | string; killed?: boolean; stderr: string } | undefined) | undefined;
export function failGit(next: typeof fault) {
  fault = next;
}
afterEach(() => {
  repos.clear();
  indexes.clear();
  blobs.clear();
  trees.clear();
  commits.clear();
  observe = () => {};
  fault = undefined;
});
function must<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("Missing Git object");
  return value;
}
function repo(cwd: string) {
  return repos.get(cwd) ?? repos.get(join(cwd, ".git")) ?? new Repo();
}
function hash(bytes: Buffer | string, n: number) {
  return createHash(n === 40 ? "sha1" : "sha256")
    .update(bytes)
    .digest("hex");
}
function blob(bytes: Buffer, n: number) {
  const id = hash(bytes, n);
  blobs.set(id, bytes);
  return id;
}
function treeId(tree: Tree, n: number) {
  const id = hash(JSON.stringify([...tree].sort()), n);
  trees.set(id, tree);
  return id;
}
function treeOf(id: string) {
  return must(trees.get(commits.get(id)?.tree ?? id));
}
function history(id: string, seen = new Set<string>()) {
  if (!id || seen.has(id)) return seen;
  seen.add(id);
  for (const parent of must(commits.get(id)).parents) history(parent, seen);
  return seen;
}
function files(cwd: string, n: number, folder = "", out: Tree = new Map()) {
  for (const entry of readdirSync(join(cwd, folder), { withFileTypes: true })) {
    const name = join(folder, entry.name);
    if ([".git", "ignored", "installed"].includes(name)) continue;
    if (entry.isDirectory()) {
      files(cwd, n, name, out);
      continue;
    }
    const path = join(cwd, name),
      link = entry.isSymbolicLink();
    out.set(name, {
      id: blob(link ? Buffer.from(readlinkSync(path)) : readFileSync(path), n),
      mode: link ? "120000" : "100644",
    });
  }
  return out;
}
function restore(cwd: string, tree: Tree) {
  for (const path of readdirSync(cwd))
    if (![".git", "installed"].includes(path)) rmSync(join(cwd, path), { recursive: true, force: true });
  for (const [name, entry] of tree) {
    const path = join(cwd, name);
    mkdirSync(dirname(path), { recursive: true });
    const bytes = must(blobs.get(entry.id));
    if (entry.mode === "120000") symlinkSync(bytes.toString(), path);
    else writeFileSync(path, bytes);
  }
}
function changed(a: Tree, b: Tree) {
  return [...new Set([...a.keys(), ...b.keys()])]
    .filter((name) => a.get(name)?.id !== b.get(name)?.id || a.get(name)?.mode !== b.get(name)?.mode)
    .sort();
}
function lines(entry?: Entry) {
  return entry ? must(blobs.get(entry.id)).toString().replace(/\n$/, "").split("\n") : [];
}
function diff(a: Tree, b: Tree, n: number, args: readonly string[]) {
  const paths = changed(a, b).filter(
    (path) =>
      !args.some(
        (arg) =>
          arg.includes("exclude,glob") &&
          ((arg.endsWith("pnpm-lock.yaml") && path === "pnpm-lock.yaml") ||
            (arg.endsWith("tests/**") && path.startsWith("tests/"))),
      ),
  );
  if (args.includes("--name-only")) return paths.map((p) => p + (args.includes("-z") ? "\0" : "\n")).join("");
  let raw = "",
    stat = "",
    patch = "";
  for (const path of paths) {
    const left = a.get(path),
      right = b.get(path),
      zero = "0".repeat(n);
    raw +=
      ":" +
      (left?.mode ?? "000000") +
      " " +
      (right?.mode ?? "000000") +
      " " +
      (left?.id ?? zero) +
      " " +
      (right?.id ?? zero) +
      " " +
      (!left ? "A" : !right ? "D" : "M") +
      "\0" +
      path +
      "\0";
    const binary = [left, right].some((e) => e && blobs.get(e.id)?.includes(0));
    const old = binary ? [] : lines(left),
      next = binary ? [] : lines(right);
    const plus = next.filter((line) => !old.includes(line)),
      minus = old.filter((line) => !next.includes(line));
    stat += `${binary ? "-\t-" : `${plus.length}\t${minus.length}`}\t${path}\0`;
    patch +=
      "diff --git a/" +
      path +
      " b/" +
      path +
      "\n" +
      (args.includes("--cached") ? `index ${left?.id ?? zero}..${right?.id ?? zero} 100644\n` : "") +
      minus.map((line) => `-${line}\n`).join("") +
      plus.map((line) => `+${line}\n`).join("");
  }
  return args.includes("--raw") ? raw + stat : args.includes("--numstat") ? stat : patch;
}
class Exit extends Error {
  readonly code = 1;
  readonly output: string;
  constructor(output = "") {
    super("Git command failed");
    this.output = output;
  }
}
function merge(main: string, change: string, n: number, began?: string) {
  const parents = history(main);
  const base = treeOf(began ?? must([...history(change)].find((id) => parents.has(id))));
  const other = treeOf(change),
    result = new Map(treeOf(main)),
    clashes = [];
  for (const path of changed(base, other)) {
    const left = result.get(path),
      right = other.get(path),
      old = base.get(path);
    if (left?.id === right?.id) continue;
    if (!left && old && right) {
      const renamed = [...result].find(([name, e]) => !base.has(name) && e.id === old.id);
      if (renamed) {
        result.set(renamed[0], right);
        continue;
      }
    }
    if (left?.id === old?.id) {
      if (right) result.set(path, right);
      else result.delete(path);
      continue;
    }
    const before = lines(old),
      a = lines(left),
      b = lines(right);
    const merged = a.map((line, i) => (line === before[i] ? b[i] : line));
    if (
      a.length !== b.length ||
      a.length !== before.length ||
      a.some((line, i) => line !== before[i] && b[i] !== before[i] && line !== b[i])
    ) {
      clashes.push(path);
      if (!left && right) result.set(path, right);
    } else result.set(path, { mode: "100644", id: blob(Buffer.from(`${merged.join("\n")}\n`), n) });
  }
  const id = treeId(result, n);
  if (clashes.length) throw new Exit([id, ...clashes, ""].join("\0"));
  return `${id}\0`;
}
export function gitCommand(cwd: string, argv: readonly string[], input: Buffer = Buffer.alloc(0)): string | Buffer {
  const args = [...argv];
  while (args[0] === "-c") args.splice(0, 2);
  if (args[0] === "--literal-pathspecs") args.shift();
  const cmd = args.shift(),
    last = args.at(-1) ?? "",
    first = args[0] ?? "";
  const bare = args.includes("--bare"),
    dir = bare ? cwd : join(cwd, ".git");
  const r = cmd === "init" ? new Repo() : repo(cwd);
  const n = r.length;
  const revision = (ref: string) => (ref === "HEAD" ? r.head : (r.refs.get(ref) ?? ref));
  const save = (where: string, id: string) => {
    const file = join(where, "objects", id.slice(0, 2), id.slice(2));
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, id);
  };
  switch (cmd) {
    case "init":
      r.length = args.includes("--object-format=sha256") ? 64 : 40;
      r.branch = args.find((x) => x.startsWith("--initial-branch="))?.split("=")[1] ?? "main";
      repos.set(dir, r);
      mkdirSync(join(dir, "objects/info"), { recursive: true });
      mkdirSync(join(dir, "refs"), { recursive: true });
      return "";
    case "clone": {
      const source = repo(must(args.at(-2)));
      const branch = args.includes("-b") ? must(args[args.indexOf("-b") + 1]) : source.branch;
      const head = source.refs.get(branch) ?? source.head;
      const dest = bare ? last : join(last, ".git");
      repos.set(dest, Object.assign(new Repo(), { head, branch, length: source.length }));
      save(dest, head);
      if (!bare) restore(last, treeOf(head));
      return "";
    }
    case "fetch": {
      const source = repo(must(args.at(-2)));
      const head = source.refs.get(last.slice(1).split(":")[0] ?? "") ?? last;
      r.head = head;
      save(repos.has(cwd) ? cwd : dir, head);
      return "";
    }
    case "config":
      r.badDiff = args.includes("diff.orderFile");
      return "";
    case "update-ref":
      r.refs.set(first, last);
      return "";
    case "mv":
      renameSync(join(cwd, must(args.at(-2))), join(cwd, last));
      return "";
    case "add":
    case "clean":
    case "repack":
      return "";
    case "update-index": {
      if (args.includes("--cacheinfo")) {
        const [mode, id, name] = last.split(",");
        if (mode && id && name) r.staged.set(name, { mode, id });
      } else
        for (const match of input.toString().matchAll(/(\d+) (\w+)\t([^\n]+)/g))
          r.staged.set(must(match[3]), { mode: must(match[1]), id: must(match[2]) });
      return "";
    }
    case "commit":
    case "commit-tree": {
      const tree =
        cmd === "commit"
          ? treeId(new Map([...files(cwd, n), ...r.staged]), n)
          : first === "HEAD^{tree}"
            ? must(commits.get(r.head)).tree
            : first;
      const parents =
        cmd === "commit"
          ? args.includes("--amend")
            ? must(commits.get(r.head)).parents
            : [r.head].filter(Boolean)
          : args.flatMap((arg, i) => (arg === "-p" ? [must(args[i + 1])] : []));
      const message =
        (args[args.findIndex((x) => /^-\w*m$/.test(x)) + 1] && args.some((x) => /^-\w*m$/.test(x))
          ? args[args.findIndex((x) => /^-\w*m$/.test(x)) + 1]
          : input.toString()
        )?.trim() ?? "";
      const commit = { tree, parents, message },
        id = hash(JSON.stringify(commit), n);
      commits.set(id, commit);
      save(cmd === "commit" || !repos.has(cwd) ? dir : cwd, id);
      if (cmd === "commit") {
        r.head = id;
        r.refs.set(r.branch, id);
      }
      return id;
    }
    case "checkout":
    case "reset":
    case "read-tree": {
      if (args.includes("--")) {
        const ix = args.indexOf("--");
        const tree = treeOf(must(args[ix - 1]));
        for (const path of args.slice(ix + 1)) {
          const e = tree.get(path);
          if (e) {
            mkdirSync(dirname(join(cwd, path)), { recursive: true });
            writeFileSync(join(cwd, path), must(blobs.get(e.id)));
          }
        }
        return "";
      }
      if (args.includes("-qb")) {
        r.branch = last;
        r.refs.set(last, r.head);
        return "";
      }
      if (args.includes("--orphan")) {
        r.branch = last;
        r.head = "";
        return "";
      }
      if (cmd === "checkout") r.branch = args.includes("--detach") ? "" : last;
      const id =
        last === "--hard"
          ? r.head
          : last.endsWith("~1")
            ? must(commits.get(revision(last.slice(0, -2)))?.parents[0])
            : revision(last);
      if (cmd !== "read-tree") r.head = id;
      if (args.includes("--soft")) return "";
      r.staged.clear();
      restore(cwd, treeOf(id));
      return "";
    }
    case "status":
      return r.conflict || changed(treeOf(r.head), files(cwd, n)).join("\n");
    case "rev-parse":
    case "show": {
      const [ref, path] = last.replace(/\^\{(tree|commit)\}$/, "").split(":");
      const id = revision(must(ref));
      if (path) {
        const entry = must(treeOf(id).get(path));
        return cmd === "show" ? must(blobs.get(entry.id)) : entry.id;
      }
      return last.endsWith("^{tree}") ? must(commits.get(id)).tree : id;
    }
    case "merge-tree":
      return merge(must(args.at(-2)), last, n, args.find((x) => x.startsWith("--merge-base="))?.slice(13));
    case "merge-base":
      if (!history(last).has(must(args.at(-2)))) throw new Exit();
      return "";
    case "log":
    case "rev-list": {
      if (args.includes("--max-count=1")) return history(must(args[2]).slice(1)).has(must(args[1])) ? "" : "1";
      const ref = last === "--" ? must(args.at(-2)) : last;
      if (args.includes("--format=%ct")) return "1790000000";
      const [one, two] = ref.split("..");
      const exclude = two ? history(must(one)) : new Set<string>();
      const ids = [...history(must(two ?? one))].filter((id) => !exclude.has(id));
      if (cmd === "rev-list")
        return ids
          .map((id) => [id, ...(args.includes("--parents") ? must(commits.get(id)).parents : [])].join(" "))
          .join("\n");
      if (two)
        return ids
          .reverse()
          .map((id) => must(commits.get(id)).message)
          .join("\0");
      const commit = must(commits.get(ref));
      return (args.find((x) => x.startsWith("--format=")) ?? "")
        .slice(9)
        .replace("%P", commit.parents.join(" "))
        .replace("%B", commit.message);
    }
    case "hash-object":
      return args.includes("tree") ? treeId(new Map(), n) : blob(input, n);
    case "mktree": {
      const tree: Tree = new Map();
      for (const m of input.toString().matchAll(/(\d+) \w+ (\w+)\t([^\n]+)/g))
        tree.set(must(m[3]), { mode: must(m[1]), id: must(m[2]) });
      return treeId(tree, n);
    }
    case "ls-tree": {
      const tree = new Map(treeOf(last));
      for (const name of tree.keys()) {
        let folder = dirname(name);
        while (folder !== ".") {
          if (!tree.has(folder)) tree.set(folder, { mode: "040000", id: hash(folder, n) });
          folder = dirname(folder);
        }
      }
      return [...tree]
        .map(
          ([path, e]) =>
            e.mode +
            " " +
            (e.mode === "040000" ? "tree" : "blob") +
            " " +
            e.id +
            "\t" +
            path +
            (args.includes("-z") ? "\0" : "\n"),
        )
        .join("");
    }
    case "cat-file": {
      if (first === "--batch")
        return Buffer.concat(
          input
            .toString()
            .trim()
            .split("\n")
            .map((id) => {
              const bytes = must(blobs.get(id));
              return Buffer.concat([Buffer.from(`${id} blob ${bytes.length}\n`), bytes, Buffer.from("\n")]);
            }),
        );
      if (first === "--batch-check") return `${input.toString().trim()} missing\n`;
      if (first === "-e" && !existsSync(join(cwd, "objects", last.slice(0, 2), last.slice(2)))) throw new Exit();
      if (first === "blob") return must(blobs.get(last));
      const commit = must(commits.get(last));
      return first === "-t" ? "commit\n" : `tree ${commit.tree}\n\n${commit.message}\n`;
    }
    case "fsck":
      return "";
    case "patch-id":
      return `${hash(input.toString().replace(/\s/g, ""), n)} ${"0".repeat(n)}`;
    case "diff": {
      if (r.badDiff) throw new Exit();
      if (args.includes("--cached") && r.conflict === "restored") return "";
      const ids = args.filter((arg) => commits.has(arg) || trees.has(arg));
      const left = treeOf(ids[0] ?? r.head),
        right = ids[1] ? treeOf(ids[1]) : files(cwd, n);
      return diff(left, right, n, args);
    }
    default:
      throw new Error(`Unsupported Git command ${cmd}`);
  }
}
export function gitInput(cwd: string, input: string, ...args: string[]) {
  return gitCommand(cwd, args, Buffer.from(input)).toString().trim();
}
export function git(cwd: string, ...args: string[]) {
  return gitInput(cwd, "", ...args);
}
function indexCommand(file: string, [step, last]: readonly string[], n: number, input: Buffer = Buffer.alloc(0)) {
  if (step === "read-tree") indexes.set(file, new Map(treeOf(must(last))));
  const index = must(indexes.get(file));
  if (step === "write-tree") return treeId(index, n);
  for (const [, mode, id, path] of input.toString().matchAll(/(\d+) (\w+)\t([^\0]+)\0/g))
    index.set(must(path), { mode: must(mode), id: must(id) });
  return "";
}
export const runGit: NonNullable<PushHost["runGit"]> = ({ args, cwd, input, maxBuffer, env }, done) => {
  // None of the repository's hooks, filters, replacement refs or user settings may affect inspection.
  expect(args.slice(0, 10)).toEqual([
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
  ]);
  expect(env).toMatchObject({
    GIT_DIR: cwd,
    HOME: "/nonexistent",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_ATTR_NOSYSTEM: "1",
    GIT_ALLOW_PROTOCOL: "",
    GIT_NO_REPLACE_OBJECTS: "1",
  });
  expect(existsSync(join(cwd, "hooks"))).toBeFalse();
  const cmd = args.slice(10),
    step = must(cmd[0]);
  observe(cmd);
  const failure = fault?.(step);
  if (failure) {
    done(Object.assign(new Error(), failure), Buffer.alloc(0), Buffer.from(failure.stderr));
    return;
  }
  try {
    if (step === "pack-objects") {
      const source: string = JSON.parse(env.GIT_ALTERNATE_OBJECT_DIRECTORIES ?? "");
      const id = must(input).toString().trim(),
        path = join(source, id.slice(0, 2), id.slice(2));
      if (!existsSync(path)) {
        done(Object.assign(new Error(), { code: 128 }), Buffer.alloc(0), Buffer.from(`fatal: bad object ${id}`));
        return;
      }
      if (readFileSync(path, "utf8") !== id) throw new Exit();
      const dest = join(cwd, "objects", id.slice(0, 2));
      mkdirSync(dest, { recursive: true });
      writeFileSync(join(dest, id.slice(2)), id);
      done(null, Buffer.alloc(0), Buffer.alloc(0));
      return;
    }
    const result = Buffer.from(
      env.GIT_INDEX_FILE ? indexCommand(env.GIT_INDEX_FILE, cmd, repo(cwd).length, input) : gitCommand(cwd, cmd, input),
    );
    done(
      result.length > maxBuffer ? Object.assign(new Error(), { code: "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" }) : null,
      result.subarray(0, maxBuffer),
      Buffer.alloc(0),
    );
  } catch (error) {
    if (!(error instanceof Exit)) throw error;
    done(Object.assign(error, { code: error.code }), Buffer.from(error.output), Buffer.alloc(0));
  }
};

function mergeResult(main: string, change: string, n: number, began: string) {
  try {
    return merge(main, change, n, began).split("\0").filter(Boolean);
  } catch (error) {
    if (!(error instanceof Exit)) throw error;
    return error.output.split("\0").filter(Boolean);
  }
}

// Capture and restore a sandbox change without running the container's shell.
export function workspaceCommand(cwd: string, program: string, args: string[], input?: Uint8Array) {
  const r = repo(cwd);
  const reply = (stdout: string | Buffer = "", status = 0, stderr = "") => ({
    stdout: Buffer.from(stdout),
    status,
    stderr: Buffer.from(stderr),
  });
  if (program === "git" && args[0] === "rev-parse") return reply(r.head);
  if (program === "git" && args.includes("--porcelain=v1") && args.includes("-z")) {
    const head = treeOf(r.head);
    const current = files(cwd, r.length);
    return reply(
      changed(head, current)
        .map((path) => {
          const state = r.conflict === `UU ${path}` ? "UU" : head.has(path) ? " M" : "??";
          return `${state} ${path}\0`;
        })
        .join(""),
    );
  }
  if (program === "git" && args[0] === "ls-files") return reply(r.conflict);
  if (program === "sh" && args[1]?.includes("cherry-pick")) {
    const finished = must(r.refs.get(must(args.at(-2))));
    const [tree, ...clashes] = mergeResult(r.head, finished, r.length, must(args.at(-1)));
    const theirs = treeOf(finished);
    restore(cwd, treeOf(must(tree)));
    for (const name of clashes) {
      const path = join(cwd, name);
      const deleted = !treeOf(r.head).has(name);
      r.conflict = `${deleted ? "DU" : "UU"} ${name}`;
      if (deleted) continue;
      const [ours, other] = [readFileSync(path, "utf8"), must(blobs.get(must(theirs.get(name)).id))];
      writeFileSync(path, `<<<<<<<\n${ours}=======\n${other}>>>>>>>\n`);
    }
    return reply();
  }
  if (program === "sh" && !input) {
    git(cwd, "reset", "--hard", r.head);
    return reply();
  }
  if (!input) {
    const current = files(cwd, r.length);
    const patch = treeId(current, r.length);
    const parts: Buffer[] = [Buffer.from(`${patch.length}\n${patch}`)];
    for (const [name, entry] of current) parts.push(Buffer.from(`${name}\0`), must(blobs.get(entry.id)), Buffer.of(0));
    return reply(Buffer.concat(parts));
  }
  const patch = Buffer.from(input).toString();
  const tree = trees.get(patch);
  if (tree) {
    restore(cwd, tree);
    r.conflict = "restored";
    return reply();
  }
  if (!patch.startsWith("diff --git") || patch.includes(`index ${"1".repeat(40)}`))
    return reply("", 1, "patch does not apply");
  for (const match of patch.matchAll(/^diff --git a\/(.+) b\/.+\nindex (\w+)\.\.(\w+)/gm)) {
    const name = must(match[1]),
      path = join(cwd, name),
      next = must(blobs.get(must(match[3])));
    if (existsSync(path) && hash(readFileSync(path), r.length) !== match[2]) {
      r.conflict = `UU ${name}`;
      writeFileSync(path, `<<<<<<<\n${readFileSync(path, "utf8")}=======\n${next.toString()}>>>>>>>\n`);
    } else writeFileSync(path, next);
  }
  return reply();
}

// Real Git is used only by the live scenarios.

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Answer, Call } from "@acharapakha/factory-testkit-processes";
import { type DiskCodeHostOptions, diskCodeHost as remote } from "./remote.ts";

export { type DiskCodeHost, type DiskCodeHostOptions, SETTLE_TIME_MS } from "./remote.ts";
export const diskCodeHost = (options: DiskCodeHostOptions) => remote(options, git);
const environment = {
  PATH: process.env.PATH,
  HOME: "/nonexistent",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_AUTHOR_NAME: "Code host",
  GIT_AUTHOR_EMAIL: "host@example.test",
  GIT_COMMITTER_NAME: "Code host",
  GIT_COMMITTER_EMAIL: "host@example.test",
};

/** Git's answer, or undefined when it refuses. */
function git(repository: string, ...args: string[]): Promise<string | undefined> {
  return new Promise((done) => {
    execFile("git", ["-C", repository, ...args], { env: environment, encoding: "utf8" }, (error, out) =>
      done(error ? undefined : out.trim()),
    );
  });
}

/** Where the first commit was made. Other people's later ones come from there, too. */
function seedOf(folder: string) {
  const work = join(folder, "seed");
  const must = async (...args: string[]) => {
    const answer = await git(work, ...args);
    if (answer === undefined) throw new Error(`git ${args[0]} failed`);
    return answer;
  };
  return { work, must };
}

/** Somebody else's work lands on the default branch. Gives its commit. */
export async function moveBranch(
  { folder, repo }: Pick<DiskCodeHostOptions, "folder" | "repo">,
  files: Readonly<Record<string, string>>,
): Promise<string> {
  const { work, must } = seedOf(folder);
  for (const [name, text] of Object.entries(files)) writeFileSync(join(work, name), text);
  await must("add", "--all");
  await must("commit", "--quiet", "--message", "Somebody else's work");
  await must("push", "--quiet", join(folder, "repository.git"), `HEAD:refs/heads/${repo.defaultBranch}`);
  return must("rev-parse", "HEAD");
}

/** Makes the bare repository with one commit on its default branch and gives that commit. */
export async function seedRepository(
  { folder, repo }: Pick<DiskCodeHostOptions, "folder" | "repo">,
  files: Readonly<Record<string, string>>,
  objectFormat: "sha1" | "sha256",
): Promise<string> {
  const { work, must } = seedOf(folder);
  mkdirSync(work, { recursive: true });
  await must("init", "--quiet", `--object-format=${objectFormat}`, `--initial-branch=${repo.defaultBranch}`);
  for (const [name, text] of Object.entries(files)) writeFileSync(join(work, name), text);
  await must("add", "--all");
  await must("commit", "--quiet", "--message", "Start");
  await must("clone", "--quiet", "--bare", ".", join(folder, "repository.git"));
  return must("rev-parse", "HEAD");
}

type Files = Readonly<Record<string, string>>;

/** Git answers for the worker's small, text-only commit graphs. */
export function gitHistory(length = 40) {
  const id = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, length);
  const trees = new Map<string, Files>();
  const blobs = new Map<string, string>();
  const commits = new Map<string, { tree: string; parents: string[]; message: string }>();
  const tree = (files: Files) => {
    const key = id(Object.entries(files).sort());
    trees.set(key, files);
    return key;
  };
  const blob = (content: string) => {
    const key = id(content);
    blobs.set(key, content);
    return key;
  };
  function commit(message: string, files: Files, ...parents: string[]) {
    const value = { tree: tree(files), parents, message: message.trimEnd() };
    const key = id(value);
    commits.set(key, value);
    return key;
  }
  function entry(key: string) {
    const value = commits.get(key);
    if (!value) throw new Error(`Unknown commit ${key}`);
    return value;
  }
  const filesAt = (key: string) => trees.get(commits.get(key)?.tree ?? key) ?? {};
  function ancestors(key: string): string[] {
    return [...new Set([key, ...(commits.get(key)?.parents ?? []).flatMap(ancestors)])];
  }
  const range = (base: string, head: string) => ancestors(head).filter((key) => !ancestors(base).includes(key));
  const paths = (before: Files, after: Files) =>
    [...new Set([...Object.keys(before), ...Object.keys(after)])].sort().filter((path) => before[path] !== after[path]);
  function difference(base: string, head: string, args: readonly string[]) {
    const before = filesAt(base);
    const after = filesAt(head);
    const changes = paths(before, after);
    if (args.includes("--name-only")) return changes.map((path) => `${path}\0`).join("");
    const stats = (path: string) => `${after[path] ? 1 : 0}\t${before[path] ? 1 : 0}\t${path}\0`;
    if (args.includes("--raw")) {
      const mode = (value: string | undefined) => (value === undefined ? "000000" : "100644");
      const oid = (value: string | undefined) => (value === undefined ? "0".repeat(length) : blob(value));
      const raw = changes.map((path) => {
        const a = before[path];
        const b = after[path];
        return `:${mode(a)} ${mode(b)} ${oid(a)} ${oid(b)} ${a === undefined ? "A" : b === undefined ? "D" : "M"}\0${path}\0`;
      });
      return raw.join("") + (args.includes("--numstat") ? changes.map(stats).join("") : "");
    }
    return changes
      .map((path) => {
        const a = before[path];
        const b = after[path];
        const removed = a ? 1 : 0;
        const added = b ? 1 : 0;
        return (
          `--- ${path}\n+++ ${path}\n@@ -${removed},${removed} +${added},${added} @@\n` +
          (a ? `-${a.trimEnd()}\n` : "") +
          (b ? `+${b.trimEnd()}\n` : "")
        );
      })
      .join("");
  }
  const stored = (key: string) => {
    const value = entry(key);
    return `tree ${value.tree}\n${value.parents.map((parent) => `parent ${parent}\n`).join("")}\n${value.message}\n`;
  };
  const directory = (path: string) => mkdirSync(join(path, "objects", "pack"), { recursive: true });

  function answer({ args, cwd, input }: Call): Answer {
    let at = 0;
    while (args[at] === "-c") at += 2;
    const command = args[at];
    const flags = args.slice(at + 1);
    const values = flags.filter((flag) => !flag.startsWith("-"));
    const [first = "", second = ""] = values;
    const lines = (rows: string[]) => rows.map((row) => `${row}\n`).join("");
    switch (command) {
      case "init":
        if (cwd) directory(cwd);
        return {};
      case "pack-objects":
      case "fsck":
        return {};
      case "hash-object":
        return { stdout: `${tree({})}\n` };
      case "rev-parse":
        return { stdout: `${entry(first.replace(/\^\{tree\}$/, "")).tree}\n` };
      case "merge-base":
        return { status: ancestors(second).includes(first) ? 0 : 1 };
      case "rev-list": {
        if (flags.includes("--max-count=1")) {
          return { stdout: ancestors(second.slice(1)).includes(first) ? "" : `${first}\n` };
        }
        const [base = "", head] = first.split("..");
        if (!head) return { stdout: lines(ancestors(base)) };
        if (!commits.has(base) || !commits.has(head)) return { status: 128 };
        const ids = range(base, head);
        if (flags.includes("--reverse")) ids.reverse();
        return { stdout: lines(ids.map((key) => [key, ...entry(key).parents].join(" "))) };
      }
      case "merge-tree": {
        const common = ancestors(first).find((key) => ancestors(second).includes(key)) ?? "";
        const base = filesAt(common);
        const ours = filesAt(first);
        const theirs = filesAt(second);
        const merged = { ...ours };
        const clashes: string[] = [];
        for (const path of paths(base, theirs)) {
          const content = theirs[path];
          if (ours[path] !== base[path] && ours[path] !== content) clashes.push(path);
          if (content === undefined) delete merged[path];
          else merged[path] = content;
        }
        return { status: clashes.length ? 1 : 0, stdout: [tree(merged), ...clashes, ""].join("\0") };
      }
      case "commit-tree":
        return { stdout: `${commit(input, filesAt(first), ...values.slice(1))}\n` };
      case "cat-file": {
        if (flags.includes("-t")) return commits.has(first) ? { stdout: "commit\n" } : { status: 128 };
        if (first === "commit") return { stdout: stored(second) };
        if (first === "blob") return { stdout: blobs.get(second) ?? "" };
        return {
          stdout: input
            .split("\n")
            .filter(Boolean)
            .map((key) => {
              const kind = commits.has(key) ? "commit" : "blob";
              const content = kind === "commit" ? stored(key) : blobs.get(key);
              if (content === undefined) return `${key} missing\n`;
              return `${key} ${kind} ${Buffer.byteLength(content)}\n${flags.includes("--batch") ? `${content}\n` : ""}`;
            })
            .join(""),
        };
      }
      case "log": {
        if (flags.includes("--format=%ct")) return { stdout: "1000000000\n" };
        if (flags.includes("--format=%B")) {
          const [base = "", head = ""] = first.split("..");
          return {
            stdout: range(base, head)
              .reverse()
              .map((key) => `${entry(key).message}\0`)
              .join(""),
          };
        }
        return { stdout: values.map((key) => difference(entry(key).parents[0] ?? "", key, flags)).join("") };
      }
      case "diff":
      case "diff-tree":
        if (!commits.has(first) || !commits.has(second)) return { status: 128 };
        return { stdout: difference(first, second, flags) };
      case "ls-tree":
        return {
          stdout: Object.entries(filesAt(first))
            .sort()
            .map(([path, value]) => `100644 blob ${blob(value)}\t${path}\0`)
            .join(""),
        };
      case "patch-id":
        return { stdout: `${id(input)} ${"0".repeat(length)}\n` };
      default:
        throw new Error(`Unexpected git call: ${args.join(" ")}`);
    }
  }
  return { answer, commit, directory, entry, filesAt, paths };
}

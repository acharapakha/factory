// Black-box tests of the git hooks: real commits and pushes in temporary repositories that
// hold a copy of the script and borrow this repository's installed tools. No network.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";

const REPO = dirname(import.meta.dirname);
const base = mkdtempSync(join(tmpdir(), "git-hooks-"));
after(() => rmSync(base, { recursive: true, force: true }));

// The developer's global settings and CI's own variable stay out of the temporary repositories.
const env: NodeJS.ProcessEnv = {
  ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_") && key !== "CI")),
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "test",
  GIT_AUTHOR_EMAIL: "test@example.invalid",
  GIT_COMMITTER_NAME: "test",
  GIT_COMMITTER_EMAIL: "test@example.invalid",
};

function repository(files: Readonly<Record<string, string>>) {
  const dir = mkdtempSync(join(base, "repo-"));
  const run = (command: string, ...args: string[]) => {
    const { status, stdout, stderr } = spawnSync(command, args, { cwd: dir, env, encoding: "utf8" });
    return { status, out: stdout + stderr, stdout };
  };
  const git = (...args: string[]) => run("git", ...args);
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  for (const [path, text] of Object.entries({ ".gitignore": "node_modules\n.turbo\n", ...files })) write(path, text);
  mkdirSync(join(dir, "scripts"), { recursive: true });
  copyFileSync(join(REPO, "scripts/git-hooks.ts"), join(dir, "scripts/git-hooks.ts"));
  symlinkSync(join(REPO, "node_modules"), join(dir, "node_modules"));
  git("init", "--quiet", "--initial-branch=main");
  git("add", ".");
  git("commit", "--quiet", "-m", "base");
  assert.equal(run("node", "scripts/git-hooks.ts", "install").status, 0);
  // A Git before 2.54 does not read hooks from the config: run the same command from a hook file.
  const [major = 0, minor = 0] = (git("version").stdout.match(/\d+/g) ?? []).map(Number);
  if (major < 2 || (major === 2 && minor < 54)) {
    for (const event of ["pre-commit", "pre-push"]) {
      const command = git("config", `hook.repo-${event}.command`).stdout.trim();
      write(`.git/hooks/${event}`, `#!/bin/sh\n${command} "$@"\n`);
      chmodSync(join(dir, ".git/hooks", event), 0o755);
    }
  }
  return { dir, git, write, run };
}

// Why: the commit must hold the corrected text, not leave the correction behind unstaged.
test("a badly formatted staged file is corrected and committed", () => {
  const { git, write } = repository({ "biome.json": "{}\n" });
  write("[id].ts", "export const a   =   1\n");
  git("add", ".");
  const commit = git("commit", "-m", "add");
  assert.equal(commit.status, 0, commit.out);
  assert.equal(git("show", "HEAD:[id].ts").stdout, "export const a = 1;\n");
  assert.equal(git("status", "--porcelain").stdout, "");
});

// Why: a hook that rewrites and stages a half-staged file commits what its author held back.
test("an unstaged part stays out of the commit", () => {
  const { dir, git, write } = repository({ "biome.json": "{}\n" });
  write("a.ts", "export const a = 1;\n");
  git("add", ".");
  write("a.ts", "export const a = 1;\nexport const later = 2;\n");
  const commit = git("commit", "-m", "add");
  assert.equal(commit.status, 0, commit.out);
  assert.equal(git("show", "HEAD:a.ts").stdout, "export const a = 1;\n");
  assert.equal(readFileSync(join(dir, "a.ts"), "utf8"), "export const a = 1;\nexport const later = 2;\n");
});

// Why: every worktree shares the config, also those on branches from before the script.
test("a checkout without the script commits as before", () => {
  const { git } = repository({});
  git("rm", "--quiet", "scripts/git-hooks.ts");
  const commit = git("commit", "-m", "remove");
  assert.equal(commit.status, 0, commit.out);
});

/** A repository whose type check passes until a.ts is broken. */
function typed() {
  const { packageManager } = JSON.parse(readFileSync(join(REPO, "package.json"), "utf8"));
  return repository({
    "package.json": JSON.stringify({ name: "fixture", private: true, packageManager }),
    "pnpm-workspace.yaml": "packages: [p]\nverifyDepsBeforeRun: false\n",
    "turbo.json": JSON.stringify({ tasks: { typecheck: {} } }),
    "p/package.json": JSON.stringify({ name: "p", scripts: { typecheck: "tsc -p ." } }),
    "p/tsconfig.json": JSON.stringify({ compilerOptions: { noEmit: true, types: [] }, files: ["a.ts"] }),
    "p/a.ts": "export const a: number = 1;\n",
    "scripts/ok.ts": "export {};\n",
    "scripts/tsconfig.json": JSON.stringify({ compilerOptions: { noEmit: true, types: [] }, files: ["ok.ts"] }),
    "deploy/local/ok.ts": "export {};\n",
    "deploy/local/tsconfig.json": JSON.stringify({ compilerOptions: { noEmit: true, types: [] }, files: ["ok.ts"] }),
  });
}

// Why: the push is the last point before CI where a type error costs seconds, not minutes.
test("a type error stops a push, and deleting a branch is not checked", () => {
  const { git, write } = typed();
  const remote = join(base, "remote.git");
  git("init", "--quiet", "--bare", remote);
  const first = git("push", remote, "main", "main:other");
  assert.equal(first.status, 0, first.out);
  write("p/a.ts", 'export const a: number = "one";\n');
  git("commit", "--quiet", "--all", "-m", "break");
  const broken = git("push", remote, "main");
  assert.notEqual(broken.status, 0, broken.out);
  assert.match(broken.out, /pre-push: correct the type errors/);
  const deletion = git("push", remote, ":other");
  assert.equal(deletion.status, 0, deletion.out);
});

// Why: a tag may point anywhere, so the checkout's own errors are no reason to hold it back.
test("a push of tags alone is not checked", () => {
  const { git, write } = typed();
  write("p/a.ts", 'export const a: number = "one";\n');
  git("tag", "v1");
  const remote = mkdtempSync(join(base, "remote-"));
  git("init", "--quiet", "--bare", remote);
  const tag = git("push", remote, "v1");
  assert.equal(tag.status, 0, tag.out);
});

// Why: a new worktree has no dependencies yet, and failing there would stop its first commit.
test("without installed dependencies, commit and push go through and say so", () => {
  const { dir, git, write } = repository({ "biome.json": "{}\n" });
  rmSync(join(dir, "node_modules"));
  write("a.ts", "export const a   =   1\n");
  git("add", ".");
  const commit = git("commit", "-m", "add");
  assert.equal(commit.status, 0, commit.out);
  assert.match(commit.out, /pre-commit: not checked: run pnpm install/);
  const remote = mkdtempSync(join(base, "remote-"));
  git("init", "--quiet", "--bare", remote);
  const push = git("push", remote, "main");
  assert.equal(push.status, 0, push.out);
  assert.match(push.out, /pre-push: not checked: run pnpm install/);
});

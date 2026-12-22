// Black-box tests of C10 (protected paths) through the `boundaries` CLI. That removing a
// protected line from CODEOWNERS fails C10 is proved by fixture fx-protected-unowned.

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

const PACKAGE = join(import.meta.dirname, "..");
const CLI = join(PACKAGE, "src/cli.ts");
const CLEAN = join(PACKAGE, "fixtures/clean");

function boundaries(...args: string[]): { status: number | null; stdout: string; stderr: string } {
  const run = spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8" });
  return { status: run.status, stdout: run.stdout, stderr: run.stderr };
}

function withClean(body: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), "boundaries-c10-"));
  try {
    cpSync(CLEAN, dir, { recursive: true });
    body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function write(root: string, path: string, content: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
}

function git(root: string, ...args: string[]): string {
  return execFileSync("git", ["-C", root, ...args], {
    encoding: "utf8",
    env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
  });
}

function commitAll(root: string, message: string): void {
  git(root, "add", "-A");
  git(root, "-c", "user.name=test", "-c", "user.email=test@example.invalid", "commit", "-q", "-m", message);
}

// Why: CODEOWNERS applies the last matching line, so an owner-less line below a protected
// one can strip its owner while the protected line itself is still there.
test("C10 fails when an owner-less line follows a protected line", () => {
  withClean((dir) => {
    const path = join(dir, ".github/CODEOWNERS");
    writeFileSync(path, `${readFileSync(path, "utf8")}/packages/\n`);
    const run = boundaries("check", "--only", "C10", "--root", dir);
    assert.equal(run.status, 1, run.stdout);
    assert.match(run.stdout, /^C10 protected-glob-unowned \.github\/CODEOWNERS: line 16 "\/packages\/" has no owner/m);
  });
});

// Why: a protected line kept in place but stripped of its owner protects nothing.
test("C10 fails when a protected line names no owner", () => {
  withClean((dir) => {
    const path = join(dir, ".github/CODEOWNERS");
    writeFileSync(path, readFileSync(path, "utf8").replace("/evals/** @fixture-owner", "/evals/**"));
    const run = boundaries("check", "--only", "C10", "--root", dir);
    assert.equal(run.status, 1, run.stdout);
    assert.match(
      run.stdout,
      /^C10 protected-glob-unowned \.github\/CODEOWNERS: line 8 "\/evals\/\*\*" names no owner/m,
    );
  });
});

// Why: GitHub ignores or flags CODEOWNERS rules with invalid owner tokens; only @user,
// @org/team and email addresses protect a path, and a malformed token alongside a valid
// owner or on a trailing line must fail closed.
test("C10 accepts @user, @org/team and email owners and rejects bare @ or malformed owners", () => {
  withClean((dir) => {
    const path = join(dir, ".github/CODEOWNERS");
    const base = readFileSync(path, "utf8");

    for (const valid of ["@octocat", "@my-org/core_reviewers", "security.owner+alerts@sub.example.org"]) {
      writeFileSync(path, base.replace("/packages/pack-core/** @fixture-owner", `/packages/pack-core/** ${valid}`));
      const run = boundaries("check", "--only", "C10", "--root", dir);
      assert.equal(run.status, 0, `${valid}: ${run.stdout}`);
    }

    for (const bad of [
      "@",
      "@@octocat",
      "@-octocat",
      "@octocat-",
      "@octo--cat",
      "@octo.cat",
      "@my-org/",
      "@/team",
      "@my-org/team/sub",
      "@my-org/-team",
      "owner@",
      "@example.com",
      "owner@localhost",
      ".owner@example.com",
      "owner..two@example.com",
      "owner@example..com",
      "@fixture-owner @",
      "@fixture-owner not-an-owner",
    ]) {
      writeFileSync(path, base.replace("/packages/pack-core/** @fixture-owner", `/packages/pack-core/** ${bad}`));
      const run = boundaries("check", "--only", "C10", "--root", dir);
      assert.equal(run.status, 1, `expected C10 failure for "${bad}", got:\n${run.stdout}`);
      assert.match(run.stdout, /^C10 protected-glob-unowned \.github\/CODEOWNERS: /m, bad);
    }

    writeFileSync(path, `${base}/packages/ @\n`);
    const run = boundaries("check", "--only", "C10", "--root", dir);
    assert.equal(run.status, 1, run.stdout);
    assert.match(run.stdout, /^C10 protected-glob-unowned \.github\/CODEOWNERS: line 16 "\/packages\/"/m);
  });
});

// Why: the ticket's second proof. Reviewers see every protected path a change touches,
// and the generated rule diff, without reading the whole diff; other paths stay out.
test("protected lists the changed protected paths and the generated diff, and nothing else", () => {
  withClean((dir) => {
    write(dir, "packages/tooling-boundaries/generated/units.json", '{"units":1}\n');
    git(dir, "init", "-q");
    commitAll(dir, "base");
    const base = git(dir, "rev-parse", "HEAD").trim();

    const none = boundaries("protected", "--base", base, "--root", dir);
    assert.equal(none.status, 0, none.stderr);
    assert.match(none.stdout, /^No protected paths changed\.$/m);

    write(dir, "packages/domain-alpha/CHARTER.md", "changed\n");
    write(dir, "packages/domain-alpha/src/index.ts", "export {};\n");
    write(dir, "packages/domain-policy/src/index.ts", "export {};\n");
    write(dir, "packages/pack-core/pack.yaml", "schemaVersion: 1\n");
    write(dir, "packages/contracts/src/rules-pack.ts", "export {};\n");
    // CODEOWNERS' ** crosses dot-folders, so the summary must too.
    write(dir, ".agents/beta/CHARTER.md", "new\n");
    write(dir, "packages/tooling-boundaries/generated/units.json", '{"units":2}\n```\n');
    commitAll(dir, "change");

    const run = boundaries("protected", "--base", base, "--root", dir);
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /^packages\/domain-alpha\/CHARTER\.md$/m);
    assert.match(run.stdout, /^packages\/domain-policy\/src\/index\.ts$/m);
    assert.match(run.stdout, /^packages\/pack-core\/pack\.yaml$/m);
    assert.match(run.stdout, /^packages\/contracts\/src\/rules-pack\.ts$/m);
    assert.match(run.stdout, /^packages\/tooling-boundaries\/generated\/units\.json$/m);
    assert.match(run.stdout, /^\.agents\/beta\/CHARTER\.md$/m);
    assert.doesNotMatch(run.stdout, /packages\/domain-alpha\/src\/index\.ts/);
    assert.match(run.stdout, /^\+\{"units":2\}$/m);
    // The diff's own ``` must not close the fence around it.
    assert.match(run.stdout, /^````diff$/m);
  });
});

// Why: the base comes from CI input; a value that git would read as an option must be refused.
test("protected refuses a base that looks like an option", () => {
  withClean((dir) => {
    const run = boundaries("protected", "--base=--output=x", "--root", dir);
    assert.equal(run.status, 2);
    assert.match(run.stderr, /--base/);
  });
});

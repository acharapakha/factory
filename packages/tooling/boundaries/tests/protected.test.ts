// Black-box tests of C10 (protected paths) through the `boundaries` CLI. That removing a
// protected line from CODEOWNERS fails C10 is proved by fixture fx-protected-unowned.

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { depcruiseRules, linkWorkspace } from "../src/index.ts";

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
    assert.match(run.stdout, /^C10 protected-glob-unowned \.github\/CODEOWNERS: line \d+ "\/packages\/" has no owner/m);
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
      writeFileSync(
        path,
        base.replace("/packages/packs/pack-core/** @fixture-owner", `/packages/packs/pack-core/** ${valid}`),
      );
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
      writeFileSync(
        path,
        base.replace("/packages/packs/pack-core/** @fixture-owner", `/packages/packs/pack-core/** ${bad}`),
      );
      const run = boundaries("check", "--only", "C10", "--root", dir);
      assert.equal(run.status, 1, `expected C10 failure for "${bad}", got:\n${run.stdout}`);
      assert.match(run.stdout, /^C10 protected-glob-unowned \.github\/CODEOWNERS: /m, bad);
    }

    writeFileSync(path, `${base}/packages/ @\n`);
    const run = boundaries("check", "--only", "C10", "--root", dir);
    assert.equal(run.status, 1, run.stdout);
    assert.match(run.stdout, /^C10 protected-glob-unowned \.github\/CODEOWNERS: line \d+ "\/packages\/"/m);
  });
});

// Why: the ticket's second proof. Reviewers see every protected path a change touches,
// and the generated rule diff, without reading the whole diff; other paths stay out.
test("protected lists the changed protected paths and the generated diff, and nothing else", () => {
  withClean((dir) => {
    write(dir, "packages/tooling/boundaries/generated/biome.purity.json", '{"rules":1}\n');
    git(dir, "init", "-q");
    commitAll(dir, "base");
    const base = git(dir, "rev-parse", "HEAD").trim();

    const none = boundaries("protected", "--base", base, "--root", dir);
    assert.equal(none.status, 0, none.stderr);
    assert.match(none.stdout, /^No protected paths changed\.$/m);

    write(dir, "packages/domain/alpha/CHARTER.md", "changed\n");
    write(dir, "packages/domain/alpha/src/index.ts", "export {};\n");
    write(dir, "packages/domain/policy/src/index.ts", "export {};\n");
    write(dir, "packages/domain/decisions/src/index.ts", "export {};\n");
    write(dir, "packages/packs/pack-core/pack.yaml", "schemaVersion: 1\n");
    write(dir, "packages/contracts/src/rules-pack.ts", "export {};\n");
    // CODEOWNERS' ** crosses dot-folders, so the summary must too.
    write(dir, ".agents/beta/CHARTER.md", "new\n");
    write(dir, "packages/tooling/boundaries/generated/biome.purity.json", '{"rules":2}\n```\n');
    write(dir, "packages/tooling/boundaries/pending.yaml", "{}\n");
    commitAll(dir, "change");

    const run = boundaries("protected", "--base", base, "--root", dir);
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /^packages\/tooling\/boundaries\/pending\.yaml$/m);
    assert.match(run.stdout, /^packages\/domain\/alpha\/CHARTER\.md$/m);
    assert.match(run.stdout, /^packages\/domain\/policy\/src\/index\.ts$/m);
    assert.match(run.stdout, /^packages\/domain\/decisions\/src\/index\.ts$/m);
    assert.match(run.stdout, /^packages\/packs\/pack-core\/pack\.yaml$/m);
    assert.match(run.stdout, /^packages\/contracts\/src\/rules-pack\.ts$/m);
    assert.match(run.stdout, /^packages\/tooling\/boundaries\/generated\/biome\.purity\.json$/m);
    assert.match(run.stdout, /^\.agents\/beta\/CHARTER\.md$/m);
    assert.doesNotMatch(run.stdout, /packages\/domain\/alpha\/src\/index\.ts/);
    assert.match(run.stdout, /^\+\{"rules":2\}$/m);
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

// Why: the import rules are built from the charters at check time and no rule file is
// committed, so a change that loosens a rule touches no generated file. The loosening must
// then be a charter edit, listed as a protected path for the owner's review; code alone
// must still fail the gate, and so must a missing charter.
test("with no committed rule file, a loosened rule shows as its charter and a missing charter fails the gate", () => {
  withClean((dir) => {
    const edit = (path: string, change: (text: string) => string): void => {
      writeFileSync(join(dir, path), change(readFileSync(join(dir, path), "utf8")));
    };
    // The checks a charter drives; a failure here fails the whole gate.
    const charterChecks = ["check", "--only", "C1", "--only", "C2", "--only", "C3", "--root", dir];
    git(dir, "init", "-q");
    commitAll(dir, "base");
    const base = git(dir, "rev-parse", "HEAD").trim();

    // Code and manifest alone: the activities zone may not import a domain its charter omits.
    edit("packages/features/session/src/activities/index.ts", (text) => `import "@fixture/domain/alpha";\n${text}`);
    edit("packages/features/package.json", (text) =>
      text.replace('"dependencies": {', '"dependencies": {\n    "@fixture/domain": "workspace:*",'),
    );
    linkWorkspace(dir);
    const code = boundaries(...charterChecks);
    assert.equal(code.status, 1, code.stdout);
    assert.match(code.stdout, /^C3 import-matrix packages\/features\/session\/src\/activities\/index\.ts: /m);

    // The charter allows it: the gate passes, and the summary names the charter.
    edit("packages/features/session/CHARTER.md", (text) =>
      text.replace("imports: [kernel]", "imports: [kernel, domain-alpha]"),
    );
    const loosened = boundaries(...charterChecks);
    assert.equal(loosened.status, 0, loosened.stdout);
    commitAll(dir, "loosen");
    const summary = boundaries("protected", "--base", base, "--root", dir);
    assert.equal(summary.status, 0, summary.stderr);
    assert.match(summary.stdout, /^packages\/features\/session\/CHARTER\.md$/m);
    assert.match(summary.stdout, /^Import rules are not in this diff: /m);
    assert.match(summary.stdout, /^The generated files did not change\.$/m);

    rmSync(join(dir, "packages/features/session/CHARTER.md"));
    const missing = boundaries(...charterChecks);
    assert.equal(missing.status, 1, missing.stdout);
    assert.match(missing.stdout, /^C1 charter-missing packages\/features\/session\/CHARTER\.md: /m);
    assert.match(missing.stdout, /^C2 unavailable: no valid charter in packages\/features\/session/m);
  });
});

// Why: discovery decides what every check sees. A unit it drops is checked by none of them,
// so an edit that hides one must stop the gate, not pass it.
test("a workspace that hides a unit is refused, and pnpm-workspace.yaml is a protected path", () => {
  withClean((dir) => {
    git(dir, "init", "-q");
    commitAll(dir, "base");
    const base = git(dir, "rev-parse", "HEAD").trim();
    const refused = (reason: string): void => {
      const run = boundaries("check", "--only", "C1", "--root", dir);
      assert.equal(run.status, 1, run.stdout);
      assert.ok(run.stdout.startsWith(`C1 unavailable: ${reason}`), run.stdout);
    };

    write(dir, "pnpm-workspace.yaml", "packages:\n  - apps/*\n");
    refused("pnpm-workspace.yaml has no packages/* pattern");
    write(dir, "pnpm-workspace.yaml", "packages:\n  - packages/*\n");
    refused("pnpm-workspace.yaml has no apps/* pattern");
    commitAll(dir, "drop an area");
    assert.match(boundaries("protected", "--base", base, "--root", dir).stdout, /^pnpm-workspace\.yaml$/m);

    git(dir, "checkout", "-q", base, "--", "pnpm-workspace.yaml");
    rmSync(join(dir, "apps/api/package.json"));
    refused("apps/api has a CHARTER.md but no package.json");

    git(dir, "checkout", "-q", base, "--", "apps/api/package.json");
    mkdirSync(join(dir, "other"));
    renameSync(join(dir, "apps/api"), join(dir, "other/api"));
    symlinkSync("../other/api", join(dir, "apps/api"));
    refused("apps/api is a symlink");
  });
});

// Why: a charter whose kind disagrees with its folder is schema-valid, yet drops the folder's
// rules; the rules for a run by hand must not be built from it.
test("the rules for a run by hand are refused while C1 fails", () => {
  withClean((dir) => {
    assert.ok(depcruiseRules(dir).forbidden.some((rule) => rule.name === "app-not-to-domain"));
    const charter = join(dir, "apps/api/CHARTER.md");
    writeFileSync(charter, readFileSync(charter, "utf8").replace("kind: app", "kind: tooling"));
    assert.throws(() => depcruiseRules(dir), /apps\/api\/CHARTER\.md: declares tooling "api"/);
  });
});

// Why: with no unit there is no charter to fail C1, and the rules built for none miss every per-unit rule.
test("the rules for a run by hand are refused when no unit is found", () => {
  withClean((dir) => {
    rmSync(join(dir, "apps"), { recursive: true });
    rmSync(join(dir, "packages"), { recursive: true });
    assert.throws(() => depcruiseRules(dir), /no workspace packages under /);
  });
});

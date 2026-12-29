import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type TestContext, test } from "node:test";

function repository(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), "changed-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=test", "-c", "user.email=", ...args], { cwd });
  const write = (path: string, text: string) => {
    mkdirSync(join(cwd, dirname(path)), { recursive: true });
    writeFileSync(join(cwd, path), text);
  };
  const runFrom = (folder: string, ...args: string[]) =>
    spawnSync(process.execPath, [join(import.meta.dirname, "test-changed.ts"), ...args], {
      cwd: join(cwd, folder),
      env,
      encoding: "utf8",
    });
  const run = (...args: string[]) => runFrom(".", ...args);
  const list = (...args: string[]) => {
    const result = run("--list", ...args);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim().split("\n");
  };
  return { cwd, git, write, run, runFrom, list };
}

// Why: a change behind a shared entry point should reach only the callers of that name.
test("follows values, helpers and missing files across packages", (t) => {
  const { cwd, git, write, run, list } = repository(t);
  git("init", "--template=", "-q");
  const source = "packages/one/src";
  const tests = "packages/two/tests";
  const name = "@acharapakha/factory-one";
  write("packages/one/package.json", JSON.stringify({ name, exports: { "./api": "./src/api.ts" } }));
  write("packages/two/package.json", JSON.stringify({ name: "@acharapakha/factory-two" }));
  write(`${source}/api.ts`, 'export * from "./index.ts";');
  write(`${source}/index.ts`, 'export { x as value } from "./x.ts"; export { y } from "./y.ts";');
  write(`${source}/x.ts`, "export const x = 1;");
  write(`${source}/y.ts`, "export const y = 2;");
  write(`${tests}/value.test.ts`, `import { value as v } from "${name}/api";`);
  write(`${tests}/other.test.ts`, `import { type value, y } from "${name}/api";`);
  write(`${tests}/type.test.ts`, `import type { value } from "${name}/api";`);
  write(`${tests}/child.test.ts`, 'const code = `await import("../one/src/x.ts")`;');
  write(`${tests}/eval.test.ts`, `spawn(node, ["--eval", 'import { value } from "${name}/api"']);`);
  write(`${tests}/dynamic.test.ts`, `spawn(node, ["--eval", 'await import("${name}/api")']);`);
  write("packages/two/unit/CHARTER.md", "");
  write("packages/two/unit/src/main.ts", `import { value } from "${name}/api";`);
  write("packages/two/unit/tests/unit.test.ts", 'spawn(node, [join(root, "src/main.ts")]);');
  write(`${tests}/joined.test.ts`, 'const cli = join(root, "unit", "src", "main.ts"); spawn(node, [cli]);');
  write(`${tests}/runner.test.ts`, 'execFileSync(node, [join(packages, "two/unit/src/main.ts")]);');
  write(
    `${tests}/table.test.ts`,
    'const run = (file) => spawn(node, [file]); for (const [path] of [["packages/two/unit/src/main.ts"]]) run(path);',
  );
  write(`${tests}/args.test.ts`, 'const args = ["packages/two/unit/src/main.ts"]; spawn(node, args);');
  write(`${tests}/resolved.test.ts`, 'spawn(node, [resolve(root, "unit", "src", "main.ts")]);');
  write(`${tests}/query.test.ts`, 'type T = typeof import("../../one/src/x.ts");');
  write(`${tests}/all.test.ts`, `import * as api from "${name}/api";`);
  write(`${tests}/service.postgres.ts`, `await import("${name}/api");`);
  write(`${tests}/gone.md`, "old");
  write("packages/one/CHARTER.md", "old");
  write(`${tests}/folder.test.ts`, 'new URL("../../one/", import.meta.url);');
  write(`${tests}/helper.ts`, 'import { readFileSync } from "node:fs"; readFileSync("tests/gone.md");');
  write(`${tests}/reader.test.ts`, 'import "./helper.ts";');
  git("add", ".");
  git("commit", "-qm", "base");
  const missing = run("--list");
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr.trim(), /^.*origin\/main.*--base.*$/);
  const bad = run("--base", "nope");
  assert.equal(bad.status, 1);
  assert.match(bad.stderr.trim(), /^Cannot .*nope.*--base.*$/);
  write(`${source}/x.ts`, "export const x = 3;");
  git("add", ".");
  write("packages/one/CHARTER.md", "new");
  rmSync(join(cwd, tests, "gone.md"));
  write(`${tests}/new.test.ts`, 'import "./helper.ts"; throw Error("list ran a test");');
  const api = `${source}/x.ts -> ${source}/index.ts -> ${source}/api.ts`;
  const via = `${api} -> ${tests}`;
  const main = `${api} -> packages/two/unit/src/main.ts`;
  assert.deepEqual(
    list("--base", "HEAD").sort(),
    [
      `${via}/all.test.ts`,
      `${source}/x.ts -> ${tests}/child.test.ts`,
      `${via}/eval.test.ts`,
      `${via}/dynamic.test.ts`,
      `${main} -> packages/two/unit/tests/unit.test.ts`,
      `${main} -> ${tests}/joined.test.ts`,
      `${main} -> ${tests}/runner.test.ts`,
      `${main} -> ${tests}/args.test.ts`,
      `${main} -> ${tests}/table.test.ts`,
      `${main} -> ${tests}/resolved.test.ts`,
      `${via}/value.test.ts`,
      `${tests}/gone.md -> ${tests}/helper.ts -> ${tests}/reader.test.ts`,
      `${tests}/new.test.ts`,
      `CI runs these: ${tests}/service.postgres.ts`,
    ].sort(),
  );
});

test("finds new files from a package and falls back for unknown code", (t) => {
  const { git, write, runFrom, list } = repository(t);
  git("init", "--template=", "-q");
  write("packages/one/tests/scan.test.ts", "");
  write("packages/two/tests/other.test.ts", "");
  git("add", ".");
  git("commit", "-qm", "base");
  write("packages/one/tests/new.test.ts", 'throw Error("broken");');
  const nested = runFrom("packages/one", "--base", "HEAD", "--list");
  assert.equal(nested.status, 0, nested.stderr);
  assert.equal(nested.stdout.trim(), "packages/one/tests/new.test.ts");
  write("packages/one/src/new.ts", "");
  assert.deepEqual(list("--base", "HEAD"), [
    "packages/one/tests/new.test.ts",
    "packages/one/src/new.ts (whole package) -> packages/one/tests/scan.test.ts",
  ]);
});

test("lists the same pack check it runs even without a test file", (t) => {
  const { git, write, list, run } = repository(t);
  git("init", "--template=", "-q");
  write("packages/contracts/scripts/cli.ts", 'console.log(process.argv.slice(2).join(" "));');
  git("add", ".");
  git("commit", "-qm", "base");
  write("packages/packs/pack-core/pack.yaml", "");
  const check = "check-pack ../packs/pack-core";
  assert.deepEqual(list("--base", "HEAD"), [check]);
  assert.equal(run("--base", "HEAD").stdout.trim(), check);
});

// Why: a broad change needs an explicit choice before running every local test.
test("uses the merge base, the package directory and the test exit status", (t) => {
  const { git, write, run, list } = repository(t);
  git("init", "--template=", "-q");
  write("packages/one/package.json", '{"name":"one"}');
  write("packages/one/tests/other.test.ts", 'throw Error("unrelated");');
  write("packages/one/tests/check.live.ts", 'throw Error("live");');
  git("add", ".");
  git("commit", "-qm", "base");
  git("update-ref", "refs/remotes/origin/main", "HEAD");
  assert.match(list().join(""), /no .*tests/i);
  write("packages/one/tests/cwd.test.ts", 'import { readFileSync } from "node:fs"; readFileSync("package.json");');
  git("add", ".");
  git("commit", "-qm", "test");
  write("pnpm-lock.yaml", "");
  assert.match(list().join("\n"), /CI runs .*all/);
  const result = run();
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /cwd.test.ts/);
  assert.doesNotMatch(result.stdout, /unrelated|Error: live/);
  assert.match(list("--all").join("\n"), /other.test.ts/);
  write("packages/one/tests/cwd.test.ts", 'throw Error("broken");');
  const failed = run();
  assert.equal(failed.status, 1);
  assert.match(failed.stdout + failed.stderr, /broken/);
  write("packages/one/tests/unknown.json", "{}");
  write("apps/cli/tests/terminal.live.ts", "");
  const fallback = list().join("\n");
  assert.match(fallback, /unknown.json .*other.test.ts/);
  assert.match(fallback, /^CI runs these: packages\/one\/tests\/check.live.ts$/m);
  assert.match(fallback, /^apps\/cli\/tests\/terminal.live.ts$/m);
});

// Why: agents test beside each other, so a change that reaches half the repository leaves that half to CI.
test("runs only the nearest tests of a change that reaches too many", (t) => {
  const { git, write, list } = repository(t);
  git("init", "--template=", "-q");
  for (const name of ["one", "two"])
    write(`packages/${name}/package.json`, JSON.stringify({ name: `@acharapakha/factory-${name}` }));
  write("packages/one/src/x.ts", "export const x = 1;");
  write("packages/one/src/y.ts", 'export { x } from "./x.ts";');
  write("packages/one/tests/direct.test.ts", 'import { x } from "../src/x.ts";');
  write("packages/two/tests/direct.test.ts", 'import { x } from "../../one/src/x.ts";');
  for (let n = 0; n < 27; n++) write(`packages/one/tests/far${n}.test.ts`, 'import { x } from "../src/y.ts";');
  git("add", ".");
  git("commit", "-qm", "base");
  write("packages/one/src/x.ts", "export const x = 2;");
  write("packages/one/tests/changed.test.ts", 'import { x } from "../src/y.ts";');
  assert.equal(list("--base", "HEAD").length, 30);
  write("packages/one/tests/far27.test.ts", 'import { x } from "../src/y.ts";');
  git("add", ".");
  git("commit", "-qm", "one more");
  write("packages/one/src/x.ts", "export const x = 3;");
  write("packages/one/tests/changed.test.ts", 'import { x } from "../src/y.ts"; x;');
  const lines = list("--base", "HEAD");
  assert.equal(
    lines[0],
    "The change reaches 31 local test files. 29 are left out: CI runs those of the changed packages now, the others in its next full run.",
  );
  assert.deepEqual(
    lines.slice(1).map((line) => line.split(" -> ").at(-1)),
    ["packages/one/tests/changed.test.ts", "packages/one/tests/direct.test.ts"],
  );
});

// Why: the policy test names the source on disk while the project test imports it.
test("project switches reach both tests and no connector", (t) => {
  const { cwd, git, list } = repository(t);
  execFileSync("git", ["clone", "-q", "--shared", ".", cwd]);
  // App tests can put this fixture over the limit exercised by the previous test.
  git("rm", "-q", "--", ":(glob)apps/**/*.test.ts");
  const base = git("write-tree").toString().trim();
  appendFileSync(join(cwd, "packages/features/projects/src/switches.ts"), "\n");
  const lines = list("--base", base);
  assert.ok(lines.some((line) => line.endsWith("packages/features/projects/tests/project.test.ts")));
  assert.ok(lines.some((line) => line.endsWith("packages/domain/policy/tests/critical.test.ts")));
  assert.ok(lines.every((line) => !line.includes("packages/connectors/")));
  assert.ok(
    lines.every((line) => !line.endsWith("ci-jobs.test.ts") && !line.endsWith("boundaries/tests/imports.test.ts")),
  );
});

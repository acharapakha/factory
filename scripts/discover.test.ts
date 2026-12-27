import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const action = readFileSync(new URL("../.github/actions/discover/action.yml", import.meta.url), "utf8");
const run = action.match(/^ {6}run: \|\n((?: {8}[^\n]*\n|\n)+)/m)?.[1];
assert.ok(run);

test("discover expands the test shard count and defaults to one test job", (t) => {
  const root = mkdtempSync(join(tmpdir(), "discover-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const output = join(root, "output");
  writeFileSync(join(root, "package.json"), JSON.stringify({ name: "root", private: true }));
  writeFileSync(join(root, "pnpm-workspace.yaml"), "packages: [packages/*]\n");

  const writePackage = (name: string, ci?: { testShards: number }) => {
    const dir = join(root, "packages", name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "package.json"), JSON.stringify({ name, scripts: { test: "node --test" }, ci }));
  };
  const discover = () =>
    spawnSync("bash", ["-c", run.replace(/^ {8}/gm, "")], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, GITHUB_OUTPUT: output, SINCE: "" },
    });

  writePackage("plain");
  writePackage("sharded", { testShards: 2 });
  const result = discover();
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  const packages = readFileSync(output, "utf8").match(/^packages=(.*)$/m)?.[1];
  assert.ok(packages);
  assert.deepEqual(
    JSON.parse(packages).map(({ name, testShards }: { name: string; testShards: string[] }) => ({ name, testShards })),
    [
      { name: "plain", testShards: ["1/1"] },
      { name: "sharded", testShards: ["1/2", "2/2"] },
    ],
  );

  // An invalid manifest must fail discovery even when a valid package follows it.
  writePackage("plain", { testShards: 1.5 });
  const invalid = discover();
  assert.ifError(invalid.error);
  assert.notEqual(invalid.status, 0);
  assert.match(invalid.stderr, /ci\.testShards must be an integer/);
});

// Why: apps/web reads the shared board fixture under apps/apple, so changing only that fixture must run web tests.
test("discover selects apps/web when only the shared board fixture changes", (t) => {
  const root = mkdtempSync(join(tmpdir(), "discover-fixture-"));
  const output = join(tmpdir(), `discover-out-${process.pid}`);
  t.after(() => {
    rmSync(root, { recursive: true, force: true });
    rmSync(output, { force: true });
  });
  writeFileSync(join(root, "package.json"), JSON.stringify({ name: "root", private: true }));
  writeFileSync(join(root, "pnpm-workspace.yaml"), "packages:\n  - apps/*\n  - packages/*\n");

  for (const [dir, name] of [
    ["apps/web", "@acharapakha/factory-web"],
    ["packages/other", "@acharapakha/factory-other"],
  ] as const) {
    mkdirSync(join(root, dir), { recursive: true });
    writeFileSync(join(root, dir, "package.json"), JSON.stringify({ name, private: true, scripts: { test: "true" } }));
  }
  const fixture = join(root, "apps/apple/FactoryKit/Tests/FactoryBoardTests/Fixtures/board-cases.json");
  const appleDoc = join(root, "apps/apple/README.md");
  mkdirSync(join(root, "apps/apple/FactoryKit/Tests/FactoryBoardTests/Fixtures"), { recursive: true });
  writeFileSync(fixture, '{"cases":[]}\n');
  writeFileSync(appleDoc, "initial\n");

  const git = (...args: string[]) => {
    const res = spawnSync("git", args, { cwd: root, encoding: "utf8" });
    assert.equal(res.status, 0, res.stderr);
  };
  git("init");
  git("config", "user.email", "ci@example.com");
  git("config", "user.name", "CI");
  git("add", ".");
  git("commit", "-m", "init");

  const selectedSinceHead1 = (): string[] => {
    writeFileSync(output, "");
    const res = spawnSync("bash", ["-c", run.replace(/^ {8}/gm, "")], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, GITHUB_OUTPUT: output, SINCE: "HEAD~1" },
    });
    assert.equal(res.status, 0, res.stderr);
    const line = readFileSync(output, "utf8").match(/^packages=(.*)$/m)?.[1];
    assert.ok(line);
    return (JSON.parse(line) as { dir: string }[]).map((p) => p.dir);
  };

  writeFileSync(appleDoc, "updated\n");
  git("add", ".");
  git("commit", "-m", "apple doc only");
  assert.deepEqual(selectedSinceHead1(), []);

  writeFileSync(fixture, '{"cases":[1]}\n');
  git("add", ".");
  git("commit", "-m", "shared board cases only");
  assert.deepEqual(selectedSinceHead1(), ["apps/web"]);
});

test("a viewer-only change selects the CLI terminal tests", (t) => {
  const root = mkdtempSync(join(tmpdir(), "discover-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const output = join(root, "output");
  const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=Tester", "-c", "user.email=test@example.com", ...args], { cwd: root, env });
  git("init", "--template=", "-b", "main");
  writeFileSync(join(root, "package.json"), JSON.stringify({ name: "root", private: true }));
  writeFileSync(join(root, "pnpm-workspace.yaml"), "packages: [apps/*]\n");
  for (const app of ["cli", "other", "viewer"]) {
    const dir = join(root, "apps", app);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "package.json"), JSON.stringify({ name: `@acharapakha/factory-${app}` }));
  }
  git("add", "--all");
  git("commit", "-m", "Create independent apps");
  writeFileSync(join(root, "apps/viewer/main.ts"), "");
  git("add", "--all");
  git("commit", "-m", "Change only the viewer");
  execFileSync("bash", ["-c", run.replace(/^ {8}/gm, "")], {
    cwd: root,
    env: { ...env, GITHUB_OUTPUT: output, SINCE: "HEAD^" },
  });
  const packages = readFileSync(output, "utf8").match(/^packages=(.*)$/m)?.[1];
  assert.ok(packages);
  assert.deepEqual(
    JSON.parse(packages).map(({ id }: { id: string }) => id),
    ["cli", "viewer"],
  );
});

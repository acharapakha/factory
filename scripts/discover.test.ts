import { expect, onTestFinished, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const action = readFileSync(new URL("../.github/actions/discover/action.yml", import.meta.url), "utf8");
const run = action.match(/^ {6}run: \|\n((?: {8}[^\n]*\n|\n)+)/m)?.[1];
if (!run) expect.unreachable();

test("discover expands the test shard count and defaults to one test job", () => {
  const root = mkdtempSync(join(tmpdir(), "discover-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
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
  expect(result.error).toBeFalsy();
  expect(result.status, result.stderr).toBe(0);
  const packages = readFileSync(output, "utf8").match(/^packages=(.*)$/m)?.[1];
  if (!packages) expect.unreachable();
  expect(
    JSON.parse(packages).map(({ name, testShards }: { name: string; testShards: string[] }) => ({ name, testShards })),
  ).toStrictEqual([
    { name: "plain", testShards: ["1/1"] },
    { name: "sharded", testShards: ["1/2", "2/2"] },
  ]);

  // An invalid manifest must fail discovery even when a valid package follows it.
  writePackage("plain", { testShards: 1.5 });
  const invalid = discover();
  expect(invalid.error).toBeFalsy();
  expect(invalid.status).not.toBe(0);
  expect(invalid.stderr).toMatch(/ci\.testShards must be an integer/);
});

// Why: a package that is left out of the list is not tested before the merge.
test("discover selects what a pull request changes", () => {
  const root = mkdtempSync(join(tmpdir(), "discover-change-"));
  const output = `${root}.output`;
  onTestFinished(() => {
    for (const path of [root, output]) rmSync(path, { recursive: true, force: true });
  });
  const git = (...args: string[]) => {
    const result = spawnSync("git", ["-c", "user.name=CI", "-c", "user.email=ci@example.com", ...args], { cwd: root });
    expect(result.status, String(result.stderr)).toBe(0);
  };
  const change = (path: string, text: string) => {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  change("package.json", JSON.stringify({ name: "root", private: true }));
  change("pnpm-workspace.yaml", "packages: [packages/*]\n");
  for (const name of ["one", "other"])
    change(
      `packages/${name}/package.json`,
      JSON.stringify({
        name,
        version: "1.0.0",
        scripts: { test: "node --test", typecheck: "tsc", build: "tsc" },
        dependencies: name === "other" ? { one: "workspace:*" } : {},
      }),
    );
  git("init", "-q");
  git("add", ".");
  git("commit", "-qm", "first");
  const selected = (path: string, text = "changed\n") => {
    change(path, text);
    git("add", ".");
    git("commit", "-qm", path);
    writeFileSync(output, "");
    const env = { ...process.env, GITHUB_OUTPUT: output, SINCE: "HEAD~1" };
    const result = spawnSync("bash", ["-c", run.replace(/^ {8}/gm, "")], { cwd: root, encoding: "utf8", env });
    expect(result.status, result.stderr).toBe(0);
    const packages = readFileSync(output, "utf8").match(/^packages=(.*)$/m)?.[1] ?? "";
    return (JSON.parse(packages) as { name: string; scripts: string[]; testShards: string[] }[]).map(
      ({ name, scripts, testShards }) => [name, scripts, testShards],
    );
  };
  expect(selected("docs/page.md")).toStrictEqual([]);
  const full = (name: string) => [name, ["build", "test", "typecheck"], ["1/1"]];
  expect(selected("packages/one/cases.json")).toStrictEqual([full("one")]);
  // As scripts/ci-jobs.ts: new plain exports change their own package, and anything else in a manifest changes all.
  const manifest = JSON.parse(readFileSync(join(root, "packages/one/package.json"), "utf8"));
  const exporting = (changed: object) =>
    selected("packages/one/package.json", JSON.stringify({ ...manifest, ...changed }));
  const first = { ".": "./index.ts" };
  expect(exporting({ exports: first })).toStrictEqual([full("one")]);
  for (const changed of [
    { exports: { ".": "./other.ts" } },
    { exports: { ".": "./other.ts", "./any/*": "./*.ts" } },
    { exports: { "./*": "./index.ts" } },
    { exports: ["./index.ts"] },
    // The map before has to be plain, too.
    { exports: first },
    { exports: { ...first, "./tsconfig.json": "./tsconfig.json" } },
    { exports: null },
    { exports: { import: "./index.ts" } },
    { exports: false },
    { exports: first, version: "1.0.1" },
  ])
    expect(exporting(changed), JSON.stringify(changed)).toStrictEqual([full("one"), full("other")]);
  expect(selected("scripts/tool.ts")).toStrictEqual([]);
  expect(selected("scripts/ci-jobs.ts")).toStrictEqual([full("one"), full("other")]);
  expect(selected(".nvmrc")).toStrictEqual([full("one"), full("other")]);
});

test("a viewer-only change selects the CLI terminal tests", () => {
  const root = mkdtempSync(join(tmpdir(), "discover-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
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
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({ name: `@acharapakha/factory-${app}`, scripts: { test: "node --test" } }),
    );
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
  if (!packages) expect.unreachable();
  expect(
    JSON.parse(packages)
      .filter(({ scripts }: { scripts: string[] }) => scripts.includes("test"))
      .map(({ id }: { id: string }) => id),
  ).toStrictEqual(["cli", "viewer"]);
});

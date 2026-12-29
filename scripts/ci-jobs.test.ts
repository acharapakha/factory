import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, globSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type TestContext, test } from "node:test";
import { affected, early, type Jobs, live, problems, readers, select, validateSubjects } from "./ci-jobs.ts";

const names = (jobs: Jobs) =>
  Object.entries(jobs).flatMap(([job, entries]) => entries.map((entry) => [job, ...Object.values(entry)].join(" ")));
const chosen = (...paths: string[]) => names(select("pull_request", paths));
const everything = names(select("push", []));
/** A copy of the repository to change. Other tests read the files here at the same time. */
function copy(t: TestContext): string {
  const folder = mkdtempSync(join(tmpdir(), "ci-jobs-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  execFileSync("git", ["checkout-index", "--all", `--prefix=${folder}/`]);
  execFileSync("git", ["init", "-q"], { cwd: folder });
  return folder;
}
/** The answer for each path alone, as a pull request in that folder gets it. */
function inFolder(folder: string, what: "select" | "readers", paths: readonly string[]) {
  const program = `const jobs = await import(${JSON.stringify(new URL("./ci-jobs.ts", import.meta.url).href)});
    console.log(JSON.stringify(${JSON.stringify(paths)}.map((path) => jobs.${what}("pull_request", [path]))));`;
  return JSON.parse(
    execFileSync(process.execPath, ["--input-type=module", "-e", program], {
      cwd: folder,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }),
  );
}
/** Every proof on a real database. */
const isolation = everything.filter((job) => job.startsWith("isolation "));
const representative = "live-path first-ticket during the join";
const projects = [
  "packages/features/projects/src/api/index.ts",
  "packages/features/projects/src/switches.ts",
  "packages/features/projects/CHARTER.md",
  "packages/features/projects/tests/project.test.ts",
  "apps/api/tests/projects.postgres.ts",
];

// Why: all programs import the features. That alone used to start almost every job.
test("a projects change runs the database proofs, its own live run and one representative on pull requests and merge groups", () => {
  for (const event of ["pull_request", "merge_group"])
    assert.deepEqual(names(select(event, projects)), [...isolation, representative, "live-path projects beside"]);
  assert.deepEqual(chosen("apps/api/tests/projects.postgres.ts"), ["isolation setup", "isolation projects"]);
  for (const path of ["apps/cli/src/guide.ts", "apps/cli/src/gone.ts", "packages/features/gone/src/index.ts"])
    assert.deepEqual(chosen(path), [...isolation, representative], path);
});

// Why: an import graph misses tests that inspect another package on disk.
test("cross-package includes file readers and the worker's whole path once", (t) => {
  const critical = "packages/domain/policy/tests/critical.test.ts";
  const signIn = "apps/cli/tests/sign-in.test.ts";
  const temporal = "packages/platform/temporal/tests/temporal.test.ts";
  const worker = "apps/worker/tests/whole-path/whole-path.test.ts";
  for (const [path, file] of [
    ["packages/features/projects/src/api/index.ts", critical],
    ["packages/features/projects/src/switches.ts", critical],
    ["packages/features/projects/CHARTER.md", critical],
    ["deploy/local/README.md", signIn],
    ["packages/contracts/schemas/bootstrap/VersionsResponse.schema.yaml", temporal],
    ["packages/contracts/schemas/session/RunStart.schema.yaml", temporal],
    ["packages/contracts/schemas/session/AssemblyRequest.schema.yaml", temporal],
    ["packages/features/session/src/workflows/index.ts", worker],
    ["packages/features/pipeline/src/workflows/index.ts", worker],
    // The test imports a helper that reads the packs.
    ["packages/packs/pack-core/CHARTER.md", "packages/domain/work/tests/pack-parity.test.ts"],
    ["README.md", "packages/platform/packs/tests/packs.test.ts"],
    ["packages/platform-db/schema/tables.schema.json", "packages/tooling/boundaries/tests/registry.test.ts"],
    ["apps/api/src/main.ts", "apps/cli/tests/terminal.live.ts"],
    ["packages/connectors/github/src/facts.ts", "apps/api/tests/auto-start.test.ts"],
    ["packages/features/gateway/src/api/tools.ts", "apps/cli/tests/terminal.live.ts"],
    ["packages/packs/pack-ticket/work-types/ticket-first.yaml", "packages/features/pipeline/tests/work-item.test.ts"],
    // The CLI starts a viewer, which loads the connector.
    ["packages/connectors/attach-tmux/src/index.ts", "apps/cli/tests/attach.test.ts"],
    // It starts "src/main.ts" in the folder of the API.
    ["packages/features/projects/src/api/index.ts", "apps/cli/tests/project-request.test.ts"],
    // It writes its program to the input of Node.
    ["packages/connectors/github/src/index.ts", "apps/worker/tests/corrected-change.test.ts"],
    // A path in parts, from the package, from a unit in it, and from the test's own folder.
    ["packages/platform/scan/src/pin.ts", "packages/contracts/tests/ledger-recovery-remediation.test.ts"],
    ["packages/contracts/kernel/src/result.ts", "packages/tooling/boundaries/tests/apps.test.ts"],
    ["packages/platform/fault-hook/src/faults.ts", "packages/testkit/tests/faults.test.ts"],
    // Its program searches for the machines of all packages.
    ["packages/domain/work/machines/item.machine.json", "packages/contracts/tests/negative-matrix.test.ts"],
    // The started program reads data through its own code.
    ["packages/platform-db/schema/tables.yaml", "apps/migrate/tests/main.test.ts"],
    ["packages/platform-db/src/catalog.sql", "apps/cli/tests/project-request.test.ts"],
    // A shell script holds the program.
    ["packages/domain/policy/src/index.ts", "apps/api/tests/stand-in/approvals.test.ts"],
    // It loads the packs through a function that finds them from the root of the repository.
    ["packages/packs/pack-ticket/work-types/ticket-with-review.yaml", "apps/worker/tests/shipped-commit.test.ts"],
    ["packages/contracts/documents/mcp-catalogue.v1.json", "apps/worker/tests/shipped-commit.test.ts"],
  ] as const) {
    assert.ok(readers("pull_request", [path]).includes(file), file);
    assert.ok(!readers("merge_group", [file]).includes(file));
  }
  // These start a program that reads the other package, or name a file that is gone.
  const machine = readers("pull_request", ["packages/domain/work/machines/item.machine.json"]);
  for (const file of ["cli", "work-status"])
    assert.ok(machine.includes(`packages/contracts/tests/${file}.test.ts`), file);
  const gone = "packages/contracts/fixtures/clients/watch.json";
  const folder = copy(t);
  rmSync(join(folder, gone));
  assert.ok(inFolder(folder, "readers", [gone])[0]?.includes("apps/cli/tests/attach.test.ts"));
  assert.deepEqual(readers("pull_request", ["pnpm-lock.yaml"]), []);
  assert.deepEqual(readers("push", []), []);
});

// Why: starting the API and loading the shipped packs cost minutes on an unrelated change.
test("a change to a GitHub connector test leaves out unrelated readers", () => {
  const found = readers("merge_group", ["packages/connectors/github/tests/facts.test.ts"]);
  for (const file of [
    "apps/worker/tests/shipped-commit.test.ts",
    "apps/cli/tests/terminal.live.ts",
    "apps/api/tests/auto-start.test.ts",
    "packages/features/pipeline/tests/work-item.test.ts",
    "packages/platform/temporal/tests/temporal.test.ts",
    // It starts a program that searches, but only for machines.
    "packages/contracts/tests/negative-matrix.test.ts",
  ])
    assert.ok(!found.includes(file), file);
  assert.ok(!found.some((file) => file.startsWith("packages/tooling/boundaries/")));
  const source = readers("pull_request", ["packages/connectors/github/src/facts.ts"]);
  assert.ok(!source.includes("apps/cli/tests/terminal.live.ts"));
  assert.ok(!source.includes("packages/features/pipeline/tests/work-item.test.ts"));
});

// Why: an import matters to a started program, but a test can also import the same code directly.
test("readers follow program imports and keep a helper whose read is unknown", (t) => {
  const folder = copy(t);
  const write = (path: string, text: string) => writeFileSync(join(folder, path), text);
  const program = "apps/cli/tests/program.test.ts";
  const direct = "apps/cli/tests/direct.test.ts";
  const unknown = "apps/cli/tests/unknown.test.ts";
  const list = "apps/cli/tests/list.test.ts";
  write(program, 'spawn(process.execPath, ["../api/src/start.ts"]);');
  write(direct, 'import "../../api/src/start.ts"; readFileSync("deploy/local/README.md");');
  write(unknown, 'import "../../api/src/read.ts";');
  write(list, 'spawn(process.execPath, ["../api/src/list.ts"]);');
  write("apps/api/src/list.ts", 'execFileSync("git", ["ls-files"]);');
  write("apps/api/src/read.ts", 'readFileSync(new URL(name, new URL("../../../", import.meta.url)));');
  write("apps/api/src/start.ts", 'import "./next.ts";');
  write("apps/api/src/next.ts", 'import "./gone.ts";');
  const [gone, other]: string[][] = inFolder(folder, "readers", ["apps/api/src/gone.ts", "README.md"]);
  assert.ok(gone?.includes(program));
  assert.ok(!gone?.includes(direct));
  assert.ok(!other?.includes(program));
  assert.ok(other?.includes(unknown));
  assert.ok(other?.includes(list));
});

// Why: machines are scarce while a change is still being written, and its quick run must not look like the full proof.
test("a draft runs the tests of its packages and no long job, and has no ci-ok that a merge accepts", () => {
  for (const path of [...projects, "pnpm-lock.yaml"]) assert.deepEqual(names(select("draft", [path])), [], path);
  assert.deepEqual(readers("draft", projects), readers("pull_request", projects));
  const ci = readFileSync(".github/workflows/ci.yml", "utf8");
  assert.match(ci, /types: \[opened, synchronize, reopened, ready_for_review\]/);
  assert.match(ci, /name: \$\{\{ github\.event\.pull_request\.draft && 'ci-ok \(draft\)' \|\| 'ci-ok' \}\}/);
});

// Why: the queue tests what it merges, so an ordinary pull request needs no second full run in front of it.
test("in front of a queue only risky files start the long jobs early", () => {
  for (const path of [
    ".github/workflows/ci.yml",
    "apps/api/src/bindings/approvals.ts",
    "packages/features/broker/src/activities/dispatch.ts",
    "packages/platform-db/package.json",
    "packages/testkit/src/isolation-manifest.ts",
  ]) {
    assert.ok(existsSync(path), path);
    assert.ok(early(["README.md", path]), path);
  }
  assert.ok(!early(["packages/features/usage/src/a.ts", "packages/features/broker/CHARTER.md"]));
  const [, step = ""] = /- id: jobs\n([\s\S]*?)\n\n/.exec(readFileSync(".github/workflows/ci.yml", "utf8")) ?? [];
  const folder = mkdtempSync(join(tmpdir(), "ci-event-"));
  try {
    const script = (step.split("run: |\n")[1] ?? "").replace(/^ {10}/gm, "");
    const tool = (name: string, text: string) =>
      writeFileSync(join(folder, name), `#!/bin/sh\n${text}\n`, { mode: 0o755 });
    const git = execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();
    tool("git", `[ "$1" = diff ] && printf 'packages/features/usage/src/a.ts\\0' || exec ${git} "$@"`);
    const event = (branch: string, queue: string, target = "main") => {
      tool("gh", queue);
      const output = join(folder, "output");
      writeFileSync(output, "");
      const { status, stderr } = spawnSync("bash", ["-e", "-c", script], {
        encoding: "utf8",
        env: {
          ...process.env,
          PATH: `${folder}:${process.env.PATH}`,
          EVENT: "pull_request",
          BRANCH: branch,
          TARGET: target,
          BASE: "HEAD^1",
          GITHUB_REPOSITORY: "a/b",
          RUNNER_TEMP: folder,
          GITHUB_OUTPUT: output,
        },
      });
      assert.equal(status, 0, stderr);
      return /^event=(.*)$/m.exec(readFileSync(output, "utf8"))?.[1];
    };
    assert.equal(event("topic", "echo true"), "draft");
    assert.equal(event("topic", "echo true", "other"), "pull_request");
    assert.equal(event("topic", "echo false"), "pull_request");
    assert.equal(event("topic", "exit 1"), "pull_request");
    assert.equal(event("factory/item-1", "echo true"), "pull_request");
  } finally {
    rmSync(folder, { recursive: true });
  }
});

// Why: a renamed folder must not silently disable the job that proves it.
test("every subject has a tracked file", () => {
  validateSubjects();
  assert.throws(() => validateSubjects(["apps/missing/src/**"]), /apps\/missing/);
});

// Why: the boundary checks already read every charter.
test("text for people and the tests of one package run none of the long jobs", () => {
  assert.deepEqual(chosen("README.md", "docs/adr/ship-gate.v1.md"), []);
  // The job boundaries reads the charters, and it always runs.
  assert.deepEqual(chosen("apps/worker/CHARTER.md", "packages/domain/policy/CHARTER.md"), []);
  assert.deepEqual(chosen("apps/worker/tests/joining.test.ts", "scripts/board-words.test.ts"), []);
});

// Why: each proof has its own subject, and shared helpers can change several proofs.
test("the long jobs follow their subjects and proof files", () => {
  const reached = {
    "packages/features/session/src/activities/index.ts": [
      "isolation features",
      "isolation races",
      "isolation sessions",
      representative,
    ],
    "apps/worker/src/bindings/joining.ts": ["live-path first-ticket after the push", "isolation storage"],
    "packages/packs/pack-ticket/work-types/ticket-with-review.yaml": [representative],
    "scripts/runner-reproduction.live.ts": ["live-path runner-session"],
    "scripts/first-ticket-program.ts": ["live-path projects crash", "live-path first-ticket after the push"],
    "apps/api/src/bindings/project-requests.ts": ["launcher-tests", "live-path projects beside"],
    "packages/platform/own/src/accept.ts": ["launcher-tests"],
    "apps/migrate/src/main.ts": ["local-stack", "isolation setup", "isolation projects", "live-path factory-up"],
    "apps/proxy/src/main.ts": ["images", representative],
    "packages/connectors/container-docker/src/index.ts": ["images", "container-runtime", "live-path runner-session"],
    "packages/connectors/runtime-claude/tests/recordings/start.jsonl": [
      "live-path runner-session",
      "isolation storage",
    ],
    "apps/api/tests/fixtures/items-service.ts": ["isolation items", "isolation approvals"],
    "scripts/git-hooks.ts": ["images"],
    "images/sandbox-base/Dockerfile": ["images", "container-runtime", "live-path runner-session"],
    "packages/ports/tests/checks.test.ts": ["images"],
    "packages/ports/src/container-runtime/conformance.ts": ["images", "container-runtime"],
    "packages/ports/src/test-runner/conformance.ts": ["live-path runner-session"],
    "packages/ports/src/step-up/conformance.ts": ["isolation storage"],
    "apps/runner/src/bindings/tracing.ts": ["isolation storage", "live-path runner-session"],
    "apps/runner/src/bindings/telemetry.ts": ["isolation storage"],
    "apps/runner/src/bindings/runner.ts": ["isolation storage"],
    "packages/ports/src/conformance/credential-encodings.ts": ["isolation storage"],
    "packages/connectors/stepup-local/src/index.ts": ["isolation storage"],
    "deploy/local/test/superuser-stack.yaml": ["local-stack"],
    // The proofs on a real database share it.
    "packages/testkit/src/postgres.ts": ["isolation approvals", "isolation items", "isolation features"],
    "deploy/local/maintenance.ts": ["live-path projects restore", "launcher-tests", "live-path factory-up-tickets"],
    "packages/features/messaging/src/activities/index.ts": ["live-path first-ticket-helpers replay"],
  };
  for (const [path, jobs] of Object.entries(reached)) {
    const found = chosen(path);
    assert.notDeepEqual(found, everything, path);
    for (const job of jobs) assert.ok(found.includes(job), `${path} must run ${job}`);
  }
  for (const path of [
    "packages/features/intake/src/activities/index.ts",
    "packages/contracts/src/words/en.json",
    "packages/platform-db/src/index.ts",
  ])
    assert.deepEqual(chosen(path), [...isolation, representative], path);
  assert.deepEqual(chosen(".github/dependabot.yml", "deploy/local/README.md"), ["launcher-tests"]);
});

// Why: a test that names a whole folder led to the text first, and hid the test that reads it.
test("a text starts the job of the proof that names it, also behind another reader of its folder", (t) => {
  const folder = copy(t);
  writeFileSync(join(folder, "deploy/local/test/a-folder.test.ts"), 'cpSync("deploy/local", target);');
  const [jobs]: Jobs[] = inFolder(folder, "select", ["deploy/local/README.md"]);
  assert.deepEqual(names(jobs ?? {}), ["launcher-tests"]);
});

// Why: a proof that no job starts would be left out without a word.
test("each proof of the helpers has a job", () => {
  const script = readFileSync("scripts/first-ticket-helpers.live.ts", "utf8");
  const proofs = [...script.matchAll(/^ {2}(\w+): \["/gm)].map(([, name]) => name);
  const parts = live.filter(({ test }) => test === "first-ticket-helpers").map(({ part }) => part);
  assert.deepEqual(parts.toSorted(), proofs.toSorted());
});

test("what can change every job runs every job", () => {
  assert.equal(new Set(everything).size, live.length + 13);
  for (const path of [
    ".github/workflows/ci.yml",
    "pnpm-lock.yaml",
    "apps/cli/package.json",
    "scripts/ci-jobs.ts",
    "packages/platform-db/tests/postgres.sh",
    "scripts/isolation-reporter.ts",
    "packages/testkit/src/isolation-manifest.ts",
    "new-surface/file.ts",
    "images/test/gone.test.ts",
    // A script or a test reads these by their path, and once they are gone nothing shows which.
    "apps/worker/tests/gone.sql",
    "deploy/local/test/gone.sh",
    "packages/features/gone/tests/helper.ts",
  ])
    assert.deepEqual(chosen("README.md", path), everything, path);
  assert.deepEqual(chosen(), everything);
  assert.deepEqual(names(select("push", ["README.md"])), everything);
});

// Why: one new export started every job. Anything else in a manifest can change what other packages get.
test("a manifest that only got new plain exports counts as a change of the exported files", (t) => {
  const folder = copy(t);
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=CI", "-c", "user.email=ci@x", ...args], { cwd: folder });
  git("add", "--all");
  git("commit", "-qm", "base", "--no-verify");
  const path = "packages/platform/package.json";
  const manifest = JSON.parse(readFileSync(join(folder, path), "utf8"));
  const list = join(folder, "changed");
  writeFileSync(list, `${path}\0`);
  const run = (changed: object, what = "select") => {
    writeFileSync(join(folder, path), JSON.stringify({ ...manifest, ...changed }));
    const args = [join(import.meta.dirname, "ci-jobs.ts"), what, "pull_request", list];
    const stdio: ["ignore", "pipe", "ignore"] = ["ignore", "pipe", "ignore"];
    const env = { ...process.env, BASE: "HEAD" };
    return JSON.parse(execFileSync(process.execPath, args, { cwd: folder, encoding: "utf8", stdio, env }));
  };
  const exports = { ...manifest.exports, "./again": "./scan/src/index.ts" };
  assert.deepEqual(names(run({ exports })), chosen("packages/platform/scan/src/index.ts"));
  assert.ok(run({ exports }, "readers").length > 0);
  for (const changed of [
    { exports, dependencies: {} },
    { exports: { ...exports, "./scan": "./scan/src/pin.ts" } },
    { exports: { "./again": "./scan/src/index.ts" } },
    { exports: { ...exports, "./*": "./scan/src/index.ts" } },
    { exports: { import: "./scan/src/index.ts", default: "./scan/src/index.ts" } },
    { exports: ["./scan/src/index.ts"] },
    { exports: { ...exports, "./tsconfig.json": "./tsconfig.json" } },
    { exports: { ...exports, "./any/*": "./scan/src/*.ts" } },
    { exports: { ...exports, "./two": { default: "./scan/src/index.ts" } } },
  ])
    assert.deepEqual(names(run(changed)), everything);
});

// Why: a path can be put together while a program runs, and then no text shows who reads the file.
test("a new file that nothing names runs every job unless a job already covers it", (t) => {
  const folder = copy(t);
  const add = (path: string) => {
    assert.ok(!existsSync(path));
    writeFileSync(join(folder, path), "");
    return path;
  };
  const data = add("packages/connectors/runtime-codex/tests/recordings/nobody-names-this.jsonl");
  const helper = add("apps/runner/tests/nobody-names-this.ts");
  const other = add("scripts/nobody-names-this.bin");
  const code = add("scripts/nobody-names-this.ts");
  const terminal = add("apps/cli/src/nobody-names-this.ts");
  const image = add("images/test/nobody-names-this.ts");
  const own = add("apps/runner/tests/nobody-names-this.test.ts");
  const added = [data, helper, other, code, terminal, image, own];
  const found: Jobs[] = inFolder(folder, "select", added);
  const seen = (path: string) => names(found[added.indexOf(path)] ?? {});
  for (const path of [data, helper, other, code]) assert.deepEqual(seen(path), everything, path);
  assert.deepEqual(seen(image), ["images", "container-runtime"]);
  assert.deepEqual(seen(own), []);
  assert.deepEqual(seen(terminal), [...isolation, representative]);
});

// Why: a change to an approval, a secret, a login or a merge must not wait for main to find what it broke, and a list of
// the packages that guard them was never complete.
test("every source file of a package starts all proofs on a real database", () => {
  const sources = globSync(["apps/*/src/**/*.ts", "packages/**/src/**/*.ts", "packages/**/machines/*.json"], {
    exclude: ["**/node_modules/**", "**/tests/**", "**/*.test.ts"],
  });
  assert.ok(sources.length > 500);
  for (const path of sources) {
    const found = chosen(path).filter((job) => job.startsWith("isolation "));
    assert.deepEqual(found, isolation, path);
  }
});

// Why: the exception for two files must not hide a new test beside them, which the launcher's tests start by its name.
test("a new test of the launcher starts the launcher's tests", (t) => {
  const folder = copy(t);
  const path = "deploy/local/test/jaeger-config.test.ts";
  writeFileSync(join(folder, path), "");
  const [found]: Jobs[] = inFolder(folder, "select", [path]);
  assert.ok(names(found ?? {}).some((job) => job.startsWith("launcher-tests")));
  assert.deepEqual(chosen("deploy/local/test/jaeger-expiry.yaml"), ["trace-storage"]);
});

// Why: a missing diff must fail a queued run. Full runs and proven pushes have no diff.
test("only scoped runs need a list of changed files", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "ci-jobs-"));
  t.after(() => rmSync(folder, { recursive: true }));
  const file = join(folder, "changed");
  const run = (event: string) =>
    spawnSync(process.execPath, ["scripts/ci-jobs.ts", "readers", event, file], { encoding: "utf8" });
  for (const event of ["push", "workflow_dispatch", "proven"]) assert.equal(run(event).stdout.trim(), "[]");
  assert.notEqual(run("merge_group").status, 0);
  writeFileSync(file, "pnpm-lock.yaml\0");
  assert.equal(run("merge_group").stdout.trim(), "[]");
});

// Why: ci-ok is the only required check, so a job that is silently left out would let a broken change in.
test("ci-ok passes only when exactly the chosen jobs ran", () => {
  const ci = readFileSync(".github/workflows/ci.yml", "utf8");
  const [, list = ""] = /\n {2}ci-ok:[\s\S]*?needs:\s*\[([^\]]+)\]/.exec(ci) ?? [];
  const changed = projects;
  const jobs = select("pull_request", changed);
  const tested = (dir: string) => {
    const { scripts = {}, ci } = JSON.parse(readFileSync(`${dir}/package.json`, "utf8"));
    const count = ci?.testShards ?? 1;
    const testShards = Array.from({ length: count }, (_, i) => `${i + 1}/${count}`);
    return { dir, scripts: Object.keys(scripts), testShards };
  };
  const outputs = {
    jobs: JSON.stringify(jobs),
    packages: JSON.stringify(["apps/api", "packages/features"].map(tested)),
    readers: JSON.stringify(readers("pull_request", changed)),
  };
  const wrong = (needs: Parameters<typeof problems>[0]) => problems(needs, "pull_request", changed);
  const results = Object.fromEntries(
    list.split(",").flatMap((each) => {
      const name = each.trim();
      const skipped = name in jobs && jobs[name]?.length === 0;
      return name
        ? [[name, { result: skipped ? "skipped" : "success", outputs: name === "prepare" ? outputs : {} }]]
        : [];
    }),
  );
  assert.deepEqual(wrong(results), []);
  const change = (name: string, result: string) => ({ ...results, [name]: { result, outputs: {} } });
  for (const [name, result] of [
    ["isolation", "skipped"],
    ["isolation", "failure"],
    ["isolation", "cancelled"],
    ["package", "skipped"],
    ["package", "cancelled"],
    ["lint", "skipped"],
    ["typecheck", "skipped"],
    ["typecheck", "failure"],
    ["security", "failure"],
    ["live-path", "failure"],
    ["live-path", "skipped"],
    ["images", "success"],
    ["cross-package", "skipped"],
    ["prepare", "failure"],
  ] as const)
    assert.equal(wrong(change(name, result)).length, 1, `${name} ${result}`);
  // Without prepare no job is chosen, so all others are skipped.
  for (const result of ["failure", "cancelled", "skipped"]) {
    const none = Object.fromEntries(Object.keys(results).map((name) => [name, { result: "skipped", outputs: {} }]));
    assert.deepEqual(wrong({ ...none, prepare: { result, outputs: {} } }), ["prepare did not succeed"]);
  }
  // Lists that are valid but lost an entry, though all that they ask for succeeded.
  const whole = select("push", []);
  const prepared = (jobs: Jobs, packages = outputs.packages, list = outputs.readers) => ({
    ...results,
    prepare: { result: "success", outputs: { ...outputs, jobs: JSON.stringify(jobs), packages, readers: list } },
  });
  assert.equal(wrong(prepared({ ...jobs, isolation: jobs.isolation?.slice(1) ?? [] })).length, 1);
  assert.equal(wrong(prepared(jobs, '[{"dir":"apps/viewer"}]')).length, 1);
  const ran = (jobs: Jobs, packages: string) =>
    Object.fromEntries(
      Object.entries(prepared(jobs, packages, "[]")).map(([name, { outputs }]) => [
        name,
        { result: "success", outputs },
      ]),
    );
  const folders = globSync("{apps,packages}/*/package.json").map((path) => tested(dirname(path)));
  assert.deepEqual(problems(ran(whole, JSON.stringify(folders)), "push", changed), []);
  assert.equal(problems(ran(whole, JSON.stringify(folders.slice(1))), "push", changed).length, 1);
  // Why: an absent proof must turn the same skipped jobs into a failed gate.
  const short: Parameters<typeof problems>[0] = ran(select("proven", []), "[]");
  for (const name of [...Object.keys(whole), "package"]) short[name] = { result: "skipped", outputs: {} };
  Object.assign(short.prepare?.outputs ?? {}, { releases: "[]" });
  assert.deepEqual(problems(short, "proven", []), []);
  for (const event of ["push", "workflow_dispatch"]) {
    assert.notDeepEqual(problems(short, event, []), []);
    assert.deepEqual(problems(ran(whole, JSON.stringify(folders)), event, []), []);
  }
  const one = { ...whole, "live-path": live.slice(0, 1) };
  assert.equal(problems(ran(one, JSON.stringify(folders)), "push", changed).length, 1);
  assert.deepEqual(problems(results, "merge_group", changed), []);
  // Every other job of the workflow is a part of it, and it knows each of them.
  const all = [...ci.slice(ci.indexOf("\njobs:")).matchAll(/^ {2}([\w-]+):$/gm)].map(([, name = ""]) => name);
  assert.deepEqual(
    Object.keys(results).sort(),
    all.filter((name) => !["ci-ok", "release", "full-run"].includes(name)).sort(),
  );
  const { images: _, ...without } = results;
  assert.deepEqual(wrong(without), ["images is not a part of ci-ok"]);
  assert.equal(wrong({ ...results, extra: { result: "success", outputs: {} } }).length, 1);
  for (const lost of [
    { ...outputs, jobs: "" },
    { ...outputs, packages: "" },
    { ...outputs, readers: "[]" },
    {
      ...outputs,
      packages: JSON.stringify([tested("apps/api"), { ...tested("packages/features"), scripts: ["typecheck"] }]),
    },
    {
      ...outputs,
      packages: JSON.stringify([tested("apps/api"), { ...tested("packages/features"), testShards: [] }]),
    },
  ])
    assert.notDeepEqual(wrong({ ...results, prepare: { result: "success", outputs: lost } }), []);
});

// Why: the release has to publish a tarball built and smoke-tested in this run.
test("a proven push still needs every release package", (t) => {
  const folder = copy(t);
  const dir = "apps/cli";
  writeFileSync(join(folder, dir, "package.json"), JSON.stringify({ scripts: { build: "build" } }));
  const jobs = select("proven", []);
  const packages = JSON.stringify([{ dir, publishable: true, scripts: ["build"] }]);
  const check = (entries: string, result: string) => {
    const outputs = { jobs: JSON.stringify(jobs), readers: "[]", packages: entries, releases: entries };
    const needs = {
      ...Object.fromEntries(
        ["audit", "lint", "typecheck", "boundaries", "security", "cross-package"].map((name) => [
          name,
          { result: "success" },
        ]),
      ),
      ...Object.fromEntries(Object.keys(jobs).map((name) => [name, { result: "skipped" }])),
      prepare: { result: "success", outputs },
      package: { result },
    };
    return spawnSync(process.execPath, [join(import.meta.dirname, "ci-jobs.ts"), "gate", "proven"], {
      cwd: folder,
      input: JSON.stringify(needs),
      encoding: "utf8",
    });
  };
  assert.equal(check(packages, "success").stdout.trim(), "PASSED");
  assert.equal(check(packages, "skipped").status, 1);
  assert.equal(check("[]", "skipped").status, 1);
});

// Why: a failed type check in the full run would name every merge since the last one.
test("only a change of a package can break the types", () => {
  assert.equal(affected(["README.md"])("typecheck"), false);
  for (const file of ["packages/ports/src/index.ts", "pnpm-lock.yaml"]) assert.ok(affected([file])("typecheck"), file);
});

// Why: an advisory can appear even when only documentation changed.
test("audit follows the lockfile and its setup", () => {
  assert.equal(affected(["README.md"])("audit"), false);
  for (const file of ["pnpm-lock.yaml", "pnpm-workspace.yaml", "package.json", ".github/actions/setup/action.yml"])
    assert.ok(affected([file])("audit"), file);
});

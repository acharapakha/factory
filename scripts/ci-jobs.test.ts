import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, globSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { type Jobs, live, problems, select } from "./ci-jobs.ts";

const names = (jobs: Jobs) =>
  Object.entries(jobs).flatMap(([job, entries]) => entries.map((entry) => [job, ...Object.values(entry)].join(" ")));
const chosen = (...paths: string[]) => names(select("pull_request", paths));
const everything = names(select("push", []));
const liveRuns = everything.filter((name) => name.startsWith("live-path "));

// Why: a wait of minutes for jobs that a change can't break holds up every delivery.
test("a change of the terminal program runs its proofs against the real API and no live run", () => {
  const proofs = ["approvals", "items", "sessions", "setup", "projects"].map((part) => `isolation ${part}`);
  assert.deepEqual(chosen("apps/cli/src/guide.ts", "apps/cli/tests/guide.test.ts"), proofs);
  // The MCP server and the program that shows an agent are started by it.
  for (const path of ["apps/cli/src/main.ts", "apps/cli/src/mcp.ts", "apps/viewer/src/main.ts"])
    assert.deepEqual(chosen(path), proofs, path);
});

test("text for people and the tests of one package run none of the long jobs", () => {
  assert.deepEqual(chosen("README.md", "docs/adr/ship-gate.v1.md"), []);
  // The job boundaries reads the charters, and it always runs.
  assert.deepEqual(chosen("apps/worker/CHARTER.md", "packages/domain/policy/CHARTER.md"), []);
  assert.deepEqual(chosen("apps/worker/tests/joining.test.ts", "scripts/board-words.test.ts"), []);
});

// Why: these reach the running factory in ways that no list of folders showed.
test("a change runs every job that starts, imports or reads it", () => {
  const reached = {
    "packages/features/session/src/activities/index.ts": [
      ...liveRuns,
      "isolation races",
      "isolation sessions",
      "images",
    ],
    "apps/worker/src/bindings/joining.ts": [...liveRuns, "isolation storage"],
    // Its path is put together when the factory starts.
    "packages/packs/pack-ticket/work-types/ticket-with-review.yaml": liveRuns,
    "scripts/runner-reproduction.live.ts": ["live-path runner-session"],
    "scripts/first-ticket-program.ts": ["live-path projects crash", "live-path first-ticket after the push"],
    "apps/api/src/bindings/project-requests.ts": ["launcher-tests", "local-stack", "live-path projects update"],
    "apps/migrate/src/main.ts": ["local-stack", "isolation setup"],
    "apps/proxy/src/main.ts": ["images", ...liveRuns],
    "packages/connectors/container-docker/src/index.ts": ["images", "container-runtime", ...liveRuns],
    // The stand-in for a machine reads it for both.
    "packages/connectors/runtime-claude/tests/recordings/start.jsonl": [
      "live-path runner-session",
      "isolation storage",
    ],
    // A program that the proof writes imports it by its path from the package.
    "apps/api/tests/fixtures/items-service.ts": ["isolation items", "isolation approvals"],
    // An agent installs this repository in the sandbox, and that runs the root's own script.
    "scripts/git-hooks.ts": ["images"],
    "images/sandbox-base/Dockerfile": ["images", "container-runtime", ...liveRuns],
    // A test of the ports runs inside the sandbox.
    "packages/ports/tests/checks.test.ts": ["images"],
  };
  for (const [path, jobs] of Object.entries(reached)) {
    const found = chosen(path);
    for (const job of jobs) assert.ok(found.includes(job), `${path} must run ${job}`);
  }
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
    "deploy/local/README.md",
    "packages/contracts/src/words/en.json",
    "packages/platform-db/src/index.ts",
    "packages/domain/policy/src/index.ts",
    "scripts/ci-jobs.ts",
    // A deleted charter, and one that is a fixture of the boundary checks.
    "apps/gone/CHARTER.md",
    "packages/tooling/boundaries/fixtures/clean/apps/api/CHARTER.md",
    "new-surface/file.ts",
    // A deleted file: who used it can't be seen any more. That is so for a test, too, which a command may name.
    "apps/cli/src/gone.ts",
    "images/test/gone.test.ts",
  ])
    assert.deepEqual(chosen("README.md", path), everything, path);
  assert.deepEqual(chosen(), everything);
  for (const event of ["push", "merge_group"]) assert.deepEqual(names(select(event, ["README.md"])), everything);
});

// Why: a path can be put together while a program runs, and then no text shows who reads the file.
test("a new file that nothing names runs every job, and a new one of the images their job", (t) => {
  const add = (path: string) => {
    assert.ok(!existsSync(path));
    t.after(() => rmSync(path, { force: true }));
    writeFileSync(path, "");
    return path;
  };
  const data = add("packages/connectors/runtime-codex/tests/recordings/nobody-names-this.jsonl");
  const helper = add("apps/runner/tests/nobody-names-this.ts");
  const other = add("scripts/nobody-names-this.bin");
  const code = add("scripts/nobody-names-this.ts");
  const terminal = add("apps/cli/src/nobody-names-this.ts");
  const image = add("images/test/nobody-names-this.ts");
  const own = add("apps/runner/tests/nobody-names-this.test.ts");
  // The files are read once, so another process looks at them.
  const folder = mkdtempSync(join(tmpdir(), "ci-jobs-"));
  t.after(() => rmSync(folder, { recursive: true }));
  const list = join(folder, "changed");
  const seen = (path: string, event = "pull_request"): string[] => {
    writeFileSync(list, `${path}\0`);
    const file = event === "push" ? join(folder, "missing") : list;
    const run = spawnSync(process.execPath, ["scripts/ci-jobs.ts", "select", event, file], { encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    return names(JSON.parse(run.stdout));
  };
  for (const path of [data, helper, other, code]) assert.deepEqual(seen(path), everything, path);
  assert.deepEqual(seen(image), ["images"]);
  assert.deepEqual(seen(own), []);
  assert.deepEqual(seen(terminal), chosen("apps/cli/src/guide.ts"));
  // Only a pull request needs the list of changed files.
  assert.deepEqual(seen("", "push"), everything);
});

// Why: ci-ok is the only required check, so a job that is silently left out would let a broken change in.
test("ci-ok passes only when exactly the chosen jobs ran", () => {
  const ci = readFileSync(".github/workflows/ci.yml", "utf8");
  const [, list = ""] = /\n {2}ci-ok:[\s\S]*?needs:\s*\[([^\]]+)\]/.exec(ci) ?? [];
  const changed = ["apps/cli/src/guide.ts"];
  const jobs = select("pull_request", changed);
  const outputs = { jobs: JSON.stringify(jobs), packages: '[{"dir":"apps/cli"}]' };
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
    ["security", "failure"],
    ["live-path", "failure"],
    ["live-path", "success"],
    ["prepare", "failure"],
  ] as const)
    assert.equal(wrong(change(name, result)).length, 1, `${name} ${result}`);
  // Without prepare no job is chosen, so all others are skipped.
  for (const result of ["failure", "cancelled", "skipped"]) {
    const none = Object.fromEntries(Object.keys(results).map((name) => [name, { result: "skipped", outputs: {} }]));
    assert.deepEqual(wrong({ ...none, prepare: { result, outputs: {} } }), ["prepare did not succeed"]);
  }
  // Lists that are valid but lost an entry, though all that they ask for succeeded.
  const prepared = (jobs: Jobs, packages = outputs.packages) => ({
    ...results,
    prepare: { result: "success", outputs: { jobs: JSON.stringify(jobs), packages } },
  });
  assert.equal(wrong(prepared({ ...jobs, isolation: jobs.isolation?.slice(1) ?? [] })).length, 1);
  assert.equal(wrong(prepared(jobs, '[{"dir":"apps/viewer"}]')).length, 1);
  const whole = select("push", []);
  const ran = (jobs: Jobs, packages: string) =>
    Object.fromEntries(
      Object.entries(prepared(jobs, packages)).map(([name, { outputs }]) => [name, { result: "success", outputs }]),
    );
  const folders = globSync("{apps,packages}/*/package.json").map((path) => ({ dir: dirname(path) }));
  assert.deepEqual(problems(ran(whole, JSON.stringify(folders)), "push", changed), []);
  assert.equal(problems(ran(whole, JSON.stringify(folders.slice(1))), "push", changed).length, 1);
  const one = { ...whole, "live-path": live.slice(0, 1) };
  // The queue decides what gets to main, so it can't leave out what only main would find.
  for (const event of ["push", "merge_group"])
    assert.equal(problems(ran(one, JSON.stringify(folders)), event, changed).length, 1);
  // Every other job of the workflow is a part of it, and it knows each of them.
  const all = [...ci.slice(ci.indexOf("\njobs:")).matchAll(/^ {2}([\w-]+):$/gm)].map(([, name = ""]) => name);
  assert.deepEqual(Object.keys(results).sort(), all.filter((name) => !["ci-ok", "release"].includes(name)).sort());
  const { images: _, ...without } = results;
  assert.deepEqual(wrong(without), ["images is not a part of ci-ok"]);
  assert.equal(wrong({ ...results, extra: { result: "success", outputs: {} } }).length, 1);
  for (const lost of [
    { ...outputs, jobs: "" },
    { ...outputs, packages: "" },
  ])
    assert.notDeepEqual(wrong({ ...results, prepare: { result: "success", outputs: lost } }), []);
});

import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { ciJobs, type Jobs } from "./ci-jobs.ts";
import { postgresTestFiles } from "./postgres-test-files.ts";

const root = join(import.meta.dirname, "..");
const workspaceFiles = (cwd: string) =>
  globSync(
    [
      "{apps,packages,scripts,images,deploy,docs,.github}/**/*",
      "{apps,packages,scripts,images,deploy,docs,.github}/**/.*",
      "*.md",
      "*.json",
    ],
    { cwd, exclude: ["**/node_modules/**", "**/node_modules", "**/dist", "**/.turbo"] },
  );
const files = workspaceFiles(root);
function create(folder: string, before: (path: string) => string | undefined = () => undefined, base = files) {
  const local = new Set(folder === root ? [] : workspaceFiles(folder));
  return ciJobs(
    {
      files: () => [...new Set([...base, ...local])],
      proofs: () => postgresTestFiles(readFileSync(join(root, "packages/platform-db/tests/postgres.sh"), "utf8"), root),
      before,
    },
    (path) => {
      if (path.startsWith("/")) return path;
      return join(local.has(path) ? folder : root, path);
    },
  );
}
const { affected, changedFiles, early, select, validateSubjects } = create(root);
const names = (jobs: Jobs) =>
  Object.entries(jobs).flatMap(([job, entries]) =>
    entries.map(({ part }) => (part === undefined ? job : `${job} ${part}`)),
  );
const chosen = (...paths: string[]) => names(select("pull_request", paths, false));
const everything = names(select("push", [], false));

function prepareFolder(folder: string): void {
  for (const path of [
    "apps/cli/tests",
    "apps/api/src",
    "deploy/local/test",
    "packages/platform",
    "packages/connectors/runtime-codex/tests/recordings",
    "apps/runner/tests",
    "scripts",
    "apps/cli/src",
    "images/test",
  ]) {
    mkdirSync(join(folder, path), { recursive: true });
  }
}

function inFolder(folder: string, paths: readonly string[]): Jobs[] {
  const jobs = create(folder);
  return paths.map((path) => jobs.select("pull_request", [path], false));
}
/** Every proof on a real database. */
const isolation = everything.filter((job) => job.startsWith("isolation "));
const projects = [
  "packages/features/projects/src/api/index.ts",
  "packages/features/projects/src/switches.ts",
  "packages/features/projects/CHARTER.md",
  "packages/features/projects/tests/project.test.ts",
  "apps/api/tests/projects.postgres.ts",
];

const workflow = readFileSync(join(root, ".github/workflows/ci.yml"), "utf8");
const unitJob = workflow.split("\n  test:\n")[1]?.split(/\n {2}[\w-]+:\n/)[0] ?? "";
const rootScripts: { scripts: Record<string, string> } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));

describe("ci jobs", () => {
  let folder: string;
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "ci-jobs-"));
    prepareFolder(folder);
  });
  afterEach(() => rmSync(folder, { recursive: true, force: true }));

  // Why: all programs import the features. That alone used to start almost every job.
  it("projects proofs run in pull requests and the merge group keeps its broader coverage", () => {
    expect(names(select("merge_group", projects, false))).toStrictEqual(isolation);
    expect(chosen("apps/api/tests/projects.postgres.ts")).toStrictEqual([
      "isolation setup",
      "isolation settings",
      "isolation projects",
      "isolation projects_archive",
      "isolation projects_other",
      "isolation projects_reads",
    ]);
    expect(chosen("apps/cli/src/guide.ts")).toContain("isolation approvals");
    expect(chosen("apps/cli/src/guide.ts")).not.toContain("isolation load");
    for (const path of ["apps/cli/src/gone.ts", "packages/features/gone/src/index.ts"])
      expect(chosen(path), path).toStrictEqual(isolation);
  });

  // Why: Turbo owns the package dependency graph and includes dependants of what a PR touches.
  it("pull requests test affected packages and other events test all packages", () => {
    expect(unitJob).toContain("part: [tooling, features, rest]");
    expect(unitJob).toContain('if [ "$GITHUB_EVENT_NAME" = pull_request ]; then scope+=(--affected); fi');
    expect(unitJob).toContain(
      `turbo run test --concurrency=1 --continue=always "\${scope[@]}" "\${filters[@]}" || status=$?`,
    );
    expect(unitJob).toContain('if [ "$PART" = tooling ]; then pnpm run test:scripts; fi');
    expect(unitJob).toContain('exit "$status"');
    expect(unitJob).toContain("TURBO_SCM_BASE: HEAD^1");
    expect(unitJob).toContain("TURBO_SCM_HEAD: HEAD");
    expect(unitJob).toContain("fetch-depth: 2");
    expect(rootScripts.scripts["test:changed"]).toContain("Affected proofs run in pull request CI");
    expect(rootScripts.scripts["test:changed"]).toEndWith(
      `bun test --timeout=30000 --tsconfig-override=$PWD/tsconfig.tests.json --changed=\${BASE:-origin/main} --parallel --path-ignore-patterns='**/jaeger.test.mjs' ./apps ./packages ./scripts ./deploy/local/test`,
    );
    expect(rootScripts.scripts.test).toMatch(/turbo run test .*--continue=always/);
    expect(rootScripts.scripts.test).toContain(
      '&& turbo_status=0 || turbo_status=$?; pnpm run test:scripts && exit "$turbo_status"',
    );
    expect(rootScripts.scripts.test).not.toContain("--affected");
  });

  // Why: every package's Bun suite is run through the same job, with contract tooling available.
  it("the test job installs oasdiff and runs the contract checks with the event base", () => {
    expect(unitJob).toContain("uses: $/.github/actions/oasdiff");
    expect(unitJob.match(/OASDIFF_BIN: .*steps\.oasdiff\.outputs\.bin/g)).toHaveLength(2);
    expect(unitJob).toContain("working-directory: packages/contracts");
    expect(unitJob).toContain("github.event.merge_group.base_sha || 'HEAD^1'");
    expect(unitJob).toMatch(
      /run_parallel pnpm run check\s+run_parallel pnpm run compat --base "\$BASE"\s+wait_parallel/,
    );
    expect(unitJob).not.toMatch(/shard/);
    expect(unitJob.match(/if: matrix.part == 'rest'/g)).toHaveLength(2);
    expect(unitJob).toContain(`scanner: \${{ matrix.part == 'rest' }}`);
  });

  // Why: packages with only a test script already ran in the shared test job.
  it("the package matrix builds only packages with a build script", () => {
    expect(workflow).toContain(
      'map(select(.scripts | index("build")) | {name, version, dir, id, publishable, scripts, bins})',
    );
    expect(workflow).toMatch(/packages: \$\{\{ steps\.builds\.outputs\.packages \}\}/);
    const template = readFileSync(join(root, ".github/workflows/package.yml"), "utf8");
    expect([...template.matchAll(/^ {2}([\w-]+):$/gm)].map(([, name]) => name)).toEqual(["workflow_call", "build"]);
    expect(template).toMatch(/run: pnpm pack[\s\S]+Tarball holds a LICENSE and no tests[\s\S]+Install the tarball/);
  });

  // Why: machines are scarce while a change is still being written, and its quick run must not look like the full proof.
  it("a draft runs the tests of its packages and no long job, and has no ci-ok that a merge accepts", () => {
    for (const path of [...projects, "pnpm-lock.yaml"]) expect(names(select("draft", [path])), path).toStrictEqual([]);
    expect(unitJob).toMatch(/^ {4}needs: prepare$/m);
    expect(unitJob).not.toMatch(/^ {4}if:/m);
    const ci = readFileSync(join(root, ".github/workflows/ci.yml"), "utf8");
    expect(ci).toMatch(/types: \[opened, synchronize, reopened, ready_for_review\]/);
    expect(ci).toMatch(/name: \$\{\{ github\.event\.pull_request\.draft && 'ci-ok \(draft\)' \|\| 'ci-ok' \}\}/);
  });

  // Why: a connector's own test is part of the shared Bun run and needs no unrelated long job.
  it("a change to a GitHub connector test leaves out unrelated long jobs", () => {
    const file = "packages/connectors/github/tests/facts.test.ts";
    expect(existsSync(join(root, file))).toBe(true);
    for (const event of ["pull_request", "merge_group"]) {
      expect(names(select(event, [file], false))).toStrictEqual([]);
    }
  });

  it("a pull request in front of a queue runs only the affected database proof files", () => {
    const file = "packages/features/session/tests/questions.postgres.ts";
    expect(select("queued_pull_request", [file], false).isolation).toStrictEqual([{ part: "features", files: file }]);
    expect(names(select("queued_pull_request", ["README.md"], false))).toStrictEqual([]);
    expect(names(select("queued_pull_request", ["images/sandbox-base/Dockerfile"], false))).not.toContain("images");
  });

  // Why: the queue tests what it merges, so an ordinary pull request needs no second full run in front of it.
  it("in front of a queue only risky files start the other long jobs early", () => {
    for (const path of [
      ".github/workflows/ci.yml",
      "apps/api/src/bindings/approvals.ts",
      "packages/features/broker/src/activities/dispatch.ts",
      "packages/platform-db/package.json",
      "packages/testkit/src/isolation-manifest.ts",
    ]) {
      expect(existsSync(join(root, path)), path).toBeTruthy();
      expect(early(["README.md", path]), path).toBeTruthy();
    }
    expect(!early(["packages/features/usage/src/a.ts", "packages/features/broker/CHARTER.md"])).toBeTruthy();
    const [, step = ""] =
      /- id: jobs\n([\s\S]*?)\n\n/.exec(readFileSync(join(root, ".github/workflows/ci.yml"), "utf8")) ?? [];
    expect(step).toMatch(/TARGET.*main/);
    expect(step).toMatch(/ci-jobs\.ts early/);
    expect(step).toMatch(/gh api .*merge_queue/);
    expect(step).toMatch(/= true/);
    expect(step).toMatch(/EVENT=queued_pull_request/);
    expect(workflow).toContain("pull_request|queued_pull_request|draft|merge_group)");
    expect(workflow).toContain('postgres.sh "$PART" "$FILES"');
    expect(workflow).toContain("FILES: ${{ matrix.files }}");
  });

  // Why: a renamed folder must not silently disable the job that proves it.
  it("every subject has a tracked file", () => {
    validateSubjects();
    expect(() => validateSubjects(["apps/missing/src/**"])).toThrow(/apps\/missing/);
  });

  // Why: the boundary checks already read every charter.
  it("text for people and the tests of one package run none of the long jobs", () => {
    expect(chosen("README.md", "docs/adr/ship-gate.v1.md")).toStrictEqual([]);
    // The job boundaries reads the charters, and it always runs.
    expect(chosen("apps/worker/CHARTER.md", "packages/domain/policy/CHARTER.md")).toStrictEqual([]);
    expect(
      chosen(
        "apps/worker/tests/joining.test.ts",
        "scripts/board-words.test.ts",
        "scripts/runner-telemetry.test.ts",
        "packages/connectors/runtime-claude/tests/recordings/start.jsonl",
      ),
    ).toStrictEqual([]);
  });

  // Why: each proof has its own subject, and shared helpers can change several proofs.
  it("the long jobs follow their subjects and proof files", () => {
    const reached = {
      "packages/features/session/src/activities/index.ts": ["isolation features", "isolation races"],
      "apps/migrate/src/main.ts": ["local-stack nats", "local-stack upgrade", "isolation setup", "isolation projects"],
      "apps/proxy/src/main.ts": ["images"],
      "deploy/local/gate.ts": ["images"],
      "packages/connectors/container-docker/src/index.ts": ["images", "container-runtime"],
      "apps/api/tests/fixtures/items-service.ts": ["isolation items", "isolation approvals"],
      "scripts/git-hooks.ts": ["images"],
      "images/sandbox-base/Dockerfile": ["images", "container-runtime"],
      "packages/ports/tests/checks.test.ts": ["images"],
      "packages/ports/src/container-runtime/conformance.ts": ["images", "container-runtime"],
      "packages/ports/src/step-up/conformance.ts": ["isolation storage"],
      "apps/runner/src/bindings/tracing.ts": ["images"],
      "apps/runner/src/bindings/telemetry.ts": ["images"],
      "apps/runner/src/bindings/runner.ts": ["images"],
      "packages/ports/src/conformance/credential-encodings.ts": ["isolation storage"],
      "packages/connectors/stepup-local/src/index.ts": ["isolation storage"],
      "deploy/local/test/nats.test.sh": ["local-stack nats", "local-stack upgrade"],
      // The proofs on a real database share it.
      "packages/testkit/src/postgres.ts": ["isolation approvals", "isolation items", "isolation features"],
    };
    for (const [path, jobs] of Object.entries(reached)) {
      const found = chosen(path);
      expect(found, path).not.toStrictEqual(everything);
      for (const job of jobs) expect(found.includes(job), `${path} must run ${job}`).toBeTruthy();
    }
    for (const path of [
      "packages/features/intake/src/activities/index.ts",
      "packages/contracts/src/words/en.json",
      "packages/platform-db/src/index.ts",
    ])
      expect(names(select("merge_group", [path], false)), path).toStrictEqual(isolation);
    expect(chosen(".github/dependabot.yml", "deploy/local/README.md")).toStrictEqual([]);
  });

  // Why: a test that names a whole folder led to the text first, and hid the test that reads it.
  it("a text starts the job of the proof that names it, also behind another reader of its folder", () => {
    writeFileSync(join(folder, "deploy/local/test/a-folder.test.ts"), 'cpSync("deploy/local", target);');
    const [jobs]: Jobs[] = inFolder(folder, ["deploy/local/README.md"]);
    expect(names(jobs ?? {})).toStrictEqual([]);
  });

  // Why: with Bun's own limit of 5 seconds, healthy tests fail at random on a busy machine.
  it("every test script has the same time limit", () => {
    const packages = globSync("{apps,packages}/*/package.json", { cwd: root }).map((path) => {
      const { scripts }: { scripts?: Record<string, string> } = JSON.parse(readFileSync(join(root, path), "utf8"));
      return [path, scripts?.test] as const;
    });
    for (const [name, script] of [
      ["test:changed", rootScripts.scripts["test:changed"]],
      ["test:scripts", rootScripts.scripts["test:scripts"]],
      ...packages.filter(([, test]) => test !== undefined),
    ])
      expect(script?.match(/--timeout\S*/g), name).toStrictEqual(["--timeout=30000"]);
  });

  // Why: the in-memory workflow proofs must run through the package test script.
  it("the worker package runs its whole-path workflow tests in the shared job", () => {
    const { scripts }: { scripts: Record<string, string> } = JSON.parse(
      readFileSync(join(root, "apps/worker/package.json"), "utf8"),
    );
    expect(scripts.test).toMatch(/^bun test --timeout=30000 --parallel \.test\.ts$/);
    expect(rootScripts.scripts.test).toMatch(/^turbo run test /);
    expect(existsSync(join(root, "apps/worker/tests/whole-path/whole-path.test.ts"))).toBe(true);
    expect(workflow).not.toMatch(/^ {2}(cross-package|live-path):/m);
    expect(workflow).not.toContain("whole-path");
  });

  it("what can change every job runs every job", () => {
    expect(isolation).toStrictEqual([
      "isolation storage",
      "isolation load",
      "isolation ship",
      "isolation features",
      "isolation approvals",
      "isolation items",
      "isolation races",
      "isolation setup",
      "isolation settings",
      "isolation projects",
      "isolation projects_archive",
      "isolation projects_other",
      "isolation projects_reads",
    ]);
    expect(new Set(everything).size).toBe(18);
    for (const path of [
      ".github/workflows/ci.yml",
      "pnpm-lock.yaml",
      "apps/cli/package.json",
      "scripts/ci-jobs.ts",
      "packages/platform-db/tests/postgres.sh",
      "scripts/isolation-report.ts",
      "packages/testkit/src/isolation-manifest.ts",
      "new-surface/file.ts",
      "images/test/gone.test.ts",
      // A script or a test reads these by their path, and once they are gone nothing shows which.
      "apps/worker/tests/gone.sql",
      "deploy/local/test/gone.sh",
      "packages/features/gone/tests/helper.ts",
    ])
      expect(chosen("README.md", path), path).toStrictEqual(everything);
    expect(chosen()).toStrictEqual(everything);
    expect(names(select("push", ["README.md"]))).toStrictEqual(everything);
  });

  // Why: one new export started every job. Anything else in a manifest can change what other packages get.
  it("a manifest that only got new plain exports counts as a change of the exported files", () => {
    const path = "packages/platform/package.json";
    const original = readFileSync(join(root, path), "utf8");
    const manifest = JSON.parse(original);
    const list = join(folder, "changed");
    writeFileSync(list, `${path}\0`);
    writeFileSync(join(folder, path), original);
    const jobs = create(folder, (file) => (file === path ? original : undefined));
    function run(changed: object): Jobs {
      writeFileSync(join(folder, path), JSON.stringify({ ...manifest, ...changed }));
      const paths = jobs.changedFiles("pull_request", list);
      return jobs.select("pull_request", paths, false);
    }
    const exports = { ...manifest.exports, "./again": "./scan/src/index.ts" };
    expect(names(run({ exports }))).toStrictEqual(chosen("packages/platform/scan/src/index.ts"));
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
      expect(names(run(changed))).toStrictEqual(everything);
  });

  // Why: a path can be put together while a program runs, and then no text shows who reads the file.
  it("a new file that nothing names runs every job unless a job already covers it", () => {
    const add = (path: string) => {
      expect(!existsSync(join(root, path))).toBeTruthy();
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
    const found: Jobs[] = inFolder(folder, added);
    const seen = (path: string) => names(found[added.indexOf(path)] ?? {});
    for (const path of [data, helper, other, code]) expect(seen(path), path).toStrictEqual(everything);
    expect(seen(image)).toStrictEqual(["images", "container-runtime"]);
    expect(seen(own)).toStrictEqual([]);
    expect(seen(terminal)).toContain("isolation approvals");
    expect(seen(terminal)).not.toContain("isolation storage");
  });

  // Why: a change to an approval, a secret, a login or a merge must not wait for main to find what it broke, and a list of
  // the packages that guard them was never complete.
  it("every source file of a package starts all database proofs in the merge group", () => {
    const sources = globSync(["apps/*/src/**/*.ts", "packages/**/src/**/*.ts", "packages/**/machines/*.json"], {
      cwd: root,
      exclude: ["**/node_modules/**", "**/tests/**", "**/*.test.ts"],
    });
    expect(sources.length > 500).toBeTruthy();
    for (const path of sources) {
      const found = names(select("merge_group", [path], false)).filter((job) => job.startsWith("isolation "));
      expect(found, path).toStrictEqual(isolation);
    }
  });

  // A new launcher test with no owning job takes the conservative full-run fallback.
  it("a new test of the launcher starts the launcher's tests", () => {
    const path = "deploy/local/test/jaeger-config.test.ts";
    writeFileSync(join(folder, path), "");
    const [found]: Jobs[] = inFolder(folder, [path]);
    expect(names(found ?? {})).toStrictEqual(everything);
    expect(chosen("deploy/local/test/jaeger-expiry.yaml")).toStrictEqual(["trace-storage"]);
  });

  // Why: a missing diff must fail a queued run. Full runs and proven pushes have no diff.
  describe("", () => {
    let folder: string;
    beforeEach(() => {
      folder = mkdtempSync(join(tmpdir(), "ci-jobs-"));
    });
    afterEach(() => rmSync(folder, { recursive: true }));
    it("only scoped runs need a list of changed files", () => {
      const file = join(folder, "changed");
      const run = (event: string) => changedFiles(event, file);
      for (const event of ["push", "workflow_dispatch", "proven"]) expect(run(event)).toEqual([]);
      expect(() => run("merge_group")).toThrow();
      writeFileSync(file, "pnpm-lock.yaml\0");
      expect(run("merge_group")).toEqual(["pnpm-lock.yaml"]);
      writeFileSync(file, "pnpm-lock.yaml");
      expect(() => run("pull_request")).toThrow("cut off");
    });
  });

  // Why: ci-ok is the only required check, so a job that is silently left out would let a broken change in.
  it("ci-ok passes only when exactly the chosen jobs ran", () => {
    const ci = readFileSync(join(root, ".github/workflows/ci.yml"), "utf8");
    const [, list = ""] = /\n {2}ci-ok:[\s\S]*?needs:\s*\[([^\]]+)\]/.exec(ci) ?? [];
    const build = { dir: "packages/features", scripts: ["build", "test", "typecheck"] };
    const testOnly = { dir: "apps/api", scripts: ["test", "typecheck"] };
    for (const { dir, scripts } of [build, testOnly]) {
      mkdirSync(join(folder, dir), { recursive: true });
      writeFileSync(
        join(folder, dir, "package.json"),
        JSON.stringify({
          ...JSON.parse(readFileSync(join(root, dir, "package.json"), "utf8")),
          private: true,
          scripts: Object.fromEntries(scripts.map((name) => [name, name])),
        }),
      );
    }
    const fixture = create(folder);
    const { problems } = fixture;
    const changed = projects;
    const jobs = fixture.select("queued_pull_request", changed, false);
    const outputs = {
      jobs: JSON.stringify(jobs),
      packages: JSON.stringify([build]),
    };
    const wrong = (needs: Parameters<typeof problems>[0]) => problems(needs, "queued_pull_request", changed, false);
    const results = Object.fromEntries(
      list.split(",").flatMap((each) => {
        const name = each.trim();
        const selected = (jobs[name]?.length ?? 0) + (name === "images" ? (jobs["container-runtime"]?.length ?? 0) : 0);
        const skipped = name in jobs && selected === 0;
        return name
          ? [[name, { result: skipped ? "skipped" : "success", outputs: name === "prepare" ? outputs : {} }]]
          : [];
      }),
    );
    expect(wrong(results)).toStrictEqual([]);
    const change = (name: string, result: string) => ({ ...results, [name]: { result, outputs: {} } });
    expect(wrong(change("isolation", "failure"))).toStrictEqual(["isolation: failure instead of success"]);
    for (const [name, result] of [
      ["isolation", "skipped"],
      ["isolation", "cancelled"],
      ["package", "skipped"],
      ["package", "cancelled"],
      ["lint", "skipped"],
      ["lint", "failure"],
      ["security", "failure"],
      ["images", "success"],
      ["test", "skipped"],
      ["test", "failure"],
      ["test", "cancelled"],
      ["prepare", "failure"],
    ] as const)
      expect(wrong(change(name, result)).length, `${name} ${result}`).toBe(1);
    // Without prepare no job is chosen, so all others are skipped.
    for (const result of ["failure", "cancelled", "skipped"]) {
      const none = Object.fromEntries(Object.keys(results).map((name) => [name, { result: "skipped", outputs: {} }]));
      expect(wrong({ ...none, prepare: { result, outputs: {} } })).toStrictEqual(["prepare did not succeed"]);
    }
    // Lists that are valid but lost an entry, though all that they ask for succeeded.
    const whole = select("push", [], false);
    const prepared = (jobs: Jobs, packages = outputs.packages) => ({
      ...results,
      prepare: { result: "success", outputs: { ...outputs, jobs: JSON.stringify(jobs), packages } },
    });
    expect(wrong(prepared({ ...jobs, isolation: jobs.isolation?.slice(1) ?? [] })).length).toBe(1);
    expect(wrong(prepared(jobs, '[{"dir":"apps/viewer"}]')).length).toBe(1);
    const ran = (jobs: Jobs, packages: string) =>
      Object.fromEntries(
        Object.entries(prepared(jobs, packages)).map(([name, { outputs }]) => [name, { result: "success", outputs }]),
      );
    const folders = globSync("{apps,packages}/*/package.json", { cwd: root }).flatMap((path) => {
      const dir = dirname(path);
      if (dir === build.dir) return [build];
      if (dir === testOnly.dir) return [];
      const { scripts = {} }: { scripts?: Record<string, string> } = JSON.parse(readFileSync(join(root, path), "utf8"));
      return scripts.build ? [{ dir, scripts: Object.keys(scripts) }] : [];
    });
    expect(problems(ran(whole, JSON.stringify(folders)), "push", changed, false)).toStrictEqual([]);
    expect(problems(ran(whole, JSON.stringify(folders.slice(1))), "push", changed, false).length).toBe(1);
    // Why: an absent proof must turn the same skipped jobs into a failed gate.
    const short: Parameters<typeof problems>[0] = ran(select("proven", []), "[]");
    for (const name of [...Object.keys(whole), "package"]) {
      if (name !== "container-runtime") short[name] = { result: "skipped", outputs: {} };
    }
    Object.assign(short.prepare?.outputs ?? {}, { releases: "[]" });
    const proven = create(folder, undefined, [`${build.dir}/package.json`, `${testOnly.dir}/package.json`]).problems;
    expect(proven(short, "proven", [])).toStrictEqual([]);
    expect(proven({ ...short, package: { result: "success", outputs: {} } }, "proven", [])).toStrictEqual([
      "package: success instead of skipped",
    ]);
    for (const event of ["push", "workflow_dispatch"]) {
      expect(problems(short, event, [], false)).not.toStrictEqual([]);
      expect(problems(ran(whole, JSON.stringify(folders)), event, [], false)).toStrictEqual([]);
    }
    const one = { ...whole, isolation: whole.isolation?.slice(0, 1) ?? [] };
    expect(problems(ran(one, JSON.stringify(folders)), "push", changed, false).length).toBe(1);
    expect(problems(results, "merge_group", changed, false)).toStrictEqual([
      "prepare did not ask for the jobs that this change needs",
    ]);
    // Every other job of the workflow is a part of it, and it knows each of them.
    const all = [...ci.slice(ci.indexOf("\njobs:")).matchAll(/^ {2}([\w-]+):$/gm)].map(([, name = ""]) => name);
    expect(Object.keys(results).sort()).toStrictEqual(
      all.filter((name) => !["ci-ok", "release", "full-run"].includes(name)).sort(),
    );
    for (const name of ["images", "test"]) {
      const { [name]: _, ...without } = results;
      expect(wrong(without)).toStrictEqual([`${name} is not a part of ci-ok`]);
    }
    expect(wrong({ ...results, extra: { result: "success", outputs: {} } }).length).toBe(1);
    for (const lost of [
      { ...outputs, jobs: "" },
      { ...outputs, packages: "" },
      { ...outputs, packages: JSON.stringify([build, testOnly]) },
      {
        ...outputs,
        packages: JSON.stringify([{ ...build, scripts: ["typecheck"] }]),
      },
      {
        ...outputs,
        packages: JSON.stringify([{ ...build, scripts: [] }]),
      },
    ])
      expect(wrong({ ...results, prepare: { result: "success", outputs: lost } })).not.toStrictEqual([]);
  });

  // Why: the release has to publish a tarball built and smoke-tested in this run.
  it("a proven push still needs every release package", () => {
    const dir = "apps/cli";
    writeFileSync(join(folder, dir, "package.json"), JSON.stringify({ scripts: { build: "build" } }));
    const jobs = select("proven", []);
    const packages = JSON.stringify([{ dir, publishable: true, scripts: ["build"] }]);
    const check = (entries: string, result: string) => {
      const outputs = { jobs: JSON.stringify(jobs), packages: entries, releases: entries };
      const needs = {
        ...Object.fromEntries(
          ["lint", "boundaries", "security", "test"].map((name) => [name, { result: "success", outputs: {} }]),
        ),
        ...Object.fromEntries(
          Object.keys(jobs)
            .filter((name) => name !== "container-runtime")
            .map((name) => [name, { result: "skipped", outputs: {} }]),
        ),
        prepare: { result: "success", outputs },
        package: { result, outputs: {} },
      };
      return create(folder, undefined, [`${dir}/package.json`]).problems(needs, "proven", []);
    };
    expect(check(packages, "success")).toEqual([]);
    expect(check(packages, "skipped")).toContain("package: skipped instead of success");
    expect(check("[]", "skipped")).toContain("the release packages do not match");
  });

  // Why: a failed type check in the full run would name every merge since the last one.
  it("only a change of a package can break the types", () => {
    expect(affected(["README.md"])("typecheck")).toBe(false);
    for (const file of ["packages/ports/src/index.ts", "pnpm-lock.yaml"])
      expect(affected([file])("typecheck"), file).toBeTruthy();
  });

  // Why: an advisory can appear even when only documentation changed.
  it("audit follows the lockfile and its setup", () => {
    expect(affected(["README.md"])("audit")).toBe(false);
    for (const file of ["pnpm-lock.yaml", "pnpm-workspace.yaml", "package.json", ".github/actions/setup/action.yml"])
      expect(affected([file])("audit"), file).toBeTruthy();
  });
});

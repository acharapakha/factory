import { describe, expect, it } from "bun:test";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isolationProofs, loadProof, required } from "@acharapakha/factory-testkit/isolation-manifest";
import { ciJobs } from "./ci-jobs.ts";
import { isolationReport } from "./isolation-report.ts";
import { postgresTestFiles } from "./postgres-test-files.ts";

const root = join(import.meta.dirname, "..");
const script = readFileSync(join(root, "packages/platform-db/tests/postgres.sh"), "utf8");
const files = postgresTestFiles(script, root);

describe("isolation", () => {
  // Why: a successful test run can have omitted or skipped a required proof.
  it("requires every registered isolation proof to pass", () => {
    const cases = required.map(
      (name) =>
        `<testcase name="${name.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;")}" />`,
    );
    const [first = "", ...remaining] = cases;
    const withStatus = (body: string) => first.replace(" />", `>${body}</testcase>`);
    const skippedChild = '<testcase name="child"><skipped /></testcase>';
    for (const [proof, child, complete, outcome] of [
      [first, '<testcase name="child" />', true, "PASSED"],
      ["", "", false, "MISSING"],
      [withStatus('<skipped message="later" />'), "", false, "SKIPPED"],
      [withStatus('<skipped message="" />'), "", false, "SKIPPED"],
      [withStatus("<skipped />"), "", false, "SKIPPED"],
      [first, skippedChild, false, "PASSED"],
      [first, '<testcase name="child"><skipped message="later" /></testcase>', false, "PASSED"],
      [withStatus("<failure />"), "", false, "FAILED"],
    ] as const) {
      const result = isolationReport(
        `<testsuites><testsuite>${[proof, child, ...remaining].join("")}</testsuite></testsuites>`,
      );
      expect(result.complete).toBe(complete);
      expect(result.lines).toContain(`Isolation proof: ${outcome} — ${required[0]}`);
    }
  });

  // Why: a proof that belongs to no part, or a part that CI doesn't start, would be left out without a word.
  it("CI runs every part, and every database proof belongs to exactly one", () => {
    const rows = files.map((line) => line.split(" "));
    const workflow = readFileSync(join(root, ".github/workflows/ci.yml"), "utf8");
    expect(workflow).toMatch(/include: .*outputs.jobs\)\.isolation/);
    const started = ciJobs(
      {
        files: () => [
          ".github/workflows/ci.yml",
          ...globSync("{apps,packages}/*/package.json", { cwd: root }),
          "packages/platform-db/tests/postgres.sh",
          ...rows.map((row) => row[1] ?? ""),
        ],
        proofs: () => files,
        before: () => undefined,
      },
      (path) => join(root, path),
    );
    expect(
      started
        .select("push", [], false)
        .isolation?.map(({ part }) => part)
        .sort(),
    ).toStrictEqual([...new Set(rows.map(([part]) => part))].sort());
    const proofs = globSync("{apps,packages}/**/{tests,test}/**/*.ts", {
      cwd: root,
      exclude: ["**/node_modules/**", "**/fixtures/**"],
    }).filter(
      (file) =>
        !file.includes("/fixtures/") &&
        (file.endsWith(".postgres.ts") ||
          /^(\/\/.*\n)*\/\/.*tests\/postgres\.sh/.test(readFileSync(join(root, file), "utf8"))),
    );
    // Every split file has a fixed set of parts, and every other file has exactly one.
    const split = new Map([
      [
        "apps/api/tests/projects.postgres.ts",
        ["setup", "settings", "projects", "projects_archive", "projects_other", "projects_reads"],
      ],
      ["packages/platform-db/tests/postgres.ts", ["storage", "load"]],
    ]);
    for (const [file, parts] of split) {
      expect(rows.filter(([, path]) => path === file).map(([part]) => part)).toStrictEqual(parts);
    }
    const named = rows.map(([, file]) => file).filter((file) => !split.has(file ?? ""));
    named.push(...split.keys());
    for (const file of proofs) expect(named.filter((name) => name === file).length, file).toBe(1);
    expect(new Set(named).size).toBe(named.length);
    for (const file of named)
      if (!readFileSync(join(root, file ?? ""), "utf8").includes("it(")) expect.unreachable(file);
  });

  // Why: one half skips by name, and that also skips a test inside another one. Then neither half would run it.
  it("no test inside another one has a name that divides the halves", () => {
    const patterns = new Map(
      [...script.matchAll(/^ *(?:half=|(\w+)\) halves )'([^']+)'/gm)].map(([, part = "projects", names = ""]) => [
        part,
        names,
      ]),
    );
    expect([...patterns.keys()]).toStrictEqual(["projects", "approvals", "items"]);
    const projectPatterns = [...script.matchAll(/^(?:first|archive|settings|reads)='([^']+)'/gm)].map(
      ([, pattern = ""]) => pattern,
    );
    expect(projectPatterns).toHaveLength(4);
    // Another case always runs the complement, so new tests still have a home.
    for (const command of [
      'only=(-t "^(?!$settings)$half")',
      'proofs -t "$settings" "$projects"',
      'proofs -t "^(?!($half|$archive))$first" "$projects"',
      'proofs -t "^(?!$half)(?=$first)$archive" "$projects"',
      'proofs -t "^(?!($half|$first|$reads))" "$projects"',
      'proofs -t "^(?!($half|$first))$reads" "$projects"',
    ])
      expect(script).toContain(command);
    for (const row of files) {
      const [part = "", file = ""] = row.split(" ");
      const names = patterns.get(part);
      if (names === undefined) continue;
      for (const [, name = ""] of readFileSync(join(root, file), "utf8").matchAll(
        /\w+\.(?:test|it)\(\s*["'`]([^"'`]+)/g,
      )) {
        expect(`${part} ${name}`, file).not.toMatch(new RegExp(names));
        if (part === "projects") {
          for (const pattern of projectPatterns) expect(`${part} ${name}`, file).not.toMatch(new RegExp(pattern));
        }
      }
    }
  });

  // Why: every registered proof must have one runner part, including files shared by storage and load.
  it("registered proofs belong to exactly one runner part and source file", () => {
    expect(new Set(required).size).toBe(required.length);
    const sourceFiles = [...new Set(files.map((row) => row.split(" ")[1] ?? ""))].map(
      (path) => [path, readFileSync(join(root, path), "utf8")] as const,
    );
    for (const [part, sources] of Object.entries(isolationProofs)) {
      expect(files.filter((row) => row.startsWith(`${part} `))).toStrictEqual(
        Object.keys(sources).map((file) => `${part} ${file}`),
      );
      for (const [file, names] of Object.entries(sources)) {
        for (const name of names) {
          const holders = sourceFiles
            .filter(([, source]) =>
              name === "step-up conformance: PostgreSQL"
                ? source.includes("postgresStepUpConformance(async")
                : source.includes(JSON.stringify(name)),
            )
            .map(([path]) => path);
          expect(holders, name).toStrictEqual([file]);
        }
      }
    }
    expect(script).toContain('ISOLATION_PART="$part" proofs --reporter=junit');
    expect(script).toContain('node scripts/isolation-report.ts "$scratch/isolation.xml" "$part"');
    expect(script).toContain(`if [[ $part == load ]]; then files=("\${isolation[0]}"); fi`);
    const storageSource = readFileSync(join(root, "packages/platform-db/tests/postgres.ts"), "utf8");
    expect(storageSource).toContain('if (isolationPart !== "storage") {');
    expect(storageSource).toContain("if (!loadOnly) bunTest(name, run, timeout)");
  });

  it("the load and storage parts require disjoint proofs", () => {
    const cases = (sources: Record<string, readonly string[]>) =>
      Object.entries(sources)
        .flatMap(([file, names]) =>
          names.map((name) =>
            name === "step-up conformance: PostgreSQL"
              ? `<testsuite name="${name}" file="${file}" tests="1" failures="0" skipped="0"><testcase name="conformance case" /></testsuite>`
              : `<testcase name="${name}" file="${file}" />`,
          ),
        )
        .join("");
    const xml = (body: string) => `<testsuites><testsuite>${body}</testsuite></testsuites>`;
    const load = cases(isolationProofs.load);
    const storage = cases(isolationProofs.storage);
    expect(isolationReport(xml(load), "load").complete).toBe(true);
    expect(isolationReport(xml(storage), "storage").complete).toBe(true);
    expect(isolationReport(xml(storage + load), "load").complete).toBe(false);
    expect(isolationReport(xml(storage + load), "storage").complete).toBe(false);
    expect(isolationReport(xml(""), "load").complete).toBe(false);
    expect(isolationReport(xml(load + load), "load").lines).toContain(`Isolation proof: DUPLICATE — ${loadProof}`);
    expect(isolationReport(xml(load.replace("postgres.ts", "inventory.postgres.ts")), "load").complete).toBe(false);
    expect(isolationReport(xml(storage.replace('tests="1"', 'tests="0"')), "storage").complete).toBe(false);
  });
});

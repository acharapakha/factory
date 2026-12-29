import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { EventEmitter } from "node:events";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { collectBundleModules, linkWorkspace, request } from "@acharapakha/factory-tooling/boundaries";
import { boundaries, invoke, runGate } from "./gate.ts";

const PACKAGE = join(import.meta.dirname, "..");
const FIXTURES = join(PACKAGE, "fixtures");

async function withCopy(source: string, body: (dir: string) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "boundaries-test-"));
  try {
    cpSync(source, dir, { recursive: true });
    // As pnpm install would, so workspace imports resolve (a no-op outside a workspace).
    linkWorkspace(dir);
    await body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function withFixtures(names: readonly string[], body: (dir: string) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "boundaries-test-"));
  try {
    for (const name of ["clean", ...names]) cpSync(join(FIXTURES, name), join(dir, name), { recursive: true });
    await body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const INSTALLED_CONTRACTS = join(PACKAGE, "../../contracts");
const FLOW = "packages/features/flow/src/workflows/index.ts";
const VALIDATORS = `
  export { default as equal } from "ajv/dist/runtime/equal.js";
  export { default as length } from "ajv/dist/runtime/ucs2length.js";
`;
const RUNTIME = `${VALIDATORS}export { default as canonical } from "canonicalize";`;

function installContracts(dir: string): string {
  const contracts = join(dir, "packages/contracts");
  cpSync(join(INSTALLED_CONTRACTS, "package.json"), join(contracts, "package.json"));
  mkdirSync(join(contracts, "src"), { recursive: true });
  writeFileSync(join(contracts, "src/temporal.ts"), "export {};");
  mkdirSync(join(contracts, "node_modules"), { recursive: true });
  for (const name of ["ajv", "canonicalize"]) {
    symlinkSync(join(INSTALLED_CONTRACTS, "node_modules", name), join(contracts, "node_modules", name), "dir");
  }
  return contracts;
}

async function withContracts(body: (dir: string) => Promise<void>): Promise<void> {
  await withCopy(join(FIXTURES, "clean"), async (dir) => {
    const charter = join(dir, "packages/features/flow/CHARTER.md");
    writeFileSync(charter, readFileSync(charter, "utf8").replace("[domain-alpha]", "[domain-alpha, contracts]"));
    writeFileSync(join(installContracts(dir), "src/index.ts"), RUNTIME);
    await body(dir);
  });
}

async function expectRefusal(dir: string, entry: string, file: string) {
  const run = await boundaries("bundle", "--root", dir);
  expect(run.status, run.stdout).toBe(1);
  if (!run.stdout.split("\n").some((line) => line.startsWith(`C7 module-not-allowed ${entry}:`) && line.includes(file)))
    expect.unreachable(run.stdout);
}

describe("cli", () => {
  const outsideDirs: string[] = [];
  afterEach(() => {
    for (const dir of outsideDirs.splice(0).reverse()) rmSync(dir, { recursive: true, force: true });
  });

  // Why: the default command must report both proofs for a violation, and only the
  // isolated proof for a passing example. The boundaries job checks the complete output.
  it("fixtures reports independent checks and whole-gate failures in declaration order", async () => {
    await withFixtures(["fx-runtime-dep-on-testkit", "ok-client-app"], async (dir) => {
      const run = await boundaries("fixtures", "--dir", dir);
      if (run.stderr !== "") expect.unreachable();
      if (run.status !== 1) expect.unreachable(); // The subset cannot cover every rule.
      expect(
        run.stdout.split("\n").filter((line) => !line.includes("coverage") && line.startsWith("ok")),
      ).toStrictEqual([
        "ok   clean [clean] passes every check",
        "ok   fx-runtime-dep-on-testkit [isolated] C9 alone: failed with dev-only-in-runtime-deps",
        "ok   fx-runtime-dep-on-testkit [combined] whole gate: failed with undeclared-dep, dev-only-in-runtime-deps",
        "ok   ok-client-app [isolated] C8 alone: passed",
      ]);
    });
  });

  // Why: even a zero exit must fail closed if a worker never supplies the assigned proof.
  it("fixtures rejects a worker that exits successfully before replying", async () => {
    class Port extends EventEmitter {
      postMessage() {
        this.emit("exit", 0);
      }
    }
    await expect(request(new Port(), {}, "fixture worker", 100)).rejects.toThrow(/exited with code 0 before replying/);
  });

  // Why: the runner is what keeps the gate honest; it must fail when a fixture stops
  // tripping its rule and when a rule has no fixture at all.
  it("the fixture runner fails on a rule that stopped biting and on a rule with no fixture", async () => {
    await withFixtures(["fx-runtime-dep-on-testkit"], async (dir) => {
      cpSync(
        join(dir, "clean/apps/api/package.json"),
        join(dir, "fx-runtime-dep-on-testkit/tree/apps/api/package.json"),
      );

      const run = await boundaries("fixtures", "--dir", dir);

      if (run.status !== 1) expect.unreachable();
      expect(run.stdout).toMatch(/^ok {3}clean \[clean\] passes every check$/m);
      expect(run.stdout).toMatch(/^FAIL fx-runtime-dep-on-testkit \[isolated\] C9 alone: passed$/m);
      expect(run.stdout).toMatch(/^FAIL fx-runtime-dep-on-testkit \[combined\] whole gate: passed$/m);
      expect(run.stdout).toMatch(/^FAIL coverage \[coverage\] C1 folder-not-unique has no fixture$/m);
    });
  });

  // Why: the finding line and the --json shape are what CI logs and later tools read.
  it("check prints one line per finding and the same finding as JSON, and exits 1", async () => {
    await withCopy(join(FIXTURES, "clean"), async (dir) => {
      cpSync(join(FIXTURES, "fx-runtime-dep-on-testkit/tree"), dir, { recursive: true });

      const text = await boundaries("check", "--root", dir);
      if (text.status !== 1) expect.unreachable();
      expect(text.stdout).toMatch(
        /^C9 dev-only-in-runtime-deps apps\/api\/package\.json: dependencies lists @fixture\/testkit, a dev-only testkit unit\. Move it to devDependencies$/m,
      );
      expect(text.stdout).toMatch(
        /^boundaries failed: C1 passed \(15 units\), C2 failed, C3 passed \(15 units\), C4 passed \(15 units\), C5 passed \(15 units\), C6 passed \(15 units\), C8 passed \(15 units\), C9 failed, C10 passed \(15 units\)$/m,
      );

      const json = await boundaries("check", "--only", "C9", "--json", "--root", dir);
      if (json.status !== 1) expect.unreachable();
      expect(JSON.parse(json.stdout)).toStrictEqual({
        state: "failed",
        outcomes: [
          {
            kind: "failed",
            check: "C9",
            findings: [
              {
                check: "C9",
                rule: "dev-only-in-runtime-deps",
                file: "apps/api/package.json",
                detail: "dependencies lists @fixture/testkit, a dev-only testkit unit. Move it to devDependencies",
              },
            ],
          },
        ],
      });
    });
  });

  // Why: a check that cannot run must fail the gate, never pass it silently.
  it("a check with no workspace to read is unavailable and fails", async () => {
    const empty = mkdtempSync(join(tmpdir(), "boundaries-empty-"));
    try {
      const run = await boundaries("check", "--root", empty);
      if (run.status !== 1) expect.unreachable();
      expect(run.stdout).toMatch(/^C1 unavailable: no pnpm-workspace\.yaml in /m);
      expect(run.stdout).toMatch(
        /^boundaries failed: C1 unavailable, C2 unavailable, C3 unavailable, C4 unavailable, C5 unavailable, C6 unavailable, C8 unavailable, C9 unavailable, C10 unavailable$/m,
      );
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
  });

  // Why: fixtures come from pull requests; a symlink in a fixture tree must not let the
  // runner delete or copy anything outside its temporary folder.
  it("the fixture runner refuses symlinks in fixture trees and deletes nothing outside", async () => {
    const outside = mkdtempSync(join(tmpdir(), "boundaries-outside-"));
    try {
      writeFileSync(join(outside, "sentinel"), "keep");
      await withFixtures(["fx-no-charter"], async (dir) => {
        symlinkSync(outside, join(dir, "clean/packages/escape"), "dir");
        writeFileSync(
          join(dir, "fx-no-charter/fixture.json"),
          JSON.stringify({ check: "C1", rule: "charter-missing", remove: ["packages/escape/sentinel"] }),
        );

        const run = await boundaries("fixtures", "--dir", dir);

        if (run.status !== 1) expect.unreachable();
        expect(run.stderr).toMatch(/symlink/);
        if (!existsSync(join(outside, "sentinel"))) expect.unreachable("the file outside the fixtures was deleted");
      });
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });

  // Why: a failed materialization must not leave temporary trees behind on CI runners.
  it("the fixture runner removes its temporary tree when a fixture cannot be built", async () => {
    const temp = mkdtempSync(join(tmpdir(), "boundaries-tmp-"));
    try {
      await withFixtures(
        ["fx-no-charter", "fx-kind-mismatch", "fx-section-empty", "fx-runtime-dep-on-testkit"],
        async (dir) => {
          writeFileSync(
            join(dir, "fx-no-charter/fixture.json"),
            JSON.stringify({ check: "C1", rule: "charter-missing", remove: ["packages/missing"] }),
          );
          const before = readdirSync(temp);
          const run = await invoke({}, temp, "fixtures", "--dir", dir);
          expect(run.stderr).toMatch(/packages[/\\]missing/);
          if (run.status !== 1) expect.unreachable();
          expect(readdirSync(temp)).toStrictEqual(before);
        },
      );
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });

  // Why: pnpm also reaches a workspace package through an alias or a relative path; C9
  // must follow both to the unit they name, not only match the dependency key.
  it("C9 follows workspace aliases and relative workspace paths to dev-only units", async () => {
    await withCopy(join(FIXTURES, "clean"), async (dir) => {
      writeFileSync(
        join(dir, "apps/api/package.json"),
        JSON.stringify({
          name: "@fixture/api",
          dependencies: {
            "@fixture/domain": "workspace:*",
            helper: "workspace:@fixture/testkit@*",
            kit: "workspace:../../packages/testkit",
            local: "link:../../packages/testkit",
          },
        }),
      );
      const run = await boundaries("check", "--only", "C9", "--root", dir);
      if (run.status !== 1) expect.unreachable();
      const lines = run.stdout.split("\n").filter((l) => l.startsWith("C9 dev-only-in-runtime-deps"));
      expect(lines.length, run.stdout).toBe(3);
    });
  });

  // Why: malformed input must stop the gate as unavailable, never pass as an empty unit.
  it("a package.json that is not an object makes the checks unavailable", async () => {
    await withCopy(join(FIXTURES, "clean"), async (dir) => {
      writeFileSync(join(dir, "apps/api/package.json"), "[]");
      const run = await boundaries("check", "--root", dir);
      if (run.status !== 1) expect.unreachable();
      expect(run.stdout).toMatch(/^C1 unavailable: apps\/api\/package\.json: not a JSON object$/m);
    });
  });

  // Why: the front matter must end at a line that is exactly ---.
  it("a front matter closed by anything but a bare --- line is invalid", async () => {
    await withCopy(join(FIXTURES, "clean"), async (dir) => {
      const path = join(dir, "packages/contracts/kernel/CHARTER.md");
      writeFileSync(path, readFileSync(path, "utf8").replace(/\n---\n/, "\n---oops\n"));
      const run = await boundaries("check", "--only", "C1", "--root", dir);
      if (run.status !== 1) expect.unreachable();
      expect(run.stdout).toMatch(/^C1 charter-invalid packages\/contracts\/kernel\/CHARTER\.md: no YAML front matter/m);
    });
  });

  // Why: generate is how a stale tree is fixed; it must rewrite what changed, drop files
  // it does not generate, and leave a tree C2 passes.
  it("generate rewrites a hand-edited generated file, removes strays, and C2 then passes", async () => {
    await withCopy(join(FIXTURES, "clean"), async (dir) => {
      const generated = join(dir, "packages/tooling/boundaries/generated");
      writeFileSync(join(generated, "biome.purity.json"), "{}\n");
      writeFileSync(join(generated, "stray.json"), "{}\n");
      const stale = await boundaries("check", "--only", "C2", "--root", dir);
      if (stale.status !== 1) expect.unreachable();
      expect(stale.stdout).toMatch(
        /^C2 generated-stale packages\/tooling\/boundaries\/generated\/biome\.purity\.json: /m,
      );
      expect(stale.stdout).toMatch(/^C2 generated-stale packages\/tooling\/boundaries\/generated\/stray\.json: /m);

      const run = await boundaries("generate", "--root", dir);
      expect(run.status, run.stderr).toBe(0);
      if (existsSync(join(generated, "stray.json"))) expect.unreachable();
      expect(readFileSync(join(generated, "biome.purity.json"), "utf8")).toBe(
        readFileSync(join(FIXTURES, "clean/packages/tooling/boundaries/generated/biome.purity.json"), "utf8"),
      );
      if ((await boundaries("check", "--root", dir)).status !== 0) expect.unreachable();
      expect((await boundaries("generate", "--root", dir)).stdout).toMatch(/^generated: up to date$/m);
    });
  });

  // Why: a unit with no valid charter would drop out of every generated rule; C2 and
  // generate must stop rather than pass without it.
  it("with an invalid charter, generate fails and C2 is unavailable", async () => {
    await withCopy(join(FIXTURES, "clean"), async (dir) => {
      rmSync(join(dir, "packages/features/messaging/CHARTER.md"));
      const run = await boundaries("generate", "--root", dir);
      if (run.status !== 1) expect.unreachable();
      expect(run.stderr).toMatch(/no valid charter in packages\/features\/messaging/);
      const check = await boundaries("check", "--only", "C2", "--root", dir);
      if (check.status !== 1) expect.unreachable();
      expect(check.stdout).toMatch(/^C2 unavailable: no valid charter in packages\/features\/messaging/m);
    });
  });

  // Why: in a package of unit folders, a file beside them and a charter deeper down would each be
  // seen by no check; discovery must refuse both instead of skipping them.
  it("code and charters outside the unit folders of a shared package stop every check", async () => {
    for (const [file, message] of [
      ["packages/domain/shared.ts", /packages\/domain\/shared\.ts is in no unit/],
      ["packages/domain/CHARTER.md", /packages\/domain\/CHARTER\.md is in no unit/],
      ["packages/platform-db/extra/CHARTER.md", /packages\/platform-db\/extra has a CHARTER\.md/],
      ["packages/domain/gamma/inner/CHARTER.md", /packages\/domain\/gamma\/inner has a CHARTER\.md/],
    ] as const) {
      await withCopy(join(FIXTURES, "clean"), async (dir) => {
        mkdirSync(dirname(join(dir, file)), { recursive: true });
        writeFileSync(join(dir, file), "");
        const run = await boundaries("check", "--root", dir);
        if (run.status !== 1) expect.unreachable();
        expect(run.stdout).toMatch(message);
      });
    }
  });

  // Why: generate deletes stray files; a symlinked generated folder must not let it
  // delete or write outside the workspace.
  it("generate refuses a generated folder that points outside the workspace", async () => {
    const outside = mkdtempSync(join(tmpdir(), "boundaries-outside-"));
    try {
      writeFileSync(join(outside, "sentinel"), "keep");
      await withCopy(join(FIXTURES, "clean"), async (dir) => {
        const generated = join(dir, "packages/tooling/boundaries/generated");
        rmSync(generated, { recursive: true });
        symlinkSync(outside, generated, "dir");
        const run = await boundaries("generate", "--root", dir);
        if (run.status !== 1) expect.unreachable();
        expect(run.stderr).toMatch(/is a symlink/);
        expect(readdirSync(outside)).toStrictEqual(["sentinel"]);
      });
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });

  // Why: C4 is the purity gate; its finding names the zone rule, the file and what to use
  // instead, so an agent can fix the call without reading the checker.
  it("C4 reports a clock read in a domain with its rule, file and the fix", async () => {
    await withCopy(join(FIXTURES, "clean"), async (dir) => {
      writeFileSync(
        join(dir, "packages/domain/alpha/src/index.ts"),
        "export const at = (): number =>\n  Date.now();\n",
      );
      const run = await boundaries("check", "--only", "C4", "--root", dir);
      expect(run.status, run.stdout).toBe(1);
      expect(run.stdout).toMatch(
        /^C4 domain-global packages\/domain\/alpha\/src\/index\.ts: uses the global Date\. Take the time through Clock$/m,
      );
    });
  });

  // Why: extending the purity config is not enough; a later override or include that turns
  // the rules off for a zone must fail C4, or the lint job would pass impure code silently.
  it("C4 fails as not wired when biome.json switches a purity rule off for a zone", async () => {
    await withCopy(join(FIXTURES, "clean"), async (dir) => {
      const config = join(dir, "biome.json");
      const parsed: unknown = JSON.parse(readFileSync(config, "utf8"));
      if (!(typeof parsed === "object" && parsed !== null)) expect.unreachable();
      writeFileSync(
        config,
        JSON.stringify({
          ...parsed,
          overrides: [
            {
              includes: ["packages/domain/*/src/**"],
              linter: { rules: { style: { noRestrictedGlobals: "off" } } },
            },
          ],
        }),
      );
      const run = await boundaries("check", "--only", "C4", "--root", dir);
      expect(run.status, run.stdout).toBe(1);
      expect(run.stdout).toMatch(
        /^C4 purity-not-wired biome\.json: the purity rules do not apply: unflagged domain-global \(packages\/domain\/canary\/src\/canary\.ts:2\)\. /m,
      );
    });
  });

  // Why: C7 has its own command and CI step because it bundles real code; `check` must
  // leave it out, and `bundle` must report what the bundle holds outside the allowlist.
  it("bundle runs C7 alone and check leaves it out", async () => {
    await withCopy(join(FIXTURES, "clean"), async (dir) => {
      cpSync(join(FIXTURES, "fx-bundle-fetch-client/tree"), dir, { recursive: true });
      const bundle = await boundaries("bundle", "--root", dir);
      if (bundle.status !== 1) expect.unreachable();
      expect(bundle.stdout).toMatch(
        /^C7 module-not-allowed packages\/features\/flow\/src\/workflows\/index\.ts: the workflow bundle holds packages\/platform-db\/src\/http\.ts, /m,
      );
      expect(bundle.stdout).toMatch(/^boundaries failed: C7 failed$/m);
      expect((await boundaries("check", "--root", dir)).stdout).not.toMatch(/C7/);
    });
  });

  it("C7 allows the real contracts root for a charter that imports contracts", async () => {
    await withContracts(async (dir) => {
      for (const path of ["src", "generated", "documents"]) {
        cpSync(join(INSTALLED_CONTRACTS, path), join(dir, "packages/contracts", path), { recursive: true });
      }
      writeFileSync(join(dir, FLOW), 'export { validateId as flow } from "@acharapakha/factory-contracts";\n');
      const root = await invoke({ bundle: collectBundleModules }, undefined, "bundle", "--root", dir);
      expect(root.status, root.stdout).toBe(0);

      const generated = await boundaries("generate", "--root", dir);
      expect(generated.status, generated.stderr).toBe(0);
      const allowlists = join(dir, "packages/tooling/boundaries/generated/allowlists");
      const files = (feature: string): unknown =>
        JSON.parse(readFileSync(join(allowlists, `${feature}.json`), "utf8")).files;
      expect(files("flow")).toStrictEqual([
        "ajv/dist/runtime/equal.js",
        "ajv/dist/runtime/ucs2length.js",
        "canonicalize/lib/canonicalize.js",
        "fast-deep-equal/index.js",
      ]);
      expect(files("pipeline")).toStrictEqual([]);
    });
  }, 15_000);

  // Each refusal must name the file in the offending workflow, even when other modules fail too.
  for (const [feature, file] of [
    ["flow", "ajv/dist/compile/index.js"],
    ["pipeline", "ajv/dist/runtime/equal.js"],
  ] as const) {
    it(`C7 refuses ${file} in ${feature}`, async () => {
      await withContracts(async (dir) => {
        const unit = join(dir, "packages/features", feature);
        symlinkSync(join(INSTALLED_CONTRACTS, "node_modules/ajv"), join(unit, "../node_modules/ajv"), "dir");
        writeFileSync(join(unit, "src/workflows/index.ts"), `export { default as flow } from "${file}";`);
        await expectRefusal(dir, `packages/features/${feature}/src/workflows/index.ts`, file);
      });
    });
  }

  it("C7 does not supply tooling's Ajv to a workflow without an install", async () => {
    await withContracts(async (dir) => {
      writeFileSync(join(dir, FLOW), 'export { default as flow } from "ajv/dist/runtime/equal.js";');
      const run = await boundaries("bundle", "--root", dir);
      expect(run.status, run.stdout).toBe(1);
      expect(run.stdout).toMatch(/^C7 unavailable: packages\/features\/flow\/.*does not bundle/m);
    });
  });

  for (const suffix of ["?", "#"]) {
    it(`C7 refuses a webpack resource with ${suffix} before normalizing paths`, async () => {
      await withContracts(async (dir) => {
        const file = suffix === "?" ? "validation_error" : "equal";
        const resource = `ajv/dist/runtime/${file}.js${suffix}/node_modules/ajv/dist/runtime/equal.js`;
        writeFileSync(
          join(dir, FLOW),
          `export { default as flow } from "../../../../contracts/node_modules/${resource}";`,
        );
        await expectRefusal(dir, FLOW, resource);
      });
    });
  }

  for (const [kind, location] of [
    ["another version", ".pnpm/fast-deep-equal@2.0.1/node_modules/fast-deep-equal"],
    ["another SDK dependency version", ".pnpm/long@4.0.0/node_modules/long"],
    ["unrelated top-level SDK dependency", "ms"],
    ["nested install", ".pnpm/pkg@1/node_modules/pkg/node_modules/fast-deep-equal"],
    ["nested SDK install", ".pnpm/pkg@1/node_modules/pkg/node_modules/long"],
    ["outside symlink", "fast-deep-equal"],
    ["outside SDK symlink", "long"],
  ] as const) {
    it(`C7 refuses ${kind} even with an allowed file name`, async () => {
      const outside = kind.startsWith("outside") ? mkdtempSync(join(tmpdir(), "boundaries-outside-")) : undefined;
      if (outside !== undefined) outsideDirs.push(outside);
      await withContracts(async (dir) => {
        const copy = join(outside ?? dir, "node_modules", location);
        mkdirSync(copy, { recursive: true });
        if (kind === "another version") {
          writeFileSync(join(copy, "package.json"), JSON.stringify({ name: "fast-deep-equal", version: "2.0.1" }));
        }
        writeFileSync(join(copy, "index.js"), "export default 1;");
        symlinkSync(copy, join(dir, "packages/features/node_modules/copy"), "dir");
        writeFileSync(join(dir, FLOW), 'export { default as flow } from "copy";');
        await expectRefusal(dir, FLOW, `${location}/index.js`);
      });
    });
  }

  it("C7 rejects an ignored converter requested by a different copy of an SDK dependency", async () => {
    await withCopy(join(FIXTURES, "clean"), async (dir) => {
      const copy = join(dir, "node_modules/long/lib");
      mkdirSync(copy, { recursive: true });
      writeFileSync(join(copy, "index.js"), 'import "__temporal_custom_payload_converter";');
      writeFileSync(join(dir, FLOW), 'import "long/lib";');
      await expectRefusal(dir, FLOW, "the ignored module __temporal_custom_payload_converter");
    });
  });

  describe("SDK installations", () => {
    let dir: string;
    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), "boundaries-sdk-"));
    });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    it("C7 follows a workflow's SDK link when it switches installations", async () => {
      cpSync(join(FIXTURES, "clean"), dir, { recursive: true });
      linkWorkspace(dir);
      const link = join(dir, "packages/features/node_modules/@temporalio/workflow");
      const sdk = realpathSync(join(PACKAGE, "../node_modules/@temporalio/workflow"));
      const copy = join(dir, "node_modules/second-sdk");
      cpSync(sdk, copy, { recursive: true });
      symlinkSync(join(sdk, "../.."), join(copy, "node_modules"), "dir");
      for (const target of [sdk, copy]) {
        rmSync(link);
        symlinkSync(target, link, "dir");
        const run = await runGate(dir, ["C7"]);
        expect(run.state, JSON.stringify(run.outcomes)).toBe("passed");
      }
    });
  });

  describe("contract export targets", () => {
    let dir: string;
    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), "boundaries-contracts-"));
    });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    it("C7 checks every contracts ./temporal target without allowing root runtime files", async () => {
      cpSync(join(FIXTURES, "clean/pnpm-workspace.yaml"), join(dir, "pnpm-workspace.yaml"));
      const contracts = installContracts(dir);
      writeFileSync(
        join(contracts, "package.json"),
        JSON.stringify({
          name: "@acharapakha/factory-contracts",
          exports: { ".": "./src/index.ts", "./temporal": { import: "./src/other.ts", default: "./src/temporal.ts" } },
        }),
      );
      writeFileSync(join(contracts, "src/index.ts"), RUNTIME);
      writeFileSync(join(contracts, "src/other.ts"), VALIDATORS);
      expectRefusal(dir, "packages/contracts/src/other.ts", "ajv/dist/runtime/equal.js");
    });
  });

  it("C7 checks fixture contracts when documents exist", async () => {
    await withCopy(join(FIXTURES, "clean"), async (dir) => {
      const contracts = join(dir, "packages/contracts");
      mkdirSync(join(contracts, "documents"));
      const run = await boundaries("bundle", "--root", dir);
      expect(run.status, run.stdout).toBe(1);
      expect(run.stdout).toMatch(/C7 unavailable: packages\/contracts: package.json exports no \. target/);
    });
  });

  describe("source-only fixture installs", () => {
    let dir: string;
    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), "boundaries-install-"));
    });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    it("C7 rechecks a source-only fixture when only the install changes", async () => {
      cpSync(join(FIXTURES, "clean"), dir, { recursive: true });
      linkWorkspace(dir);
      const dependency = join(dir, "packages/features/node_modules/extra");
      symlinkSync(join(dir, "packages/domain"), dependency, "dir");
      writeFileSync(join(dir, FLOW), 'export { step } from "extra/alpha";');
      const first = await runGate(dir, ["C7"]);
      expect(first.state, JSON.stringify(first.outcomes)).toBe("passed");
      rmSync(dependency);
      mkdirSync(dependency);
      writeFileSync(join(dependency, "package.json"), '{ "exports": { "./alpha": "./index.js" } }');
      writeFileSync(join(dependency, "index.js"), "export const step = 1;");
      const second = await runGate(dir, ["C7"]);
      expect(JSON.stringify(second.outcomes)).toMatch(/module-not-allowed.*extra\/index.js/);
    });
  });

  // The boundaries job runs C7 even when no feature has a workflow zone.
  describe("contract dependency scans", () => {
    let dir: string;
    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), "boundaries-contracts-"));
    });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    for (const [change, source, file] of [
      ["added", `${RUNTIME}export { default as sdk } from "long";`, "long/index.js"],
      [
        "added",
        `${RUNTIME}export { default as error } from "ajv/dist/runtime/validation_error.js";`,
        "ajv/dist/runtime/validation_error.js",
      ],
      ["missing", VALIDATORS, "canonicalize/lib/canonicalize.js"],
    ] as const) {
      it(`C7 names the ${change} contracts file ${file} without any workflow`, async () => {
        cpSync(join(FIXTURES, "clean/pnpm-workspace.yaml"), join(dir, "pnpm-workspace.yaml"));
        mkdirSync(join(dir, "node_modules/long"), { recursive: true });
        writeFileSync(join(dir, "node_modules/long/index.js"), "export default 1;");
        writeFileSync(join(installContracts(dir), "src/index.ts"), source);
        const run = await boundaries("bundle", "--root", dir);
        expect(run.status, run.stdout).toBe(1);
        if (
          !run.stdout
            .split("\n")
            .some(
              (line) =>
                line.startsWith("C7 module-not-allowed packages/contracts/src/index.ts:") &&
                line.includes(change) &&
                line.includes(file),
            )
        )
          expect.unreachable(run.stdout);
      });
    }

    it("C7 rechecks contracts when only the install changes", async () => {
      cpSync(join(FIXTURES, "clean/pnpm-workspace.yaml"), join(dir, "pnpm-workspace.yaml"));
      const contracts = installContracts(dir);
      const dependency = join(contracts, "node_modules/extra");
      mkdirSync(dependency);
      writeFileSync(join(contracts, "src/index.ts"), `${RUNTIME}export { default as extra } from "extra";`);
      const file = join(dependency, "index.js");
      symlinkSync(join(INSTALLED_CONTRACTS, "node_modules/ajv/dist/runtime/equal.js"), file);
      const first = await runGate(dir, ["C7"]);
      expect(first.state, JSON.stringify(first.outcomes)).toBe("passed");
      rmSync(file);
      writeFileSync(file, "export default 1;");
      const second = await runGate(dir, ["C7"]);
      expect(JSON.stringify(second.outcomes)).toMatch(/module-not-allowed.*extra\/index.js/);
    });

    // Why: fixture trees refuse symlinks, so this is the one place a linked input is proved:
    // a file reached through a symlink, whatever its target is named, is scanned like any other.
    it("C7 scans a file reached through a symlink for ignoreModules", async () => {
      await withCopy(join(FIXTURES, "clean"), async (dir) => {
        const outside = mkdtempSync(join(tmpdir(), "boundaries-c7-link-"));
        try {
          writeFileSync(join(outside, "options.txt"), 'export const bundlerOptions = { ignoreModules: ["net"] };\n');
          symlinkSync(join(outside, "options.txt"), join(dir, "worker.ts"));
          const run = await boundaries("bundle", "--root", dir);
          expect(run.status, run.stdout).toBe(1);
          expect(run.stdout).toMatch(/^C7 ignore-modules worker\.ts: names the bundler's ignoreModules/m);
        } finally {
          rmSync(outside, { recursive: true, force: true });
        }
      });
    });
  });
});

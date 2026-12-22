// Black-box tests of the `boundaries` CLI, run as CI runs it: a process, its exit code
// and its output. Which rule each fixture trips is proved by the fixture runner itself
// (first test); the rest guard the runner and the output contract.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { linkWorkspace } from "../src/index.ts";

const PACKAGE = join(import.meta.dirname, "..");
const CLI = join(PACKAGE, "src/cli.ts");
const FIXTURES = join(PACKAGE, "fixtures");

function boundaries(...args: string[]): { status: number | null; stdout: string; stderr: string } {
  return boundariesIn({}, ...args);
}

function boundariesIn(
  env: Readonly<Record<string, string>>,
  ...args: string[]
): { status: number | null; stdout: string; stderr: string } {
  const run = spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8", env: { ...process.env, ...env } });
  return { status: run.status, stdout: run.stdout, stderr: run.stderr };
}

function withCopy(source: string, body: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), "boundaries-test-"));
  try {
    cpSync(source, dir, { recursive: true });
    // As pnpm install would, so workspace imports resolve (a no-op outside a workspace).
    linkWorkspace(dir);
    body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function withFixtures(names: readonly string[], body: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), "boundaries-test-"));
  try {
    for (const name of ["clean", ...names]) cpSync(join(FIXTURES, name), join(dir, name), { recursive: true });
    body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Why: the ticket's proof. The clean tree passes, and each fixture fails its own check
// alone with only its rule and fails the whole gate, so no rule is dead or over-broad.
test("every fixture fails its own check alone and the whole gate; the clean tree passes", () => {
  const run = boundaries("fixtures");
  assert.equal(run.stderr, "");
  assert.equal(run.status, 0, run.stdout);
  for (const fixture of [
    "fx-no-charter",
    "fx-kind-mismatch",
    "fx-runtime-dep-on-testkit",
    "fx-generated-stale",
    "fx-undeclared-dep",
    "fx-extra-export",
    "fx-second-cowrite",
    "fx-cowrite-table-drift",
    "fx-cowrite-undeclared",
    "fx-npm-alias-dep",
    // The import forms and zones C3 must catch, each alone with its rule.
    "fx-domain-to-domain",
    "fx-type-only-feature",
    "fx-dynamic-import",
    "fx-reexport-pg",
    "fx-deep-import",
    "fx-app-to-domain",
    "fx-client-to-core",
    "fx-host-activity-db",
    "fx-workflow-imports-own-activities",
    "fx-api-imports-temporal",
    "fx-cowrite-type-elsewhere",
    "fx-domain-date-now",
    "fx-domain-math-random",
    "fx-domain-math-computed",
    "fx-domain-math-alias",
    "fx-domain-math-destructure",
    "fx-domain-math-optional",
    "fx-domain-math-paren",
    "fx-domain-global-object",
    "fx-domain-constructor",
    "fx-domain-shadow-global",
    "fx-domain-node-import",
    "fx-domain-type-import",
    "fx-domain-dynamic-import",
    "fx-domain-alias-import",
    "fx-domain-generated-dir",
    "fx-domain-suppressed",
    "fx-domain-unanalysable",
    "fx-domain-math-valueof",
    "fx-domain-computed-key",
    "fx-domain-data-import",
    "fx-domain-import-type",
    "fx-domain-module-require",
    "fx-domain-intl",
    "fx-domain-to-locale",
    "fx-workflow-process",
    "fx-workflow-fetch",
    "fx-workflow-global-object",
    "fx-workflow-client-import",
    "fx-workflow-dynamic-import",
    "fx-purity-not-wired",
    "fx-bundle-direct-pg",
    "fx-bundle-reexported-pg",
    "fx-bundle-barrel-activity",
    "fx-bundle-dynamic-name",
    "fx-bundle-ignore-modules",
    "fx-bundle-fetch-client",
    "fx-bundle-no-entry",
    "fx-bundle-ignore-escaped",
    "fx-bundle-ignore-computed",
    "fx-bundle-ignore-class-field",
    "fx-bundle-ignore-alias",
    "fx-bundle-ignore-reflect",
    "fx-bundle-ignore-function",
    "fx-bundle-ignore-dist",
    "fx-bundle-ignore-extensionless",
    "fx-bundle-import-platform",
    "fx-bundle-import-self",
    "fx-bundle-unit-name",
    "fx-bundle-export-target",
    "fx-bundle-exempt-prefix",
    "fx-bundle-ignore-shadowed",
    "fx-bundle-unknown-key",
    "fx-bundle-unparsable",
    "fx-bundle-dynamic-function",
    "fx-bundle-param-key",
    "fx-bundle-param-function",
    "fx-bundle-fold-budget",
    "fx-bundle-global-eval",
    "fx-bundle-global-function",
    "fx-bundle-indirect-eval",
    "fx-provisional-name",
    "fx-provisional-undeclared",
    "fx-contracts-missing",
    "fx-two-implementers",
    "fx-wrong-implementer",
    "fx-owner-not-implementing",
    "fx-contract-kind-mismatch",
    "fx-host-in-control",
    "fx-caller-not-authorized",
    "fx-dispatcher-not-authorized",
    "fx-update-undeclared-caller",
    "fx-caller-undeclared-call",
    "fx-receiver-mismatch",
    "fx-dispatch-envelope",
    "fx-open-activity-input",
    "fx-open-nested-input",
    "fx-input-schema-missing",
    "fx-contracts-unparsable",
    "fx-contract-file-name",
    "fx-contract-stray-file",
    "fx-contracts-empty",
    "fx-open-array-items",
    "fx-open-dangling-ref",
    "fx-open-nullable-object",
    "fx-open-property-union",
    "fx-open-not",
    "fx-open-nested-map",
    "fx-schema-stray-file",
    "fx-zone-on-domain",
    "fx-provisional-unversioned",
    "fx-owner-unknown",
    "fx-open-map-untyped",
    "fx-open-prefix-items",
    "fx-open-nullable-root",
    "fx-open-unknown-scalar",
    "fx-open-map-properties",
    "fx-app-extra-module",
    "fx-app-nested-binding",
    "fx-app-outside-src",
    "fx-app-js-binding",
    "fx-app-import-outside-src",
    "fx-app-main-export",
    "fx-app-main-reexport",
    "fx-app-manifest-exports",
    "fx-app-manifest-bin",
    "fx-app-no-main",
    "fx-app-unparsable",
    "fx-app-manifest-imports",
    "fx-app-subpath-import",
    "fx-app-computed-import",
    "fx-app-preload-script",
    "fx-app-charter-bin-only",
    "fx-app-commonjs-export",
    "fx-app-manifest-main",
    "fx-app-script-runs-tests",
    "fx-app-node-options",
    "fx-app-file-url",
    "fx-app-absolute-import",
    "fx-app-create-require",
    "fx-app-object-assign-exports",
    "fx-app-bin-invalid-target",
    "fx-app-script-shell",
    "fx-app-script-test-flag",
    "fx-app-fork",
    "fx-app-worker",
    "fx-app-spawn",
    "fx-app-create-require-alias",
    "fx-app-fork-exec-argv",
    "fx-app-worker-options",
    "fx-app-node-test",
    "fx-undeclared-call-string",
    "fx-dynamic-call-name",
    "fx-call-proxy-activities",
    "fx-call-schedule-activity",
    "fx-call-define-signal",
    "fx-call-sdk-namespace",
    "fx-call-sdk-subpath",
    "fx-call-sdk-alias",
    "fx-call-kernel-helper",
    "fx-call-require-sdk",
    "fx-call-alias-generated",
    "fx-call-reexport-generated",
    "fx-call-namespace-computed",
    "fx-call-activity-as-child",
    "fx-call-edited-calls",
    "fx-call-unparsable",
    "fx-call-unknown-type",
    "fx-calls-stale",
    "fx-calls-stray-file",
    "fx-call-dynamic-import",
    "fx-call-sdk-relative",
    "fx-call-import-equals",
    "fx-call-computed-sdk",
    "fx-call-computed-prefix",
    "fx-call-kernel-generated",
    "fx-call-renamed-signal",
    "fx-call-require-generated",
    "fx-call-sethandler-barrel",
    "fx-call-mutated-definition",
    "fx-call-sethandler-alias",
    "fx-call-conditional-sdk",
    "fx-call-zone-computed-import",
    "fx-call-local-receive",
    "fx-call-module-require",
  ]) {
    assert.match(run.stdout, new RegExp(`^ok {3}${fixture} \\[isolated\\]`, "m"));
    assert.match(run.stdout, new RegExp(`^ok {3}${fixture} \\[combined\\]`, "m"));
  }
  // The type-only import of pg is erased by the bundler, so it passes C7 (C3 and C4 reject it).
  assert.match(run.stdout, /^ok {3}ok-bundle-type-only-pg \[isolated\] C7 alone: passed$/m);
  // Every kind of contract, each implemented, called and received as declared, passes C6.
  assert.match(run.stdout, /^ok {3}ok-contracts-every-kind \[isolated\] C6 alone: passed$/m);
  // Arrays, declared maps, nullable objects, scalar unions and a discriminator are closed shapes.
  assert.match(run.stdout, /^ok {3}ok-input-shapes \[isolated\] C6 alone: passed$/m);
  // A client app (its charter lists bin) is not held to the server-app shape.
  assert.match(run.stdout, /^ok {3}ok-client-app \[isolated\] C8 alone: passed$/m);
  // A server app may start a binding by a literal path, and has the three allowed scripts.
  assert.match(run.stdout, /^ok {3}ok-app-allowed-forms \[isolated\] C8 alone: passed$/m);
  // Every generated function, called with declared names, passes C5.
  assert.match(run.stdout, /^ok {3}ok-calls-every-kind \[isolated\] C5 alone: passed$/m);
});

// Why: the runner is what keeps the gate honest; it must fail when a fixture stops
// tripping its rule and when a rule has no fixture at all.
test("the fixture runner fails on a rule that stopped biting and on a rule with no fixture", () => {
  withFixtures(["fx-runtime-dep-on-testkit"], (dir) => {
    cpSync(join(dir, "clean/apps/api/package.json"), join(dir, "fx-runtime-dep-on-testkit/tree/apps/api/package.json"));

    const run = boundaries("fixtures", "--dir", dir);

    assert.equal(run.status, 1);
    assert.match(run.stdout, /^ok {3}clean \[clean\] passes every check$/m);
    assert.match(run.stdout, /^FAIL fx-runtime-dep-on-testkit \[isolated\] C9 alone: passed$/m);
    assert.match(run.stdout, /^FAIL fx-runtime-dep-on-testkit \[combined\] whole gate: passed$/m);
    assert.match(run.stdout, /^FAIL coverage \[coverage\] C1 folder-not-unique has no fixture$/m);
  });
});

// Why: the finding line and the --json shape are what CI logs and later tools read.
test("check prints one line per finding and the same finding as JSON, and exits 1", () => {
  withCopy(join(FIXTURES, "clean"), (dir) => {
    cpSync(join(FIXTURES, "fx-runtime-dep-on-testkit/tree"), dir, { recursive: true });

    const text = boundaries("check", "--root", dir);
    assert.equal(text.status, 1);
    assert.match(
      text.stdout,
      /^C9 dev-only-in-runtime-deps apps\/api\/package\.json: dependencies lists @fixture\/testkit, a dev-only testkit unit\. Move it to devDependencies$/m,
    );
    assert.match(
      text.stdout,
      /^boundaries failed: C1 passed \(10 units\), C2 failed, C3 passed \(10 units\), C4 passed \(10 units\), C5 passed \(10 units\), C6 passed \(10 units\), C8 passed \(10 units\), C9 failed, C10 passed \(10 units\)$/m,
    );

    const json = boundaries("check", "--only", "C9", "--json", "--root", dir);
    assert.equal(json.status, 1);
    assert.deepEqual(JSON.parse(json.stdout), {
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
test("a check with no workspace to read is unavailable and fails", () => {
  const empty = mkdtempSync(join(tmpdir(), "boundaries-empty-"));
  try {
    const run = boundaries("check", "--root", empty);
    assert.equal(run.status, 1);
    assert.match(run.stdout, /^C1 unavailable: no pnpm-workspace\.yaml in /m);
    assert.match(
      run.stdout,
      /^boundaries failed: C1 unavailable, C2 unavailable, C3 unavailable, C4 unavailable, C5 unavailable, C6 unavailable, C8 unavailable, C9 unavailable, C10 unavailable$/m,
    );
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }
});

// Why: fixtures come from pull requests; a symlink in a fixture tree must not let the
// runner delete or copy anything outside its temporary folder.
test("the fixture runner refuses symlinks in fixture trees and deletes nothing outside", () => {
  const outside = mkdtempSync(join(tmpdir(), "boundaries-outside-"));
  try {
    writeFileSync(join(outside, "sentinel"), "keep");
    withFixtures(["fx-no-charter"], (dir) => {
      symlinkSync(outside, join(dir, "clean/packages/escape"), "dir");
      writeFileSync(
        join(dir, "fx-no-charter/fixture.json"),
        JSON.stringify({ check: "C1", rule: "charter-missing", remove: ["packages/escape/sentinel"] }),
      );

      const run = boundaries("fixtures", "--dir", dir);

      assert.equal(run.status, 1);
      assert.match(run.stderr, /symlink/);
      assert.ok(existsSync(join(outside, "sentinel")), "the file outside the fixtures was deleted");
    });
  } finally {
    rmSync(outside, { recursive: true, force: true });
  }
});

// Why: a failed materialization must not leave temporary trees behind on CI runners.
test("the fixture runner removes its temporary tree when a fixture cannot be built", () => {
  const temp = mkdtempSync(join(tmpdir(), "boundaries-tmp-"));
  try {
    withFixtures(["fx-no-charter", "fx-kind-mismatch", "fx-section-empty", "fx-runtime-dep-on-testkit"], (dir) => {
      writeFileSync(
        join(dir, "fx-no-charter/fixture.json"),
        JSON.stringify({ check: "C1", rule: "charter-missing", remove: ["packages/missing"] }),
      );
      const run = boundariesIn({ TMPDIR: temp }, "fixtures", "--dir", dir);
      assert.equal(run.status, 1);
      assert.deepEqual(readdirSync(temp), []);
    });
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

// Why: pnpm also reaches a workspace package through an alias or a relative path; C9
// must follow both to the unit they name, not only match the dependency key.
test("C9 follows workspace aliases and relative workspace paths to dev-only units", () => {
  withCopy(join(FIXTURES, "clean"), (dir) => {
    writeFileSync(
      join(dir, "apps/api/package.json"),
      JSON.stringify({
        name: "@fixture/api",
        dependencies: {
          "@fixture/domain-alpha": "workspace:*",
          helper: "workspace:@fixture/testkit@*",
          kit: "workspace:../../packages/testkit",
          local: "link:../../packages/testkit",
        },
      }),
    );
    const run = boundaries("check", "--only", "C9", "--root", dir);
    assert.equal(run.status, 1);
    const lines = run.stdout.split("\n").filter((l) => l.startsWith("C9 dev-only-in-runtime-deps"));
    assert.equal(lines.length, 3, run.stdout);
  });
});

// Why: malformed input must stop the gate as unavailable, never pass as an empty unit.
test("a package.json that is not an object makes the checks unavailable", () => {
  withCopy(join(FIXTURES, "clean"), (dir) => {
    writeFileSync(join(dir, "apps/api/package.json"), "[]");
    const run = boundaries("check", "--root", dir);
    assert.equal(run.status, 1);
    assert.match(run.stdout, /^C1 unavailable: apps\/api\/package\.json: not a JSON object$/m);
  });
});

// Why: the front matter must end at a line that is exactly ---.
test("a front matter closed by anything but a bare --- line is invalid", () => {
  withCopy(join(FIXTURES, "clean"), (dir) => {
    const path = join(dir, "packages/kernel/CHARTER.md");
    writeFileSync(path, readFileSync(path, "utf8").replace(/\n---\n/, "\n---oops\n"));
    const run = boundaries("check", "--only", "C1", "--root", dir);
    assert.equal(run.status, 1);
    assert.match(run.stdout, /^C1 charter-invalid packages\/kernel\/CHARTER\.md: no YAML front matter/m);
  });
});

// Why: generate is how a stale tree is fixed; it must rewrite what changed, drop files
// it does not generate, and leave a tree C2 passes.
test("generate rewrites a hand-edited generated file, removes strays, and C2 then passes", () => {
  withCopy(join(FIXTURES, "clean"), (dir) => {
    const generated = join(dir, "packages/tooling-boundaries/generated");
    writeFileSync(join(generated, "units.json"), "{}\n");
    writeFileSync(join(generated, "stray.json"), "{}\n");
    const stale = boundaries("check", "--only", "C2", "--root", dir);
    assert.equal(stale.status, 1);
    assert.match(stale.stdout, /^C2 generated-stale packages\/tooling-boundaries\/generated\/units\.json: /m);
    assert.match(stale.stdout, /^C2 generated-stale packages\/tooling-boundaries\/generated\/stray\.json: /m);

    const run = boundaries("generate", "--root", dir);
    assert.equal(run.status, 0, run.stderr);
    assert.ok(!existsSync(join(generated, "stray.json")));
    assert.equal(
      readFileSync(join(generated, "units.json"), "utf8"),
      readFileSync(join(FIXTURES, "clean/packages/tooling-boundaries/generated/units.json"), "utf8"),
    );
    assert.equal(boundaries("check", "--root", dir).status, 0);
    assert.match(boundaries("generate", "--root", dir).stdout, /^generated: up to date$/m);
  });
});

// Why: a unit with no valid charter would drop out of every generated rule; C2 and
// generate must stop rather than pass without it.
test("with an invalid charter, generate fails and C2 is unavailable", () => {
  withCopy(join(FIXTURES, "clean"), (dir) => {
    rmSync(join(dir, "packages/feature-messaging/CHARTER.md"));
    const run = boundaries("generate", "--root", dir);
    assert.equal(run.status, 1);
    assert.match(run.stderr, /no valid charter in packages\/feature-messaging/);
    const check = boundaries("check", "--only", "C2", "--root", dir);
    assert.equal(check.status, 1);
    assert.match(check.stdout, /^C2 unavailable: no valid charter in packages\/feature-messaging/m);
  });
});

// Why: generate deletes stray files; a symlinked generated folder must not let it
// delete or write outside the workspace.
test("generate refuses a generated folder that points outside the workspace", () => {
  const outside = mkdtempSync(join(tmpdir(), "boundaries-outside-"));
  try {
    writeFileSync(join(outside, "sentinel"), "keep");
    withCopy(join(FIXTURES, "clean"), (dir) => {
      const generated = join(dir, "packages/tooling-boundaries/generated");
      rmSync(generated, { recursive: true });
      symlinkSync(outside, generated, "dir");
      const run = boundaries("generate", "--root", dir);
      assert.equal(run.status, 1);
      assert.match(run.stderr, /is a symlink/);
      assert.deepEqual(readdirSync(outside), ["sentinel"]);
    });
  } finally {
    rmSync(outside, { recursive: true, force: true });
  }
});

// Why: C4 is the purity gate; its finding names the zone rule, the file and what to use
// instead, so an agent can fix the call without reading the checker.
test("C4 reports a clock read in a domain with its rule, file and the fix", () => {
  withCopy(join(FIXTURES, "clean"), (dir) => {
    writeFileSync(join(dir, "packages/domain-alpha/src/index.ts"), "export const at = (): number =>\n  Date.now();\n");
    const run = boundaries("check", "--only", "C4", "--root", dir);
    assert.equal(run.status, 1, run.stdout);
    assert.match(
      run.stdout,
      /^C4 domain-global packages\/domain-alpha\/src\/index\.ts: uses the global Date\. Take the time through Clock$/m,
    );
  });
});

// Why: extending the purity config is not enough; a later override or include that turns
// the rules off for a zone must fail C4, or the lint job would pass impure code silently.
test("C4 fails as not wired when biome.json switches a purity rule off for a zone", () => {
  withCopy(join(FIXTURES, "clean"), (dir) => {
    const config = join(dir, "biome.json");
    const parsed: unknown = JSON.parse(readFileSync(config, "utf8"));
    assert.ok(typeof parsed === "object" && parsed !== null);
    writeFileSync(
      config,
      JSON.stringify({
        ...parsed,
        overrides: [
          {
            includes: ["packages/domain-*/src/**"],
            linter: { rules: { style: { noRestrictedGlobals: "off" } } },
          },
        ],
      }),
    );
    const run = boundaries("check", "--only", "C4", "--root", dir);
    assert.equal(run.status, 1, run.stdout);
    assert.match(
      run.stdout,
      /^C4 purity-not-wired biome\.json: the purity rules do not apply: unflagged domain-global \(packages\/domain-canary\/src\/canary\.ts:2\)\. /m,
    );
  });
});

// Why: C7 has its own command and CI step because it bundles real code; `check` must
// leave it out, and `bundle` must report what the bundle holds outside the allowlist.
test("bundle runs C7 alone and check leaves it out", () => {
  withCopy(join(FIXTURES, "clean"), (dir) => {
    cpSync(join(FIXTURES, "fx-bundle-fetch-client/tree"), dir, { recursive: true });
    const bundle = boundaries("bundle", "--root", dir);
    assert.equal(bundle.status, 1);
    assert.match(
      bundle.stdout,
      /^C7 module-not-allowed packages\/feature-flow\/src\/workflows\/index\.ts: the workflow bundle holds packages\/platform-db\/src\/http\.ts, /m,
    );
    assert.match(bundle.stdout, /^boundaries failed: C7 failed$/m);
    assert.doesNotMatch(boundaries("check", "--root", dir).stdout, /C7/);
  });
});

// Why: fixture trees refuse symlinks, so this is the one place a linked input is proved:
// a file reached through a symlink, whatever its target is named, is scanned like any other.
test("C7 scans a file reached through a symlink for ignoreModules", () => {
  withCopy(join(FIXTURES, "clean"), (dir) => {
    const outside = mkdtempSync(join(tmpdir(), "boundaries-c7-link-"));
    try {
      writeFileSync(join(outside, "options.txt"), 'export const bundlerOptions = { ignoreModules: ["net"] };\n');
      symlinkSync(join(outside, "options.txt"), join(dir, "worker.ts"));
      const run = boundaries("bundle", "--root", dir);
      assert.equal(run.status, 1, run.stdout);
      assert.match(run.stdout, /^C7 ignore-modules worker\.ts: names the bundler's ignoreModules/m);
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });
});

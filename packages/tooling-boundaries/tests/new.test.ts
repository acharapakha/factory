// Black-box tests of `boundaries new`, run as a developer runs it: a process over a
// copy of the clean fixture tree, judged by what `boundaries check` then says.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { linkWorkspace } from "../src/index.ts";
import { writeFixtureCatalogue } from "./catalogue.ts";

const PACKAGE = join(import.meta.dirname, "..");
const CLI = join(PACKAGE, "src/cli.ts");
const CLEAN = join(PACKAGE, "fixtures/clean");

function boundaries(...args: string[]): { status: number | null; stdout: string; stderr: string } {
  const run = spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8" });
  return { status: run.status, stdout: run.stdout, stderr: run.stderr };
}

/** The packages of the clean tree that hold one unit per folder. */
const GROUPS = ["domain", "features", "platform"];

function withClean(body: (dir: string) => void, grouped = false): void {
  const dir = mkdtempSync(join(tmpdir(), "boundaries-new-"));
  try {
    cpSync(CLEAN, dir, { recursive: true });
    // One package per unit: `new` adds to a package that groups a kind as soon as there is one.
    if (!grouped) {
      for (const group of GROUPS) rmSync(join(dir, "packages", group), { recursive: true });
      assert.equal(boundaries("generate", "--root", dir).status, 0);
    }
    // As pnpm install would, so workspace imports resolve.
    linkWorkspace(dir);
    body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** One unit of every kind the clean tree lacks, with the folder `new` must create. */
const UNITS: readonly { args: readonly string[]; dir: string }[] = [
  { args: ["contracts", "contracts"], dir: "packages/contracts" },
  { args: ["ports", "ports", "--entry", "worker-runtime"], dir: "packages/ports" },
  { args: ["domain", "beta"], dir: "packages/domain-beta" },
  { args: ["platform", "bus"], dir: "packages/platform-bus" },
  { args: ["connector", "linear"], dir: "packages/connector-linear" },
  { args: ["feature", "intake"], dir: "packages/feature-intake" },
  { args: ["feature", "ship", "--entry", "api"], dir: "packages/feature-ship" },
  { args: ["pack", "core"], dir: "packages/pack-core" },
  { args: ["tooling", "sim"], dir: "packages/tooling-sim" },
  { args: ["app", "worker"], dir: "apps/worker" },
];

// Why: the ticket's proof. A new unit of any kind starts in a shape every check accepts,
// untouched: a package that fails the gate the moment it exists would only teach people
// to edit the scaffold by hand before committing.
test("a scaffolded unit of every kind passes every check untouched", () => {
  withClean((dir) => {
    // The clean tree has a contracts unit; scaffold a fresh one and give it back the clean tree's declarations.
    const contracts = join(dir, "packages/contracts");
    const kept = mkdtempSync(join(tmpdir(), "boundaries-contracts-"));
    cpSync(contracts, kept, { recursive: true });
    rmSync(contracts, { recursive: true });
    for (const unit of UNITS) {
      const run = boundaries("new", ...unit.args, "--purpose", "A test unit.", "--root", dir);
      assert.equal(run.status, 0, `${unit.args.join(" ")}: ${run.stderr}`);
      assert.match(run.stdout, new RegExp(`^created ${unit.dir}$`, "m"));
      const config = join(dir, unit.dir, "tsconfig.json");
      if (existsSync(config)) JSON.parse(readFileSync(config, "utf8"));
    }
    for (const folder of ["temporal", "schemas"])
      cpSync(join(kept, folder), join(contracts, folder), { recursive: true });
    rmSync(kept, { recursive: true });
    writeFixtureCatalogue(dir);
    // As pnpm install would after adding units: a workflow zone's SDK dependency resolves.
    linkWorkspace(dir);
    const check = boundaries("check", "--root", dir);
    assert.match(check.stdout, /^boundaries passed: C1 passed \(\d+ units\)(, C\d+ passed \(\d+ units\))+$/m);
    assert.equal(check.status, 0);
  });
});

// Why: once a kind has a package of its own, a new unit must join it and share its manifest; a
// package beside it, or an export or dependency left out, would fail the gate.
test("a unit of a kind with a shared package becomes a folder there", () => {
  withClean((dir) => {
    for (const [kind, name, folder] of [
      ["domain", "beta", "packages/domain/beta"],
      ["feature", "intake", "packages/features/intake"],
      ["platform", "bus", "packages/platform/bus"],
    ] as const) {
      const run = boundaries("new", kind, name, "--purpose", "A test unit.", "--root", dir);
      assert.equal(run.status, 0, run.stderr);
      assert.match(run.stdout, new RegExp(`^created ${folder}$`, "m"));
      assert.ok(!existsSync(join(dir, folder, "package.json")));
    }
    const features: unknown = JSON.parse(readFileSync(join(dir, "packages/features/package.json"), "utf8"));
    assert.equal(Reflect.get(Reflect.get(Object(features), "exports"), "./intake/api"), "./intake/src/api/index.ts");
    linkWorkspace(dir);
    const check = boundaries("check", "--root", dir);
    assert.equal(check.status, 0, check.stdout);
  }, true);
});

// Why: the scaffold is a template others diff against; the same command must give the same bytes.
test("the same command scaffolds the same files", () => {
  const snapshot = (): Map<string, string> => {
    let files = new Map<string, string>();
    withClean((dir) => {
      const run = boundaries("new", "feature", "intake", "--purpose", "A test unit.", "--root", dir);
      assert.equal(run.status, 0, run.stderr);
      const base = join(dir, "packages/feature-intake");
      files = new Map(
        readdirSync(base, { recursive: true, encoding: "utf8" })
          .filter((path) => statSync(join(base, path)).isFile())
          .sort()
          .map((path) => [path, readFileSync(join(base, path), "utf8")]),
      );
    });
    return files;
  };
  const first = snapshot();
  assert.ok(first.size >= 6, `${first.size} files`);
  assert.deepEqual(snapshot(), first);
});

// Why: names and text come from the command line and land in YAML, JSON and paths; bad
// input must be refused before anything is written, and nothing is ever overwritten.
test("new refuses bad kinds, names, purposes and existing folders, and writes nothing", () => {
  withClean((dir) => {
    const before = readdirSync(join(dir, "packages")).sort();
    const cases: readonly (readonly string[])[] = [
      ["widget", "x"],
      ["domain", "Beta"],
      ["domain", "../escape"],
      ["domain", "alpha"],
      ["app", "kernel"],
      ["kernel", "other"],
      ["domain", "beta", "--entry", "x"],
      ["feature", "intake", "--entry", "workers"],
      ["ports", "ports"],
      ["domain", "gamma", "--purpose", "two\nlines"],
      ["domain", "gamma", "--purpose", "  "],
      // The persistence registry names platform-appended tables with this owner.
      ["feature", "platform"],
    ];
    for (const args of cases) {
      const purpose = args.includes("--purpose") ? [] : ["--purpose", "A test unit."];
      const run = boundaries("new", ...args, ...purpose, "--root", dir);
      assert.notEqual(run.status, 0, `${args.join(" ")} was accepted`);
      assert.match(run.stderr, /^boundaries: /, args.join(" "));
    }
    assert.notEqual(boundaries("new", "domain", "gamma", "--root", dir).status, 0, "no --purpose was accepted");
    assert.deepEqual(readdirSync(join(dir, "packages")).sort(), before);
    assert.ok(!existsSync(join(dir, "apps/kernel")));
  });
});

// Why: the purpose is free text; it must stay one YAML value and one JSON string, so it
// cannot add front matter fields (here, a fake import) or break the manifest.
test("a purpose with YAML and JSON syntax stays plain text", () => {
  withClean((dir) => {
    const purpose = 'Say "hi": yes\', imports: [domain-alpha] # }';
    const run = boundaries("new", "domain", "beta", "--purpose", purpose, "--root", dir);
    assert.equal(run.status, 0, run.stderr);
    const manifest: unknown = JSON.parse(readFileSync(join(dir, "packages/domain-beta/package.json"), "utf8"));
    assert.equal(Reflect.get(Object(manifest), "description"), purpose);
    assert.equal(boundaries("check", "--root", dir).status, 0);
  });
});

// Why: a symlink inside the workspace (apps → packages) would put a unit where its kind
// does not belong, and discovery would read the same packages twice; `new` refuses any
// symlinked folder on its path before it reads or writes anything.
test("new refuses a symlinked folder on its path, even one inside the workspace", () => {
  withClean((dir) => {
    rmSync(join(dir, "apps"), { recursive: true });
    symlinkSync("packages", join(dir, "apps"), "dir");
    const before = readdirSync(join(dir, "packages")).sort();
    const run = boundaries("new", "app", "worker", "--purpose", "A test unit.", "--root", dir);
    assert.equal(run.status, 1);
    assert.match(run.stderr, /^boundaries: apps is a symlink/);
    assert.deepEqual(readdirSync(join(dir, "packages")).sort(), before);
  });
});

// Why: `new` regenerates the generated folder; a file there that the generator did not
// write is someone's, so it is refused before anything is created, never deleted.
test("new refuses to run over an unexpected file in the generated folder", () => {
  withClean((dir) => {
    const extra = join(dir, "packages/tooling-boundaries/generated/notes.md");
    writeFileSync(extra, "mine\n");
    const run = boundaries("new", "domain", "beta", "--purpose", "A test unit.", "--root", dir);
    assert.equal(run.status, 1);
    assert.match(run.stderr, /generated\/notes\.md is not a generated file/);
    assert.equal(readFileSync(extra, "utf8"), "mine\n");
    assert.ok(!existsSync(join(dir, "packages/domain-beta")));
  });
});

// Why: folder and package names are identities. A folder that differs only in case is the
// same folder on macOS and Windows, and a package already named what the new one would
// be named, in any case, clashes on those systems too; both are refused before anything is written.
test("new refuses a case-only folder clash and a package name already taken", () => {
  withClean((dir) => {
    cpSync(join(dir, "packages/domain-alpha"), join(dir, "packages/domain-Beta"), { recursive: true });
    const caseOnly = boundaries("new", "domain", "beta", "--purpose", "A test unit.", "--root", dir);
    assert.equal(caseOnly.status, 1);
    assert.match(caseOnly.stderr, /packages\/domain-Beta already uses the folder name domain-beta/);
    rmSync(join(dir, "packages/domain-Beta"), { recursive: true });

    const manifest = join(dir, "packages/domain-alpha/package.json");
    writeFileSync(
      manifest,
      readFileSync(manifest, "utf8").replace(/"name": "[^"]+"/, '"name": "@acharapakha/factory-Domain-Gamma"'),
    );
    const taken = boundaries("new", "domain", "gamma", "--purpose", "A test unit.", "--root", dir);
    assert.equal(taken.status, 1);
    assert.match(taken.stderr, /packages\/domain-alpha is already named @acharapakha\/factory-Domain-Gamma/);
    assert.ok(!existsSync(join(dir, "packages/domain-gamma")));
  });
});

// Why: generate removes files it did not write from the generated folder; a symlinked
// ancestor would aim those removals at another folder.
test("generate refuses a symlinked folder above the generated folder", () => {
  withClean((dir) => {
    const moved = join(dir, "packages/elsewhere");
    cpSync(join(dir, "packages/tooling-boundaries"), moved, { recursive: true });
    writeFileSync(join(moved, "generated/keep.md"), "mine\n");
    rmSync(join(dir, "packages/tooling-boundaries"), { recursive: true });
    symlinkSync("elsewhere", join(dir, "packages/tooling-boundaries"), "dir");
    const run = boundaries("generate", "--root", dir);
    assert.equal(run.status, 1);
    assert.match(run.stderr, /^boundaries: packages\/tooling-boundaries is a symlink/);
    assert.equal(readFileSync(join(moved, "generated/keep.md"), "utf8"), "mine\n");
  });
});

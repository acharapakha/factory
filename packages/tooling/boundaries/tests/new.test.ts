// Black-box tests of `boundaries new`, run as a developer runs it: a process over a
// copy of the clean fixture tree, judged by what `boundaries check` then says.

import { expect, test } from "bun:test";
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
import { parse } from "yaml";
import { linkWorkspace } from "../src/index.ts";
import { writeFixtureCatalogue } from "./catalogue.ts";

const PACKAGE = join(import.meta.dirname, "..");
const CLI = join(PACKAGE, "src/cli.ts");
const CLEAN = join(PACKAGE, "fixtures/clean");

function boundaries(...args: string[]): { status: number | null; stdout: string; stderr: string } {
  const run = spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8" });
  return { status: run.status, stdout: run.stdout, stderr: run.stderr };
}

function withClean(body: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), "boundaries-new-"));
  try {
    cpSync(CLEAN, dir, { recursive: true });
    // As pnpm install would, so workspace imports resolve.
    linkWorkspace(dir);
    body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** One unit of every kind the clean tree lacks, with the folder `new` must create. */
const UNITS: readonly { args: readonly string[]; dir: string }[] = [
  { args: ["ports", "ports", "--entry", "worker-runtime"], dir: "packages/ports" },
  { args: ["domain", "beta"], dir: "packages/domain/beta" },
  { args: ["platform", "bus"], dir: "packages/platform/bus" },
  { args: ["connector", "linear"], dir: "packages/connectors/linear" },
  { args: ["feature", "intake"], dir: "packages/features/intake" },
  { args: ["feature", "ship", "--entry", "api"], dir: "packages/features/ship" },
  { args: ["pack", "core"], dir: "packages/packs/pack-core" },
  { args: ["tooling", "sim"], dir: "packages/tooling/sim" },
  { args: ["app", "worker"], dir: "apps/worker" },
];

// Why: the ticket's proof. A new unit of any kind starts in a shape every check accepts,
// untouched: a package that fails the gate the moment it exists would only teach people
// to edit the scaffold by hand before committing.
test("a scaffolded unit of every kind passes every check untouched", () => {
  withClean((dir) => {
    // The clean tree has the checker's folder with generated files only; as a unit's neighbour it needs a charter and a manifest.
    const text = readFileSync(join(dir, "packages/domain/alpha/CHARTER.md"), "utf8");
    const own = "---\nkind: tooling\nname: boundaries\npurpose: Generated files.\nentries: []\n---\n";
    writeFileSync(join(dir, "packages/tooling/package.json"), '{ "name": "@fixture/tooling", "private": true }');
    writeFileSync(join(dir, "packages/tooling/boundaries/CHARTER.md"), own + text.slice(text.indexOf("\n---\n") + 5));
    for (const unit of UNITS) {
      const run = boundaries("new", ...unit.args, "--purpose", "A test unit.", "--root", dir);
      expect(run.status, `${unit.args.join(" ")}: ${run.stderr}`).toBe(0);
      expect(run.stdout).toMatch(new RegExp(`^created ${unit.dir}$`, "m"));
      const config = join(dir, unit.dir, "tsconfig.json");
      if (existsSync(config)) JSON.parse(readFileSync(config, "utf8"));
    }
    writeFixtureCatalogue(dir);
    // As pnpm install would after adding units: a workflow zone's SDK dependency resolves.
    linkWorkspace(dir);
    const check = boundaries("check", "--root", dir);
    expect(check.stdout).toMatch(/^boundaries passed: C1 passed \(\d+ units\)(, C\d+ passed \(\d+ units\))+$/m);
    expect(check.status).toBe(0);
  });
});

// Why: a new unit joins the package of its kind and shares its manifest; an export or dependency
// left out would fail the gate.
test("a unit of a kind with a shared package becomes a folder there", () => {
  withClean((dir) => {
    for (const [kind, name, folder] of [
      ["domain", "beta", "packages/domain/beta"],
      ["feature", "intake", "packages/features/intake"],
      ["platform", "bus", "packages/platform/bus"],
    ] as const) {
      const run = boundaries("new", kind, name, "--purpose", "A test unit.", "--root", dir);
      expect(run.status, run.stderr).toBe(0);
      expect(run.stdout).toMatch(new RegExp(`^created ${folder}$`, "m"));
      expect(!existsSync(join(dir, folder, "package.json"))).toBeTruthy();
    }
    const features: unknown = JSON.parse(readFileSync(join(dir, "packages/features/package.json"), "utf8"));
    expect(Reflect.get(Reflect.get(Object(features), "exports"), "./intake/api")).toBe("./intake/src/api/index.ts");
    linkWorkspace(dir);
    const check = boundaries("check", "--root", dir);
    expect(check.status, check.stdout).toBe(0);
  });
});

// Why: the scaffold is a template others diff against; the same command must give the same bytes.
test("the same command scaffolds the same files", () => {
  const snapshot = (): Map<string, string> => {
    let files = new Map<string, string>();
    withClean((dir) => {
      const run = boundaries("new", "feature", "intake", "--purpose", "A test unit.", "--root", dir);
      expect(run.status, run.stderr).toBe(0);
      const base = join(dir, "packages/features/intake");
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
  expect(first.size >= 6, `${first.size} files`).toBeTruthy();
  expect(snapshot()).toStrictEqual(first);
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
      ["kernel", "kernel"],
      ["contracts", "contracts"],
      ["domain", "beta", "--entry", "x"],
      ["feature", "intake", "--entry", "workers"],
      ["ports", "ports"],
      ["domain", "epsilon", "--purpose", "two\nlines"],
      ["domain", "epsilon", "--purpose", "  "],
      // The persistence registry names platform-appended tables with this owner.
      ["feature", "platform"],
    ];
    for (const args of cases) {
      const purpose = args.includes("--purpose") ? [] : ["--purpose", "A test unit."];
      const run = boundaries("new", ...args, ...purpose, "--root", dir);
      expect(run.status, `${args.join(" ")} was accepted`).not.toBe(0);
      expect(run.stderr, args.join(" ")).toMatch(/^boundaries: /);
    }
    expect(boundaries("new", "domain", "epsilon", "--root", dir).status, "no --purpose was accepted").not.toBe(0);
    expect(readdirSync(join(dir, "packages")).sort()).toStrictEqual(before);
    expect(!existsSync(join(dir, "apps/kernel"))).toBeTruthy();
  });
});

// Why: the purpose is free text; it must stay one YAML value and one JSON string, so it
// cannot add front matter fields (here, a fake import) or break the manifest.
test("a purpose with YAML and JSON syntax stays plain text", () => {
  withClean((dir) => {
    const purpose = 'Say "hi": yes\', imports: [domain-alpha] # }';
    const run = boundaries("new", "domain", "beta", "--purpose", purpose, "--root", dir);
    expect(run.status, run.stderr).toBe(0);
    const charter: unknown = parse(
      readFileSync(join(dir, "packages/domain/beta/CHARTER.md"), "utf8").split("---\n")[1] ?? "",
    );
    expect(Reflect.get(Object(charter), "purpose")).toBe(purpose);
    expect(Reflect.get(Object(charter), "imports")).toStrictEqual([]);
    expect(boundaries("check", "--root", dir).status).toBe(0);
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
    expect(run.status).toBe(1);
    expect(run.stderr).toMatch(/^boundaries: apps is a symlink/);
    expect(readdirSync(join(dir, "packages")).sort()).toStrictEqual(before);
  });
});

// Why: `new` regenerates the generated folder; a file there that the generator did not
// write is someone's, so it is refused before anything is created, never deleted.
test("new refuses to run over an unexpected file in the generated folder", () => {
  withClean((dir) => {
    const extra = join(dir, "packages/tooling/boundaries/generated/notes.md");
    writeFileSync(extra, "mine\n");
    const run = boundaries("new", "domain", "beta", "--purpose", "A test unit.", "--root", dir);
    expect(run.status).toBe(1);
    expect(run.stderr).toMatch(/generated\/notes\.md is not a generated file/);
    expect(readFileSync(extra, "utf8")).toBe("mine\n");
    expect(!existsSync(join(dir, "packages/domain/beta"))).toBeTruthy();
  });
});

// Why: folder and package names are identities. A folder that differs only in case is the
// same folder on macOS and Windows, and a package already named what the new one would
// be named, in any case, clashes on those systems too; both are refused before anything is written.
test("new refuses a case-only folder clash and a package name already taken", () => {
  withClean((dir) => {
    cpSync(join(dir, "packages/domain/alpha"), join(dir, "packages/domain/Beta"), { recursive: true });
    const caseOnly = boundaries("new", "domain", "beta", "--purpose", "A test unit.", "--root", dir);
    expect(caseOnly.status).toBe(1);
    expect(caseOnly.stderr).toMatch(/packages\/domain\/Beta already uses the folder name domain-beta/);
    rmSync(join(dir, "packages/domain/Beta"), { recursive: true });

    const manifest = join(dir, "apps/api/package.json");
    writeFileSync(
      manifest,
      readFileSync(manifest, "utf8").replace(/"name": "[^"]+"/, '"name": "@acharapakha/factory-Worker"'),
    );
    const taken = boundaries("new", "app", "worker", "--purpose", "A test unit.", "--root", dir);
    expect(taken.status).toBe(1);
    expect(taken.stderr).toMatch(/apps\/api is already named @acharapakha\/factory-Worker/);
    expect(!existsSync(join(dir, "apps/worker"))).toBeTruthy();
  });
});

// Why: generate removes files it did not write from the generated folder; a symlinked
// ancestor would aim those removals at another folder.
test("generate refuses a symlinked folder above the generated folder", () => {
  withClean((dir) => {
    const moved = join(dir, "packages/elsewhere");
    cpSync(join(dir, "packages/tooling/boundaries"), moved, { recursive: true });
    writeFileSync(join(moved, "generated/keep.md"), "mine\n");
    rmSync(join(dir, "packages/tooling/boundaries"), { recursive: true });
    symlinkSync("elsewhere", join(dir, "packages/tooling/boundaries"), "dir");
    const run = boundaries("generate", "--root", dir);
    expect(run.status).toBe(1);
    expect(run.stderr).toMatch(/^boundaries: packages\/tooling\/boundaries is a symlink/);
    expect(readFileSync(join(moved, "generated/keep.md"), "utf8")).toBe("mine\n");
  });
});

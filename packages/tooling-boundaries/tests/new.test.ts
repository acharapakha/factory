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
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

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

/** Writes text into every empty part of a scaffolded charter body. */
function fill(path: string): void {
  writeFileSync(path, readFileSync(path, "utf8").replace(/^(#{1,2} .+)$/gm, "$1\n\nnone"));
}

// Why: the ticket's proof. A new unit of any kind starts in the shape C2 and C9 accept,
// and C1 names exactly the charter parts left to write; once written, the gate passes.
test("a scaffolded unit fails only C1 on its unfilled sections, and passes once they are filled", () => {
  withClean((dir) => {
    for (const unit of UNITS) {
      const run = boundaries("new", ...unit.args, "--purpose", "A test unit.", "--root", dir);
      assert.equal(run.status, 0, `${unit.args.join(" ")}: ${run.stderr}`);
      assert.match(run.stdout, new RegExp(`^created ${unit.dir}$`, "m"));
    }

    const check = boundaries("check", "--root", dir);
    assert.equal(check.status, 1);
    const lines = check.stdout.trimEnd().split("\n");
    // C1 fails; every other check passes.
    assert.match(lines.at(-1) ?? "", /^boundaries failed: C1 failed(, C\d+ passed \(\d+ units\))+$/);
    const findings = lines.slice(0, -1);
    for (const line of findings) assert.match(line, /^C1 section-empty \S+\/CHARTER\.md: /);
    for (const unit of UNITS) {
      const named = findings.filter((line) => line.startsWith(`C1 section-empty ${unit.dir}/CHARTER.md: `));
      assert.ok(named.length >= 4, `${unit.dir}: ${named.length} findings`);
    }
    assert.ok(
      findings.includes(
        'C1 section-empty packages/domain-beta/CHARTER.md: "## Language" is empty. Write the section; "none" is allowed',
      ),
    );

    for (const unit of UNITS) fill(join(dir, unit.dir, "CHARTER.md"));
    const done = boundaries("check", "--root", dir);
    assert.equal(done.status, 0, done.stdout);
  });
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
    fill(join(dir, "packages/domain-beta/CHARTER.md"));
    assert.equal(boundaries("check", "--root", dir).status, 0);
  });
});

// Why: `new` writes files; a symlinked area folder must not let it write outside the workspace.
test("new refuses an area folder that points outside the workspace", () => {
  const outside = mkdtempSync(join(tmpdir(), "boundaries-outside-"));
  try {
    withClean((dir) => {
      rmSync(join(dir, "apps"), { recursive: true });
      symlinkSync(outside, join(dir, "apps"), "dir");
      const run = boundaries("new", "app", "worker", "--purpose", "A test unit.", "--root", dir);
      assert.equal(run.status, 1);
      assert.match(run.stderr, /leaves the workspace/);
      assert.deepEqual(readdirSync(outside), []);
    });
  } finally {
    rmSync(outside, { recursive: true, force: true });
  }
});

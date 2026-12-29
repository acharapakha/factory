// Black-box tests through the contracts CLI, the interface CI and agents call.

import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const PACKAGE = resolve(import.meta.dirname, "..");
const CLI = join(PACKAGE, "scripts", "cli.ts");

function run(args: readonly string[]) {
  const r = spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8" });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

/** A copy of this package's manifest and entry files, to break without touching the real tree. */
function copyOfPackage(): string {
  const dir = mkdtempSync(join(tmpdir(), "contracts-"));
  cpSync(join(PACKAGE, "package.json"), join(dir, "package.json"));
  for (const folder of ["src", "kernel/src"]) cpSync(join(PACKAGE, folder), join(dir, folder), { recursive: true });
  return dir;
}

// Why: the gate must pass on the real package; a red clean tree would block every PR.
test("check passes on this package with no findings, in text and in JSON", () => {
  const text = run(["check"]);
  expect(text.err).toBe("");
  expect(text.code).toBe(0);
  expect(
    text.out
      .trim()
      .split("\n")
      .every((line) => line.startsWith("http pending http/operations.yaml: ")),
  ).toBeTruthy();

  // Exercise clean JSON and pending notices without running the entire gate twice.
  const json = run(["check", "--only", "http", "--json"]);
  expect(json.err).toBe(text.out);
  expect(json.code).toBe(0);
  expect(JSON.parse(json.out)).toStrictEqual({ findings: [] });
});

// Why: a finding is only useful if it names the check, the rule, the file, the fault and the fix,
// in one line for people and as fields for tools; and a finding must fail the gate.
test("a broken package yields one finding per fault, as a line and as JSON, and exits 1", () => {
  const dir = copyOfPackage();
  try {
    rmSync(join(dir, "src", "sdk.ts"));

    const text = run(["check", "--root", dir]);
    expect(text.code).toBe(1);
    expect(text.out).toBe(
      "layout entry-missing package.json: export ./sdk points at ./src/sdk.ts, which does not exist. " +
        "Create the file, or remove the entry from exports and from the charter's entries\n",
    );

    const json = run(["check", "--root", dir, "--json"]);
    expect(json.code).toBe(1);
    expect(JSON.parse(json.out)).toStrictEqual({
      findings: [
        {
          check: "layout",
          rule: "entry-missing",
          file: "package.json",
          what: "export ./sdk points at ./src/sdk.ts, which does not exist",
          fix: "Create the file, or remove the entry from exports and from the charter's entries",
        },
      ],
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Why: --only must run just the named check, and a misspelled name must fail loudly, never pass
// by running nothing.
test("--only runs the named check and refuses an unknown one", () => {
  const dir = copyOfPackage();
  try {
    rmSync(join(dir, "src", "digest.ts"));
    expect(run(["check", "--root", dir, "--only", "layout"]).code).toBe(1);

    const unknown = run(["check", "--only", "layuot"]);
    expect(unknown.code).toBe(2);
    expect(unknown.out).toBe("");
    expect(unknown.err).toMatch(/unknown check "layuot"; known: layout/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

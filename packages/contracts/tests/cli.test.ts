// Black-box tests through the contracts CLI, the interface CI and agents call.

import { describe, expect, it } from "bun:test";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { runCli as run } from "./contracts-cli.ts";

const PACKAGE = resolve(import.meta.dirname, "..");
/** A copy of this package's manifest and entry files, to break without touching the real tree. */
function copyOfPackage(): string {
  const dir = mkdtempSync(join(tmpdir(), "contracts-"));
  cpSync(join(PACKAGE, "package.json"), join(dir, "package.json"));
  for (const folder of ["src", "kernel/src"]) cpSync(join(PACKAGE, folder), join(dir, folder), { recursive: true });
  return dir;
}

describe("cli", () => {
  // Why: a finding is only useful if it names the check, the rule, the file, the fault and the fix,
  // in one line for people and as fields for tools; and a finding must fail the gate.
  it("a broken package yields one finding per fault, as a line and as JSON, and exits 1", async () => {
    const dir = copyOfPackage();
    try {
      rmSync(join(dir, "src", "sdk.ts"));

      const text = await run(["check", "--root", dir]);
      expect(text.status).toBe(1);
      expect(text.stdout).toBe(
        "layout entry-missing package.json: export ./sdk points at ./src/sdk.ts, which does not exist. " +
          "Create the file, or remove the entry from exports and from the charter's entries\n",
      );

      const json = await run(["check", "--root", dir, "--json"]);
      expect(json.status).toBe(1);
      expect(JSON.parse(json.stdout)).toStrictEqual({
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
  it("--only runs the named check and refuses an unknown one", async () => {
    const dir = copyOfPackage();
    try {
      rmSync(join(dir, "src", "digest.ts"));
      expect((await run(["check", "--root", dir, "--only", "layout"])).status).toBe(1);

      const unknown = await run(["check", "--only", "layuot"]);
      expect(unknown.status).toBe(2);
      expect(unknown.stdout).toBe("");
      expect(unknown.stderr).toMatch(/unknown check "layuot"; known: layout/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

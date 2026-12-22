// The command and event templates (Command, MachineCommand, FactEvent, MachineFactEvent), black box
// through the contracts CLI: the package's schemas, settings keys and fixtures plus a probe family that instantiates
// each template (fixtures/envelopes), so the generated instances and the rules are checked as a feature
// would use them. Templates have no fixtures of their own.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

const PACKAGE = resolve(import.meta.dirname, "..");
const CLI = join(PACKAGE, "scripts", "cli.ts");
const PROBE = join(PACKAGE, "fixtures", "envelopes");

// Why: each invalid probe is rejected by exactly the one schema check or rule it names (the fixtures
// check enforces "alone"), and each valid one passes; a template that lost a field, a pinned closure or
// a rule (label retention through envelopes and references, one correlation, one major, no self-supersede,
// one project, one instance) fails here.
test("template instances pass their valid probes and reject each invalid probe by its one rule", () => {
  const dir = mkdtempSync(join(tmpdir(), "contracts-envelopes-"));
  try {
    cpSync(join(PACKAGE, "schemas"), join(dir, "schemas"), { recursive: true });
    cpSync(join(PACKAGE, "settings"), join(dir, "settings"), { recursive: true });
    cpSync(join(PROBE, "schemas"), join(dir, "schemas"), { recursive: true });
    for (const kind of ["valid", "invalid"]) {
      cpSync(join(PACKAGE, "fixtures", kind), join(dir, "fixtures", kind), { recursive: true });
      cpSync(join(PROBE, kind), join(dir, "fixtures", kind), { recursive: true });
    }
    for (const check of ["profile", "fixtures"]) {
      const r = spawnSync(process.execPath, [CLI, "check", "--only", check, "--root", dir], { encoding: "utf8" });
      assert.equal(r.stdout, "", check);
      assert.equal(r.status, 0, check);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

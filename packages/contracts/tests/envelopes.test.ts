// The command and event templates (Command, MachineCommand, FactEvent, MachineFactEvent), through
// the contracts gate: the package's schemas, settings keys and fixtures plus a probe family that instantiates
// each template (fixtures/envelopes), so the generated instances and the rules are checked as a feature
// would use them. Templates have no fixtures of their own.

import { describe, expect, it } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { runChecks } from "../scripts/checks.ts";

const PACKAGE = resolve(import.meta.dirname, "..");
const PROBE = join(PACKAGE, "fixtures", "envelopes");

describe("envelopes", () => {
  // Why: each invalid probe is rejected by exactly the one schema check or rule it names (the fixtures
  // check enforces "alone"), and each valid one passes; a template that lost a field, a pinned closure or
  // a rule (label retention through envelopes and references, one correlation, one major, no self-supersede,
  // one project, one instance) fails here.
  it("template instances pass their valid probes and reject each invalid probe by its one rule", async () => {
    const dir = mkdtempSync(join(tmpdir(), "contracts-envelopes-"));
    try {
      cpSync(join(PACKAGE, "schemas"), join(dir, "schemas"), { recursive: true });
      symlinkSync(join(PACKAGE, "settings"), join(dir, "settings"), "dir");
      cpSync(join(PROBE, "schemas"), join(dir, "schemas"), { recursive: true });
      for (const kind of ["valid", "invalid"]) {
        const fixtures = join(PACKAGE, "fixtures", kind);
        const target = join(dir, "fixtures", kind);
        mkdirSync(target, { recursive: true });
        for (const family of readdirSync(fixtures)) symlinkSync(join(fixtures, family), join(target, family), "dir");
        symlinkSync(join(PROBE, kind, "probe"), join(target, "probe"), "dir");
      }
      for (const check of ["profile", "fixtures"]) {
        expect(await runChecks(dir, check), check).toStrictEqual([]);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 15_000);
});

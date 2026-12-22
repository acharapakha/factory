// Imports the generated .js + .d.ts validator from TS source; run by Node 26 directly (type stripping).
import { type ProbeResult, validateProbeResult } from "./generated/validators.js";

const cases: ReadonlyArray<readonly [string, unknown, boolean]> = [
  ["absent ok", { variant: "absent", authoritative: true, at: "2026-12-22T10:00:00.000Z" }, true],
  ["absent bad instant spelling", { variant: "absent", authoritative: true, at: "2026-12-22T10:00:00Z" }, false],
  ["absent extra field", { variant: "absent", authoritative: true, at: "2026-12-22T10:00:00.000Z", x: 1 }, false],
  ["present ok", { variant: "present_matching", ref: "r1", tags: [{ k: "a" }, { k: "b" }] }, true],
  ["present duplicate tags (equal)", { variant: "present_matching", ref: "r1", tags: [{ k: "a" }, { k: "a" }] }, false],
  ["present ref too long (ucs2length)", { variant: "present_matching", ref: "x".repeat(129), tags: [] }, false],
  ["present journalRef null", { variant: "present_matching", ref: "r1", tags: [], journalRef: null }, false],
  ["unknown variant", { variant: "other" }, false],
];
let failed = 0;
for (const [name, data, expected] of cases) {
  const ok = validateProbeResult(data);
  if (ok) {
    const narrowed: ProbeResult = data; // type guard narrows unknown -> ProbeResult
    void narrowed;
  }
  const verdict = ok === expected ? "OK" : "FAIL";
  if (verdict === "FAIL") failed++;
  console.log(`${verdict} ${name}: valid=${ok}${ok ? "" : ` (${validateProbeResult.errors?.[0]?.keyword})`}`);
}
process.exit(failed ? 1 : 0);

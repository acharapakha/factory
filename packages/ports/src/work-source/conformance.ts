// The work-source effect-port conformance suite. A connector's test file calls
// `workSourceConformance` with a factory that opens a fresh connector bound to an isolated
// synthetic tracker backend; every assertion exercises the `WorkSource` port interface alone.
// Dev-only: registers `Bun test` cases, so it runs only inside a test process.

import { describe, test } from "bun:test";
import { type OpenWorkSource, workSourceCases } from "../conformance/work-source.ts";

export * from "../conformance/work-source.ts";
/** Registers the black-box work-source conformance suite under `label`. */
export function workSourceConformance(label: string, open: OpenWorkSource): void {
  describe(`work-source conformance: ${label}`, () => {
    for (const { name, run } of workSourceCases(open)) {
      // Why: the justification for each case lives in its `why` field in `workSourceCases`.
      test(name, run);
    }
  });
}

// The work-source effect-port conformance suite. A connector's test file calls
// `workSourceConformance` with a factory that opens a fresh connector bound to an isolated
// synthetic tracker backend; every assertion exercises the `WorkSource` port interface alone.
// Dev-only: registers `Bun test` cases, so it runs only inside a test process.

import { describe, it } from "bun:test";
import {
  type OpenWorkSource,
  type WorkSourceCase,
  workSourceCases,
  workSourceFullCases,
} from "../conformance/work-source.ts";

export * from "../conformance/work-source.ts";
/** Registers the black-box work-source conformance suite under `label`. */
export function workSourceConformance(label: string, open: OpenWorkSource): void {
  register(label, workSourceCases(open));
}

/** Registers the full protocol checks used by existing connector fixtures. */
export function workSourceFullConformance(label: string, open: OpenWorkSource): void {
  register(label, workSourceFullCases(open));
}

function register(label: string, cases: readonly WorkSourceCase[]): void {
  describe(`work-source conformance: ${label}`, () => {
    for (const { name, run } of cases) {
      // Why: the justification for each case lives in its `why` field in `workSourceCases`.
      it(name, run);
    }
  });
}

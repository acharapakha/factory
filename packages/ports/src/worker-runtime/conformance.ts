// The worker-runtime conformance suite. A connector's test file calls `workerRuntimeConformance` with a
// factory for a runtime whose process pipes are synthetic; every case goes through the port and
// nothing else. No real provider program runs. Dev-only: it registers Bun test cases, so it runs only
// inside a test process.

import { describe, it } from "bun:test";
import { type ConformanceProvider, providerCases } from "../conformance/provider.ts";
import { type OpenRuntime, workerRuntimeCases } from "../conformance/worker-runtime.ts";
import type { RuntimeValues } from "./index.ts";

export * from "../conformance/worker-runtime.ts";
/** Registers the cases for one connector. `open` gives a fresh runtime with synthetic pipes for every case. */
export function workerRuntimeConformance<V extends RuntimeValues>(label: string, open: OpenRuntime<V>): void {
  describe(`worker-runtime conformance: ${label}`, () => {
    for (const { name, why, run } of workerRuntimeCases(open)) {
      // Why: the reason is the case's own `why`.
      it(`${name} (${why})`, run);
    }
  });
}

export type { ConformanceProvider } from "../conformance/provider.ts";

/** Registers what every provider must fulfil to join the pool, also one that isn't in this repository. */
export function providerConformance(label: string, open: () => ConformanceProvider): void {
  describe(`provider conformance: ${label}`, () => {
    for (const { name, run } of providerCases(open)) {
      // Why: each case describes what the pool relies on.
      it(name, run);
    }
  });
}

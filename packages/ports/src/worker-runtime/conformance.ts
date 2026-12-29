// The worker-runtime conformance suite. A connector's test file calls `workerRuntimeConformance` with a
// factory for a runtime whose process pipes are synthetic; every case goes through the port and
// nothing else. No real provider program runs. Dev-only: it registers Bun test cases, so it runs only
// inside a test process.

import { describe, expect, test } from "bun:test";
import { isAbsolute } from "node:path";
import { type OpenRuntime, workerRuntimeCases } from "../conformance/worker-runtime.ts";
import { type ProviderConnector, RuntimeFault, type RuntimeValues } from "./index.ts";

export * from "../conformance/worker-runtime.ts";
/** Registers the cases for one connector. `open` gives a fresh runtime with synthetic pipes for every case. */
export function workerRuntimeConformance<V extends RuntimeValues>(label: string, open: OpenRuntime<V>): void {
  describe(`worker-runtime conformance: ${label}`, () => {
    for (const { name, why, run } of workerRuntimeCases(open)) {
      // Why: the reason is the case's own `why`.
      test(`${name} (${why})`, run);
    }
  });
}

/** A provider under test, with a stand-in for its program. */
export interface ConformanceProvider {
  readonly connector: ProviderConnector;
  /** An environment in which `find` sees the program. */
  readonly env: Readonly<Record<string, string>>;
  /** From now on the program is signed out. Until then it says how much of its plan is left. */
  signOut(): void;
  /** Makes the stand-in fail on a short question. */
  failQuestion?(): void;
}

/** Registers what every provider must fulfil to join the pool, also one that isn't in this repository. */
export function providerConformance(label: string, open: () => ConformanceProvider): void {
  describe(`provider conformance: ${label}`, () => {
    // Why: a name that isn't an absolute path would start another program in another folder.
    test("the program is found by its absolute path, and only where it is installed", () => {
      const { connector, env } = open();
      expect(connector.id).toMatch(/^[a-z][a-z0-9_-]{0,63}$/);
      if (!(connector.title && connector.install && connector.signIn)) expect.unreachable();
      if (!isAbsolute(connector.find(env) ?? "")) expect.unreachable();
      expect(connector.find({ PATH: "/nonexistent" })).toBe(undefined);
    });
    // Why: a draw between two entries of one model would be no draw.
    test("each model is named once and complete", async () => {
      const { connector, env } = open();
      const models = await connector.models(connector.find(env) ?? "", new AbortController().signal);
      if (!(models.length > 0)) expect.unreachable();
      expect(new Set(models.map(({ model }) => model)).size).toBe(models.length);
      for (const { model, effort, description } of models) if (!(model && effort && description)) expect.unreachable();
    });
    // Why: a program that can't work must stay out of the pool, and its user has to learn why.
    test("a signed-out program names no model and says why", async () => {
      const { connector, env, signOut } = open();
      signOut();
      await expect(connector.models(connector.find(env) ?? "", new AbortController().signal)).rejects.toThrow(
        expect.toSatisfy((error) => error instanceof RuntimeFault && error.errorClass === "auth"),
      );
    });
    // Why: only a complete answer can influence the look before review.
    test("a short question requires a successful exit", async () => {
      const { connector, env, failQuestion } = open();
      const ask = connector.ask?.bind(connector);
      if (!ask && !failQuestion) return;
      if (!(ask && failQuestion)) expect.unreachable();
      const path = connector.find(env) ?? "";
      const question = { rules: "Answer briefly.", text: "Question for the model" };
      expect(await ask(path, question, 10_000, new AbortController().signal)).toBe("answer");
      failQuestion();
      expect(await ask(path, question, 10_000, new AbortController().signal)).toBe(undefined);
    });
    // Why: a provider with nothing left would get work that it can't do, and one that gave no answer would get none.
    test("the program says how much of its plan is left, and a signed-out one that it can't", async () => {
      const { connector, env, signOut } = open();
      const read = () => connector.quota(connector.find(env) ?? "", new AbortController().signal);
      const reading = await read();
      if (!(reading.variant === "observed" && reading.windows.length > 0)) expect.unreachable();
      signOut();
      if ((await read()).variant !== "unavailable") expect.unreachable();
    });
  });
}

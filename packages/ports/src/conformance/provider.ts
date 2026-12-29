import assert from "node:assert/strict";
import { isAbsolute } from "node:path";
import { type ProviderConnector, RuntimeFault } from "../worker-runtime/index.ts";

/** A provider under test, with a stand-in for its program. */
export interface ConformanceProvider {
  readonly connector: ProviderConnector<unknown>;
  /** An environment in which `find` sees the program. */
  readonly env: Readonly<Record<string, string>>;
  /** From now on the program is signed out. Until then it says how much of its plan is left. */
  signOut(): void;
  /** Makes the stand-in fail on a short question. */
  failQuestion?(): void;
}

export const providerCases = (open: () => ConformanceProvider) => [
  {
    // Why: a name that isn't an absolute path would start another program in another folder.
    name: "the program is found by its absolute path, and only where it is installed",
    run() {
      const { connector, env } = open();
      assert.match(connector.id, /^[a-z][a-z0-9_-]{0,63}$/);
      assert(connector.title && connector.install && connector.signIn);
      assert(isAbsolute(connector.find(env) ?? ""));
      assert.equal(connector.find({ PATH: "/nonexistent" }), undefined);
    },
  },
  {
    // Why: a draw between two entries of one model would be no draw.
    name: "each model is named once and complete",
    unchecked: "models",
    async run() {
      const { connector, env } = open();
      const models = await connector.models(connector.find(env) ?? "", new AbortController().signal);
      assert(models.length > 0);
      assert.equal(new Set(models.map(({ model }) => model)).size, models.length);
      for (const { model, effort, description } of models) assert(model && effort && description);
    },
  },
  {
    // Why: a program that can't work must stay out of the pool, and its user has to learn why.
    name: "a signed-out program names no model and says why",
    unchecked: "signed out",
    async run() {
      const { connector, env, signOut } = open();
      signOut();
      await assert.rejects(
        connector.models(connector.find(env) ?? "", new AbortController().signal),
        (error) => error instanceof RuntimeFault && error.errorClass === "auth",
      );
    },
  },
  {
    // Why: only a complete answer can influence the look before review.
    name: "a short question requires a successful exit",
    async run() {
      const { connector, env, failQuestion } = open();
      const ask = connector.ask?.bind(connector);
      if (!ask && !failQuestion) return;
      assert(ask && failQuestion);
      const path = connector.find(env) ?? "";
      const question = { rules: "Answer briefly.", text: "Question for the model" };
      assert.equal(await ask(path, question, 10_000, new AbortController().signal), "answer");
      failQuestion();
      assert.equal(await ask(path, question, 10_000, new AbortController().signal), undefined);
    },
  },
  {
    // Why: a provider with nothing left would get work that it can't do, and one that gave no answer would get none.
    name: "the program says how much of its plan is left, and a signed-out one that it can't",
    unchecked: "quota",
    async run() {
      const { connector, env, signOut } = open();
      const read = () => connector.quota(connector.find(env) ?? "", new AbortController().signal);
      const reading = await read();
      assert(reading.variant === "observed" && reading.windows.length > 0);
      signOut();
      assert.equal((await read()).variant, "unavailable");
    },
  },
];

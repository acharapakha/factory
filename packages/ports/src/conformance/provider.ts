import { isAbsolute } from "node:path";
import { types } from "node:util";
import { type ProviderConnector, RuntimeFault } from "../worker-runtime/index.ts";
import { compare, mismatch } from "./failure.ts";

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
      const idPattern = /^[a-z][a-z0-9_-]{0,63}$/;
      if (typeof connector.id !== "string") mismatch("connector ID", idPattern, connector.id, "matching ");
      compare(idPattern, "test", connector.id, "connector ID");
      const { title, install, signIn } = connector;
      if (!(title && install && signIn))
        mismatch("connector metadata", "a title, install and sign-in instructions", { title, install, signIn });
      const path = connector.find(env);
      if (!isAbsolute(path ?? "")) mismatch("installed program", "an absolute path", path);
      compare(connector.find({ PATH: "/nonexistent" }), "same", undefined, "program absent from PATH");
    },
  },
  {
    // Why: a draw between two entries of one model would be no draw.
    name: "each model is named once and complete",
    unchecked: "models",
    async run() {
      const { connector, env } = open();
      const models = await connector.models(connector.find(env) ?? "", new AbortController().signal);
      compare(models.length, ">", 0, "number of models");
      compare(new Set(models.map(({ model }) => model)).size, "same", models.length, "number of distinct models");
      for (const { model, effort, description } of models) {
        if (!(model && effort && description))
          mismatch("model metadata", "a name, effort and description", { model, effort, description });
      }
    },
  },
  {
    // Why: a program that can't work must stay out of the pool, and its user has to learn why.
    name: "a signed-out program names no model and says why",
    unchecked: "signed out",
    async run() {
      const { connector, env, signOut } = open();
      signOut();
      const signedOut: unknown = connector.models(connector.find(env) ?? "", new AbortController().signal);
      const expected = "a rejection with an auth RuntimeFault";
      if (
        !types.isPromise(signedOut) &&
        (!signedOut ||
          typeof signedOut !== "object" ||
          !("then" in signedOut) ||
          typeof signedOut.then !== "function" ||
          !("catch" in signedOut) ||
          typeof signedOut.catch !== "function")
      )
        mismatch("models after sign-out", expected, signedOut);
      let models: unknown;
      try {
        models = await signedOut;
      } catch (error) {
        if (!(error instanceof RuntimeFault && error.errorClass === "auth"))
          mismatch("models after sign-out", expected, error);
        return;
      }
      mismatch("models after sign-out", expected, models);
    },
  },
  {
    // Why: only a complete answer can influence the look before review.
    name: "a short question requires a successful exit",
    async run() {
      const { connector, env, failQuestion } = open();
      const ask = connector.ask?.bind(connector);
      if (!ask && !failQuestion) return;
      if (!ask) mismatch("connector.ask", "a function", ask);
      if (!failQuestion)
        mismatch("the stand-in in conformance.ts lacks the function failQuestion", "a function", failQuestion);
      const path = connector.find(env) ?? "";
      const question = { rules: "Answer briefly.", text: "Question for the model" };
      compare(await ask(path, question, 10_000, new AbortController().signal), "same", "answer", "successful exit");
      failQuestion();
      compare(await ask(path, question, 10_000, new AbortController().signal), "same", undefined, "failed exit");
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
      if (!(reading.variant === "observed" && reading.windows.length > 0))
        mismatch("quota before sign-out", "an observed quota with windows", reading);
      signOut();
      compare((await read()).variant, "same", "unavailable", "quota after sign-out");
    },
  },
];

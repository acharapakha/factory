import assert from "node:assert/strict";
import { test } from "node:test";
import { findModels, PROVIDERS } from "@acharapakha/factory-connectors/providers";
import { type PoolModel, type ProviderConnector, RuntimeFault } from "@acharapakha/factory-ports/worker-runtime";

const model: PoolModel = {
  model: "m-1",
  effort: "low",
  tier: "fast",
  strengths: [],
  description: "A model",
  beyondPlan: false,
};
const provider = (id: string, models: ProviderConnector["models"]) => ({
  id,
  title: id,
  install: "",
  signIn: "",
  find: () => `/bin/${id}`,
  models,
  quota: async () => ({ variant: "unavailable" }) as const,
  open: undefined,
});

test("each provider has an ID of its own", () => {
  assert.equal(new Set(PROVIDERS.map(({ id }) => id)).size, PROVIDERS.length);
});

// Why: one broken program must not stop the others, and its answer may hold private text.
test("a provider that can't work is left out with one line, and the others still count", async (t) => {
  const lines: string[] = [];
  const found = await findModels({
    env: {},
    signal: t.signal,
    report: (line) => lines.push(line),
    providers: [
      provider("own", async () => [model]),
      { ...provider("absent", async () => [model]), find: () => undefined },
      provider("signed-out", () => Promise.reject(new RuntimeFault("auth", "login_missing"))),
      provider("broken", () => Promise.reject(new Error("private text"))),
      provider("empty", async () => []),
    ],
  });
  assert.deepEqual(found, [{ id: "own", title: "own", program: "/bin/own", models: [model] }]);
  assert.deepEqual(lines.toSorted(), [
    "broken takes no work: no_answer.",
    "empty takes no work: it offers no model that the factory knows.",
    "signed-out takes no work: it isn't signed in.",
  ]);
});

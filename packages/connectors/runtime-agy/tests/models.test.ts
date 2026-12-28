import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { agyProvider } from "@acharapakha/factory-connectors/runtime-agy";
import { providerConformance } from "@acharapakha/factory-ports/worker-runtime/conformance";
import { install } from "./fake.ts";

const LIST = `Fetching available models...
gemini-4-neon-low\tNeon (Low)
gemini-4-neon-high\tNeon (High)
gemini-4-carbon-medium\tCarbon (Medium)
gemini-4-hydrogen-low\tHydrogen (Low)
claude-carbon-medium\tAnother maker's model
`;

function installed(t: TestContext) {
  const fake = install();
  t.after(() => fake.dispose());
  fake.set({ models: LIST });
  return { connector: agyProvider, env: { PATH: fake.root }, signOut: () => fake.set({ models: undefined }) };
}

providerConformance("agy", installed);

// Why: the same maker's model could otherwise review its own work under another provider's name.
test("only the program's Gemini models are named, each at the effort in its name", async (t) => {
  const { env } = installed(t);
  const models = await agyProvider.models(agyProvider.find(env) ?? "", t.signal);
  assert.deepEqual(
    models.map(({ model, effort, tier }) => [model, effort, tier]),
    [
      ["gemini-4-neon-high", "high", "deep"],
      ["gemini-4-carbon-medium", "medium", "strong"],
      ["gemini-4-hydrogen-low", "low", "fast"],
    ],
  );
});

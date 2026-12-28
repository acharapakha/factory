import assert from "node:assert/strict";
import { chmodSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { findCodexReviewer } from "../src/index.ts";
import { install, MODEL } from "./fake.ts";

const model = { ...MODEL, visibility: "list", priority: 4, supported_reasoning_levels: [{ effort: "medium" }] };

test("only a plan can review, with the first visible model that can run closed", async (t) => {
  const fake = install();
  t.after(() => fake.dispose());
  const program = join(fake.root, "bin/codex");
  const read = () => findCodexReviewer({ program });
  const account = { type: "chatgpt" };
  fake.set({
    account,
    models: {
      models: [
        { ...model, slug: "later", priority: 6 },
        { ...model, slug: "hidden", visibility: "hide", priority: 1 },
        { ...model, slug: "open", tool_mode: "shell", priority: 2 },
        { ...model, slug: "low", supported_reasoning_levels: [{ effort: "low" }], priority: 3 },
        model,
      ],
    },
  });
  const ready = { state: "ready", model: model.slug, effort: "medium" };
  assert.deepEqual(await read(), ready);
  assert.deepEqual(fake.launches(), []);
  for (const other of [null, { type: "apiKey" }, { type: "gcp" }, { type: "amazonBedrock" }]) {
    fake.set({ account: other });
    assert.deepEqual(await read(), { state: "signed_out" });
  }
  fake.set({ account, models: { models: [] } });
  assert.deepEqual(await read(), { state: "no_model" });
  fake.set({ models: { models: [model] } });
  const home = join(fake.home, ".codex");
  chmodSync(home, 0o777);
  assert.deepEqual(await read(), { state: "unknown" });
});

test("silence and broken answers reveal nothing and cannot establish sign-out", async (t) => {
  const fake = install();
  t.after(() => fake.dispose());
  const program = join(fake.root, "bin/codex");
  fake.set({ account: { type: "chatgpt" }, models: { models: [model] }, scenario: "silent" });
  assert.deepEqual(await findCodexReviewer({ program, askTimeoutMs: 1200 }), { state: "unknown" });
  chmodSync(program, 0o777);
  const started = fake.allLaunches().length;
  assert.deepEqual(await findCodexReviewer({ program }), { state: "unknown" });
  assert.equal(fake.allLaunches().length, started);
  chmodSync(program, 0o700);
  fake.set({ account: { type: "unknown" }, scenario: "completed" });
  assert.deepEqual(await findCodexReviewer({ program }), { state: "unknown" });
});

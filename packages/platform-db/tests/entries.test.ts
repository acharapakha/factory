import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as root from "../src/index.ts";
import * as migrate from "../src/migrate.ts";

// A transaction still accepts SQL as text. One new export would give every importer the rights of factory_app.
test("no package entry opens a transaction", () => {
  const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.deepEqual(manifest.exports, { ".": "./src/index.ts", "./migrate": "./src/migrate.ts" });
  assert.deepEqual(Object.keys(root), ["readiness"]);
  assert.deepEqual(Object.keys(migrate), ["migrationPlan"]);
});

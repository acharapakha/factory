import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import * as root from "../src/index.ts";
import * as migrate from "../src/migrate.ts";

// Callers get repository functions. An exported transaction would let them combine statements unreviewed.
test("no package entry opens a transaction", () => {
  const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.deepEqual(manifest.exports, { ".": "./src/index.ts", "./migrate": "./src/migrate.ts" });
  assert.deepEqual(Object.keys(root), [
    "acceptCommand",
    "admitCapacitySlot",
    "listCitations",
    "listPositions",
    "listUsageEntries",
    "openRepositories",
    "readCapacityPools",
    "readItem",
    "readItemManifest",
    "readLedger",
    "readQuotaState",
    "readRuntimeProfile",
    "readSettingsLayer",
    "readStageOutputs",
    "readStageRuntime",
    "readiness",
    "recordActivity",
    "recordCapacityPool",
    "recordCitation",
    "recordItemManifest",
    "recordItemTransition",
    "recordQuotaObservation",
    "recordRuntimeRelease",
    "recordSettingsLayer",
    "recordSnapshot",
    "recordStageRuntime",
    "recordUsageEntry",
    "releaseCapacitySlot",
    "revokeRuntimeRelease",
  ]);
  assert.deepEqual(Object.keys(migrate), ["migrationPlan"]);
});

// Loading a new declaration outside the reviewed modules would bypass the closed list.
test("only statement modules declare SQL and only the live suite uses the proof hook", () => {
  const base = new URL("../", import.meta.url);
  const declarations: string[] = [];
  for (const path of ["src", "tests"].flatMap((dir) =>
    readdirSync(new URL(dir, base), { recursive: true }).map((name) => `${dir}/${name}`),
  )) {
    if (!path.endsWith(".ts") || path === "tests/entries.test.ts") continue;
    const source = readFileSync(new URL(path, base), "utf8");
    if (/["'][^"']*\/declare\.ts["']/.test(source)) {
      assert.match(
        path,
        /^src\/statements\/(core|delivery|evidence|settings|items|citations|ledger|releases|capacity)\.ts$/,
      );
      declarations.push(path);
    }
    if (source.replace(/export \{[^}]*\} from "\.\/declare\.ts";/g, "").includes("declareForLiveProofOnly"))
      assert.ok(["src/statements/declare.ts", "tests/postgres.ts"].includes(path), path);
  }
  assert.ok(declarations.includes("src/statements/core.ts"));
});

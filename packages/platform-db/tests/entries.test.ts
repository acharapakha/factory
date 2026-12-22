import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import * as root from "../src/index.ts";
import * as migrate from "../src/migrate.ts";
import * as provision from "../src/provision.ts";

// Callers get repository functions. An exported transaction would let them combine statements unreviewed.
test("no package entry opens a transaction", () => {
  const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.deepEqual(manifest.exports, {
    ".": "./src/index.ts",
    "./migrate": "./src/migrate.ts",
    "./provision": "./src/provision.ts",
  });
  assert.deepEqual(Object.keys(root), [
    "ProvisionError",
    "abandonTurn",
    "acceptCommand",
    "admitCapacitySlot",
    "bindBatch",
    "bindRunToken",
    "commitTurn",
    "fenceAttempt",
    "lastingFailure",
    "listCitations",
    "listPositions",
    "openRepositories",
    "readActiveRelease",
    "readBinding",
    "readCapacityPools",
    "readChangeSummary",
    "readItem",
    "readItemManifest",
    "readLaunchContent",
    "readLedger",
    "readProjectSetup",
    "readRuntimeProfile",
    "readRuntimeRelease",
    "readSettingsLayer",
    "readStageOutputs",
    "readStageRuntime",
    "readTurn",
    "readiness",
    "recordActivity",
    "recordAssembly",
    "recordCapacityPool",
    "recordChangeSummary",
    "recordCitation",
    "recordItemManifest",
    "recordItemTransition",
    "recordRunTransition",
    "recordRuntimeRelease",
    "recordSettingsLayer",
    "recordSnapshot",
    "recordStageRuntime",
    "recordTranscript",
    "releaseCapacitySlot",
    "reserveTurn",
    "revokeRuntimeRelease",
    "stageMessage",
  ]);
  assert.deepEqual(Object.keys(migrate), ["migrationPlan"]);
  assert.deepEqual(Object.keys(provision), ["openDirectory", "openSetupRepositories"]);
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
      assert.match(path, /^src\/statements\/[a-z-]+\.ts$/);
      declarations.push(path);
    }
    if (source.replace(/export \{[^}]*\} from "\.\/declare\.ts";/g, "").includes("declareForLiveProofOnly"))
      assert.ok(["src/statements/declare.ts", "tests/postgres.ts"].includes(path), path);
  }
  assert.ok(declarations.includes("src/statements/core.ts"));
});

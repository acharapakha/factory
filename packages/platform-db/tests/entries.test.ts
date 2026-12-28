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
    // Test support. The boundary check refuses it in production code.
    "./live-run": "./tests/live-run.ts",
    "./migrate": "./src/migrate.ts",
    "./provision": "./src/provision.ts",
  });
  assert.deepEqual(Object.keys(root), [
    "DUPLICATE_START",
    "OPEN_ITEM",
    "ProvisionError",
    "START_NOT_DELIVERED",
    "StorageError",
    "StorageRefusal",
    "TransactionError",
    "WORK_TYPE_MISMATCH",
    "WORK_TYPE_RELEASE_MISMATCH",
    "abandonTurn",
    "acceptCommand",
    "acceptCommandAfter",
    "admitCapacitySlot",
    "advanceTrackerUpdate",
    "bindBatch",
    "bindRunToken",
    "changeAdmission",
    "checkRunTokenBinding",
    "commitTurn",
    "countUnreadMail",
    "declineCommand",
    "effectTransaction",
    "endDeliveryWait",
    "fenceAttempt",
    "hasOpenItems",
    "isOwner",
    "isProjectActive",
    "keepReady",
    "keepShipRecord",
    "listApprovals",
    "listCitations",
    "listOpenApprovals",
    "listPositions",
    "listRelayProblems",
    "listStageTurns",
    "openRepositories",
    "ownerStep",
    "pollRelay",
    "postRemark",
    "presentObjective",
    "readActiveRelease",
    "readAdmission",
    "readApproval",
    "readApprovalChallenge",
    "readApprovalResult",
    "readBinding",
    "readCapacityPools",
    "readChangeSummary",
    "readCommit",
    "readCommittedTurn",
    "readConversation",
    "readDeliveredCommand",
    "readEffect",
    "readEndedRuns",
    "readHumanStep",
    "readIntake",
    "readItem",
    "readItemIntake",
    "readItemManifest",
    "readLaunchBinding",
    "readLaunchContent",
    "readLedger",
    "readMailbox",
    "readOpenIntake",
    "readPresentation",
    "readProjectSetup",
    "readProjectStatus",
    "readQuotaAccount",
    "readReceipt",
    "readReleaseReceipt",
    "readReservation",
    "readRunAdmission",
    "readRunEvidence",
    "readRunItem",
    "readRunSettings",
    "readRunState",
    "readRunTransition",
    "readRuntimeProfile",
    "readRuntimeRelease",
    "readSettingsHistory",
    "readSettingsLayer",
    "readStageOutputs",
    "readStageRuntime",
    "readTogether",
    "readTrackerVersion",
    "readTurn",
    "readTurnOrigin",
    "readTurnSeal",
    "readTurnSources",
    "readWork",
    "readWorkPath",
    "readiness",
    "readsAsOwner",
    "reconcileTrackerUpdates",
    "recordActivity",
    "recordAdmission",
    "recordApproval",
    "recordAssembly",
    "recordCapacityPool",
    "recordCheckpoint",
    "recordCitation",
    "recordDelegationDecision",
    "recordDelegationEnd",
    "recordHumanStep",
    "recordIndexedDelegation",
    "recordItemManifest",
    "recordItemText",
    "recordItemTransition",
    "recordQuotaActivity",
    "recordReproduction",
    "recordRunEvidence",
    "recordRunOutline",
    "recordRunTransition",
    "recordRuntimeRelease",
    "recordSettingsLayer",
    "recordSnapshot",
    "recordStageFinal",
    "recordStageRuntime",
    "recordTranscript",
    "recordTurnAdmission",
    "recordTurnObjective",
    "recordTurnTiming",
    "recordTurnUsage",
    "recordWorkInterval",
    "recoverStageTurns",
    "redirectDelivery",
    "relayOnce",
    "releaseCapacitySlot",
    "replayCommand",
    "reserveTurn",
    "revokeRuntimeRelease",
    "scanMailbox",
    "settleTrackerUpdates",
    "stageDelegation",
    "stageMessage",
    "startDeliveryWait",
    "stepUpStore",
    "submitDirection",
    "submitHumanReport",
    "submitIntake",
    "takeStageTurn",
    "withheld",
    "writerTalk",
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

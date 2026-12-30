import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import * as root from "../src/index.ts";
import * as migrate from "../src/migrate.ts";
import * as provision from "../src/provision.ts";
import * as controlMemory from "../src/test-support/control-memory-store.ts";
import * as startedServiceStore from "../src/test-support/started-service-store.ts";

describe("entries", () => {
  // Callers get repository functions. An exported transaction would let them combine statements unreviewed.
  it("no package entry opens a transaction", () => {
    const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
    expect(manifest.exports).toStrictEqual({
      ".": "./src/index.ts",
      "./control-memory": "./src/test-support/control-memory-store.ts",
      // Test support. The boundary check refuses it in production code.
      "./live-run": "./tests/live-run.ts",
      "./migrate": "./src/migrate.ts",
      "./provision": "./src/provision.ts",
      "./started-service-store": "./src/test-support/started-service-store.ts",
    });
    expect(Object.keys(root)).toStrictEqual([
      "DUPLICATE_START",
      "OPEN_ITEM",
      "ProvisionError",
      "REPAIR_SOURCE",
      "RETRO_SOURCE",
      "START_NOT_DELIVERED",
      "SUGGESTION_SOURCE",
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
      "answerAsk",
      "answerSuggestion",
      "bindBatch",
      "bindRunToken",
      "carriedApproval",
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
      "noteSetupFile",
      "openRepositories",
      "ownerStep",
      "pollRelay",
      "postRemark",
      "presentObjective",
      "readActiveRelease",
      "readAdmission",
      "readAfterStarts",
      "readAgentRecords",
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
      "readPlanAnswer",
      "readPresentation",
      "readProjectSetup",
      "readProjectStatus",
      "readQuotaAccount",
      "readReceipt",
      "readReleaseReceipt",
      "readRepairSource",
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
      "readSetupDenials",
      "readStageOutputs",
      "readStageRuntime",
      "readTicketReturns",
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
      "releaseLostAgent",
      "replayCommand",
      "reserveTurn",
      "resolveOwnerWait",
      "reviewDigest",
      "revokeRuntimeRelease",
      "scanMailbox",
      "settleTrackerUpdates",
      "stageDelegation",
      "stageMessage",
      "stageQuestion",
      "startDeliveryWait",
      "stepUpStore",
      "submitDirection",
      "submitHumanReport",
      "submitIntake",
      "submitRepair",
      "takeOverWork",
      "takeStageTurn",
      "ticketChatStore",
      "withheld",
      "writerTalk",
    ]);
    expect(Object.keys(controlMemory)).toStrictEqual(["ControlMemory"]);
    expect(Object.keys(migrate)).toStrictEqual(["migrationPlan"]);
    expect(Object.keys(provision)).toStrictEqual(["openDirectory", "openSetupRepositories"]);
    expect(Object.keys(startedServiceStore)).toStrictEqual([
      "ItemStartStore",
      "memoryRepositories",
      "openMemoryProject",
    ]);
  });

  // Loading a new declaration outside the reviewed modules would bypass the closed list.
  it("only statement modules declare SQL and only the live suite uses the proof hook", () => {
    const base = new URL("../", import.meta.url);
    const declarations: string[] = [];
    for (const path of ["src", "tests"].flatMap((dir) =>
      readdirSync(new URL(dir, base), { recursive: true }).map((name) => `${dir}/${name}`),
    )) {
      if (!path.endsWith(".ts") || path === "tests/entries.test.ts") continue;
      const source = readFileSync(new URL(path, base), "utf8");
      if (/["'][^"']*\/declare\.ts["']/.test(source)) {
        expect(path).toMatch(/^src\/statements\/[a-z-]+\.ts$/);
        declarations.push(path);
      }
      if (source.replace(/export \{[^}]*\} from "\.\/declare\.ts";/g, "").includes("declareForLiveProofOnly"))
        expect(["src/statements/declare.ts", "tests/postgres.ts"].includes(path), path).toBeTruthy();
    }
    expect(declarations.includes("src/statements/core.ts")).toBeTruthy();
  });
});

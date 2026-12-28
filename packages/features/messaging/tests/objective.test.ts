import { execFileSync } from "node:child_process";
import { test } from "node:test";

test("a publication protects the writer's commit after an owner return or a review finding", () => {
  execFileSync(process.execPath, ["--experimental-test-module-mocks", "--input-type=module", "-"], {
    cwd: import.meta.dirname,
    input: `
      import assert from "node:assert/strict";
      import { mock } from "node:test";
      import * as db from "@acharapakha/factory-platform-db";
      import { aFence, aLogicalTurn } from "@acharapakha/factory-testkit";
      const logicalTurn = aLogicalTurn();
      let source, objective;
      mock.module("@acharapakha/factory-platform-db", { exports: {
        ...db,
        readTurnSources: async () => source,
        recordTurnObjective: async (_, request, content, derive, save) => {
          await save();
          return { variant: "objective_only", logicalTurn, batchId: "batch", objectiveRef: "work", possiblySeen: false, refused: [] };
        },
      } });
      const { messagingActivities } = await import("../src/activities/index.ts");
      const files = {
        get: async () => ({ ok: true, value: Buffer.from("work") }),
        put: async (_, bytes) => {
          objective = JSON.parse(bytes).objective;
          return { ok: true };
        },
      };
      const bind = messagingActivities({ context: logicalTurn, files })["messaging.bindBatch.v1"];
      const labels = { untrusted: false, uSources: [], sensitive: false, sSources: [] };
      const ticket = { mediaKind: "ticket_objective", labels, provenanceRef: "ticket" };
      const finding = { mediaKind: "stage_finding", sourceObjectId: logicalTurn.assignmentId, labels, provenanceRef: "review" };
      const note = { citationId: "note", kind: "owner_verbatim", text: "Try again", labels };
      for (const owner of [true, false]) {
        for (const [published, reviewing] of [[true, false], [true, true], [false, false]]) {
          source = {
            evidence: { run: logicalTurn, item: { route: [] }, labels, citations: [note], artifacts: owner ? [ticket] : [ticket, finding] },
            earlierPasses: 1, published, reviewing, remarks: [], deliveries: [],
            sentBack: owner ? [{ citationRef: "note" }] : [],
            returns: owner ? [{ kind: "sent_back", number: 1 }] : [],
          };
          objective = undefined;
          await bind({ logicalTurn, fence: aFence() });
          assert.equal(objective.includes("Make a new commit on top of HEAD. Never amend a pushed commit."), published && !reviewing);
        }
      }
    `,
  });
});

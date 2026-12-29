import { describe, expect, it } from "bun:test";
import { type AutomaticReturnRequest, validateItemId } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import type { Reads } from "@acharapakha/factory-platform-db";
import { ciReturns } from "../src/bindings/ci-return.ts";
import { ids, service } from "./fixtures.ts";
import { database } from "./reads.ts";
import { change } from "./shipping-fixture.ts";

describe("ci return", () => {
  // A merge queue's check ran against its own first parent.
  it("a failed job is compared with the commit before the one that was tested", async () => {
    const repo = { owner: "octo", name: "widget" };
    const itemId = "item";
    if (!validateItemId(itemId)) return expect.unreachable();
    const request: AutomaticReturnRequest = {
      projectId: ids.projectId,
      itemId,
      stageId: "ship",
      traversalId: "ship",
      approvalId: "approved",
      requestId: "request",
      operationId: "operation",
      dispatchAttemptId: "try",
    };
    let headSha = change.headRevision;
    const group = "c".repeat(40);
    let parent: string | null = "d".repeat(40);
    const compared: Array<[string, string]> = [];
    const returns = ciReturns(
      {
        context: { projectId: ids.projectId },
        service,
        files: { put: async () => expect.unreachable() },
        host: {
          firstParent: async (place, sha) => {
            expect([place, sha]).toEqual([repo, group]);
            return parent;
          },
          readCheckEvidence: async (input) => {
            compared.push([input.headSha, input.baseSha]);
            return { kind: "unavailable", reason: "base_unknown" };
          },
        },
        repository: { repoId: "repo", place: { repo }, baseRef: "main", connectorInstanceId: "host" },
      },
      async () => ({ ...change, assignmentId: ids.assignmentId }),
      {
        readTogether: <T>(_: unknown, work: (read: Reads) => Promise<T>) =>
          work(database({ effect: async () => null, item: async () => null, shipRecords: async () => [] })),
        readFailedMerge: () => ({
          repo,
          baseBranch: "main",
          branch: "factory/item",
          headRevision: change.headRevision,
          baseRevision: change.baseRevision,
          prNumber: 1,
          representationDigest: digest("pr"),
          checks: { headSha, overall: "failed", entries: [] },
          publicVisibility: true,
          observedAt: "2026-01-01T00:00:00.000Z",
        }),
      },
    );
    const read = async () => {
      const prepared = await returns.prepare(request);
      if (typeof prepared === "string") return expect.unreachable(prepared);
      return prepared.readLog();
    };
    await read();
    headSha = group;
    await read();
    expect(compared).toEqual([
      [change.headRevision, change.baseRevision],
      [group, "d".repeat(40)],
    ]);
    parent = null;
    await expect(read()).rejects.toThrow(/can't be read now/);
  });
});

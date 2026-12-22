import assert from "node:assert/strict";
import { test } from "node:test";
import { buildTelemetryRemediationRecord as record } from "../src/index.ts";

const detectedAt = "2026-01-30T00:00:00.000Z";
const traceIds = ["a".repeat(32)];
const streamIds = ["worker-1"];
const incident = { detectedAt, traceIds, streamIds };

// Success needs positive confirmation for each affected destination.
test("verified deletion and purge identify exactly the copies handled", async () => {
  const seen: string[][] = [];
  const verify = async (ids: readonly string[]) => {
    seen.push([...ids]);
    return true;
  };
  assert.deepEqual(await record({ ...incident, backendDelete: verify, rotateAndPurge: verify }), {
    traces: { traceIds, outcome: "deleted" },
    logs: { streamIds, outcome: "rotated_and_purged" },
    requiresDisclosure: false,
  });
  assert.deepEqual(seen, [traceIds, streamIds]);
});

// Without backend support an incident stays disclosable until its residual copies are accounted for.
test("unsupported deletion records retention and unsupported purge records residual logs", async () => {
  assert.deepEqual(await record(incident), {
    traces: { traceIds, outcome: "expires_at", expiresAt: "2026-02-06T00:00:00.000Z" },
    logs: { streamIds, outcome: "unremediable_recorded", errorCode: "purge_unsupported" },
    requiresDisclosure: true,
  });
});

// Never persist a backend error message, or skip log handling because trace deletion threw.
test("failed deletion uses configured retention and an unverified purge fails closed", async () => {
  assert.deepEqual(
    await record({
      ...incident,
      traceRetentionMs: 1000,
      backendDelete: async () => {
        throw Error("private prose");
      },
      rotateAndPurge: async () => false,
    }),
    {
      traces: {
        traceIds,
        outcome: "delete_failed_disclosed",
        expiresAt: "2026-01-30T00:00:01.000Z",
        errorCode: "delete_failed",
      },
      logs: { streamIds, outcome: "unremediable_recorded", errorCode: "purge_failed" },
      requiresDisclosure: true,
    },
  );
});

// No side effects on a partially invalid request.
test("rejects malformed copy references before deletion", async () => {
  let called = false;
  await assert.rejects(
    record({
      ...incident,
      streamIds: ["private text"],
      backendDelete: async () => {
        called = true;
        return true;
      },
    }),
    /invalid/,
  );
  assert.equal(called, false);
});

import { describe, expect, it } from "bun:test";
import { buildTelemetryRemediationRecord as record } from "@acharapakha/factory-platform/otel";

const detectedAt = "2026-01-30T00:00:00.000Z";
const traceIds = ["a".repeat(32)];
const streamIds = ["worker-1"];
const incident = { detectedAt, traceIds, streamIds };

describe("remediation", () => {
  // Success needs positive confirmation for each affected destination.
  it("verified deletion and purge identify exactly the copies handled", async () => {
    const seen: string[][] = [];
    const verify = async (ids: readonly string[]) => {
      seen.push([...ids]);
      return true;
    };
    expect(await record({ ...incident, backendDelete: verify, rotateAndPurge: verify })).toStrictEqual({
      traces: { traceIds, outcome: "deleted" },
      logs: { streamIds, outcome: "rotated_and_purged" },
      requiresDisclosure: false,
    });
    expect(seen).toStrictEqual([traceIds, streamIds]);
  });

  // Without backend support an incident stays disclosable until its residual copies are accounted for.
  it("unsupported deletion records retention and unsupported purge records residual logs", async () => {
    expect(await record(incident)).toStrictEqual({
      traces: { traceIds, outcome: "expires_at", expiresAt: "2026-02-06T00:00:00.000Z" },
      logs: { streamIds, outcome: "unremediable_recorded", errorCode: "purge_unsupported" },
      requiresDisclosure: true,
    });
  });

  // Never persist a backend error message, or skip log handling because trace deletion threw.
  it("failed deletion uses configured retention and an unverified purge fails closed", async () => {
    expect(
      await record({
        ...incident,
        traceRetentionMs: 1000,
        backendDelete: async () => {
          throw Error("private prose");
        },
        rotateAndPurge: async () => false,
      }),
    ).toStrictEqual({
      traces: {
        traceIds,
        outcome: "delete_failed_disclosed",
        expiresAt: "2026-01-30T00:00:01.000Z",
        errorCode: "delete_failed",
      },
      logs: { streamIds, outcome: "unremediable_recorded", errorCode: "purge_failed" },
      requiresDisclosure: true,
    });
  });

  // No side effects on a partially invalid request.
  it("rejects malformed copy references before deletion", async () => {
    let called = false;
    await expect(
      record({
        ...incident,
        streamIds: ["private text"],
        backendDelete: async () => {
          called = true;
          return true;
        },
      }),
    ).rejects.toThrow(/invalid/);
    expect(called).toBe(false);
  });
});

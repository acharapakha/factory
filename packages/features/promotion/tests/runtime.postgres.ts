import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { validateAssignmentId, validateItemId, validateWorkTypePackEntry } from "@acharapakha/factory-contracts";
import {
  openRepositories,
  recordRuntimeRelease,
  recordSnapshot,
  revokeRuntimeRelease,
} from "@acharapakha/factory-platform-db";
import { aRelease, resolveTestSettings } from "@acharapakha/factory-testkit";
import { liveProject } from "@acharapakha/factory-testkit/postgres";
import { parse } from "yaml";
import { promotionActivities } from "../src/activities/index.ts";

const now = "2026-01-01T00:00:00.000Z";
const type = (expected: string) => (error: unknown) =>
  error instanceof Error && "type" in error && error.type === expected && "nonRetryable" in error && error.nonRetryable;

describe("runtime", () => {
  let project: Awaited<ReturnType<typeof liveProject>>;
  let db: ReturnType<typeof openRepositories>;
  beforeEach(async () => {
    project = await liveProject("promotion");
    db = openRepositories(project.options);
  });
  afterEach(async () => {
    await db?.close();
  });

  // An open item must keep the release it started with, and a revoked one must stop it instead of parking it.
  it("an item and its stages keep one release until it is revoked", async () => {
    const { projectId, actor } = project;
    const scope = await db.resolveScope(actor, projectId);
    if (!scope.ok) expect.unreachable();
    const context = scope.value;
    const file = new URL("../../../packs/pack-ticket/work-types/ticket-first.yaml", import.meta.url);
    const entry: unknown = parse(readFileSync(file, "utf8"));
    if (!validateWorkTypePackEntry(entry)) expect.unreachable();
    const labels = { sensitive: false, untrusted: false, sSources: [], uSources: [] };
    let snapshots = 0;
    let big = false;
    const call = promotionActivities({
      context,
      bigReview: async () => big,
      workTypes: [{ packId: "ticket", entry }],
      snapshot(identity, request) {
        snapshots++;
        return recordSnapshot(
          context,
          { ...identity, machineId: "mac", resolvedAt: now, labels, provenanceRef: "settings" },
          request,
          resolveTestSettings,
        );
      },
    });
    const manifest = call["releases.resolveItemManifest.v1"];
    const runtime = call["releases.resolveRuntime.v1"];
    const itemId = "item";
    const assignmentId = "task";
    if (!(validateItemId(itemId) && validateAssignmentId(assignmentId))) expect.unreachable();
    const admission = {
      projectId,
      itemId,
      admissionId: "admission",
      workType: entry.definition.typeId,
      riskRef: "risk",
    };
    await expect(manifest(admission)).rejects.toMatchObject(type("EMPTY_ACTIVE_BINDING"));
    await recordRuntimeRelease(context, { workflowId: "setup", effectSeq: 0 }, aRelease());
    await expect(manifest({ ...admission, workType: "unknown" })).rejects.toMatchObject(type("invalid_request"));
    const item = await manifest(admission);
    if (item.pinnedRuntimeRef !== "runtime-first") expect.unreachable();
    expect(await manifest(admission)).toStrictEqual(item);

    const stage = { projectId, itemId, traversalId: "stage", itemManifestRef: item.manifestId };
    const entered = { ...stage, workflowId: "wi/item", effectSeq: 1, trigger: { variant: "stage_entered" } } as const;
    const session = (effectSeq: number) =>
      ({
        ...stage,
        workflowId: "run/one",
        effectSeq,
        trigger: { variant: "provision_session", assignmentId, sessionId: `session-${effectSeq}` },
      }) as const;
    const selected = await runtime(entered);
    if (!(selected.variant === "resolved")) expect.unreachable();
    if (selected.runtimeManifestRef !== "runtime-first") expect.unreachable();
    expect(await runtime(session(1))).toStrictEqual(selected);
    big = true;
    expect(await runtime(session(1))).toStrictEqual({ ...selected, bigChange: true });
    if (snapshots !== 1) expect.unreachable();

    const revocation = { releaseId: "first", reason: "unsafe", revokedAt: now };
    await revokeRuntimeRelease(context, { workflowId: "revoke", effectSeq: 0 }, revocation);
    await expect(runtime(session(2))).rejects.toMatchObject(type("runtime_revoked"));
    const next = "next";
    if (!validateItemId(next)) expect.unreachable();
    await expect(manifest({ ...admission, itemId: next, admissionId: "next" })).rejects.toMatchObject(
      type("runtime_revoked"),
    );
  });
});

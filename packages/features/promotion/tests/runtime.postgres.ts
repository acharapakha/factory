import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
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

// An open item must keep the release it started with, and a revoked one must stop it instead of parking it.
test("an item and its stages keep one release until it is revoked", async (t) => {
  const { projectId, actor, options } = await liveProject("promotion");
  const db = openRepositories(options);
  t.after(() => db.close());
  const scope = await db.resolveScope(actor, projectId);
  assert.ok(scope.ok);
  const context = scope.value;
  const file = new URL("../../../packs/pack-ticket/work-types/ticket-first.yaml", import.meta.url);
  const entry: unknown = parse(readFileSync(file, "utf8"));
  assert.ok(validateWorkTypePackEntry(entry));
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
  assert.ok(validateItemId(itemId) && validateAssignmentId(assignmentId));
  const admission = {
    projectId,
    itemId,
    admissionId: "admission",
    workType: entry.definition.typeId,
    riskRef: "risk",
  };
  await assert.rejects(manifest(admission), type("EMPTY_ACTIVE_BINDING"));
  await recordRuntimeRelease(context, { workflowId: "setup", effectSeq: 0 }, aRelease());
  await assert.rejects(manifest({ ...admission, workType: "unknown" }), type("invalid_request"));
  const item = await manifest(admission);
  assert.equal(item.pinnedRuntimeRef, "runtime-first");
  assert.deepEqual(await manifest(admission), item);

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
  assert.ok(selected.variant === "resolved");
  assert.equal(selected.runtimeManifestRef, "runtime-first");
  assert.deepEqual(await runtime(session(1)), selected);
  big = true;
  assert.deepEqual(await runtime(session(1)), { ...selected, bigChange: true });
  assert.equal(snapshots, 1);

  const revocation = { releaseId: "first", reason: "unsafe", revokedAt: now };
  await revokeRuntimeRelease(context, { workflowId: "revoke", effectSeq: 0 }, revocation);
  await assert.rejects(runtime(session(2)), type("runtime_revoked"));
  const next = "next";
  assert.ok(validateItemId(next));
  await assert.rejects(manifest({ ...admission, itemId: next, admissionId: "next" }), type("runtime_revoked"));
});

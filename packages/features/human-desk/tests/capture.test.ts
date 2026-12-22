import assert from "node:assert/strict";
import { test } from "node:test";
import { validateProjectId } from "@acharapakha/factory-contracts";
import { captureCitation } from "../src/activities/index.ts";

// The desk must honor the domain's refusals before storage checks the caller's authority.
test("capture refuses unauthenticated, secret and unlabelled text before persistence", async () => {
  const projectId = "project";
  assert.ok(validateProjectId(projectId));
  const actor = { kind: "human", actorId: "writer", instanceId: "local" } as const;
  const labels = { sensitive: false, untrusted: false, sSources: [], uSources: [] };
  const source = {
    producer: actor,
    labels,
    provenanceId: "owner",
    parentRefs: [],
    sourceKind: "owner",
    observedAt: "2026-01-01T00:00:00.000Z",
  };
  const input = {
    projectId,
    actor,
    labels,
    provenanceRef: "owner",
    receivedAt: source.observedAt,
    channel: "cli",
    citationId: "quote",
    kind: "owner_verbatim" as const,
    text: "First\r\nline",
    authenticatedOwnerChannel: true,
  };
  const capture = (patch: Partial<Parameters<typeof captureCitation>[2]>) =>
    captureCitation({ projectId }, { workflowId: "quotes", effectSeq: 1 }, { ...input, ...patch }, source);
  await assert.rejects(capture({ authenticatedOwnerChannel: false }), /channel_not_authenticated/);
  await assert.rejects(capture({ secretFindings: [{ ruleId: "private", location: "line" }] }), /secret_suspected/);
  await assert.rejects(capture({ kind: "quoted_third_party" }), /third_party_not_untrusted/);
  // Only an issued context may store the accepted citation.
  await assert.rejects(capture({}), /not_found/);
});

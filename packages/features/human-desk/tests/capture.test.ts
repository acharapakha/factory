import { describe, expect, it } from "bun:test";
import { validateProjectId } from "@acharapakha/factory-contracts";
import { captureCitation } from "../src/activities/index.ts";

describe("capture", () => {
  // The desk must honor the domain's refusals before storage checks the caller's authority.
  it("capture refuses unauthenticated, secret and unlabelled text before persistence", async () => {
    const projectId = "project";
    if (!validateProjectId(projectId)) expect.unreachable();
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
    await expect(capture({ authenticatedOwnerChannel: false })).rejects.toThrow(/channel_not_authenticated/);
    await expect(capture({ secretFindings: [{ ruleId: "private", location: "line" }] })).rejects.toThrow(
      /secret_suspected/,
    );
    await expect(capture({ kind: "quoted_third_party" })).rejects.toThrow(/third_party_not_untrusted/);
    // Only an issued context may store the accepted citation.
    await expect(capture({})).rejects.toThrow(/not_found/);
  });
});

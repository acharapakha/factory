import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";
import { readFileSync } from "node:fs";
import {
  type AssemblyRequest,
  type ItemId,
  validateItemId,
  validateLaunchContent,
  validateSettingsSnapshot,
} from "@acharapakha/factory-contracts";
import { digest, digestBytes } from "@acharapakha/factory-contracts/digest";
import { type AssemblyHost, recordAssembly } from "@acharapakha/factory-features/session/activities";
import { loadPacks } from "@acharapakha/factory-platform/packs";
import * as db from "@acharapakha/factory-platform-db";
import { aFence, aLogicalTurn, aRelease } from "@acharapakha/factory-testkit";

describe("an open ticket after a pack update", () => {
  afterEach(() => mock.restore());

  it("assembles its next session, using its stored work type when available", async () => {
    const { projectId, assignmentId } = aLogicalTurn();
    const id = "open-item";
    if (!validateItemId(id)) expect.unreachable();
    const itemId: ItemId = id;
    const { common, roles, workTypes, catalogue, shippedPacks } = await loadPacks();
    const workType = "ticket_without_validation";
    const original = workTypes.find(({ definition }) => definition.typeId === workType);
    if (!original) expect.unreachable();
    const installed = { ...original, description: "New instructions from the shipped pack." };
    const release = aRelease();
    const pack = release.manifest.components.find(
      ({ kind, family }) => kind === "work_type_pack" && family === "ticket",
    );
    const shipped = shippedPacks.find(({ packId }) => packId === "ticket");
    if (!pack || !shipped) expect.unreachable();
    pack.digest = shipped.digest;
    const updatedDigest = digest([shipped.digest, installed.description]);
    expect(updatedDigest).not.toBe(pack.digest);

    const stage = {
      projectId,
      itemId,
      traversalId: "stage",
      itemManifestRef: "item-manifest",
      runtimeManifestRef: release.manifest.manifestId,
      selectionRevision: 0,
      settingsSnapshotRef: "settings",
      compatibilityEvidenceRef: release.compatibilityEvidenceRef,
    };
    const { value: snapshot }: { value: unknown } = JSON.parse(
      readFileSync(
        new URL(
          "../../../packages/contracts/fixtures/valid/settings/SettingsSnapshot/machine-scoped.json",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    if (!validateSettingsSnapshot(snapshot)) expect.unreachable();
    const values: typeof snapshot.values = {
      ...snapshot.values,
      "user.model_profiles.{id}": {
        main: { provider: "claude", model: "model", effort: "high", modelClass: "coding" },
      },
      "project.bindings.{role}": {},
      "session.skills": [],
      "session.tools": [],
      "policy.hard_deny": [
        ...[common.commonSkills, original.workTypeSkills, ...roles.map(({ skills }) => skills)]
          .flat()
          .map((name) => `skill:${name}`),
        ...original.stageBindings.flatMap(({ skills }) => skills.map((name) => `skill:${name}`)),
        ...catalogue.map(({ name }) => `tool:${name}`),
      ],
    };
    let saved = true;
    const reads: Partial<db.Reads> = {
      item: async () => ({
        workType,
        route: [{ stageId: "implement", traversalId: stage.traversalId }],
        status: "running",
        manifestId: stage.itemManifestRef,
        depth: 0,
        cohort: { variant: "stable" },
        revision: 1,
        factRef: "fact",
        edges: [],
        links: [],
        endReason: null,
        ciWaitUntil: null,
      }),
      itemWorkType: async (_, name, fallback) => ({
        entry: saved ? original : fallback?.find(({ definition }) => definition.typeId === name),
        own: saved,
      }),
      settingsSnapshotByRef: async () => ({ ...snapshot, projectId, machineId: "host", values }),
      questionsHeld: async () => false,
    };
    spyOn(db, "readTogether").mockImplementation((_, read) => read(reads as db.Reads));
    spyOn(db, "readStageRuntime").mockResolvedValue(stage);
    spyOn(db, "readRuntimeRelease").mockResolvedValue({ ...release, revoked: false });
    spyOn(db, "recordActivity").mockImplementation(
      async (_, __, write) => (await write({} as Parameters<typeof write>[0])).result ?? null,
    );
    spyOn(db, "recordAssembly").mockImplementation(async (_, request, decision) => {
      if ("refused" in decision) return decision;
      const { projectId, assignmentId, sessionId, provider, fence } = request;
      return {
        projectId,
        assignmentId,
        sessionId,
        provider,
        ...fence,
        assemblyDigest: digest(decision.assembly as unknown as Parameters<typeof digest>[0]),
        launchContentDigest: digest(decision.content as unknown as Parameters<typeof digest>[0]),
        authorityCeilingRef: decision.assembly.authorityCeilingRef,
      };
    });

    const files = new Map<string, unknown>();
    const host: Omit<AssemblyHost, "packs"> = {
      context: { projectId },
      catalogue,
      servedTools: [],
      snapshot: async () => ({
        snapshotRef: {
          kind: "settings",
          id: stage.settingsSnapshotRef,
          schemaId: "snapshot",
          projectId,
          labels: { sensitive: false, untrusted: false, sSources: [], uSources: [] },
          provenanceRef: "settings",
        },
        snapshotHash: snapshot.snapshotHash,
        policyVersion: snapshot.policyVersion,
        layerRevisionRefs: [],
        effectiveScope: { projectId, machineId: "host" },
        values,
        provenance: snapshot.provenance,
      }),
      workspace: async () => undefined,
      reviewed: async () => undefined,
      artifacts: {
        async put(projectId, bytes, expected) {
          const digest = digestBytes(bytes);
          expect<string | undefined>(expected).toBe(digest);
          files.set(digest, JSON.parse(Buffer.from(bytes).toString()));
          return { ok: true, value: { projectId, digest, size: bytes.byteLength } };
        },
      },
    };
    const originalPacks = {
      common,
      roles,
      workTypes,
      digests: { core: release.manifest.components[1]?.digest, ticket: pack.digest },
    };
    const updatedPacks = {
      ...originalPacks,
      workTypes: [installed],
      digests: { ...originalPacks.digests, ticket: updatedDigest },
    };
    async function rules(packs: AssemblyHost["packs"], sessionId: string) {
      const request: AssemblyRequest = {
        projectId,
        itemId,
        assignmentId,
        sessionId,
        traversalId: stage.traversalId,
        selectionRevision: stage.selectionRevision,
        runtimeManifestRef: stage.runtimeManifestRef,
        provider: "claude",
        profileId: "main",
        fence: aFence({ attemptId: sessionId }),
        roleMode: "default",
        purpose: "standard",
      };
      const receipt = await recordAssembly({ ...host, packs }).run(request);
      if ("refused" in receipt) expect.unreachable(JSON.stringify(receipt));
      const content = files.get(receipt.launchContentDigest);
      if (!validateLaunchContent(content)) expect.unreachable();
      return content.rules;
    }
    const before = await rules(originalPacks, "earlier-session");
    expect(before).toContain(original.description);
    expect(await rules(updatedPacks, "next-session")).toBe(before);
    saved = false;
    expect(await rules(updatedPacks, "legacy-session")).toContain(installed.description);
  });
});

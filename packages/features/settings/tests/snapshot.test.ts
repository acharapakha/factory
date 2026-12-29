import { describe, expect, it } from "bun:test";
import { validateProjectId } from "@acharapakha/factory-contracts";
import { settingsSnapshot } from "../src/activities/index.ts";

describe("snapshot", () => {
  // The registered handler must freeze placement and reject foreign machines and unsupported pins before storage.
  it("settings.snapshot.v1 checks the original placement on each invocation", async () => {
    const projectId = "project";
    if (!validateProjectId(projectId)) expect.unreachable();
    const disabled = { adapter: "disabled", image: "disabled" };
    const labels = { sensitive: false, untrusted: false, sSources: [], uSources: [] };
    const placement: Parameters<typeof settingsSnapshot>[1] = {
      workflowId: "settings",
      effectSeq: 1,
      machineId: "east",
      resolvedAt: "2026-01-01T00:00:00.000Z",
      labels,
      provenanceRef: "settings",
      defaults: {
        host: {
          providers: { claude: disabled, codex: disabled, agy: disabled },
          capabilities: [],
          artifactsRoot: "/tmp/artifacts",
          localDecisionEndpoint: "http://localhost",
          localDecisionModel: "test",
        },
        pack: {
          presets: [],
          common: {
            schemaVersion: 1,
            commonSkills: [],
            commonTools: [],
            hardDenyFloor: ["agent_config_write"],
            defaultPolicyPreset: "supervised",
            defaultSkillsSource: "core",
            defaultTrustSources: [],
          },
        },
      },
    };
    const activity = settingsSnapshot({ projectId }, placement);
    placement.machineId = "west";
    if (activity.name !== "settings.snapshot.v1") expect.unreachable();
    const request = { scope: { projectId }, applyPoint: "next_stage" } as const;
    await expect(activity.run({ ...request, machineId: "west" })).rejects.toThrow(/Invalid snapshot placement/);
    const pin = {
      projectId,
      kind: "settings_snapshot",
      id: "original",
      schemaId: "urn:factory:settings:SettingsSnapshot:1",
      labels,
      provenanceRef: "settings",
    };
    await expect(activity.run({ ...request, machineId: "east", expectedSnapshotRef: pin })).rejects.toThrow(
      /Snapshot pins unsupported/,
    );
    await expect(activity.run(request)).rejects.toThrow(/not_found/);
  });
});

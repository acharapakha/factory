import assert from "node:assert/strict";
import { test } from "node:test";
import { validateProjectId } from "@acharapakha/factory-contracts";
import { settingsSnapshot } from "../src/activities/index.ts";

// The registered handler must freeze placement and reject foreign machines and unsupported pins before storage.
test("settings.snapshot.v1 checks the original placement on each invocation", async () => {
  const projectId = "project";
  assert.ok(validateProjectId(projectId));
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
  assert.equal(activity.name, "settings.snapshot.v1");
  const request = { scope: { projectId }, applyPoint: "next_stage" } as const;
  await assert.rejects(activity.run({ ...request, machineId: "west" }), /Invalid snapshot placement/);
  const pin = {
    projectId,
    kind: "settings_snapshot",
    id: "original",
    schemaId: "urn:factory:settings:SettingsSnapshot:1",
    labels,
    provenanceRef: "settings",
  };
  await assert.rejects(
    activity.run({ ...request, machineId: "east", expectedSnapshotRef: pin }),
    /Snapshot pins unsupported/,
  );
  await assert.rejects(activity.run(request), /not_found/);
});

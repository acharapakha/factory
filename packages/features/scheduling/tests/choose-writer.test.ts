import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";

interface Facts {
  itemId?: string;
  /** Who wrote the change that comes back for a correction. */
  wrote?: string;
  /** The providers whose quota is used up for an hour. */
  empty?: string[];
}

// The choice reads storage first. What storage reads is tested on a real database.
function choose(facts: Facts = {}) {
  const code = `
    import { readFileSync } from "node:fs";
    import { mock } from "node:test";
    import { parse } from "yaml";
    import * as db from "@acharapakha/factory-platform-db";
    import { aFence, aRelease } from "@acharapakha/factory-testkit";
    const { itemId = "a", wrote, empty = [] } = ${JSON.stringify(facts)};
    const pack = (file) => parse(readFileSync(new URL("../../packs/" + file + ".yaml", "file://" + process.cwd() + "/"), "utf8"));
    const packs = { roles: ["lead", "validator"].map((id) => pack("pack-core/roles/" + id)),
      workTypes: [pack("pack-ticket/work-types/ticket-with-review"), pack("pack-ticket/work-types/research")] };
    const ids = ["claude", "codex", "claude-review", "codex-review"];
    const providerOf = (id) => id.split("-")[0];
    const { manifest } = aRelease({ profiles: ids });
    for (const profile of manifest.profiles) profile.provider = providerOf(profile.profileId);
    packs.digests = Object.fromEntries(
      manifest.components.filter((c) => c.kind === "work_type_pack").map((c) => [c.family, c.digest]));
    const profiles = Object.fromEntries(ids.map((id) => [id,
      { provider: providerOf(id), model: "model", effort: "high", modelClass: id.endsWith("review") ? "review" : "coding" }]));
    const stage = packs.workTypes[0].stageBindings.find((b) => b.primaryRole === "lead").stageId;
    const fence = aFence();
    const at = (seconds) => new Date(Date.now() + 1000 * seconds).toISOString();
    const reads = {
      item: () => ({ status: "running", workType: "ticket_with_review", manifestId: "item-manifest",
        route: [{ stageId: stage, traversalId: "traversal" }] }),
      settingsSnapshotByRef: () => ({ machineId: "mac", values: {
        "user.model_profiles.{id}": profiles,
        "project.bindings.{role}": { lead: { chain: ["claude", "codex"] },
          validator: { chain: ["codex-review", "claude-review"], distinct_provider_from: "lead" } },
        "machine.providers.claude": { adapter: "claude" }, "machine.providers.codex": { adapter: "codex" } } }),
      earlierPass: () => (wrote ? "earlier" : null),
      traversalRuns: () => [{ provider: wrote, headRevision: "head" }],
    };
    mock.module("@acharapakha/factory-platform-db", { exports: { ...db,
      readRunState: async () => ({ active: true, terminal: false, ended: false, fence }),
      readStageRuntime: async () => ({ runtimeManifestRef: "runtime", selectionRevision: 0,
        settingsSnapshotRef: "settings", itemManifestRef: "item-manifest" }),
      readRuntimeRelease: async () => ({ revoked: false, manifest }),
      readTogether: async (_, work) => work(reads),
      readCapacityPools: async (_, id) => [{ provider: providerOf(id), providerAccountRef: "login", totalSlots: 2 }],
      readQuotaAccount: async (_, { provider }) => empty.includes(provider) ? { readings: [], outage: null,
        limit: { observedAt: at(-60), retryAt: at(3600), evidenceRef: "limit" } } : undefined,
    } });
    const { schedulingActivities } = await import("./src/activities/index.ts");
    const calls = schedulingActivities({ context: { projectId: "project" }, hostId: "mac", packs, writers: async () => undefined });
    const workerStatus = { projectId: "project", hostId: "mac", profiles: manifest.profiles
      .map(({ profileId, provider, cli, adapter }) => ({ variant: "ready", profileId, provider, providerAccountRef: "login",
        pollQuota: false, cliVersion: cli.version, cliDigest: cli.digest, adapterVersion: adapter.version,
        configDigest: adapter.digest })) };
    const answer = await calls["scheduling.chooseProfile.v1"]({ projectId: "project", itemId, traversalId: "traversal",
      assignmentId: "assignment", fence, runtimeManifestRef: "runtime", selectionRevision: 0, role: "lead", workerStatus });
    const minutes = answer.retryAt && Math.round((Date.parse(answer.retryAt) - Date.now()) / 60_000);
    console.log(JSON.stringify(answer.profileId ?? (minutes ? answer.variant + " " + minutes : answer.variant)));
  `;
  return JSON.parse(
    execFileSync(process.execPath, ["--experimental-test-module-mocks", "--input-type=module", "--eval", code], {
      cwd: new URL("../", import.meta.url),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "inherit"],
      timeout: 60_000,
    }),
  );
}

test("new tickets take turns, and a provider without quota is passed over", () => {
  const first = choose({ itemId: "a" });
  const other = ["b", "c", "d", "e", "f", "g"].map((itemId) => choose({ itemId })).find((id) => id !== first);
  assert.deepEqual([first, other].sort(), ["claude", "codex"]);
  assert.equal(choose({ itemId: "a" }), first);
  assert.equal(choose({ itemId: "a", empty: [first] }), other);
});

// Why: once both have written a change, nobody is left who may review it.
test("a correction goes to its writer and waits for that provider's quota", () => {
  for (const wrote of ["claude", "codex"]) {
    assert.equal(choose({ wrote }), wrote);
    assert.equal(choose({ wrote, empty: [wrote] }), "binding_exhausted 60");
  }
});

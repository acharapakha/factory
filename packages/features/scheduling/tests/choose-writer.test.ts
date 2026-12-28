import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";

interface Facts {
  /** The open tickets with their last writer, the oldest start first. The ticket itself is "mine". */
  open?: [itemId: string, provider?: string | undefined, workType?: string][];
  /** Who already changed the ticket. */
  wrote?: string[];
  /** The percentage that a provider has left, or 0 with a reset in an hour. */
  left?: Record<string, number>;
  /** The providers that had an outage, with their next try in two minutes. With an entry in `left` also a limit for an hour. */
  down?: string[];
  /** The profiles whose check failed on the runner. */
  failed?: string[];
  lead?: string[];
  reviewers?: string[];
  separate?: boolean;
  helped?: boolean;
}

// The choice reads storage first. What storage reads is tested on a real database.
function choose(facts: Facts = {}) {
  const code = `
    import { readFileSync } from "node:fs";
    import { mock } from "node:test";
    import { parse } from "yaml";
    import * as db from "@acharapakha/factory-platform-db";
    import { aFence, aRelease } from "@acharapakha/factory-testkit";
    const { open = [["mine"]], wrote = [], left = {}, failed = [], down = [], lead = ["claude", "codex"],
      reviewers = ["codex-review", "claude-review"], separate = true, helped = false } = ${JSON.stringify(facts)};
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
        "project.bindings.{role}": { lead: { chain: lead },
          validator: { chain: reviewers, ...(separate && { distinct_provider_from: "lead" }) } },
        "machine.providers.claude": { adapter: "claude" }, "machine.providers.codex": { adapter: "codex" } } }),
      writers: () => ({
        open: open.map(([itemId, , workType = "ticket_with_review"]) => ({ itemId, workType })),
        runs: [...open.flatMap(([itemId, provider]) => provider ? [{ itemId, provider, changed: false }] : []),
          ...wrote.map((provider) => ({ itemId: "mine", provider, changed: true }))], helped }),
    };
    mock.module("@acharapakha/factory-platform-db", { exports: { ...db,
      readRunState: async () => ({ active: true, terminal: false, ended: false, fence }),
      readStageRuntime: async () => ({ runtimeManifestRef: "runtime", selectionRevision: 0,
        settingsSnapshotRef: "settings", itemManifestRef: "item-manifest" }),
      readRuntimeRelease: async () => ({ revoked: false, manifest }),
      readTogether: async (_, work) => work(reads),
      readCapacityPools: async (_, id) => [{ provider: providerOf(id), providerAccountRef: "login", totalSlots: 2 }],
      readQuotaAccount: async (_, { provider }) => down.includes(provider) ? { readings: [],
        limit: provider in left ? { observedAt: at(-60), retryAt: at(3600), evidenceRef: "limit" } : null,
        outage: { observedAt: at(-60), retryAt: at(120), evidenceRef: "outage" } } : provider in left ? { limit: null, outage: null, readings: [{
        observedAt: at(-60), measurementQuality: "reported", evidenceRef: "reading", window: { kind: "week",
          unit: "percent", remaining: left[provider], limitReached: left[provider] === 0, resetsAt: at(3600) } }] } : undefined,
    } });
    const { schedulingActivities } = await import("./src/activities/index.ts");
    const calls = schedulingActivities({ context: { projectId: "project" }, hostId: "mac", packs, writers: async () => undefined });
    const workerStatus = { projectId: "project", hostId: "mac", profiles: manifest.profiles
      .filter(({ profileId }) => !failed.includes(profileId))
      .map(({ profileId, provider, cli, adapter }) => ({ variant: "ready", profileId, provider, providerAccountRef: "login",
        pollQuota: false, cliVersion: cli.version, cliDigest: cli.digest, adapterVersion: adapter.version,
        configDigest: adapter.digest })) };
    const answer = await calls["scheduling.chooseProfile.v1"]({ projectId: "project", itemId: "mine", traversalId: "traversal",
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

test("a new ticket goes to the provider with the fewest open tickets, then to the one with more quota left", () => {
  assert.equal(choose(), "claude");
  assert.equal(choose({ open: [["a", "claude"], ["mine"]] }), "codex");
  assert.equal(choose({ open: [["a", "claude"], ["b", "codex"], ["mine"]] }), "claude");
  assert.equal(choose({ left: { claude: 20, codex: 60 } }), "codex");
  // Started in the same moment, and research has no writer.
  assert.equal(choose({ open: [["a"], ["mine"]] }), "codex");
  assert.equal(choose({ open: [["a", undefined, "research"], ["mine"]] }), "claude");
});

test("a provider at its limit or without a passed check is passed over", () => {
  assert.equal(choose({ open: [["a", "claude"], ["mine"]], left: { codex: 0 } }), "claude");
  assert.equal(choose({ open: [["a", "claude"], ["mine"]], failed: ["codex"] }), "claude");
});

test("a writer whose change nobody could review isn't chosen while another one can be reviewed", () => {
  assert.equal(choose({ failed: ["codex-review"] }), "codex");
  assert.equal(choose({ reviewers: ["codex-review"], left: { claude: 20 } }), "claude");
  assert.equal(choose({ reviewers: ["claude-review"], separate: false }), "claude");
  // A limit passes, so the ticket waits for Claude, although Codex is free.
  assert.equal(choose({ reviewers: ["codex-review"], left: { claude: 0 } }), "binding_exhausted 60");
  // Nobody knows when an outage ends, so Codex goes ahead.
  assert.equal(choose({ reviewers: ["codex-review"], down: ["claude"] }), "codex");
  assert.equal(choose({ reviewers: ["codex-review"], down: ["claude"], left: { claude: 0 } }), "codex");
  // Claude can't start, so it is no reason to keep Codex away.
  assert.equal(choose({ failed: ["claude", "claude-review"] }), "codex");
  // The owner decides then without a review.
  assert.equal(choose({ failed: ["codex-review", "claude-review"] }), "claude");
});

test("a correction stays with its writer and waits for that provider's quota", () => {
  const open: Facts["open"] = [["a", "codex"], ["b", "codex"], ["mine"]];
  assert.equal(choose({ open, wrote: ["codex"] }), "codex");
  assert.equal(choose({ open, wrote: ["codex"], left: { codex: 0 } }), "binding_exhausted 60");
  assert.equal(choose({ wrote: ["claude", "codex"], left: { claude: 0 } }), "codex");
  // Where a reviewer may be of the same provider, nothing has to wait, unless a helper wrote a part.
  assert.equal(choose({ open, wrote: ["codex"], separate: false }), "codex");
  assert.equal(choose({ wrote: ["codex"], separate: false, left: { codex: 0 } }), "claude");
  assert.equal(choose({ wrote: ["codex"], separate: false, helped: true, left: { codex: 0 } }), "binding_exhausted 60");
});

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";

interface Facts {
  itemId?: string;
  own?: boolean;
  /** Who wrote the change that comes back for a correction. */
  wrote?: string;
  /** The providers whose quota is used up for an hour. */
  empty?: string[];
  /** The percentage left at a provider. */
  left?: Record<string, number>;
  role?: "lead" | "validator";
  /** The providers of the configured profiles. */
  among?: string[];
  /** The provider that is switched off. */
  off?: string;
}

// The choice reads storage first. What storage reads is tested on a real database.
function choose(...cases: Facts[]): string[] {
  const code = `
    import { readFileSync } from "node:fs";
    import { mock } from "node:test";
    import { parse } from "yaml";
    import * as db from "@acharapakha/factory-platform-db";
    import { aFence, aRelease } from "@acharapakha/factory-testkit";
    let itemId, wrote, empty, left, role, among, off, own;
    const pack = (file) => parse(readFileSync(new URL("../../packs/" + file + ".yaml", "file://" + process.cwd() + "/"), "utf8"));
    const packs = { roles: ["lead", "validator"].map((id) => pack("pack-core/roles/" + id)),
      workTypes: [pack("pack-ticket/work-types/ticket-with-review"), pack("pack-ticket/work-types/research")] };
    const pinned = structuredClone(packs.workTypes[0]);
    pinned.definition.typeId = "documentation";
    const ids = ["claude", "codex", "agy", "newcomer"].flatMap((id) => [id, id + "-review"]);
    const providerOf = (id) => id.split("-")[0];
    const { manifest } = aRelease({ profiles: ids });
    for (const profile of manifest.profiles) profile.provider = providerOf(profile.profileId);
    packs.digests = Object.fromEntries(
      manifest.components.filter((c) => c.kind === "work_type_pack").map((c) => [c.family, c.digest]));
    const profiles = Object.fromEntries(ids.map((id) => [id,
      { provider: providerOf(id), model: "model", effort: "high", modelClass: id.endsWith("review") ? "review" : "coding" }]));
    const stageOf = () => packs.workTypes[0].stageBindings.find((b) => b.primaryRole === role).stageId;
    const fence = aFence();
    const at = (seconds) => new Date(Date.now() + 1000 * seconds).toISOString();
    const reads = {
      item: () => ({ status: "running", workType: own ? pinned.definition.typeId : "ticket_with_review", manifestId: "item-manifest",
        route: [{ stageId: stageOf(), traversalId: "traversal" }] }),
      itemWorkType: (_, name, shipped) => ({ entry: own ? pinned : shipped.find((w) => w.definition.typeId === name), own }),
      settingsSnapshotByRef: () => ({ machineId: "mac", values: {
        "user.model_profiles.{id}": profiles,
        "project.bindings.{role}": { lead: { chain: among },
          validator: { chain: among.map((id) => id + "-review"), distinct_provider_from: "lead" } },
        ...Object.fromEntries(["claude", "codex", "agy"].map((id) => ["machine.providers." + id, { adapter: id === off ? "disabled" : id }])) } }),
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
        limit: { observedAt: at(-60), retryAt: at(3600), evidenceRef: "limit" } }
        : provider in left ? { limit: null, outage: null, readings: [100, left[provider]].map((remaining, n) => ({
          observedAt: at(-60), window: { kind: "w" + n, unit: "percent", remaining, limitReached: false } })) } : undefined,
    } });
    const { schedulingActivities } = await import("./src/activities/index.ts");
    const calls = schedulingActivities({ context: { projectId: "project" }, hostId: "mac", packs, writers: async () => ({ providers: [wrote] }) });
    const workerStatus = { projectId: "project", hostId: "mac", profiles: manifest.profiles
      .map(({ profileId, provider, cli, adapter }) => ({ variant: "ready", profileId, provider, providerAccountRef: "login",
        pollQuota: false, cliVersion: cli.version, cliDigest: cli.digest, adapterVersion: adapter.version,
        configDigest: adapter.digest })) };
    const answers = [];
    for (const facts of ${JSON.stringify(cases)}) {
      ({ itemId = "a", wrote, empty = [], left = {}, role = "lead", among = ["claude", "codex", "agy"], off, own } = facts);
      const answer = await calls["scheduling.chooseProfile.v1"]({ projectId: "project", itemId, traversalId: "traversal",
        assignmentId: "assignment", fence, runtimeManifestRef: "runtime", selectionRevision: 0, role, workerStatus });
      const minutes = answer.retryAt && Math.round((Date.parse(answer.retryAt) - Date.now()) / 60_000);
      answers.push(answer.profileId ?? (minutes ? answer.variant + " " + minutes : answer.variant));
    }
    console.log(JSON.stringify(answers));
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

const ITEMS = ["a", "b", "c", "d", "e", "f", "g", "h"];

test("each ticket draws two providers, and the one with more quota left does the work", () => {
  const drawn = choose(...ITEMS.map((itemId) => ({ itemId })));
  assert.ok(new Set(drawn).size > 1);
  assert.deepEqual(choose(...ITEMS.map((itemId) => ({ itemId }))), drawn);
  const left = { agy: 10, claude: 20, codex: 90 };
  // The least is never chosen. Where codex isn't in the draw, claude has more.
  const chosen = new Set(choose(...ITEMS.map((itemId) => ({ itemId, left }))));
  assert.deepEqual([...chosen].sort(), ["claude", "codex"]);
  // An unknown rest ranks last but excludes nobody.
  const two = ITEMS.map((itemId) => ({ itemId, among: ["claude", "codex"], left: { codex: 1 } }));
  assert.deepEqual(new Set(choose(...two)), new Set(["codex"]));
  assert.deepEqual(choose({ among: ["agy"] }), ["agy"]);
});

test("a provider without a switch works, and one that is switched off doesn't", () => {
  const among = ["codex", "newcomer"];
  const works = (off?: string) => new Set(choose(...ITEMS.map((itemId) => ({ itemId, among, ...(off && { off }) }))));
  assert.deepEqual(works(), new Set(among));
  assert.deepEqual(works("codex"), new Set(["newcomer"]));
});

test("the second provider of the draw reviews", () => {
  const first = choose(...ITEMS.map((itemId) => ({ itemId })));
  const second = choose(...ITEMS.map((itemId, n) => ({ itemId, empty: [first[n] ?? ""] })));
  const reviewers = (writers: string[]) =>
    choose(...ITEMS.map((itemId, n) => ({ itemId, role: "validator" as const, wrote: writers[n] ?? "" })));
  assert.deepEqual(
    reviewers(first),
    second.map((id) => `${id}-review`),
  );
  assert.deepEqual(
    reviewers(second),
    first.map((id) => `${id}-review`),
  );
});

test("a stage can pick its profile after the own work type file is removed", () => {
  assert.deepEqual(choose({ own: true, among: ["agy"] }), ["agy"]);
});

// Why: once both have written a change, nobody is left who may review it.
test("a correction goes to its writer and waits for that provider's quota", () => {
  const all = ["agy", "claude", "codex"];
  const left = { agy: 50, claude: 50, codex: 50 };
  assert.deepEqual(choose(...all.map((wrote) => ({ wrote, left: { ...left, [wrote]: 1 } }))), all);
  assert.deepEqual(
    choose(...all.map((wrote) => ({ wrote, empty: [wrote] }))),
    all.map(() => "binding_exhausted 60"),
  );
});

import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";
import { readFileSync } from "node:fs";
import {
  validateItemId,
  validateRoleDefinition,
  validateSettingsSnapshot,
  validateWorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import * as db from "@acharapakha/factory-platform-db";
import { aFence, aLogicalTurn, aRelease } from "@acharapakha/factory-testkit";
import { parse } from "yaml";
import { schedulingActivities, selectProfile } from "../src/activities/index.ts";

interface Facts {
  itemId?: string;
  /** Who wrote the change that comes back for a correction. */
  wrote?: string;
  /** The providers whose quota is used up for an hour. */
  empty?: string[];
  /** The percentage left at a provider, or its windows as [kind, percentage, hours until the reset]. */
  left?: Record<string, number | [string, number, number?][]>;
  /** The provider that gave no answer when it was asked. */
  silent?: string;
  /** How many seconds ago the providers told what they have left. */
  age?: number;
  /** The profile that failed its check on this host. */
  refused?: string;
  /** The provider whose profiles the runner now starts with Codex, after the stage has pinned them. */
  reassigned?: string;
  /** The provider that the binding lets write. */
  pinned?: string;
  role?: "lead" | "validator";
  /** The providers of the configured profiles. */
  among?: string[];
  /** The provider that is switched off. */
  off?: string;
  reviewAmong?: string[];
  distinct?: boolean;
  delegated?: boolean;
  twoWriters?: string[];
  attempts?: { provider: string; review: boolean }[];
}

const ids = ["claude", "codex", "agy", "newcomer"].flatMap((id) => [id, `${id}-review`]);
const providerOf = (id: string) => id.split("-")[0] ?? id;
const { manifest } = aRelease({ profiles: ids });
for (const profile of manifest.profiles) profile.provider = providerOf(profile.profileId);
const profiles = Object.fromEntries(
  ids.map((id) => [
    id,
    {
      provider: providerOf(id),
      model: "model",
      effort: "high",
      modelClass: id.endsWith("review") ? "review" : "coding",
    },
  ]),
);
const { projectId, assignmentId } = aLogicalTurn();
const workerStatus = {
  projectId,
  hostId: "mac",
  profiles: manifest.profiles.map(({ profileId, provider, cli, adapter }) => ({
    variant: "ready" as const,
    profileId,
    provider,
    providerAccountRef: "login",
    pollQuota: false,
    cliVersion: cli.version,
    cliDigest: cli.digest,
    adapterVersion: adapter.version,
    configDigest: adapter.digest,
  })),
};
// One start for all, so that providers with the same reset are level to the millisecond.
const start = Date.now();
const at = (seconds: number) => new Date(start + 1000 * seconds).toISOString();
const roles = Object.fromEntries(
  ["lead", "validator"].map((id) => {
    const role: unknown = parse(
      readFileSync(new URL(`../../../packs/pack-core/roles/${id}.yaml`, import.meta.url), "utf8"),
    );
    if (!validateRoleDefinition(role)) throw new Error(id);
    return [id, role] as const;
  }),
);
async function choose(...cases: Facts[]) {
  return (await answers(...cases)).map(({ answer }) => {
    if (answer.variant === "selected") return answer.profileId;
    return "retryAt" in answer
      ? `${answer.variant} ${Math.round((Date.parse(answer.retryAt) - Date.now()) / 60000)}`
      : answer.variant;
  });
}
async function answers(...cases: Facts[]) {
  return Promise.all(
    cases.map(
      async ({
        itemId = "a",
        wrote,
        empty = [],
        left = {},
        silent,
        age = 60,
        refused,
        reassigned,
        pinned,
        role = "lead",
        among = ["claude", "codex", "agy"],
        off,
        reviewAmong = among,
        distinct = false,
        delegated = false,
        twoWriters,
        attempts,
      }) => {
        const definition = roles[role];
        if (!definition || !validateItemId(itemId)) throw new Error(itemId);
        let reason: string | undefined;
        const answer = await selectProfile(
          {
            projectId,
            itemId,
            traversalId: "traversal",
            assignmentId,
            fence: aFence(),
            runtimeManifestRef: "runtime",
            selectionRevision: 0,
            role,
            workerStatus: {
              ...workerStatus,
              profiles: workerStatus.profiles
                .filter(({ provider }) => !reassigned || provider !== "codex")
                .map((ready) =>
                  ready.profileId === refused
                    ? { variant: "refused" as const, profileId: refused, reason: "check_missing" as const }
                    : { ...ready, ...(ready.provider === reassigned && { provider: "codex" }) },
                ),
            },
          },
          {
            manifest: { profiles: manifest.profiles.filter(({ provider }) => among.includes(provider)) },
            role: definition,
            attempts,
            values: {
              "user.model_profiles.{id}": profiles,
              "project.bindings.{role}": {
                lead: { chain: pinned ? [pinned] : among },
                validator: {
                  chain: reviewAmong.map((id) => `${id}-review`),
                  ...(distinct && { distinct_provider_from: "lead" }),
                },
              },
              ...Object.fromEntries(
                ["claude", "codex", "agy"].map((id) => [
                  `machine.providers.${id}`,
                  { adapter: id === off ? "disabled" : id },
                ]),
              ),
            },
            explain: async (line) => {
              reason = line;
            },
            earlier: async () => wrote,
            writers: async () => ({
              delegated,
              providers: twoWriters ?? (wrote ? [wrote] : []),
              twoStages: !!twoWriters,
            }),
            pools: async (id) => [{ provider: providerOf(id), providerAccountRef: "login", totalSlots: 2 }],
            quota: async (query) => {
              const provider = query.provider;
              const rest = left[provider];
              if (!empty.includes(provider) && rest === undefined && silent !== provider) return undefined;
              const windows =
                typeof rest === "number"
                  ? ([
                      ["w0", 100],
                      ["w1", rest],
                    ] as const)
                  : (rest ?? []);
              return {
                ...query,
                revision: 1,
                unavailableAt: silent === provider ? at(-30) : null,
                outage: null,
                limit: empty.includes(provider)
                  ? { observedAt: at(-60), retryAt: at(3600), consecutiveFailures: 1 }
                  : null,
                readings: windows.map(([kind, remaining, hours]) => ({
                  observedAt: at(-age),
                  measurementQuality: "reported" as const,
                  evidenceRef: "reading",
                  window: {
                    kind,
                    unit: "percent" as const,
                    remaining,
                    limitReached: remaining === 0,
                    ...(hours !== undefined && { resetsAt: at(hours * 3600) }),
                  },
                })),
              };
            },
          },
        );
        return { answer, reason };
      },
    ),
  );
}
const ITEMS = ["a", "b", "c", "d", "e", "f", "g", "h"];

describe("choose profile", () => {
  afterEach(() => mock.restore());

  it("a stage can pick its profile from the stored definition after a pack and adapter update", async () => {
    const itemId = "documentation-item";
    if (!validateItemId(itemId)) expect.unreachable();
    const reviewed: unknown = parse(
      readFileSync(new URL("../../../packs/pack-ticket/work-types/ticket-with-review.yaml", import.meta.url), "utf8"),
    );
    if (!validateWorkTypePackEntry(reviewed)) expect.unreachable();
    const pinned = structuredClone(reviewed);
    pinned.definition.typeId = "documentation";
    const fence = aFence();
    const stage = {
      projectId,
      itemId,
      traversalId: "traversal",
      itemManifestRef: "item-manifest",
      runtimeManifestRef: "runtime",
      selectionRevision: 0,
      settingsSnapshotRef: "settings",
      compatibilityEvidenceRef: "compatibility",
    };
    const { value: snapshot }: { value: unknown } = JSON.parse(
      readFileSync(
        new URL("../../../contracts/fixtures/valid/settings/SettingsSnapshot/machine-scoped.json", import.meta.url),
        "utf8",
      ),
    );
    if (!validateSettingsSnapshot(snapshot)) expect.unreachable();
    const stored: Partial<db.Reads> = {
      item: async () => ({
        workType: "documentation",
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
      itemWorkType: async (_, name, workTypes) => {
        expect(name).toBe("documentation");
        expect(workTypes?.some(({ definition }) => definition.typeId === name)).toBe(false);
        return { entry: pinned, own: true };
      },
      settingsSnapshotByRef: async () => ({
        ...snapshot,
        projectId,
        machineId: "mac",
        values: {
          ...snapshot.values,
          "user.model_profiles.{id}": profiles,
          "project.bindings.{role}": { lead: { chain: ["agy"] } },
        },
      }),
    };
    spyOn(db, "readTogether").mockImplementation((_, read) => read(stored as db.Reads));
    spyOn(db, "readRunState").mockResolvedValue({
      fence,
      active: true,
      terminal: false,
      ended: false,
      reason: "new_attempt",
      state: { tag: "requested", runId: fence.runId },
      revision: 0,
      turn: null,
    });
    spyOn(db, "readStageRuntime").mockResolvedValue(stage);
    spyOn(db, "readRuntimeRelease").mockResolvedValue({ manifest, releaseId: "release", revoked: false });
    spyOn(db, "readCapacityPools").mockResolvedValue([
      { poolId: "agy", profileId: "agy", provider: "agy", providerAccountRef: "login", hostId: "mac", totalSlots: 2 },
    ]);
    spyOn(db, "readQuotaAccount").mockResolvedValue(undefined);
    const explained = spyOn(db, "recordWriterChoice").mockResolvedValue({});
    const choose = schedulingActivities({
      context: { projectId },
      hostId: "mac",
      packs: {
        roles: Object.values(roles),
        workTypes: [reviewed],
      },
      writers: async () => expect.unreachable(),
    })["scheduling.chooseProfile.v1"];
    const { traversalId, runtimeManifestRef, selectionRevision } = stage;
    expect(
      await choose({
        projectId,
        itemId,
        traversalId,
        runtimeManifestRef,
        selectionRevision,
        assignmentId,
        fence,
        role: "lead",
        workerStatus: {
          ...workerStatus,
          profiles: workerStatus.profiles.map((profile) => ({
            ...profile,
            adapterVersion: "updated-adapter",
            configDigest: profile.cliDigest,
          })),
        },
      }),
    ).toMatchObject({ variant: "selected", profileId: "agy" });
    // The run has no slot yet, and the status can already say why.
    expect(explained.mock.calls[0]?.slice(1, 3)).toStrictEqual([
      itemId,
      expect.stringMatching(/^agy, because it is the only provider that may write here\. agy unknown/),
    ]);
  });

  it("each ticket draws the order of the providers, and the one with the most quota left does the work", async () => {
    const drawn = await choose(...ITEMS.map((itemId) => ({ itemId })));
    expect(new Set(drawn).size > 1).toBeTruthy();
    expect(await choose(...ITEMS.map((itemId) => ({ itemId })))).toStrictEqual(drawn);
    const left = { agy: 10, claude: 20, codex: 90 };
    expect(new Set(await choose(...ITEMS.map((itemId) => ({ itemId, left }))))).toStrictEqual(new Set(["codex"]));
    // An unknown rest ranks last but excludes nobody.
    const two = ITEMS.map((itemId) => ({ itemId, among: ["claude", "codex"], left: { codex: 1 } }));
    expect(new Set(await choose(...two))).toStrictEqual(new Set(["codex"]));
    expect(await choose({ among: ["agy"] })).toStrictEqual(["agy"]);
  });

  // Why: on 31 December Codex wrote three tickets in a row with 28 % of its week left, while Claude had 82 %.
  it("with the numbers of 31 December Claude writes and Codex reviews", async () => {
    const left: Facts["left"] = {
      codex: [["7d", 28, 140]],
      claude: [
        ["five_hour", 60, 3],
        ["seven_day", 82, 120],
      ],
      agy: [["7d", 0, 48]],
    };
    const writers = await answers(...ITEMS.map((itemId) => ({ itemId, left })));
    for (const { answer, reason } of writers) {
      expect(answer).toMatchObject({ variant: "selected", profileId: "claude" });
      expect(reason).toMatch(
        /^claude, because of those that can write now it has the most left for the time until its reset\. .*claude 60% of five_hour left, reset .* and 82% of seven_day left, reset \d{4}-\d\d-\d\d \d\d:\d\d UTC/,
      );
      expect(reason).toMatch(/codex 28% of 7d left, reset .*agy not usable until /);
    }
    const reviews = ITEMS.map((itemId) => ({ itemId, left, role: "validator" as const, wrote: "claude" }));
    expect(new Set(await choose(...reviews))).toStrictEqual(new Set(["codex-review"]));
  });

  it("what is left counts together with the time until the reset", async () => {
    const writes = async (codex: [string, number, number?][], claude: [string, number, number?][]) =>
      new Set(
        await choose(...ITEMS.map((itemId) => ({ itemId, among: ["claude", "codex"], left: { codex, claude } }))),
      );
    // A day before its reset a small rest is used first, and with a late or unknown reset it is saved.
    expect(await writes([["7d", 28, 24]], [["seven_day", 82, 120]])).toStrictEqual(new Set(["codex"]));
    expect(await writes([["7d", 28]], [["seven_day", 82, 120]])).toStrictEqual(new Set(["claude"]));
  });

  it("the reason names what isn't known and why a correction stays with its writer", async () => {
    const among = ["claude", "codex"];
    const left = { codex: 28 };
    const reasons = (await answers({ among, left, silent: "claude" }, { among, left, wrote: "claude" }, { among })).map(
      ({ reason }) => reason,
    );
    expect(reasons[0]).toMatch(
      /^codex, because .*claude unknown, no answer at .* UTC; codex .*28% of w1 left, reset unknown/,
    );
    expect(reasons[1]).toMatch(
      /^claude, because it wrote the change before.*claude unknown, it has not told yet; codex .*28% of w1 left/,
    );
    expect(reasons[2]).toMatch(
      /because a draw decided: no provider that can write now has told all that it has left\./,
    );
  });

  // Why: others may have used the account since. An old rest near its reset would win over one that is known.
  it("a rest that the provider did not confirm just before the choice counts as unknown", async () => {
    const among = ["claude", "codex"];
    const left: Facts["left"] = { codex: [["7d", 28, 1]], claude: [["seven_day", 82, 120]] };
    const all = (more: Facts) => ITEMS.map((itemId) => ({ itemId, among, left, ...more }));
    expect(new Set(await choose(...all({})))).toStrictEqual(new Set(["codex"]));
    expect(new Set(await choose(...all({ silent: "codex" })))).toStrictEqual(new Set(["claude"]));
    const [missed, old] = await answers({ among, left, silent: "codex" }, { among, left, age: 3600 });
    expect(missed?.reason).toMatch(/codex unknown, no answer at /);
    expect(missed?.reason).not.toContain("28%");
    expect(old?.reason).toMatch(/a draw decided: .*codex 7d unknown, last told at /);
  });

  it("the reason names a draw between level providers, a pinned writer and a wait", async () => {
    const among = ["claude", "codex"];
    const left: Facts["left"] = { codex: [["7d", 50, 100]], claude: [["seven_day", 50, 100]] };
    const level = await answers(...ITEMS.map((itemId) => ({ itemId, among, left })));
    expect(new Set(level.map(({ reason }) => reason?.split(". ")[0]))).toStrictEqual(
      new Set([
        "claude, because a draw decided: codex has as much left for the time until its reset",
        "codex, because a draw decided: claude has as much left for the time until its reset",
      ]),
    );
    const [pinned, waits, alone] = await answers(
      { among, left, pinned: "claude" },
      { among, empty: among },
      { among, left, empty: ["codex"] },
    );
    expect(pinned?.answer).toMatchObject({ profileId: "claude" });
    expect(pinned?.reason).toMatch(
      /^claude, because it is the only provider that may write here\. .*codex 50% of 7d left/,
    );
    expect(waits?.reason).toMatch(/^none yet, because .*claude not usable until .*codex not usable until /);
    expect(alone?.reason).toMatch(/^claude, because it is the only one that can write now\./);
  });

  // Why: the run has fetched what this login has left through the review profile, so the status must not hide it.
  it("the reason says what a provider has left when only its review profile is ready", async () => {
    const among = ["claude", "codex"];
    const left: Facts["left"] = { codex: [["7d", 28, 140]], claude: [["seven_day", 82, 120]] };
    const [writes, waits] = await answers(
      { among, left, refused: "claude" },
      { among, left, refused: "claude", empty: ["codex"] },
    );
    expect(writes?.answer).toMatchObject({ profileId: "codex" });
    expect(writes?.reason).toMatch(/^codex, because it is the only one that can write now\./);
    for (const answer of [writes, waits])
      expect(answer?.reason).toMatch(/claude not ready to write, 82% of seven_day left, reset \d{4}-/);
  });

  // Why: the settings of the stage can name another provider for a profile than the runner has had since its restart.
  it("the reason gives a reading the name of the provider that told it", async () => {
    const among = ["claude", "agy"];
    const left: Facts["left"] = {
      codex: [["7d", 28, 140]],
      claude: [["seven_day", 82, 120]],
      agy: [["7d", 50, 100]],
    };
    const [moved, waits] = await answers(
      { among, left, reassigned: "claude" },
      { among, left, reassigned: "claude", empty: ["agy"] },
    );
    expect(moved?.answer).toMatchObject({ profileId: "agy" });
    for (const answer of [moved, waits]) {
      expect(answer?.reason).toMatch(/[ .;]claude not ready[;.]/);
      expect(answer?.reason).toMatch(/; codex 28% of 7d left, reset \d{4}-/);
      expect(answer?.reason).not.toContain("82%");
    }
  });

  it("a provider without a switch works, and one that is switched off doesn't", async () => {
    const among = ["codex", "newcomer"];
    const works = async (off?: string) =>
      new Set(await choose(...ITEMS.map((itemId) => ({ itemId, among, ...(off && { off }) }))));
    expect(await works()).toStrictEqual(new Set(among));
    expect(await works("codex")).toStrictEqual(new Set(["newcomer"]));
  });

  it("the second provider of the draw reviews", async () => {
    const first = await choose(...ITEMS.map((itemId) => ({ itemId })));
    const second = await choose(...ITEMS.map((itemId, n) => ({ itemId, empty: [first[n] ?? ""] })));
    const reviewers = async (writers: string[]) =>
      await choose(...ITEMS.map((itemId, n) => ({ itemId, role: "validator" as const, wrote: writers[n] ?? "" })));
    expect(await reviewers(first)).toStrictEqual(second.map((id) => `${id}-review`));
    expect(await reviewers(second)).toStrictEqual(first.map((id) => `${id}-review`));
  });

  it("each review picks the eligible provider with the most quota left", async () => {
    const review = { role: "validator", wrote: "claude" } as const;
    expect(
      await choose(
        { ...review, left: { claude: 100, codex: 10, agy: 20 } },
        { ...review, left: { claude: 100, codex: 20, agy: 10 } },
        { ...review, distinct: true, left: { claude: 100, agy: 1 } },
        { ...review, empty: ["agy"], left: { agy: 90, codex: 10 } },
      ),
    ).toStrictEqual(["agy-review", "codex-review", "agy-review", "codex-review"]);
  });

  it("review waits for another provider with a quota reset and falls back when none is eligible", async () => {
    const review = { role: "validator", wrote: "claude" } as const;
    expect(
      await choose(
        { ...review, among: ["claude"], delegated: true },
        { ...review, among: ["claude"], distinct: true },
        { ...review, among: ["claude", "codex"], empty: ["codex"] },
        { ...review, among: ["claude", "codex"], off: "codex" },
        { ...review, among: ["claude", "codex"], reviewAmong: ["claude"] },
        { ...review, among: ["claude", "codex"], reviewAmong: ["claude"], distinct: true },
      ),
    ).toStrictEqual([
      "claude-review",
      "no_eligible_profile",
      "binding_exhausted 60",
      "claude-review",
      "claude-review",
      "no_eligible_profile",
    ]);
  });

  // Why: once both have written a change, nobody is left who may review it.
  it("a correction goes to its writer and waits for that provider's quota", async () => {
    const all = ["agy", "claude", "codex"];
    const left = { agy: 50, claude: 50, codex: 50 };
    expect(await choose(...all.map((wrote) => ({ wrote, left: { ...left, [wrote]: 1 } })))).toStrictEqual(all);
    expect(await choose(...all.map((wrote) => ({ wrote, empty: [wrote] })))).toStrictEqual(
      all.map(() => "binding_exhausted 60"),
    );
  });

  it("can reuse an interrupted writer and keeps review independent of both writers", async () => {
    const twoWriters = ["claude", "codex"];
    const attempts = [
      ...twoWriters.map((provider) => ({ provider, review: false })),
      { provider: "agy", review: true },
    ];
    expect(await choose({ attempts, empty: ["claude"], left: { codex: 10, agy: 90 } })).toStrictEqual(["codex"]);
    expect(await choose({ role: "validator", twoWriters, reviewAmong: twoWriters })).toStrictEqual([
      "no_eligible_profile",
    ]);
  });
});

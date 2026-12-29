import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { validateItemId, validateRoleDefinition } from "@acharapakha/factory-contracts";
import { aFence, aLogicalTurn, aRelease } from "@acharapakha/factory-testkit";
import { parse } from "yaml";
import { selectProfile } from "../src/activities/index.ts";

interface Facts {
  itemId?: string;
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
const at = (seconds: number) => new Date(Date.now() + 1000 * seconds).toISOString();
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
  return Promise.all(
    cases.map(
      async ({
        itemId = "a",
        wrote,
        empty = [],
        left = {},
        role = "lead",
        among = ["claude", "codex", "agy"],
        off,
      }) => {
        const definition = roles[role];
        if (!definition || !validateItemId(itemId)) throw new Error(itemId);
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
            workerStatus,
          },
          {
            manifest,
            role: definition,
            values: {
              "user.model_profiles.{id}": profiles,
              "project.bindings.{role}": {
                lead: { chain: among },
                validator: { chain: among.map((id) => `${id}-review`), distinct_provider_from: "lead" },
              },
              ...Object.fromEntries(
                ["claude", "codex", "agy"].map((id) => [
                  `machine.providers.${id}`,
                  { adapter: id === off ? "disabled" : id },
                ]),
              ),
            },
            earlier: async () => wrote,
            writers: async () => ({ delegated: false, providers: wrote ? [wrote] : [] }),
            pools: async (id) => [{ provider: providerOf(id), providerAccountRef: "login", totalSlots: 2 }],
            quota: async (query) => {
              const provider = query.provider;
              const rest = left[provider];
              if (!empty.includes(provider) && rest === undefined) return undefined;
              return {
                ...query,
                revision: 1,
                unavailableAt: null,
                outage: null,
                limit: empty.includes(provider)
                  ? { observedAt: at(-60), retryAt: at(3600), consecutiveFailures: 1 }
                  : null,
                readings:
                  rest === undefined
                    ? []
                    : [100, rest].map((remaining, n) => ({
                        observedAt: at(-60),
                        measurementQuality: "reported" as const,
                        evidenceRef: "reading",
                        window: { kind: `w${n}`, unit: "percent" as const, remaining, limitReached: false },
                      })),
              };
            },
          },
        );
        if (answer.variant === "selected") return answer.profileId;
        return "retryAt" in answer
          ? `${answer.variant} ${Math.round((Date.parse(answer.retryAt) - Date.now()) / 60000)}`
          : answer.variant;
      },
    ),
  );
}
const ITEMS = ["a", "b", "c", "d", "e", "f", "g", "h"];

describe("choose profile", () => {
  it("each ticket draws two providers, and the one with more quota left does the work", async () => {
    const drawn = await choose(...ITEMS.map((itemId) => ({ itemId })));
    expect(new Set(drawn).size > 1).toBeTruthy();
    expect(await choose(...ITEMS.map((itemId) => ({ itemId })))).toStrictEqual(drawn);
    const left = { agy: 10, claude: 20, codex: 90 };
    // The least is never chosen. Where codex isn't in the draw, claude has more.
    const chosen = new Set(await choose(...ITEMS.map((itemId) => ({ itemId, left }))));
    expect([...chosen].sort()).toStrictEqual(["claude", "codex"]);
    // An unknown rest ranks last but excludes nobody.
    const two = ITEMS.map((itemId) => ({ itemId, among: ["claude", "codex"], left: { codex: 1 } }));
    expect(new Set(await choose(...two))).toStrictEqual(new Set(["codex"]));
    expect(await choose({ among: ["agy"] })).toStrictEqual(["agy"]);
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

  // Why: once both have written a change, nobody is left who may review it.
  it("a correction goes to its writer and waits for that provider's quota", async () => {
    const all = ["agy", "claude", "codex"];
    const left = { agy: 50, claude: 50, codex: 50 };
    expect(await choose(...all.map((wrote) => ({ wrote, left: { ...left, [wrote]: 1 } })))).toStrictEqual(all);
    expect(await choose(...all.map((wrote) => ({ wrote, empty: [wrote] })))).toStrictEqual(
      all.map(() => "binding_exhausted 60"),
    );
  });
});

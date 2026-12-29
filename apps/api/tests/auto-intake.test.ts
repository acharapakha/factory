import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { PROGRAM_LIMIT_MS } from "./fixtures/programs.ts";

// Automatic admission has no HTTP route. Exercise the binding up to the transaction it requests.
function admit(
  active: boolean,
  chain?: string[],
  workType = "ticket_without_validation",
  researchAvailable = true,
  /** What storage answers for an account. With any other it builds the start. */
  refusals: Record<string, string> = {},
  /** The profiles whose check failed on the runner. */
  failed: string[] = [],
  /** The profiles that the release of the runner does not know. */
  missing: string[] = [],
  researcherChain?: string[],
): { result: unknown; reads: number; tried: string[] } {
  const code = `
    import assert from "node:assert/strict";
    import { mock } from "node:test";
    import * as db from "@acharapakha/factory-platform-db";
    import { profileCheck } from "@acharapakha/factory-features/session/api";
    import { itemSource } from "./tests/fixtures/items-service.ts";
    const source = await itemSource("demo");
    const { project, shippedPacks } = source;
    const workType = ${JSON.stringify(workType)};
    const chosen = source.workTypes.find(({ definition }) => definition.typeId === workType);
    assert.ok(chosen);
    const chain = ${JSON.stringify(chain)};
    const researcherChain = ${JSON.stringify(researcherChain)};
    const refusals = ${JSON.stringify(refusals)};
    const tried = [];
    const profiles = {
      "profile-1": { provider: "claude" }, writer: { provider: "codex" }, backup: { provider: "codex" },
      split: { provider: "codex" }, other: { provider: "codex" },
    };
    const accounts = { "profile-1": "host-login", other: "other-login" };
    if (chain) project.choices = { profiles: Object.fromEntries(Object.entries(profiles).map(([id, { provider }]) =>
      [id, { provider, model: "model", effort: "high", modelClass: "coding" }])), bindings: {
      lead: { chain }, validator: { chain: ["writer"], distinct_provider_from: "lead" },
      ...(researcherChain && { researcher: { chain: researcherChain } }) } };
    const adapter = { version: "1", digest: "sha256:" + "a".repeat(64) };
    const pins = Object.entries(profiles).filter(([id]) => !${JSON.stringify(missing)}.includes(id)).map(([profileId, { provider }]) =>
      ({ profileId, provider, adapter, cli: adapter }));
    const checks = pins.filter(({ profileId }) => !${JSON.stringify(failed)}.includes(profileId)).map((pin) =>
      profileCheck(pin.profileId, { provider: pin.provider, adapterVersion: "1", configDigest: adapter.digest,
        cliVersion: "1", cliDigest: adapter.digest }));
    mock.module("@acharapakha/factory-platform-db", { exports: {
      ...db,
      isProjectActive: async () => ${active},
      // A version read after the ticket would hide a change of the ticket in between.
      readTrackerVersion: async () => source.asked.has("EX-1") ? 8 : 7,
      readRuntimeRelease: async () => ({ releaseId: "release", manifest: { profiles: pins,
        components: shippedPacks.map(({ packId, digest }) => ({ kind: "work_type_pack", family: packId, digest })),
      } }),
      readCapacityPools: async (_, id) => {
        const pool = { provider: profiles[id]?.provider,
          providerAccountRef: accounts[id] ?? "shared-login" };
        return id === "unknown" ? [] : id === "split" ? [pool, pool] : [pool];
      },
      submitIntake: async (_, { account, build, source: { trackerVersion, ticket } }) => {
        if (trackerVersion !== 7) throw new Error("The start names another tracker version");
        const name = account.provider + ":" + account.providerAccountRef;
        tried.push(name);
        const reason = refusals[name];
        if (reason) return { variant: "refused", reason };
        const start = build(1);
        if (!start.ok) return { variant: "refused", reason: start.error };
        // Every task of a writer names its role. With a profile instead, the session would be held to that one.
        const { stageBindings } = chosen;
        const writing = stageBindings.filter(({ primaryRole }) => primaryRole === "lead");
        const tasks = writing.flatMap(({ stageId }) => start.value.stagePlans[stageId]?.tasks ?? []);
        const free = tasks.length && tasks.every((task) => task.role === "lead" && task.profileId === undefined);
        if (chain && writing.length && !free) throw new Error("The start names one writer");
        if (researcherChain?.length) {
          const researchers = stageBindings.filter(({ primaryRole }) => primaryRole === "researcher")
            .flatMap(({ stageId }) => start.value.stagePlans[stageId]?.tasks ?? []);
          assert.ok(researchers.length);
          for (const task of researchers) {
            assert.equal(task.role, "researcher");
            assert.equal(task.profileId, undefined);
          }
        }
        if (workType === "retro") return { ...account, objective: ticket.objective.text };
        return account;
      },
    } });
    const { admitAuto } = await import("./src/bindings/intake.ts");
    const { chooseLabeledWorkType } = await import("@acharapakha/factory-features/intake/api");
    const { projectId, connectorInstanceId } = project;
    const ticket = { projectId, connectorInstanceId, teamId: "team-1", identifier: "EX-1", id: "id-EX-1",
      sourceRevision: "rev-1", blockerIds: [], workType };
    const own = source.workTypes.find(({ definition }) => definition.typeId === project.workType);
    const label = workType === "retro" ? chooseLabeledWorkType(["retro"], own, source.workTypes) : undefined;
    if (label && (!label.ok || !label.value)) throw new Error("The report label was not selected");
    const result = await admitAuto({ projectId }, { ...source, setupDigest: "setup" }, ticket, () => true,
      () => new Set(checks), ${researchAvailable}, label?.value);
    console.log(JSON.stringify({ result, reads: source.asked.get("EX-1") ?? 0, tried }));
  `;
  return JSON.parse(
    execFileSync(process.execPath, ["--experimental-test-module-mocks", "--input-type=module", "--eval", code], {
      cwd: new URL("../", import.meta.url),
      encoding: "utf8",
      timeout: PROGRAM_LIMIT_MS,
    }),
  );
}

// Why: the factory moves a failed ticket back to To Do. Storage refuses a start that can't show that it read the ticket
// after that, so without the version no second try would ever start.
test("an automatic start says which of the factory's own changes it saw before it read the ticket", () => {
  expect(admit(true).result).toStrictEqual(claude);
});

test("a suspended project still marked ready never asks the tracker for a start", () => {
  expect(admit(false)).toStrictEqual({
    result: { variant: "refused", reason: "project_suspended" },
    reads: 0,
    tried: [],
  });
});

const codex = { provider: "codex", providerAccountRef: "shared-login" };
const claude = { provider: "claude", providerAccountRef: "host-login" };
const other = { provider: "codex", providerAccountRef: "other-login" };
const [CODEX, CLAUDE, OTHER] = ["codex:shared-login", "claude:host-login", "codex:other-login"];
const start = (chain: string[], refusals = {}, failed: string[] = []) =>
  admit(true, chain, undefined, undefined, refusals, failed);
const refused = (reason: string) => ({ variant: "refused", reason });

test("an automatic start asks once for each account of the lead", () => {
  expect(admit(true).result).toStrictEqual(claude);
  expect(start(["writer", "backup"])).toStrictEqual({ result: codex, reads: 1, tried: [CODEX] });
  expect(start(["writer", "backup"], { [CODEX]: "quota_limited" }).tried).toStrictEqual([CODEX]);
  expect(start(["writer", "other"], { [CODEX]: "quota_limited" })).toStrictEqual({
    result: other,
    reads: 1,
    tried: [CODEX, OTHER],
  });
});

// The session chooses from the same list later, so one free account is enough to begin.
test("a writer with two providers starts on the first account that is free", () => {
  expect(start(["writer", "profile-1"])).toStrictEqual({ result: codex, reads: 1, tried: [CODEX] });
  expect(start(["profile-1", "writer"])).toStrictEqual({ result: claude, reads: 1, tried: [CLAUDE] });
  for (const reason of ["quota_limited", "provider_unavailable"])
    expect(start(["writer", "backup", "profile-1"], { [CODEX]: reason })).toStrictEqual({
      result: claude,
      reads: 1,
      tried: [CODEX, CLAUDE],
    });
  expect(start(["writer", "profile-1"], { [CODEX]: "quota_limited", [CLAUDE]: "provider_unavailable" })).toStrictEqual({
    result: refused("provider_unavailable"),
    reads: 1,
    tried: [CODEX, CLAUDE],
  });
});

test("a free account counts only if one of its writers passed the check", () => {
  // The checked writer has no quota, and the free one failed its check.
  expect(start(["profile-1", "writer"], { [CLAUDE]: "quota_limited" }, ["writer"])).toStrictEqual({
    result: refused("profile_not_checked:writer"),
    reads: 1,
    tried: [CLAUDE, CODEX],
  });
  expect(start(["writer", "profile-1"], {}, ["writer"]).result).toStrictEqual(claude);
  expect(start(["writer", "backup"], {}, ["writer"]).result).toStrictEqual(codex);
  expect(admit(true, ["writer", "profile-1"], undefined, undefined, {}, [], ["writer"])).toStrictEqual({
    result: claude,
    reads: 1,
    tried: [CODEX, CLAUDE],
  });
});

test("a free account counts only if another provider can review what its writer makes", () => {
  // Only Codex reviews here.
  expect(admit(true, ["writer", "profile-1"], "ticket_with_review")).toStrictEqual({
    result: claude,
    reads: 1,
    tried: [CODEX, CLAUDE],
  });
});

test("another refusal is not asked again with the next account", () => {
  expect(start(["writer", "profile-1"], { [CODEX]: "agent_busy" })).toStrictEqual({
    result: refused("agent_busy"),
    reads: 1,
    tried: [CODEX],
  });
});

test("a profile without exactly one pool refuses the start before the ticket is read", () => {
  for (const broken of ["unknown", "split"])
    expect(start(["writer", broken])).toStrictEqual({
      result: { variant: "refused", reason: "provider_unavailable" },
      reads: 0,
      tried: [],
    });
});

const research = (refusals: Record<string, string>) =>
  admit(true, ["profile-1"], "research", true, refusals, [], [], ["writer", "other"]);

test("research tries its accounts in order and starts with its full profile chain", () => {
  expect(research({ [CODEX]: "quota_limited" })).toStrictEqual({
    result: other,
    reads: 1,
    tried: [CODEX, OTHER],
  });
});

test("research waits when all its accounts are out of quota", () => {
  expect(research({ [CODEX]: "quota_limited", [OTHER]: "quota_limited" })).toStrictEqual({
    result: refused("quota_limited"),
    reads: 1,
    tried: [CODEX, OTHER],
  });
});

test("research uses the account of the project's own profile, not the lead's", () => {
  expect(admit(true, ["writer"], "research")).toStrictEqual({ result: claude, reads: 1, tried: [CLAUDE] });
  expect(admit(true, ["writer"], "research", true, {}, [], [], []).result).toStrictEqual(claude);
  expect(admit(true, ["writer"], "research", false)).toStrictEqual({
    result: { variant: "refused", reason: "result_unavailable" },
    reads: 0,
    tried: [],
  });
});

test("a report selected by a label starts with a read-only objective", () => {
  const { result } = admit(true, ["writer"], "retro");
  if (!(result && typeof result === "object" && "objective" in result && typeof result.objective === "string"))
    expect.unreachable();
  expect(result.objective).toMatch(/^Work on the ticket without changing anything\./);
});

test("a labeled retro uses the accounts of its initial stage's researcher", () => {
  const { result, reads, tried } = admit(
    true,
    ["profile-1"],
    "retro",
    true,
    { [CODEX]: "quota_limited" },
    [],
    [],
    ["writer", "other"],
  );
  if (!(result && typeof result === "object" && "objective" in result)) expect.unreachable();
  const { objective: _, ...account } = result;
  expect({ result: account, reads, tried }).toStrictEqual({ result: other, reads: 1, tried: [CODEX, OTHER] });
});

import { describe, expect, it, spyOn } from "bun:test";
import { digest } from "@acharapakha/factory-contracts/digest";
import { chooseLabeledWorkType } from "@acharapakha/factory-features/intake/api";
import { checkedProfile } from "@acharapakha/factory-features/session/api";
import * as db from "@acharapakha/factory-platform-db";
import { admitAuto, intakeBindings } from "../src/bindings/intake.ts";
import { admission } from "./fixtures/admission.ts";
import { principal } from "./fixtures/client-sessions.ts";

describe("manual intake", () => {
  it.each([
    { labels: [], requested: undefined, expected: "research" },
    { labels: ["retro"], requested: undefined, expected: "retro" },
    { labels: ["retro"], requested: "ticket_without_validation", expected: "ticket_without_validation" },
  ])(
    "selects $expected for a plan with labels $labels and request $requested",
    async ({ labels, requested, expected }) => {
      const { source, storage } = await admission();
      const { projectId } = source.project;
      const reader = {
        async getIssue(ref: Parameters<typeof source.reader.getIssue>[0]) {
          const issue = await source.reader.getIssue(ref);
          if (!issue.ok) return issue;
          return { ok: true, value: { ...issue.value, title: "Plan: Add a feature", labels } } as const;
        },
      };
      const submitted = new Error("Reached storage with the expected start");
      const mocks = [
        spyOn(db, "isOwner").mockReturnValue(true),
        spyOn(db, "isProjectActive").mockImplementation(storage.isProjectActive),
        spyOn(db, "replayCommand").mockResolvedValue(undefined),
        spyOn(db, "readRuntimeRelease").mockImplementation(storage.readRuntimeRelease),
        spyOn(db, "readTrackerVersion").mockImplementation(storage.readTrackerVersion),
        spyOn(db, "submitIntake").mockImplementation(
          async (...args: Parameters<typeof db.submitIntake> | [unknown, unknown]) => {
            if (args.length === 2) expect.unreachable("expected a manual start");
            const [, , intake, build] = args;
            expect(intake.workType).toBe(expected);
            expect(build(1)).toMatchObject({ ok: true, value: { workDefinition: { typeId: expected } } });
            const instruction = expected === "research" ? "Research" : expected === "retro" ? "Work on" : "Implement";
            expect(intake.ticket.objective.text.startsWith(instruction)).toBe(true);
            throw submitted;
          },
        ),
      ];
      try {
        const submit = new Map(
          intakeBindings({
            db: { resolveScope: async () => ({ ok: true, value: { projectId } }) },
            servingBuild: "test",
            source: async () => ({ ...source, reader }),
            ready: () => true,
            researchAvailable: true,
          }),
        ).get("SubmitIntake");
        if (!submit) expect.unreachable();
        await expect(
          submit(
            principal("owner"),
            {
              commandId: "start",
              schemaId: "urn:factory:intake:SubmitIntake:1",
              payload: { ticketRef: "EX-1", ...(requested && { workType: requested }) },
            },
            { projectId },
          ),
        ).rejects.toBe(submitted);
        expect(source.asked.get("EX-1")).toBe(1);
      } finally {
        for (const mock of mocks) mock.mockRestore();
      }
    },
  );
});

// Automatic admission has no HTTP route. Exercise the binding up to the transaction it requests.
async function admit(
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
) {
  const { source, profiles, provider, checks, tried, storage, accepted } = await admission(
    active,
    refusals,
    failed,
    missing,
  );
  const { project } = source;
  const { projectId, connectorInstanceId } = project;
  const choices = chain
    ? {
        profiles: Object.fromEntries(
          profiles.map((id) => [id, { provider: provider(id), model: "model", effort: "high", modelClass: "coding" }]),
        ),
        bindings: {
          lead: { chain },
          validator: { chain: ["writer"], distinct_provider_from: "lead" },
          ...(researcherChain && { researcher: { chain: researcherChain } }),
        },
      }
    : undefined;
  const ticket = {
    projectId,
    connectorInstanceId,
    teamId: "team-1",
    identifier: "EX-1",
    id: "id-EX-1",
    sourceRevision: "rev-1",
    blockerIds: [],
    workType,
  };
  const own = source.workTypes.find(({ definition }) => definition.typeId === project.workType);
  if (!own) throw new Error();
  const label = workType === "retro" ? chooseLabeledWorkType(["retro"], own, source.workTypes) : undefined;
  if (label && !label.ok) throw new Error();

  const answer = await admitAuto(
    { projectId },
    { ...source, project: { ...project, ...(choices && { choices }) }, setupDigest: "setup" },
    ticket,
    () => true,
    () => checks,
    researchAvailable,
    label?.value,
    {
      ...storage,
      readTrackerVersion: async () => (source.asked.has("EX-1") ? 8 : 7),
      submit: (ctx, request) => {
        expect(request.source.trackerVersion).toBe(7);
        return storage.submit(ctx, request);
      },
    },
  );
  return { result: accepted() ?? answer, reads: source.asked.get("EX-1") ?? 0, tried };
}

const codex = { provider: "codex", providerAccountRef: "shared-login" };
const claude = { provider: "claude", providerAccountRef: "host-login" };
const other = { provider: "codex", providerAccountRef: "other-login" };
const [CODEX, CLAUDE, OTHER] = ["codex:shared-login", "claude:host-login", "codex:other-login"];
const start = (chain: string[], refusals = {}, failed: string[] = []) =>
  admit(true, chain, undefined, undefined, refusals, failed);
const refused = (reason: string) => ({ variant: "refused" as const, reason });

const research = (refusals: Record<string, string>) =>
  admit(true, ["profile-1"], "research", true, refusals, [], [], ["writer", "other"]);

describe("auto intake", () => {
  // Why: the factory moves a failed ticket back to To Do. Storage refuses a start that can't show that it read the ticket
  // after that, so without the version no second try would ever start.
  it("an automatic start says which of the factory's own changes it saw before it read the ticket", async () => {
    expect((await admit(true)).result).toStrictEqual(claude);
  });

  it("starts a ticket with a changed pack and a freshly checked adapter", async () => {
    const { source, release, storage } = await admission();
    const { projectId, connectorInstanceId, workType, profileId, provider } = source.project;
    const pack = release.manifest.components.find(
      ({ kind, family }) => kind === "work_type_pack" && family === "ticket",
    );
    const pin = release.manifest.profiles.find((profile) => profile.profileId === profileId);
    if (!pin || !pack) expect.unreachable();
    pack.digest = digest("earlier-pack");
    const profile = { provider, model: "model", effort: "high", modelClass: "coding" };
    const current = {
      adapterVersion: "updated-adapter",
      configDigest: digest("updated-settings"),
      cliVersion: pin.cli.version,
      cliDigest: pin.cli.digest,
    };
    const passed = new Set([checkedProfile(profileId, profile, current)]);
    const start = (effort: string) =>
      admitAuto(
        { projectId },
        { ...source, setupDigest: "setup", profiles: { [profileId]: { ...profile, effort } } },
        {
          projectId,
          connectorInstanceId,
          workType,
          teamId: "team-1",
          identifier: "EX-1",
          id: "id-EX-1",
          sourceRevision: "rev-1",
          blockerIds: [],
        },
        () => true,
        () => passed,
        true,
        undefined,
        storage,
      );
    expect(await start("low")).toStrictEqual(refused(`profile_not_checked:${profileId}`));
    expect(await start("high")).toMatchObject({ variant: "applied" });
  });

  it("a suspended project still marked ready never asks the tracker for a start", async () => {
    expect(await admit(false)).toStrictEqual({
      result: { variant: "refused", reason: "project_suspended" },
      reads: 0,
      tried: [],
    });
  });

  it("an automatic start asks once for each account of the lead", async () => {
    expect((await admit(true)).result).toStrictEqual(claude);
    expect(await start(["writer", "backup"])).toStrictEqual({ result: codex, reads: 1, tried: [CODEX] });
    expect((await start(["writer", "backup"], { [CODEX]: "quota_limited" })).tried).toStrictEqual([CODEX]);
    expect(await start(["writer", "other"], { [CODEX]: "quota_limited" })).toStrictEqual({
      result: other,
      reads: 1,
      tried: [CODEX, OTHER],
    });
  });

  // The session chooses from the same list later, so one free account is enough to begin.
  it("a writer with two providers starts on the first account that is free", async () => {
    expect(await start(["writer", "profile-1"])).toStrictEqual({ result: codex, reads: 1, tried: [CODEX] });
    expect(await start(["profile-1", "writer"])).toStrictEqual({ result: claude, reads: 1, tried: [CLAUDE] });
    for (const reason of ["quota_limited", "provider_unavailable"])
      expect(await start(["writer", "backup", "profile-1"], { [CODEX]: reason })).toStrictEqual({
        result: claude,
        reads: 1,
        tried: [CODEX, CLAUDE],
      });
    expect(
      await start(["writer", "profile-1"], { [CODEX]: "quota_limited", [CLAUDE]: "provider_unavailable" }),
    ).toStrictEqual({
      result: refused("provider_unavailable"),
      reads: 1,
      tried: [CODEX, CLAUDE],
    });
  });

  it("a free account counts only if one of its writers passed the check", async () => {
    // The checked writer has no quota, and the free one failed its check.
    expect(await start(["profile-1", "writer"], { [CLAUDE]: "quota_limited" }, ["writer"])).toStrictEqual({
      result: refused("profile_not_checked:writer"),
      reads: 1,
      tried: [CLAUDE, CODEX],
    });
    expect((await start(["writer", "profile-1"], {}, ["writer"])).result).toStrictEqual(claude);
    expect((await start(["writer", "backup"], {}, ["writer"])).result).toStrictEqual(codex);
    expect(await admit(true, ["writer", "profile-1"], undefined, undefined, {}, [], ["writer"])).toStrictEqual({
      result: claude,
      reads: 1,
      tried: [CODEX, CLAUDE],
    });
  });

  it("a free account counts only if another provider can review what its writer makes", async () => {
    // Only Codex reviews here.
    expect(await admit(true, ["writer", "profile-1"], "ticket_with_review")).toStrictEqual({
      result: claude,
      reads: 1,
      tried: [CODEX, CLAUDE],
    });
  });

  it("another refusal is not asked again with the next account", async () => {
    expect(await start(["writer", "profile-1"], { [CODEX]: "agent_busy" })).toStrictEqual({
      result: refused("agent_busy"),
      reads: 1,
      tried: [CODEX],
    });
  });

  it("a profile without exactly one pool refuses the start before the ticket is read", async () => {
    for (const broken of ["unknown", "split"])
      expect(await start(["writer", broken])).toStrictEqual({
        result: { variant: "refused", reason: "provider_unavailable" },
        reads: 0,
        tried: [],
      });
  });

  it("research tries its accounts in order and starts with its full profile chain", async () => {
    expect(await research({ [CODEX]: "quota_limited" })).toStrictEqual({
      result: other,
      reads: 1,
      tried: [CODEX, OTHER],
    });
  });

  it("research waits when all its accounts are out of quota", async () => {
    expect(await research({ [CODEX]: "quota_limited", [OTHER]: "quota_limited" })).toStrictEqual({
      result: refused("quota_limited"),
      reads: 1,
      tried: [CODEX, OTHER],
    });
  });

  it("research uses the account of the project's own profile, not the lead's", async () => {
    expect(await admit(true, ["writer"], "research")).toStrictEqual({ result: claude, reads: 1, tried: [CLAUDE] });
    expect((await admit(true, ["writer"], "research", true, {}, [], [], [])).result).toStrictEqual(claude);
    expect(await admit(true, ["writer"], "research", false)).toStrictEqual({
      result: { variant: "refused", reason: "result_unavailable" },
      reads: 0,
      tried: [],
    });
  });

  it("a report selected by a label starts with a read-only objective", async () => {
    const { result } = await admit(true, ["writer"], "retro");
    if (!(result && typeof result === "object" && "objective" in result && typeof result.objective === "string"))
      expect.unreachable();
    expect(result.objective).toMatch(/^Work on the ticket without changing anything\./);
  });

  it("a labeled retro uses the accounts of its initial stage's researcher", async () => {
    const { result, reads, tried } = await admit(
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
});

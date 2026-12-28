import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { PROGRAM_LIMIT_MS } from "./fixtures/programs.ts";

// Automatic admission has no HTTP route. Exercise the binding up to the transaction it requests.
function admit(
  active: boolean,
  chain?: string[],
  workType = "ticket_without_validation",
  researchAvailable = true,
  /** What storage answers for the account of a provider. Any other account may start the ticket. */
  refusals: Record<string, string> = {},
): { result: unknown; reads: number; tried: string[] } {
  const code = `
    import { mock } from "node:test";
    import * as db from "@acharapakha/factory-platform-db";
    import { itemSource } from "./tests/fixtures/items-service.ts";
    const source = await itemSource("demo");
    const { project, shippedPacks } = source;
    const chain = ${JSON.stringify(chain)};
    const refusals = ${JSON.stringify(refusals)};
    const tried = [];
    const profiles = {
      "profile-1": { provider: "claude" }, writer: { provider: "codex" }, backup: { provider: "codex" },
      split: { provider: "codex" },
    };
    if (chain) project.choices = { bindings: { lead: { chain } }, profiles };
    mock.module("@acharapakha/factory-platform-db", { exports: {
      ...db,
      isProjectActive: async () => ${active},
      readRuntimeRelease: async () => ({ releaseId: "release", manifest: {
        components: shippedPacks.map(({ packId, digest }) => ({ kind: "work_type_pack", family: packId, digest })),
      } }),
      readCapacityPools: async (_, id) => {
        const pool = { provider: profiles[id]?.provider,
          providerAccountRef: id === "profile-1" ? "host-login" : "shared-login" };
        return id === "unknown" ? [] : id === "split" ? [pool, pool] : [pool];
      },
      submitIntake: async (_, { account }) => {
        tried.push(account.provider);
        const reason = refusals[account.provider];
        return reason ? { variant: "refused", reason } : account;
      },
    } });
    const { admitAuto } = await import("./src/bindings/intake.ts");
    const { projectId, connectorInstanceId } = project;
    const ticket = { projectId, connectorInstanceId, teamId: "team-1", identifier: "EX-1", id: "id-EX-1",
      sourceRevision: "rev-1", blockerIds: [], workType: "${workType}" };
    const result = await admitAuto({ projectId }, { ...source, setupDigest: "setup" }, ticket, () => true,
      () => new Set(), ${researchAvailable});
    console.log(JSON.stringify({ result, reads: source.asked.size, tried }));
  `;
  return JSON.parse(
    execFileSync(process.execPath, ["--experimental-test-module-mocks", "--input-type=module", "--eval", code], {
      cwd: new URL("../", import.meta.url),
      encoding: "utf8",
      timeout: PROGRAM_LIMIT_MS,
    }),
  );
}

test("a suspended project still marked ready never asks the tracker for a start", () => {
  assert.deepEqual(admit(false), {
    result: { variant: "refused", reason: "project_suspended" },
    reads: 0,
    tried: [],
  });
});

const codex = { provider: "codex", providerAccountRef: "shared-login" };
const claude = { provider: "claude", providerAccountRef: "host-login" };
const start = (chain: string[], refusals = {}) => admit(true, chain, undefined, undefined, refusals);

test("an automatic start asks once for each account of the lead", () => {
  assert.deepEqual(admit(true).result, claude);
  assert.deepEqual(start(["writer", "backup"]), { result: codex, reads: 1, tried: ["codex"] });
  assert.deepEqual(start(["writer", "backup"], { codex: "quota_limited" }).tried, ["codex"]);
});

// The session chooses from the same list later, so one free account is enough to begin.
test("a writer with two providers starts on the first account that is free", () => {
  assert.deepEqual(start(["writer", "profile-1"]), { result: codex, reads: 1, tried: ["codex"] });
  for (const reason of ["quota_limited", "provider_unavailable"])
    assert.deepEqual(start(["writer", "backup", "profile-1"], { codex: reason }), {
      result: claude,
      reads: 1,
      tried: ["codex", "claude"],
    });
  assert.deepEqual(start(["writer", "profile-1"], { codex: "quota_limited", claude: "provider_unavailable" }), {
    result: { variant: "refused", reason: "provider_unavailable" },
    reads: 1,
    tried: ["codex", "claude"],
  });
});

test("another refusal is not asked again with the next account", () => {
  assert.deepEqual(start(["writer", "profile-1"], { codex: "agent_busy" }), {
    result: { variant: "refused", reason: "agent_busy" },
    reads: 1,
    tried: ["codex"],
  });
});

test("a profile without exactly one pool refuses the start before the ticket is read", () => {
  for (const broken of ["unknown", "split"])
    assert.deepEqual(start(["writer", broken]), {
      result: { variant: "refused", reason: "provider_unavailable" },
      reads: 0,
      tried: [],
    });
});

test("research uses the account of the project's own profile, not the lead's", () => {
  const own = { provider: "claude", providerAccountRef: "host-login" };
  assert.deepEqual(admit(true, ["writer"], "research").result, own);
  assert.deepEqual(admit(true, ["writer", "profile-1"], "research").result, own);
  assert.deepEqual(admit(true, ["writer"], "research", false), {
    result: { variant: "refused", reason: "result_unavailable" },
    reads: 0,
    tried: [],
  });
});

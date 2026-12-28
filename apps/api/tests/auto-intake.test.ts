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
): { result: unknown; reads: number } {
  const code = `
    import { mock } from "node:test";
    import * as db from "@acharapakha/factory-platform-db";
    import { itemSource } from "./tests/fixtures/items-service.ts";
    const source = await itemSource("demo");
    const { project, shippedPacks } = source;
    const chain = ${JSON.stringify(chain)};
    const profiles = {
      "profile-1": { provider: "claude" }, writer: { provider: "codex" }, backup: { provider: "codex" },
    };
    if (chain) project.choices = { bindings: { lead: { chain } }, profiles };
    mock.module("@acharapakha/factory-platform-db", { exports: {
      ...db,
      isProjectActive: async () => ${active},
      readRuntimeRelease: async () => ({ releaseId: "release", manifest: {
        components: shippedPacks.map(({ packId, digest }) => ({ kind: "work_type_pack", family: packId, digest })),
      } }),
      readCapacityPools: async (_, id) => [{
        provider: profiles[id].provider, providerAccountRef: id === "profile-1" ? "host-login" : "shared-login",
      }],
      submitIntake: async (_, { account }) => account,
    } });
    const { admitAuto } = await import("./src/bindings/intake.ts");
    const { projectId, connectorInstanceId } = project;
    const ticket = { projectId, connectorInstanceId, teamId: "team-1", identifier: "EX-1", id: "id-EX-1",
      sourceRevision: "rev-1", blockerIds: [], workType: "${workType}" };
    const result = await admitAuto({ projectId }, { ...source, setupDigest: "setup" }, ticket, () => true,
      () => new Set(), ${researchAvailable});
    console.log(JSON.stringify({ result, reads: source.asked.size }));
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
  assert.deepEqual(admit(false), { result: { variant: "refused", reason: "project_suspended" }, reads: 0 });
});

test("automatic starts use the lead's account only when the session cannot switch accounts", () => {
  const account = { provider: "codex", providerAccountRef: "shared-login" };
  assert.deepEqual(admit(true, ["writer"]).result, account);
  assert.deepEqual(admit(true, ["writer", "backup"]).result, account);
  assert.deepEqual(admit(true, ["writer", "profile-1"]).result, { variant: "refused", reason: "provider_unavailable" });
  assert.deepEqual(admit(true).result, { provider: "claude", providerAccountRef: "host-login" });
});

test("research uses the account of the project's own profile, not the lead's", () => {
  const own = { provider: "claude", providerAccountRef: "host-login" };
  assert.deepEqual(admit(true, ["writer"], "research").result, own);
  assert.deepEqual(admit(true, ["writer", "profile-1"], "research").result, own);
  assert.deepEqual(admit(true, ["writer"], "research", false), {
    result: { variant: "refused", reason: "result_unavailable" },
    reads: 0,
  });
});

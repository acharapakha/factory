import { afterEach, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { validateCommandId, validateProjectId } from "@acharapakha/factory-contracts";
import { operations } from "@acharapakha/factory-contracts/operations";
import { ApiError, createClient } from "@acharapakha/factory-contracts/sdk";
import type { Handler } from "../src/bindings/http.ts";
import { readStepUp } from "../src/bindings/http-input.ts";
import { sessions } from "./fixtures/client-sessions.ts";
import { closeFixtures } from "./fixtures/folder.ts";
import { baseUrl, serveSdk } from "./fixtures/http.ts";

function open(...routes: string[]) {
  const proofs: unknown[] = [];
  const capture: Handler = (_, __, ___, stepUp) => {
    proofs.push(stepUp ?? null);
    return {};
  };
  const projectId = "proj-1";
  if (!validateProjectId(projectId)) throw new Error();
  const send = serveSdk(
    {
      clientAuth: sessions().clientAuth,
      archived: new Set(["history"]),
      visibleProjects: ({ principalScopeId }) => (principalScopeId === "alice" ? [{ projectId, name: "one" }] : []),
    },
    routes.map((id) => [id, capture]),
  );
  return { send, proofs: () => proofs };
}

describe("terminal", () => {
  afterEach(() => closeFixtures());
  // Discovery names bound operations and filters projects using the authenticated principal on each read.
  it("capabilities describe registration and hide inaccessible projects", async () => {
    open("GetWorkStatus", "GetMachineCommand");
    const client = (token: string, projectId = "proj-1") => createClient({ baseUrl, token, projectId });
    const alice = client("synthetic-alice");
    expect<unknown>((await alice.getCapabilities()).authorizedChoices).toStrictEqual(["proj-1"]);
    expect((await alice.getCapabilities()).operations).toStrictEqual([
      "GetCapabilities",
      "GetMachineCommand",
      "GetVersions",
    ]);
    expect((await alice.getProjectCapabilities()).operations).toStrictEqual([
      "GetProjectCapabilities",
      "GetWorkStatus",
    ]);
    expect((await client("synthetic-bob").getCapabilities()).authorizedChoices).toStrictEqual([]);
    const problems = [];
    for (const [token, path] of [
      ["synthetic-bob", "proj-1/capabilities"],
      ["synthetic-alice", "missing/capabilities"],
      ["synthetic-alice", "proj-1/runs/run-1/activity"],
      ["synthetic-alice", "proj-1/work/item-1/timing"],
    ] as const) {
      const response = await fetch(`${baseUrl}/v1/projects/${path}`, {
        headers: { authorization: `Bearer ${token}` },
      });
      if (response.status !== 404) expect.unreachable();
      expect(response.headers.get("cache-control")).toBe("no-store");
      const value: unknown = await response.json();
      if (!(typeof value === "object" && value !== null && "correlationId" in value && "code" in value))
        expect.unreachable();
      const { correlationId, ...problem } = value;
      if (typeof correlationId !== "string") expect.unreachable();
      problems.push(problem);
    }
    if (problems[0]?.code !== "access_denied") expect.unreachable();
    for (const problem of problems.slice(1)) expect(problem).toStrictEqual(problems[0]);
  });

  // A caller can bypass discovery and post directly. Refuse before reaching the write handler.
  it("an archived admission gate answers a direct command with access denied", async () => {
    const { proofs } = open("DrainAdmission");
    const client = createClient({ baseUrl, token: "synthetic-alice", projectId: "history" });
    const commandId = "drain";
    if (!validateCommandId(commandId)) expect.unreachable();
    await expect(
      client.drainAdmission({
        commandId,
        schemaId: "urn:factory:intake:DrainAdmission:1",
        payload: { draining: true },
      }),
    ).rejects.toThrow(expect.toSatisfy((error) => error instanceof ApiError && error.problem.code === "access_denied"));
    expect(proofs()).toStrictEqual([]);
  });

  // Ambiguous proofs must never authorize an approval or appear in an error response.
  it("only a single full proof on a step-up operation reaches its handler", async () => {
    const path = "/v1/projects/proj-1/approvals/appr-1";
    const { send: postRequest, proofs } = open("SubmitApprovalDecision", "GetApproval");
    const approval = JSON.stringify({
      commandId: "cmd-1",
      schemaId: "urn:factory:security:SubmitApprovalDecision:1",
      payload: { expectedDigest: `sha256:${"a".repeat(64)}`, decision: "approve" },
    });
    const challenge = ["factory-challenge-id", "challenge-1"] as const;
    const proof = ["factory-step-up", "proof-canary"] as const;
    async function send(lines: readonly (readonly [string, string])[], post = true, body = approval) {
      const headers: Record<string, string[]> = {};
      for (const [key, value] of lines) headers[key] = [...(headers[key] ?? []), value];
      const response = await postRequest(
        path + (post ? "/responses" : ""),
        {
          method: post ? "POST" : "GET",
          headers: { authorization: "Bearer synthetic-alice", "content-type": "application/json" },
          ...(post && { body }),
        },
        headers,
      );
      expect(await response.text()).not.toMatch(/proof-canary|challenge-1/);
      return response.status;
    }
    const denial = approval.replace('"approve"', '"deny","note":"no"');
    expect(await send([challenge, proof], true, denial)).toBe(400);
    expect(await send([], true, denial)).toBe(202);
    expect(await send([])).toBe(202);
    expect(await send([challenge, proof])).toBe(202);
    for (const headers of [[challenge], [proof], [challenge, challenge, proof], [challenge, proof, proof]]) {
      expect(await send(headers)).toBe(400);
    }
    expect(await send([challenge, proof], false)).toBe(400);
    expect(proofs()).toStrictEqual([null, null, { challengeId: "challenge-1", proof: "proof-canary" }]);
  });

  // Clients rely on the catalogue to know when a proof is required.
  it("step-up header policy matches the generated catalogue for every command", async () => {
    const catalogue = JSON.parse(
      readFileSync(new URL("../../../packages/contracts/documents/catalogue.json", import.meta.url), "utf8"),
    ) as { operations: { operationId: string; stepUp?: "optional" | "required" }[] };
    const commandRoutes = operations.filter(({ input }) => input?.kind === "command");
    const observed = new Map<string, "optional" | "required">();
    for (const { operationId } of commandRoutes) {
      const accepts = (headersDistinct: Record<string, string[]>) => !!readStepUp({ headersDistinct }, operationId);
      const plain = accepts({});
      const withProof = accepts({ "factory-challenge-id": ["challenge-1"], "factory-step-up": ["proof-canary"] });
      if (!(plain || withProof)) expect.unreachable(operationId);
      if (withProof) observed.set(operationId, plain ? "optional" : "required");
    }
    expect(observed).toStrictEqual(
      new Map(catalogue.operations.flatMap(({ operationId, stepUp }) => (stepUp ? [[operationId, stepUp]] : []))),
    );
  });
});

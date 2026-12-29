import { expect, onTestFinished, test } from "bun:test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { type IncomingMessage, request } from "node:http";
import { validateCommandId } from "@acharapakha/factory-contracts";
import { operations } from "@acharapakha/factory-contracts/operations";
import { ApiError, createClient } from "@acharapakha/factory-contracts/sdk";
import "@acharapakha/factory-testkit/leftovers";

async function open(routes: string) {
  const child = spawn(
    process.execPath,
    [
      "--input-type=module",
      "--eval",
      `
    import { startHttp } from "./src/bindings/http.ts";
    import { sessions } from "./tests/fixtures/client-sessions.ts";
    const { clientAuth } = sessions();
    const proofs = [];
    const capture = (_principal, _input, _params, stepUp) => { proofs.push(stepUp ?? null); return {}; };
    const server = await startHttp({
      host: "127.0.0.1", port: 0, clientAuth, archived: new Set(["history"]),
      visibleProjects: ({ principalScopeId }) =>
        principalScopeId === "alice" ? [{ projectId: "proj-1", name: "one" }] : [],
    }, [${routes}]);
    process.send("http://127.0.0.1:" + server.address().port);
    process.on("message", (message) => { if (message === "proofs") process.send(proofs); });
  `,
    ],
    {
      cwd: new URL("../", import.meta.url),
      env: {},
      stdio: ["ignore", "ignore", "inherit", "ipc"],
    },
  );
  const closed = once(child, "close");
  onTestFinished(async () => {
    child.kill();
    await closed;
  });
  const [baseUrl]: unknown[] = await Promise.race([once(child, "message"), closed]);
  if (!(typeof baseUrl === "string")) expect.unreachable();
  return {
    baseUrl,
    async proofs() {
      const reply = once(child, "message");
      child.send("proofs");
      const [result]: unknown[] = await Promise.race([reply, closed]);
      return result;
    },
  };
}

// Discovery names bound operations and filters projects using the authenticated principal on each read.
test("capabilities describe registration and hide inaccessible projects", async () => {
  const { baseUrl } = await open('["GetWorkStatus", capture], ["GetMachineCommand", capture]');
  const client = (token: string, projectId = "proj-1") => createClient({ baseUrl, token, projectId });
  const alice = client("synthetic-alice");
  expect<unknown>((await alice.getCapabilities()).authorizedChoices).toStrictEqual(["proj-1"]);
  expect((await alice.getCapabilities()).operations).toStrictEqual([
    "GetCapabilities",
    "GetMachineCommand",
    "GetVersions",
  ]);
  expect((await alice.getProjectCapabilities()).operations).toStrictEqual(["GetProjectCapabilities", "GetWorkStatus"]);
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
test("an archived admission gate answers a direct command with access denied", async () => {
  const { baseUrl, proofs } = await open('["DrainAdmission", capture]');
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
  expect(await proofs()).toStrictEqual([]);
});

// Use raw header lines so Node cannot coalesce duplicates before the request reaches the server.
test("only a single full proof on a step-up operation reaches its handler", async () => {
  const path = "/v1/projects/proj-1/approvals/appr-1";
  const { baseUrl, proofs } = await open('["SubmitApprovalDecision", capture], ["GetApproval", capture]');
  const approval = JSON.stringify({
    commandId: "cmd-1",
    schemaId: "urn:factory:security:SubmitApprovalDecision:1",
    payload: { expectedDigest: `sha256:${"a".repeat(64)}`, decision: "approve" },
  });
  const challenge = ["Factory-Challenge-Id", "challenge-1"];
  const proof = ["Factory-Step-Up", "proof-canary"];
  async function send(headers: string[], post = true, body = approval) {
    const call = request(baseUrl + path + (post ? "/responses" : ""), {
      method: post ? "POST" : "GET",
      headers: [
        "Host",
        new URL(baseUrl).host,
        "Authorization",
        "Bearer synthetic-alice",
        ...headers,
        ...(post ? ["Content-Type", "application/json", "Content-Length", String(Buffer.byteLength(body))] : []),
      ],
    });
    call.end(post ? body : undefined);
    const [response] = (await once(call, "response")) as [IncomingMessage];
    let output = "";
    for await (const chunk of response) output += String(chunk);
    expect(output).not.toMatch(/proof-canary|challenge-1/);
    return response.statusCode;
  }
  const denial = approval.replace('"approve"', '"deny","note":"no"');
  expect(await send([...challenge, ...proof], true, denial)).toBe(400);
  expect(await send([], true, denial)).toBe(202);
  expect(await send([])).toBe(202);
  expect(await send([...challenge, ...proof])).toBe(202);
  for (const headers of [
    challenge,
    proof,
    [...challenge, ...challenge, ...proof],
    [...challenge, ...proof, ...proof],
  ]) {
    expect(await send(headers)).toBe(400);
  }
  expect(await send([...challenge, ...proof], false)).toBe(400);
  expect(await proofs()).toStrictEqual([null, null, { challengeId: "challenge-1", proof: "proof-canary" }]);
});

test("step-up header policy matches the generated catalogue for every command", async () => {
  const catalogue = JSON.parse(
    readFileSync(new URL("../../../packages/contracts/documents/catalogue.json", import.meta.url), "utf8"),
  ) as { operations: { operationId: string; stepUp?: "optional" | "required" }[] };
  const commandRoutes = operations.filter(({ input }) => input?.kind === "command");
  const { baseUrl } = await open(
    commandRoutes.map(({ operationId }) => `[${JSON.stringify(operationId)}, capture]`).join(", "),
  );
  const observed = new Map<string, "optional" | "required">();
  for (const { operationId, path, method } of commandRoutes) {
    const url = baseUrl + path.replaceAll(/\{[^}]+\}/g, "target-1");
    // The binding checks headers before it invites the client to send a body.
    async function acceptsHeaders(headers: Record<string, string>) {
      const call = request(url, {
        method,
        headers: {
          authorization: "Bearer synthetic-alice",
          expect: "100-continue",
          "content-type": "application/json",
          "content-length": "2",
          ...headers,
        },
      });
      let continued = false;
      call.once("continue", () => {
        continued = true;
        call.end("{}");
      });
      call.flushHeaders();
      const [response] = (await once(call, "response")) as [IncomingMessage];
      response.resume();
      expect(response.statusCode, operationId).toBe(400);
      return continued;
    }
    const plain = await acceptsHeaders({});
    const withProof = await acceptsHeaders({
      "Factory-Challenge-Id": "challenge-1",
      "Factory-Step-Up": "proof-canary",
    });
    if (!(plain || withProof)) expect.unreachable(operationId);
    if (withProof) observed.set(operationId, plain ? "optional" : "required");
  }
  expect(observed).toStrictEqual(
    new Map(catalogue.operations.flatMap(({ operationId, stepUp }) => (stepUp ? [[operationId, stepUp]] : []))),
  );
});

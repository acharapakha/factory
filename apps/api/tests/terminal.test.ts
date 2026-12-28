import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { type IncomingMessage, request } from "node:http";
import { type TestContext, test } from "node:test";
import { validateCommandId } from "@acharapakha/factory-contracts";
import { operations } from "@acharapakha/factory-contracts/operations";
import { ApiError, createClient } from "@acharapakha/factory-contracts/sdk";
import "@acharapakha/factory-testkit/leftovers";

async function open(t: TestContext, routes: string) {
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
  t.after(async () => {
    child.kill();
    await closed;
  });
  const [baseUrl]: unknown[] = await Promise.race([once(child, "message"), closed]);
  assert.ok(typeof baseUrl === "string");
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
test("capabilities describe registration and hide inaccessible projects", async (t) => {
  const { baseUrl } = await open(t, '["GetWorkStatus", capture], ["GetMachineCommand", capture]');
  const client = (token: string, projectId = "proj-1") => createClient({ baseUrl, token, projectId });
  const alice = client("synthetic-alice");
  assert.deepEqual((await alice.getCapabilities()).authorizedChoices, ["proj-1"]);
  assert.deepEqual((await alice.getCapabilities()).operations, ["GetCapabilities", "GetMachineCommand", "GetVersions"]);
  assert.deepEqual((await alice.getProjectCapabilities()).operations, ["GetProjectCapabilities", "GetWorkStatus"]);
  assert.deepEqual((await client("synthetic-bob").getCapabilities()).authorizedChoices, []);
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
    assert.equal(response.status, 404);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const value: unknown = await response.json();
    assert.ok(typeof value === "object" && value !== null && "correlationId" in value && "code" in value);
    const { correlationId, ...problem } = value;
    assert.equal(typeof correlationId, "string");
    problems.push(problem);
  }
  assert.equal(problems[0]?.code, "access_denied");
  for (const problem of problems.slice(1)) assert.deepEqual(problem, problems[0]);
});

// A caller can bypass discovery and post directly. Refuse before reaching the write handler.
test("an archived admission gate answers a direct command with access denied", async (t) => {
  const { baseUrl, proofs } = await open(t, '["DrainAdmission", capture]');
  const client = createClient({ baseUrl, token: "synthetic-alice", projectId: "history" });
  const commandId = "drain";
  assert.ok(validateCommandId(commandId));
  await assert.rejects(
    client.drainAdmission({
      commandId,
      schemaId: "urn:factory:intake:DrainAdmission:1",
      payload: { draining: true },
    }),
    (error) => error instanceof ApiError && error.problem.code === "access_denied",
  );
  assert.deepEqual(await proofs(), []);
});

// Use raw header lines so Node cannot coalesce duplicates before the request reaches the server.
test("only a single full proof on a step-up operation reaches its handler", async (t) => {
  const path = "/v1/projects/proj-1/approvals/appr-1";
  const { baseUrl, proofs } = await open(t, '["SubmitApprovalDecision", capture], ["GetApproval", capture]');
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
    assert.doesNotMatch(output, /proof-canary|challenge-1/);
    return response.statusCode;
  }
  const denial = approval.replace('"approve"', '"deny","note":"no"');
  assert.equal(await send([...challenge, ...proof], true, denial), 400);
  assert.equal(await send([], true, denial), 202);
  assert.equal(await send([]), 202);
  assert.equal(await send([...challenge, ...proof]), 202);
  for (const headers of [
    challenge,
    proof,
    [...challenge, ...challenge, ...proof],
    [...challenge, ...proof, ...proof],
  ]) {
    assert.equal(await send(headers), 400);
  }
  assert.equal(await send([...challenge, ...proof], false), 400);
  assert.deepEqual(await proofs(), [null, null, { challengeId: "challenge-1", proof: "proof-canary" }]);
});

test("step-up header policy matches the generated catalogue for every command", async (t) => {
  const catalogue = JSON.parse(
    readFileSync(new URL("../../../packages/contracts/documents/catalogue.json", import.meta.url), "utf8"),
  ) as { operations: { operationId: string; stepUp?: "optional" | "required" }[] };
  const commandRoutes = operations.filter(({ input }) => input?.kind === "command");
  const { baseUrl } = await open(
    t,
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
      assert.equal(response.statusCode, 400, operationId);
      return continued;
    }
    const plain = await acceptsHeaders({});
    const withProof = await acceptsHeaders({
      "Factory-Challenge-Id": "challenge-1",
      "Factory-Step-Up": "proof-canary",
    });
    assert.ok(plain || withProof, operationId);
    if (withProof) observed.set(operationId, plain ? "optional" : "required");
  }
  assert.deepEqual(
    observed,
    new Map(catalogue.operations.flatMap(({ operationId, stepUp }) => (stepUp ? [[operationId, stepUp]] : []))),
  );
});

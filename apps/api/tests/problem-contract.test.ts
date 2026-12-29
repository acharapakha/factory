import { expect, onTestFinished, test } from "bun:test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { decodeProblemCore } from "@acharapakha/factory-contracts";
import { operations } from "@acharapakha/factory-contracts/operations";
import type { scanJson } from "@acharapakha/factory-features/gateway/api";
import { PROGRAM_LIMIT_MS } from "./fixtures/programs.ts";

type Refusal = Exclude<Awaited<ReturnType<typeof scanJson>>, "clean">;
const refusals = {
  quarantined: { mode: "match", status: 403, retryable: false },
  scan_timeout: { mode: "timeout", status: 504, retryable: true },
  POLICY_STORE_UNAVAILABLE: { mode: "unavailable", status: 503, retryable: true },
} satisfies Record<Refusal, { mode: string; status: number; retryable: boolean }>;

// ChangeProject takes only a UUID.
const commandId = "00000000-0000-4000-8000-000000000003";
const expectedDigest = `sha256:${"a".repeat(64)}`;
const target = { variant: "run", runId: "run-1" };
const requests = {
  SubmitIntake: [{ ticketRef: "EX-1" }],
  DrainAdmission: [{ draining: true }],
  SetAdmission: [{ mode: "auto", maxOpen: 1 }],
  AnswerSuggestion: [{ number: 1, resultDigest: expectedDigest, choice: "accept" }],
  SubmitDirection: [{ traversalId: "visit-1", resultDigest: expectedDigest, choice: "decline" }, "1"],
  AnswerAsk: [{ askId: "ask", replyTo: "ask", choice: { variant: "option", optionId: "o2" } }, "1"],
  SubmitSteer: [{ variant: "direct", target, text: "Check this", reviewedThrough: 0 }],
  StopWork: [{ runId: target.runId }],
  ResumeWork: [{ target }],
  CancelWork: [{ target }],
  IssueApprovalChallenge: [{ expectedDigest }],
  SubmitApprovalDecision: [{ expectedDigest, decision: "approve" }],
  WithdrawApproval: [{ expectedDigest }],
  SendBackApproval: [{ expectedDigest, note: "Check this" }],
  HumanReport: [{ commandId, outcome: "done" }, "1"],
  ControlProjectLifecycle: [{ variant: "suspend" }, "1"],
  ChangeProject: [{ effort: "high" }, "1"],
  RequestProject: [{ requestId: "00000000-0000-4000-8000-000000000002", repository: "octo/docs", linearTeam: "Docs" }],
  AddOwn: [{ requestId: commandId, kind: "skill", name: "one", files: [{ path: "SKILL.md", content: "x" }], why: "x" }],
  UndoOwn: [{ requestId: commandId, commit: "abcd" }],
} satisfies Partial<Record<(typeof operations)[number]["operationId"], [object, string?]>>;

type ProblemResponse = { description: string; content: Record<string, unknown> };
type OpenApi = {
  paths: Record<
    string,
    Record<
      string,
      {
        "x-factory-problems": string[];
        responses: Record<string, ProblemResponse>;
      }
    >
  >;
};

function document(name: string): unknown {
  return JSON.parse(
    readFileSync(new URL(`../../../packages/contracts/documents/${name}.json`, import.meta.url), "utf8"),
  );
}

// Why: a client is written from the contract. A refusal that it doesn't name comes as a surprise.
test("HTTP operations declare their secret-scan refusals and statuses", async () => {
  const catalogue = document("catalogue") as { operations: { operationId: string; problems: string[] }[] };
  const publicApi = document("openapi.public.v1") as OpenApi;
  const instanceApi = document("openapi.instance.v1") as OpenApi;
  const child = spawn(
    process.execPath,
    ["--experimental-test-module-mocks", "--import", "./tests/stand-ins/problem-contract.ts", "src/main.ts"],
    {
      cwd: new URL("../", import.meta.url),
      env: {},
      stdio: ["ignore", "pipe", "inherit"],
      timeout: PROGRAM_LIMIT_MS,
    },
  );
  const closed = once(child, "close");
  onTestFinished(async () => {
    child.kill();
    await closed;
  });
  const [line]: unknown[] = await Promise.race([once(child.stdout, "data"), closed]);
  const baseUrl = /^Listening on (http:\/\/127\.0\.0\.1:\d+)\s*$/.exec(String(line))?.[1];
  if (!baseUrl) expect.unreachable("HTTP service did not start");
  const place = (path: string) =>
    baseUrl + path.replace("{projectId}", "00000000-0000-4000-8000-000000000001").replace("{id}", "item-1");
  // The delivery order is a read. Even a caller whose writes fail scanning can see it, only in their project.
  const path = "/v1/projects/{projectId}/delivery-order";
  const headers = { authorization: "Bearer synthetic-match" };
  const order = await fetch(place(path), { headers });
  if (order.status !== 200) expect.unreachable();
  expect(order.headers.get("cache-control")).toBe("no-store");
  await order.body?.cancel();
  const denied = await fetch(place(path).replace("000000000001", "000000000002"), { headers });
  const refusal = decodeProblemCore(await denied.json());
  if (refusal?.code !== "access_denied") expect.unreachable();
  if (!publicApi.paths[path]?.get?.["x-factory-problems"].includes("access_denied")) expect.unreachable();
  // Every write that the service serves is scanned. One without a case above would answer that its input is wrong.
  for (const { operationId, method, path, input } of operations) {
    if ((input?.kind !== "command" && input?.kind !== "json") || operationId in requests) continue;
    const response: Response = await fetch(place(path), {
      method,
      headers: { authorization: "Bearer synthetic-match", "content-type": "application/json" },
      body: "{}",
    });
    const problem = decodeProblemCore(await response.json());
    expect(problem?.code, `${operationId} is served, so it needs a case`).toBe("access_denied");
  }
  for (const [operationId, [payload, expectedRevision]] of Object.entries(requests)) {
    const route = operations.find((route) => route.operationId === operationId);
    if (!route?.input) expect.unreachable(operationId);
    const { method, path, input } = route;
    if (!(input.kind === "command" || input.kind === "json")) expect.unreachable(operationId);
    const body = input.kind === "json" ? payload : { commandId, schemaId: input.schemaId, payload, expectedRevision };
    const entry = catalogue.operations.find((entry) => entry.operationId === operationId);
    const api = route.scope === "instance" ? instanceApi : publicApi;
    const documented = api.paths[path]?.[method.toLowerCase()];
    if (!(entry && documented)) expect.unreachable(operationId);
    for (const [code, { mode, status, retryable }] of Object.entries(refusals)) {
      const label = `${operationId}: ${code}`;
      const response: Response = await fetch(place(path), {
        method,
        headers: { authorization: `Bearer synthetic-${mode}`, "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      expect(response.status, label).toBe(status);
      expect(response.headers.get("content-type"), label).toBe("application/problem+json");
      const problem = decodeProblemCore(await response.json());
      if (!problem) expect.unreachable(label);
      expect({ code: problem.code, status: problem.status, retryable: problem.retryable }, label).toStrictEqual({
        code,
        status,
        retryable,
      });
      if (!entry.problems.includes(problem.code)) expect.unreachable(`${label} is missing from the catalogue`);
      if (!documented["x-factory-problems"].includes(problem.code))
        expect.unreachable(`${label} is missing from OpenAPI`);
      const answer: ProblemResponse | undefined = documented.responses[response.status];
      const missing = `${label} has no HTTP ${response.status} declaration`;
      if (!answer) expect.unreachable(missing);
      if (!answer.description.split(", ").includes(problem.code)) expect.unreachable(missing);
      if (!answer.content["application/problem+json"]) expect.unreachable(missing);
    }
  }
});

import { afterEach, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { decodeProblemCore } from "@acharapakha/factory-contracts";
import { operations } from "@acharapakha/factory-contracts/operations";
import type { scanJson } from "@acharapakha/factory-features/gateway/api";
import { principal } from "./fixtures/client-sessions.ts";
import { closeFixtures } from "./fixtures/folder.ts";
import { baseUrl, service } from "./fixtures/http.ts";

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
  RemoveHandoff: [{ handoffId: "handoff-1" }],
  AnswerSuggestion: [{ number: 1, resultDigest: expectedDigest, choice: "accept" }],
  SubmitDirection: [{ traversalId: "visit-1", resultDigest: expectedDigest, choice: "decline" }, "1"],
  AnswerAsk: [{ askId: "ask", replyTo: "ask", choice: { variant: "option", optionId: "o2" } }, "1"],
  SubmitSteer: [{ variant: "direct", target, text: "Check this", reviewedThrough: 0 }],
  PauseWork: [{}, "1"],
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

describe("problem contract", () => {
  afterEach(() => closeFixtures());
  // Why: a client is written from the contract. A refusal that it doesn't name comes as a surprise.
  it("HTTP operations declare their secret-scan refusals and statuses", async () => {
    const catalogue = document("catalogue") as { operations: { operationId: string; problems: string[] }[] };
    const publicApi = document("openapi.public.v1") as OpenApi;
    const instanceApi = document("openapi.instance.v1") as OpenApi;
    let mode = "";
    const fetch = service(
      {
        clientAuth: (token) => ({
          authenticate: async () => {
            mode = token;
            return { ok: true, value: principal("holder") };
          },
        }),
        checks: {
          protectedValues: [],
          scanner: {
            async scan() {
              if (mode === "synthetic-timeout") return { ok: false, error: { kind: "timeout", limitMs: 1 } };
              if (mode === "synthetic-unavailable") return { ok: false, error: { kind: "report-malformed" } };
              return {
                ok: true,
                value: [{ kind: "rule", rule: "test", startLine: 1, startColumn: 1, endLine: 1, endColumn: 2 }],
              };
            },
          },
        },
      },
      Object.keys(requests).map((id) => [
        id,
        async (_, __, ___, ____, check) => {
          await check?.();
          throw new Error("expected refusal");
        },
      ]),
    );
    const place = (path: string) =>
      baseUrl + path.replace("{projectId}", "00000000-0000-4000-8000-000000000001").replace("{id}", "item-1");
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
});

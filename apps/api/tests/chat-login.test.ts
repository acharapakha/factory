import { afterEach, describe, expect, it, spyOn } from "bun:test";
import { type ClientPrincipal, validateProjectId } from "@acharapakha/factory-contracts";
import { operations } from "@acharapakha/factory-contracts/operations";
import * as db from "@acharapakha/factory-platform-db";
import { intakeBindings } from "../src/bindings/intake.ts";
import { chatOf, principal } from "./fixtures/client-sessions.ts";
import { closeFixtures } from "./fixtures/folder.ts";
import { baseUrl as base, service } from "./fixtures/http.ts";
import { itemSource } from "./fixtures/items-service.ts";

/** What the owner's chats may do. A new operation belongs here or below, or the first test fails. */
const READS = [
  "GetAdmission",
  "GetApproval",
  "GetApprovalMark",
  "GetCapabilities",
  "GetCommand",
  "GetDeliveryOrder",
  "GetEntryEvidence",
  "GetHumanStep",
  "GetHumanStepDetails",
  "GetInbox",
  "GetItemRunHistory",
  "GetItemRunSpend",
  "GetProjectCapabilities",
  "GetProjectSpend",
  "GetResearchResult",
  "GetResult",
  "GetSpend",
  "GetTicket",
  "GetTicketQueue",
  "GetWorkProgress",
  "GetWorkReason",
  "GetWorkReview",
  "GetWorkReviewHistory",
  "GetWorkRuns",
  "GetWorkStatus",
  "GetWriterConversation",
  "GetWriterTalk",
  "ListHumanSteps",
  "ListInstanceProjects",
  "ListWork",
  "ListWorkWithTicketUrls",
];
const WRITES = ["RequestProject", "SubmitIntake"];
const REFUSED = [
  // The owner's approvals and settings, and what counts as the owner's words.
  "AnswerAsk",
  "AnswerSuggestion",
  "ListHandoffs",
  "RemoveHandoff",
  "AskDesk",
  "AskTicket",
  "GetTicketChat",
  "GetApprovalChallenge",
  "GetApprovalQuestion",
  "GetApprovalReturns",
  "GetInstanceSettingsChallenge",
  "GetSettingsChallenge",
  "HumanReport",
  "IssueApprovalChallenge",
  "IssueInstanceSettingsChallenge",
  "IssueSettingsChallenge",
  "SendBackApproval",
  "SubmitApprovalDecision",
  "SubmitDirection",
  "SubmitSteer",
  "UpdateMachineSettings",
  "UpdateProjectSettings",
  "UpdateUserSettings",
  "VerifyInstanceSettingsChallenge",
  "VerifySettingsChallenge",
  "WithdrawApproval",
  // The owner's own layer.
  "AddOwn",
  "ListOwn",
  "UndoOwn",
  // Control over work, projects and access.
  "CancelWork",
  "ChangeProject",
  "ChooseNewVersion",
  "ControlEnrollment",
  "ControlProjectLifecycle",
  "CreateProject",
  "DiscardDraft",
  "DrainAdmission",
  "PauseWork",
  "PrepareEnrollment",
  "ResumeWork",
  "SetAdmission",
  "StopWork",
  "SwitchProjectPlace",
  "TakeOverWork",
  "UploadEnrollmentSecret",
  // What an agent does right now, and where a ticket's time went. No chat needs these so far.
  "OpenRunFolder",
  "GetRunActions",
  "GetRunActivity",
  "GetRunCommand",
  "GetRunOutput",
  "GetWorkPath",
  "GetWorkTiming",
  "ListSuggestions",
  "ListSuggestionWork",
  // Nothing serves these yet.
  "AcquireLease",
  "CloseAttach",
  "ComposeConfiguration",
  "ForceReleaseLease",
  "GetAttachInstructions",
  "GetConversation",
  "GetEffectiveSettings",
  "GetInboxEntry",
  "GetInstanceEffectiveSettings",
  "GetLeaseQueuePosition",
  "GetMachineCommand",
  "GetNewVersion",
  "GetWorkContext",
  "ListLeases",
  "RegisterResource",
  "ReleaseLease",
  "RenewLease",
  "RequestInteractiveAttach",
  "RetireResource",
  "SubmitAttachInstruction",
];
const ALLOWED = [...READS, ...WRITES];

/** The HTTP service with a handler behind every operation of the contract. Each handler only says that it was reached. */
function serve() {
  const own = ["GetVersions", "GetCapabilities", "GetProjectCapabilities"];
  const owner = principal("holder");
  const projectId = "p";
  if (!validateProjectId(projectId)) throw new Error();
  const fetch = service(
    {
      visibleProjects: () => [{ projectId, name: "one" }],
      clientAuth: (token) => ({
        authenticate: async () => ({ ok: true, value: token === "token-chat" ? chatOf(owner) : owner }),
      }),
    },
    operations
      .filter(({ operationId }) => !own.includes(operationId))
      .map(({ operationId }) => [operationId, () => ({ reached: operationId })]),
  );
  return async (who: "owner" | "chat", { method, path }: { method: string; path: string }) => {
    const response = await fetch(base + path.replaceAll(/\{\w+\}/g, "p"), {
      method,
      headers: { authorization: `Bearer token-${who}`, "content-type": "application/json" },
      ...(method !== "GET" && { body: "{}" }),
    });
    return (await response.json()) as { code?: string; operations?: string[] };
  };
}

describe("takeover login", () => {
  afterEach(closeFixtures);

  it("can take over through HTTP and cannot issue another write", async () => {
    const owner = principal("owner");
    const agent: ClientPrincipal = { ...chatOf(owner), origin: "takeover" };
    const run: ClientPrincipal = { ...agent, origin: "run" };
    const connector: ClientPrincipal = { ...agent, origin: "connector" };
    const calls: ClientPrincipal[] = [];
    const fetch = service(
      {
        clientAuth: (token) => ({
          authenticate: async () => ({
            ok: true,
            value: token === "test-grant" ? agent : token === "test-run" ? run : connector,
          }),
        }),
      },
      [
        [
          "TakeOverWork",
          (caller) => {
            calls.push(caller);
            return { reached: true };
          },
        ],
        ...operations
          .filter(({ method, operationId }) => method !== "GET" && operationId !== "TakeOverWork")
          .map(({ operationId }) => [operationId, () => expect.unreachable()] as const),
      ],
    );
    const post = (path: string, token: string) =>
      fetch(base + path, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ commandId: "take", schemaId: "urn:factory:work:TakeOverWork:1", payload: {} }),
      });
    const path = "/v1/projects/p/items/i/take-over";
    for (const token of ["test-run", "test-connector"]) {
      const refusal = await post(path, token);
      expect(refusal.status).toBe(404);
      expect((await refusal.json()).title).toContain("login create <agent> --takeover");
    }
    expect(calls).toEqual([]);
    expect((await post(path, "test-grant")).status).toBe(202);
    expect(calls).toEqual([agent]);
    for (const { method, path, operationId } of operations) {
      if (method === "POST" && operationId !== "TakeOverWork")
        expect((await post(path.replaceAll(/\{\w+\}/g, "p"), "test-grant")).status, operationId).toBe(404);
    }
  });
});

describe("local MCP logins", () => {
  afterEach(closeFixtures);

  it.each(["mcp-read", "mcp-takeover"] as const)("reads tracker text through GetTicket with %s", async (origin) => {
    const source = await itemSource("p");
    const { projectId } = source.project;
    const login: ClientPrincipal = { ...chatOf(principal("owner")), origin };
    const active = spyOn(db, "isProjectActive").mockResolvedValue(true);
    try {
      const call = service(
        {
          clientAuth: () => ({ authenticate: async () => ({ ok: true, value: login }) }),
          checks: { protectedValues: [], scanner: { scan: async () => ({ ok: true, value: [] }) } },
        },
        intakeBindings({
          db: {
            async resolveScope(caller, ref) {
              expect(caller).toEqual(login);
              return ref === projectId ? { ok: true, value: { projectId } } : { ok: false, error: "not_found" };
            },
          },
          servingBuild: "test",
          source: async () => source,
          ready: () => true,
        }),
      );
      const headers = { authorization: "Bearer mcp-test" };
      const response = await call("/v1/projects/p/tickets/EX-9", { headers });
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        answer: { variant: "ticket", title: expect.any(String), description: "Body", comments: expect.any(Array) },
      });
      expect((await call("/v1/projects/other/tickets/EX-9", { headers })).status).toBe(404);
    } finally {
      active.mockRestore();
    }
  });

  it("only the takeover grant reaches the takeover route and neither grant reaches other writes", async () => {
    const owner = principal("owner");
    const agent: ClientPrincipal = { ...chatOf(owner), origin: "mcp-takeover" };
    const reader: ClientPrincipal = { ...chatOf(owner), origin: "mcp-read" };
    const takeovers: ClientPrincipal[] = [];
    const call = service(
      {
        clientAuth: (token) => ({
          authenticate: async () => ({ ok: true, value: token === "delegate" ? agent : reader }),
        }),
      },
      [
        ["GetWorkStatus", () => ({ reached: true })],
        [
          "TakeOverWork",
          (caller) => {
            takeovers.push(caller);
            return { reached: true };
          },
        ],
        ...operations
          .filter(({ method, operationId }) => method !== "GET" && operationId !== "TakeOverWork")
          .map(({ operationId }) => [operationId, () => expect.unreachable()] as const),
      ],
    );
    for (const token of ["reader", "delegate"]) {
      const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
      expect((await call("/v1/projects/p/work/i", { headers })).status).toBe(200);
      const post = (path: string) =>
        call(path, {
          method: "POST",
          headers,
          body: JSON.stringify({ commandId: "take", schemaId: "urn:factory:work:TakeOverWork:1", payload: {} }),
        });
      expect((await post("/v1/projects/p/items/i/take-over")).status).toBe(token === "reader" ? 404 : 202);
      for (const { method, path, operationId } of operations) {
        if (method === "POST" && operationId !== "TakeOverWork")
          expect((await post(path.replaceAll(/\{\w+\}/g, "p"))).status, operationId).toBe(404);
      }
    }
    expect(takeovers).toEqual([agent]);
  });
});

describe("chat login", () => {
  afterEach(() => closeFixtures());
  // A newly registered operation needs an explicit chat access decision.
  it("every operation has a decision about the login for chats, and it writes only a start and a request for a project", () => {
    // GetVersions is public and never sees a login.
    const known = operations.filter(({ operationId }) => operationId !== "GetVersions");
    expect(
      [...ALLOWED, ...REFUSED].sort(),
      "decide in this file whether the login for chats may call the operation",
    ).toStrictEqual(known.map(({ operationId }) => operationId).sort());
    const writes = known.filter(({ method, operationId }) => method !== "GET" && ALLOWED.includes(operationId));
    expect<unknown>(writes.map(({ operationId }) => operationId).sort()).toStrictEqual(WRITES);
  });

  // Why: a handler that forgets to ask who calls must still be out of reach. The bodies are invalid on purpose: a refusal
  // comes before the input is read, and an allowed command gets as far as its input.
  it("the service refuses a chat's login every operation that is not on the list", async () => {
    const call = await serve();
    const refused: string[] = [];
    for (const operation of operations) {
      if (operation.operationId === "GetVersions") continue;
      expect((await call("owner", operation)).code, operation.operationId).not.toBe("access_denied");
      if ((await call("chat", operation)).code === "access_denied") refused.push(operation.operationId);
    }
    expect(refused.sort()).toStrictEqual([...REFUSED].sort());
    // Clients offer what is listed, so a chat's list must omit owner commands.
    const listed = async (who: "owner" | "chat") => {
      const project = await call(who, { method: "GET", path: "/v1/projects/p/capabilities" });
      const all = await call(who, { method: "GET", path: "/v1/capabilities" });
      return [...(project.operations ?? []), ...(all.operations ?? [])];
    };
    for (const operation of ["AnswerAsk", "SubmitApprovalDecision", "ControlProjectLifecycle"]) {
      if (!(await listed("owner")).includes(operation)) expect.unreachable();
      if ((await listed("chat")).includes(operation)) expect.unreachable();
    }
    // The new item read is callable directly. Published capabilities keep their existing vocabulary.
    expect(await listed("owner")).not.toContain("GetItemRunSpend");
    expect(await listed("owner")).not.toContain("GetItemRunHistory");
    expect((await listed("chat")).filter((name) => name !== "GetVersions").sort()).toStrictEqual(
      ALLOWED.filter((name) => name !== "GetItemRunSpend" && name !== "GetItemRunHistory").sort(),
    );
  });
});

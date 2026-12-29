import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { type TestContext, test } from "node:test";
import { operations } from "@acharapakha/factory-contracts/operations";
import { PROGRAM_LIMIT_MS } from "./fixtures/programs.ts";
import "@acharapakha/factory-testkit/leftovers";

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
  "GetWorkRuns",
  "GetWorkStatus",
  "GetWriterConversation",
  "GetWriterTalk",
  "ListHumanSteps",
  "ListInstanceProjects",
  "ListWork",
];
const WRITES = ["RequestProject", "SubmitIntake"];
const REFUSED = [
  // The owner's approvals and settings, and what counts as the owner's words.
  "AnswerAsk",
  "AnswerSuggestion",
  "AskDesk",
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
  "UploadEnrollmentSecret",
  // What an agent does right now, and where a ticket's time went. No chat needs these so far.
  "GetRunActivity",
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

test("every operation has a decision about the login for chats, and it writes only a start and a request for a project", () => {
  // GetVersions is public and never sees a login.
  const known = operations.filter(({ operationId }) => operationId !== "GetVersions");
  assert.deepEqual(
    [...ALLOWED, ...REFUSED].sort(),
    known.map(({ operationId }) => operationId).sort(),
    "decide in this file whether the login for chats may call the operation",
  );
  const writes = known.filter(({ method, operationId }) => method !== "GET" && ALLOWED.includes(operationId));
  assert.deepEqual(writes.map(({ operationId }) => operationId).sort(), WRITES);
});

/** The HTTP service with a handler behind every operation of the contract. Each handler only says that it was reached. */
async function serve(t: TestContext) {
  const code = `
    import { operations } from "@acharapakha/factory-contracts/operations";
    import { startHttp } from "./src/bindings/http.ts";
    import { chatOf, principal } from "./tests/fixtures/client-sessions.ts";
    const own = ["GetVersions", "GetCapabilities", "GetProjectCapabilities"];
    const callers = { owner: principal("holder"), chat: chatOf(principal("holder")) };
    const server = await startHttp({
      host: "127.0.0.1", port: 0, visibleProjects: () => [{ projectId: "p", name: "one" }],
      clientAuth: (token) => ({ authenticate: async () => ({ ok: true, value: callers[token.slice("token-".length)] }) }),
    }, operations.filter(({ operationId }) => !own.includes(operationId))
      .map(({ operationId }) => [operationId, () => ({ reached: operationId })]));
    process.send("http://127.0.0.1:" + server.address().port);
  `;
  const child = spawn(process.execPath, ["--input-type=module", "--eval", code], {
    cwd: new URL("../", import.meta.url),
    env: {},
    stdio: ["ignore", "ignore", "inherit", "ipc"],
    timeout: PROGRAM_LIMIT_MS,
  });
  const closed = once(child, "close");
  t.after(async () => {
    child.kill();
    await closed;
  });
  const [base]: unknown[] = await Promise.race([once(child, "message"), closed]);
  assert.ok(typeof base === "string");
  return async (who: "owner" | "chat", { method, path }: { method: string; path: string }) => {
    const response = await fetch(base + path.replaceAll(/\{\w+\}/g, "p"), {
      method,
      headers: { authorization: `Bearer token-${who}`, "content-type": "application/json" },
      ...(method !== "GET" && { body: "{}" }),
    });
    return (await response.json()) as { code?: string; operations?: string[] };
  };
}

// Why: a handler that forgets to ask who calls must still be out of reach. The bodies are invalid on purpose: a refusal
// comes before the input is read, and an allowed command gets as far as its input.
test("the service refuses a chat's login every operation that is not on the list", async (t) => {
  const call = await serve(t);
  const refused: string[] = [];
  for (const operation of operations) {
    if (operation.operationId === "GetVersions") continue;
    assert.notEqual((await call("owner", operation)).code, "access_denied", operation.operationId);
    if ((await call("chat", operation)).code === "access_denied") refused.push(operation.operationId);
  }
  assert.deepEqual(refused.sort(), [...REFUSED].sort());
  // Clients offer what is listed, so a chat's list must omit owner commands.
  const listed = async (who: "owner" | "chat") => {
    const project = await call(who, { method: "GET", path: "/v1/projects/p/capabilities" });
    const all = await call(who, { method: "GET", path: "/v1/capabilities" });
    return [...(project.operations ?? []), ...(all.operations ?? [])];
  };
  for (const operation of ["AnswerAsk", "SubmitApprovalDecision", "ControlProjectLifecycle"]) {
    assert.ok((await listed("owner")).includes(operation));
    assert.ok(!(await listed("chat")).includes(operation));
  }
  assert.deepEqual((await listed("chat")).filter((name) => name !== "GetVersions").sort(), [...ALLOWED].sort());
});

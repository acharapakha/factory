// Exercise the client only through its public entry and fetch.
import { afterEach, describe, expect, it, jest, mock, spyOn } from "bun:test";
import { getEventListeners } from "node:events";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { validateCommandId } from "@acharapakha/factory-contracts";
import * as sdk from "@acharapakha/factory-contracts/sdk";
import watch from "../fixtures/clients/watch.json" with { type: "json" };
import runSpend from "../fixtures/valid/usage/ItemRunSpend/by-run.json" with { type: "json" };
import spend from "../fixtures/valid/usage/ProjectSpend/estimate.json" with { type: "json" };
import research from "../fixtures/valid/work/WorkResult/brief.json" with { type: "json" };
import waiting from "../fixtures/valid/work/WorkStatus/waiting.json" with { type: "json" };
import { catalogueOperations } from "../scripts/http.ts";
import { renderSdk } from "../scripts/sdk.ts";
import { inputs } from "./document-fixture.ts";
import { deadlines, expire, fakeFetch } from "./network.ts";

function fixture(name: string) {
  const data: unknown = JSON.parse(
    readFileSync(join(import.meta.dirname, "../fixtures/valid", `${name}.json`), "utf8"),
  );
  if (!(data && typeof data === "object" && "value" in data && data.value && typeof data.value === "object"))
    expect.unreachable();
  return data.value;
}
const baseUrl = "https://factory.example";
const options = { baseUrl, token: "example", projectId: "proj-1" };
function replies(...responses: Response[]) {
  const requests: Request[] = [];
  fakeFetch(async (input: RequestInfo | URL, init?: RequestInit) => {
    requests.push(new Request(input, init));
    const next = responses.shift();
    if (!next) expect.unreachable("unexpected fetch");
    return next;
  });
  return requests;
}

const uncached = (value: unknown) => Response.json(value, { headers: { "Cache-Control": "no-store" } });

function capabilities(operations = ["GetRunActivity"]) {
  return Response.json({ ...fixture("projects/ProjectCapabilities/no-bindings"), operations });
}

function header({ rows: _, ...snapshot }: { rows: unknown[] }) {
  return { kind: "snapshot", snapshot };
}

async function nextPoll(stream: AsyncGenerator<sdk.ActivityEvent, void>) {
  const next = stream.next();
  jest.advanceTimersByTime(1_000);
  return (await next).value;
}

describe("sdk", () => {
  afterEach(() => {
    mock.restore();
    jest.useRealTimers();
  });

  // Why: Every generated request must validate its response against the declared shape.
  it("the generator passes every operation's response schema with its transport options", () => {
    const root = join(import.meta.dirname, "..");
    const { schemas } = inputs;
    if (!schemas) expect.unreachable();
    // The binary upload has its own transport and checks its receipt there.
    const operations = catalogueOperations(root, new Map()).filter(({ binaryUpload }) => !binaryUpload);
    if (!(operations.length > 0)) expect.unreachable();
    const source = renderSdk(operations, schemas);
    const missing = operations.flatMap(({ operationId, outputSchemaId }) => {
      const name = operationId.charAt(0).toLowerCase() + operationId.slice(1);
      const request = new RegExp(`async ${name}\\([^\\n]*\\n(?:[^\\n]*\\n)*?\\s*return request\\(([^\\n]*)`).exec(
        source,
      )?.[1];
      const required = [`schemaId:${JSON.stringify(outputSchemaId)}`];
      if (operationId === "GetEntryEvidence") required.push("attachment:true");
      if (operationId === "SubmitApprovalDecision") required.push("stepUp:call?.stepUp");
      return required.every((option) => request?.includes(option)) ? [] : [operationId];
    });
    expect(missing).toStrictEqual([]);
  });

  // A confirmation must never show a cached answer or an answer for a different ticket.
  it("the ticket preview requires no-store and the requested key", async () => {
    const ticket = fixture("intake/TicketText/ticket");
    const fresh = () => Response.json(ticket, { headers: { "cache-control": "no-store" } });
    const requests = replies(fresh(), fresh(), Response.json(ticket));
    const client = sdk.createClient(options);
    expect<unknown>(await client.getTicket("EX-1")).toStrictEqual(ticket);
    if (requests[0]?.cache !== "no-store") expect.unreachable();
    await expect(client.getTicket("EX-2")).rejects.toThrow(/Invalid response target/);
    await expect(client.getTicket("EX-1")).rejects.toThrow(/Invalid API response/);
  });

  // Why: A conversation must never show stale messages or messages from another item.
  it("the conversation is uncached, bound to one item and limited to 32 entries", async () => {
    const thread = fixture("human-desk/WriterConversation/empty");
    const reply = (count: number) => {
      const entries = Array.from({ length: count }, (_, i) => ({
        variant: "remark",
        id: `remark-${i}`,
        runId: "writer",
        sequence: i + 1,
        text: "Keep it",
        state: "received",
      }));
      return Response.json(
        { ...thread, entries, revision: String(count), reviewedThrough: count },
        { headers: { "cache-control": "no-store" } },
      );
    };
    const requests = replies(reply(32), reply(33), reply(0), Response.json(thread));
    const client = sdk.createClient(options);
    if ((await client.getWriterConversation("item")).entries.length !== 32) expect.unreachable();
    if (requests[0]?.cache !== "no-store") expect.unreachable();
    await expect(client.getWriterConversation("item")).rejects.toThrow(/Invalid API response/);
    await expect(client.getWriterConversation("other")).rejects.toThrow(/Invalid response target/);
    await expect(client.getWriterConversation("item")).rejects.toThrow(/Invalid API response/);
  });

  // Why: Intake must send only the caller's permitted choices.
  it("intake posts only a ticket reference and optional work type inside the project command", async () => {
    const schemaId = "urn:factory:intake:SubmitIntake:1";
    const commandId = "cmd-1";
    if (!validateCommandId(commandId)) expect.unreachable();
    const body = { commandId, schemaId, payload: { ticketRef: "TASK-17", workType: "bug" } } as const;
    const receipt = {
      ...fixture("commands/CommandReceipt/accepted-pending"),
      operationName: "SubmitIntake",
      originalSchemaId: schemaId,
    };
    const requests = replies(Response.json(receipt, { status: 202 }));
    const client = sdk.createClient(options);
    const withText = { ...body, payload: { ...body.payload, description: "local text" } };
    await expect(client.submitIntake(withText)).rejects.toThrow(TypeError);
    expect<unknown>(await client.submitIntake(body)).toStrictEqual(receipt);
    if (requests.length !== 1) expect.unreachable();
    expect(requests[0]?.url).toBe(`${baseUrl}/v1/projects/proj-1/intakes`);
    if (requests[0]?.method !== "POST") expect.unreachable();
    expect(await requests[0]?.json()).toStrictEqual(body);
  });

  // Why: a cached response for a different item or project must never populate the current summary.
  it("the work status client binds the result to the requested project and item", async () => {
    const status = waiting.value;
    const requests = replies(
      Response.json(status),
      Response.json(status),
      Response.json({ ...status, projectId: "other" }),
    );
    const client = sdk.createClient(options);
    expect<unknown>(await client.getWorkStatus("item-1")).toStrictEqual(status);
    expect(requests[0]?.url).toBe(`${baseUrl}/v1/projects/proj-1/work/item-1`);
    await expect(client.getWorkStatus("other")).rejects.toThrow(/Invalid response target/);
    await expect(client.getWorkStatus("item-1")).rejects.toThrow(/invalid/i);
  });

  // Why: An unrelated spend total could lead to the wrong budget decision.
  it("the spend report is bound to the project and rejects floating-point money", async () => {
    const report = spend.value;
    const requests = replies(
      Response.json(report),
      Response.json({ ...report, projectId: "other" }),
      Response.json({ ...report, total: { ...report.total, pricedUsd: 2 } }),
    );
    const client = sdk.createClient(options);
    expect<unknown>(await client.getProjectSpend()).toStrictEqual(report);
    expect(requests[0]?.url).toBe(`${baseUrl}/v1/projects/proj-1/spend`);
    await expect(client.getProjectSpend()).rejects.toThrow(/Invalid API response/);
    await expect(client.getProjectSpend()).rejects.toThrow(/Invalid API response/);
  });

  it("binds run spend to the requested item", async () => {
    const report = runSpend.value;
    const requests = replies(Response.json(report), Response.json({ ...report, itemId: "item-other" }));
    const client = sdk.createClient(options);
    expect<unknown>(await client.getItemRunSpend("item-1")).toStrictEqual(report);
    expect(requests[0]?.url).toBe(`${baseUrl}/v1/projects/proj-1/work/item-1/run-spend`);
    await expect(client.getItemRunSpend("item-1")).rejects.toThrow(/Invalid response target/);
  });

  // Why: Older clients must tolerate newly published limit vocabulary.
  it("the spend client accepts future limit units and states with valid names", async () => {
    const first = spend.value.tickets[0]?.starts[0];
    if (!first) expect.unreachable();
    const report = (unit: string, state: string) => ({
      ...spend.value,
      unlinked: [{ ...first, tryNumber: null, limit: { ...first.limit, unit }, state }],
    });
    const future = report("EUR", "near_limit");
    replies(Response.json(future), Response.json(report("$", "below")), Response.json(report("USD", "Bad")));
    const client = sdk.createClient(options);
    expect<unknown>(await client.getProjectSpend()).toStrictEqual(future);
    await expect(client.getProjectSpend()).rejects.toThrow(/Invalid API response/);
    await expect(client.getProjectSpend()).rejects.toThrow(/Invalid API response/);
  });

  // Why: A complete spend response must fit the documented list bounds.
  it("the spend client bounds both lists and accepts a whole omission count", async () => {
    const { tickets } = spend.value;
    const first = tickets[0]?.starts[0];
    if (!first) expect.unreachable();
    const full = {
      ...spend.value,
      tickets: Array.from({ length: 500 }, () => tickets[0]),
      unlinked: Array.from({ length: 500 }, () => ({ ...first, tryNumber: null })),
    };
    const invalid = [
      { tickets: [...full.tickets, tickets[0]] },
      { unlinked: [...full.unlinked, first] },
      { omitted: 0.5 },
    ];
    replies(
      ...invalid.map((fields) => Response.json({ ...spend.value, ...fields })),
      Response.json({ ...full, omitted: 2 }),
    );
    const client = sdk.createClient(options);
    for (const _ of invalid) await expect(client.getProjectSpend()).rejects.toThrow(/Invalid API response/);
    if ((await client.getProjectSpend()).omitted !== 2) expect.unreachable();
  });

  // Why: Clients must tolerate new states while rejecting inconsistent progress.
  it("the work status client accepts new states and enforces omission rules", async () => {
    const status = { ...waiting.value, status: "waiting_review" };
    replies(Response.json(status), Response.json({ ...status, tasks: { ...status.tasks, omitted: 1 } }));
    const client = sdk.createClient(options);
    expect<unknown>(await client.getWorkStatus("item-1")).toStrictEqual(status);
    await expect(client.getWorkStatus("item-1")).rejects.toThrow(/Invalid API response/);
  });

  // A stale or foreign queue could send the reader to the wrong change.
  it("delivery order is fresh, project scoped and cannot rank an undecided queue", async () => {
    const order = fixture("work/DeliveryOrder/held");
    const fresh = (value: object) => Response.json(value, { headers: { "cache-control": "no-store" } });
    const requests = replies(
      fresh(order),
      fresh({ ...order, projectId: "other" }),
      fresh({ ...order, next: { variant: "ordered", itemIds: ["item-1"] } }),
      fresh({ ...order, holder: { variant: "held", itemId: "item-1", stageId: "ship" } }),
      Response.json(order),
    );
    const client = sdk.createClient(options);
    expect<unknown>(await client.getDeliveryOrder()).toStrictEqual(order);
    expect(requests[0]?.url).toBe(`${baseUrl}/v1/projects/proj-1/delivery-order`);
    if (requests[0]?.cache !== "no-store") expect.unreachable();
    for (let i = 0; i < 4; i++) await expect(client.getDeliveryOrder()).rejects.toThrow(/Invalid API response/);
  });

  // Why: the outer item alone cannot vouch for the agent's text or its origin.
  it("a result refuses another item's brief and a brief marked as trusted", async () => {
    const { result, ...scope } = research.value;
    replies(
      Response.json({ ...scope, result: { ...result, brief: { ...result.brief, itemId: "other" } } }),
      Response.json({ ...scope, result: { ...result, labels: { ...result.labels, untrusted: false, uSources: [] } } }),
    );
    const client = sdk.createClient(options);
    await expect(client.getResult(scope.itemId)).rejects.toThrow(/Invalid API response/);
    await expect(client.getResult(scope.itemId)).rejects.toThrow(/Invalid API response/);
  });

  // Why: each catalogued operation has a client method and discovery carries no credentials.
  it("catalogued routes are callable, with scoped paths, queries and one deprecation notice", async () => {
    const notices: string[] = [];
    const client = sdk.createClient({ ...options, onDeprecation: (notice: string) => notices.push(notice) });
    expect(Object.keys(client).sort()).toStrictEqual([
      "acquireLease",
      "addOwn",
      "answerAsk",
      "answerSuggestion",
      "askDesk",
      "askTicket",
      "awaitDisposition",
      "cancelWork",
      "changeProject",
      "chooseNewVersion",
      "closeAttach",
      "composeConfiguration",
      "controlEnrollment",
      "controlProjectLifecycle",
      "createProject",
      "discardDraft",
      "drainAdmission",
      "forceReleaseLease",
      "getAdmission",
      "getApproval",
      "getApprovalChallenge",
      "getApprovalMark",
      "getApprovalQuestion",
      "getApprovalReturns",
      "getAttachInstructions",
      "getCapabilities",
      "getCommand",
      "getConversation",
      "getDeliveryOrder",
      "getEffectiveSettings",
      "getEntryEvidence",
      "getHumanStep",
      "getHumanStepDetails",
      "getInbox",
      "getInboxEntry",
      "getInstanceEffectiveSettings",
      "getInstanceSettingsChallenge",
      "getItemRunHistory",
      "getItemRunSpend",
      "getLeaseQueuePosition",
      "getMachineCommand",
      "getNewVersion",
      "getProjectCapabilities",
      "getProjectSpend",
      "getResearchResult",
      "getResult",
      "getRunActions",
      "getRunActivity",
      "getRunCommand",
      "getRunOutput",
      "getSettingsChallenge",
      "getSpend",
      "getTicket",
      "getTicketChat",
      "getTicketQueue",
      "getVersions",
      "getWorkContext",
      "getWorkPath",
      "getWorkProgress",
      "getWorkReason",
      "getWorkReview",
      "getWorkReviewHistory",
      "getWorkRuns",
      "getWorkStatus",
      "getWorkTiming",
      "getWriterConversation",
      "getWriterTalk",
      "humanReport",
      "issueApprovalChallenge",
      "issueInstanceSettingsChallenge",
      "issueSettingsChallenge",
      "listHandoffs",
      "listHumanSteps",
      "listInstanceProjects",
      "listLeases",
      "listOwn",
      "listSuggestionWork",
      "listSuggestions",
      "listWork",
      "listWorkWithTicketUrls",
      "openRunFolder",
      "pauseWork",
      "prepareEnrollment",
      "registerResource",
      "releaseLease",
      "removeHandoff",
      "renewLease",
      "requestInteractiveAttach",
      "requestProject",
      "resumeWork",
      "retireResource",
      "sendBackApproval",
      "setAdmission",
      "stopWork",
      "submitApprovalDecision",
      "submitAttachInstruction",
      "submitDirection",
      "submitIntake",
      "submitSteer",
      "switchProjectPlace",
      "takeOverWork",
      "undoOwn",
      "updateMachineSettings",
      "updateProjectSettings",
      "updateUserSettings",
      "uploadEnrollmentSecret",
      "verifyInstanceSettingsChallenge",
      "verifySettingsChallenge",
      "watchRunActivity",
      "withdrawApproval",
    ]);
    const headers = { Deprecation: "@1800000000", Sunset: "Fri, 01 Jan 2027 00:00:00 GMT" };
    const requests = replies(
      Response.json(fixture("bootstrap/VersionsResponse/two-families")),
      Response.json(fixture("evidence/WorkContext/briefing"), { headers }),
      Response.json(fixture("usage/SpendRollup/chain-complete"), { headers }),
    );
    if ((await client.getVersions()).bootstrap !== 1) expect.unreachable();
    if ((await client.getWorkContext("item-1", "full")).depth !== "full") expect.unreachable();
    if ((await client.getSpend("item-1", "chain")).scope !== "chain") expect.unreachable();
    expect(requests.map((r) => [r.url, r.headers.get("authorization")])).toStrictEqual([
      [`${baseUrl}/versions`, null],
      [`${baseUrl}/v1/projects/proj-1/work/item-1/context?depth=full`, "Bearer example"],
      [`${baseUrl}/v1/projects/proj-1/work/item-1/spend?scope=chain`, "Bearer example"],
    ]);
    if (notices.length !== 1) expect.unreachable();
    if (!notices[0]?.includes(headers.Sunset)) expect.unreachable();
    if (!requests.every((request) => request.cache === "default")) expect.unreachable();
  });

  it("keeps ticket URLs on the work list operation that accepts them", async () => {
    const client = sdk.createClient(options);
    const page = fixture("work/WorkListWithTicketUrls/one-linked-item");
    const original = fixture("work/WorkList/two-items");
    const report = { runId: "run-1", at: "2026-01-02T03:04:05.000Z" };
    const onAgentReports = mock();
    const requests = replies(
      Response.json(page, { headers: { "Factory-Agent-Reports": JSON.stringify([report]) } }),
      Response.json(page),
      Response.json(original),
    );

    expect<unknown>(await client.listWorkWithTicketUrls({}, { onAgentReports })).toStrictEqual(page);
    expect(onAgentReports).toHaveBeenCalledWith([report]);
    // The other list doesn't know the addresses. It is read all the same.
    expect<unknown>(await client.listWork()).toStrictEqual(page);
    expect<unknown>(await client.listWork()).toStrictEqual(original);
    expect(requests.map(({ url }) => url)).toStrictEqual([
      `${baseUrl}/v1/projects/proj-1/work-with-ticket-urls`,
      `${baseUrl}/v1/projects/proj-1/work`,
      `${baseUrl}/v1/projects/proj-1/work`,
    ]);
  });

  it("reads tracker observations in row order and ignores invalid or absent observations", async () => {
    const client = sdk.createClient(options);
    const page = fixture("work/WorkList/two-items");
    const readAt = "2026-01-02T03:04:05.000Z";
    const onTrackerStatuses = mock();
    replies(
      Response.json(page, {
        headers: {
          "Factory-Tracker-Status": JSON.stringify([
            ["done", readAt],
            ["open", "yesterday"],
          ]),
        },
      }),
      Response.json(page),
    );

    expect<unknown>(await client.listWork({}, { onTrackerStatuses })).toStrictEqual(page);
    expect(onTrackerStatuses).toHaveBeenLastCalledWith([{ state: "done", readAt }, undefined]);
    await client.listWork({}, { onTrackerStatuses });
    expect(onTrackerStatuses).toHaveBeenLastCalledWith([]);
  });

  // Why: a successful HTTP status alone proves neither schema validity nor receipt identity.
  it("invalid inputs, malformed responses, inconsistent or unrelated receipts fail closed", async () => {
    const client = sdk.createClient(options);
    const receipt = fixture("commands/CommandReceipt/applied");
    const requests = replies(
      Response.json({}),
      Response.json({ ...receipt, disposition: "declined" }),
      Response.json(receipt),
      Response.json({ ...receipt, projectId: "other" }),
      Response.json(receipt, { status: 202 }),
      Response.json(fixture("evidence/WorkContext/briefing")),
    );
    await expect(client.getCommand("../other")).rejects.toThrow(/invalid/i);
    // @ts-expect-error WorkContext accepts named depths only, including at runtime.
    await expect(client.getWorkContext("item-1", -1)).rejects.toThrow(/invalid/i);
    // @ts-expect-error Numeric depths are invalid even within the previous range.
    await expect(client.getWorkContext("item-1", 1)).rejects.toThrow(/invalid/i);
    if (requests.length !== 0) expect.unreachable();
    await expect(client.getVersions()).rejects.toThrow(/invalid/i);
    for (const id of ["cmd-1", "other", "cmd-1", "cmd-1"])
      await expect(client.getCommand(id)).rejects.toThrow(/invalid/i);
    await expect(client.getWorkContext("item-1", "summary")).rejects.toThrow(/invalid/i);
  });

  // Why: callers need the frozen upgrade hint even when a newer server adds unfamiliar fields.
  it("version problems retain their bootstrap core and reject a mismatched status", async () => {
    const client = sdk.createClient(options);
    const core = fixture("bootstrap/BootstrapProblem/client-too-old");
    const headers = { "Content-Type": "application/problem+json" };
    const versions = Response.json(fixture("bootstrap/VersionsResponse/two-families"));
    const requests = replies(
      Response.json({ ...core, future: true }, { status: 410, headers }),
      versions,
      Response.json(core, { status: 400, headers }),
    );
    await expect(client.getCommand("cmd-1")).rejects.toThrow(
      expect.toSatisfy((e: unknown) => {
        if (!(e instanceof sdk.ApiError)) expect.unreachable();
        expect<unknown>(e.problem).toStrictEqual(core);
        return true;
      }),
    );
    expect(requests[1]?.url).toBe(`${baseUrl}/versions`);
    await expect(client.getCommand("cmd-1")).rejects.toThrow(/invalid/i);
  });

  // Why: accepted is provisional and the same bare ID may have a different outcome in the instance namespace.
  it("awaitDisposition polls the selected namespace through application or decline", async () => {
    const requests = replies(
      ...[
        "CommandReceipt/accepted-pending",
        "CommandReceipt/applied",
        "MachineCommandReceipt/accepted",
        "MachineCommandReceipt/declined",
      ].map((n) => Response.json(fixture(`commands/${n}`))),
    );
    jest.useFakeTimers();
    for (const [settings, disposition] of [
      [options, "applied"],
      [{ baseUrl, token: "example" }, "declined"],
    ] as const) {
      const pending = sdk.createClient(settings).awaitDisposition("cmd-1");
      await jest.advanceTimersByTimeAsync(500);
      expect((await pending).disposition).toBe(disposition);
    }
    expect(requests.map((r) => r.url)).toStrictEqual(
      ["projects/proj-1", "projects/proj-1", "instance", "instance"].map((s) => `${baseUrl}/v1/${s}/commands/cmd-1`),
    );
  });

  // Why: the server has already answered. A slow lookup may cost the time limit, but only the caller's own abort may replace the answer.
  it("a stalled versions lookup keeps the original problem unless the caller aborts", async () => {
    const client = sdk.createClient(options);
    const core = fixture("bootstrap/BootstrapProblem/client-too-old");
    const controller = new AbortController();
    let abortOnLookup = false;
    fakeFetch((url: unknown, init: RequestInit) => {
      if (!String(url).endsWith("/versions"))
        return Promise.resolve(
          Response.json(core, { status: 410, headers: { "Content-Type": "application/problem+json" } }),
        );
      return new Promise<Response>((_, reject) => {
        init.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
        if (abortOnLookup) controller.abort();
      });
    });
    deadlines();
    for (const call of [
      () => client.getCommand("cmd-1", { timeoutMs: 20 }),
      () => client.awaitDisposition("cmd-1", { timeoutMs: 20 }),
    ]) {
      const error = await expire(call());
      expect(error).toBeInstanceOf(sdk.ApiError);
      expect(error).toMatchObject({ versions: undefined });
    }
    abortOnLookup = true;
    await expect(client.getCommand("cmd-1", { signal: controller.signal })).rejects.toMatchObject({
      name: "AbortError",
    });
  });

  // Why: discovery can fail independently and must not hide the original upgrade instructions.
  it("a failed versions lookup preserves the original problem", async () => {
    const client = sdk.createClient(options);
    const core = fixture("bootstrap/BootstrapProblem/client-too-old");
    replies(
      Response.json(core, { status: 410, headers: { "Content-Type": "application/problem+json" } }),
      Response.error(),
    );
    await expect(client.getCommand("cmd-1")).rejects.toThrow(
      expect.toSatisfy((e: unknown) => {
        if (!(e instanceof sdk.ApiError)) expect.unreachable();
        expect<unknown>(e.problem).toStrictEqual(core);
        return true;
      }),
    );
  });

  // Why: the bearer must never reach an untrusted cleartext destination, including through a redirect.
  it("HTTP requires an exact loopback hostname and fetch refuses redirects", async () => {
    const requests = replies(
      ...Array.from({ length: 3 }, () => Response.json(fixture("commands/CommandReceipt/applied"))),
    );
    for (const host of [
      "factory.example",
      "localhost.example",
      "127.0.0.1.example",
      "localhost@factory.example",
      "127.0.0.2",
    ]) {
      await expect(
        (async () => sdk.createClient({ ...options, baseUrl: `http://${host}` }).getCommand("cmd-1"))(),
      ).rejects.toThrow(/Invalid API base URL/);
      if (requests.length !== 0) expect.unreachable();
    }
    for (const host of ["localhost", "127.0.0.1", "[::1]"]) {
      await sdk.createClient({ ...options, baseUrl: `http://${host}:8080` }).getCommand("cmd-1");
      if (requests.at(-1)?.redirect !== "error") expect.unreachable();
    }
  });

  // Why: mismatched responses can be unbounded streams. Reject without reading a byte.
  it("status and media mismatches cancel the body before parsing", async () => {
    const client = sdk.createClient(options);
    for (const [status, media, kind] of [
      [502, "text/html", "problem"],
      [202, "application/json", "API"],
      [200, "text/plain", "API"],
    ] as const) {
      let cancelled = false;
      const body = new ReadableStream({
        cancel() {
          cancelled = true;
        },
        start(c) {
          c.enqueue(new TextEncoder().encode("{}"));
          c.close();
        },
      });
      const response = new Response(body, { status, headers: { "content-type": media } });
      const json = spyOn(response, "json");
      replies(response);
      await expect(client.getCommand("cmd-1")).rejects.toMatchObject({
        message: `Invalid ${kind} response to GetCommand`,
      });
      expect(json.mock.calls.length).toBe(0);
      if (!cancelled) expect.unreachable();
    }
  });

  // Why: Callers need the same error handling for all unreadable responses.
  it("empty or unreadable bodies use the SDK response errors", async () => {
    const client = sdk.createClient(options);
    replies(
      new Response("", { status: 503, headers: { "content-type": "application/problem+json" } }),
      new Response("{", { headers: { "content-type": "application/json" } }),
      new Response(null, { status: 204 }),
    );
    for (const kind of ["problem", "API", "API"])
      await expect(client.getCommand("cmd-1")).rejects.toMatchObject({
        message: `Invalid ${kind} response to GetCommand`,
      });
  });

  // Why: A response for another target cannot be trusted even after successful decoding.
  it("only a validated response for the requested target consumes the notice", async () => {
    const notices: string[] = [];
    const client = sdk.createClient({ ...options, onDeprecation: (notice) => notices.push(notice) });
    const receipt = fixture("commands/CommandReceipt/applied");
    replies(...[{}, receipt, receipt].map((value, i) => Response.json(value, { headers: { Deprecation: `@${i}` } })));
    await expect(client.getCommand("cmd-1")).rejects.toThrow(/Invalid API response/);
    await expect(client.getCommand("other")).rejects.toThrow(/Invalid response target/);
    await client.getCommand("cmd-1");
    expect(notices).toStrictEqual(["Deprecation: @2. Sunset: unknown"]);
  });

  // Why: the poll deadline must reach a stalled read and also interrupt the pause between reads.
  it("requests and polling have finite defaults and accept shorter deadlines", async () => {
    const client = sdk.createClient(options);
    const clock = deadlines();
    const stalled = fakeFetch(
      (_, init) =>
        new Promise((_, reject) => init.signal?.addEventListener("abort", () => reject(init.signal?.reason))),
    );
    expect(await expire(client.getCommand("cmd-1"))).toMatchObject({ name: "TimeoutError" });
    expect(await expire(client.awaitDisposition("cmd-1", { timeoutMs: 10 }))).toMatchObject({ name: "TimeoutError" });
    stalled.mockRestore();
    const requests = replies(Response.json(fixture("commands/CommandReceipt/accepted-pending")));
    expect(await expire(client.awaitDisposition("cmd-1"))).toMatchObject({ name: "TimeoutError" });
    if (requests.length !== 1) expect.unreachable();
    if (!clock.mock.calls.some((c) => c[0] === 10)) expect.unreachable();
  });

  // Why: One cancelled request must not disable a shared client.
  it("per-call cancellation leaves other calls usable", async () => {
    const client = sdk.createClient(options);
    const requests = replies(Response.json(fixture("commands/CommandReceipt/applied")));
    await expect(client.getCommand("cmd-1", { signal: AbortSignal.abort() })).rejects.toMatchObject({
      name: "AbortError",
    });
    await expect(client.awaitDisposition("cmd-1", { signal: AbortSignal.abort() })).rejects.toMatchObject({
      name: "AbortError",
    });
    if (requests.length !== 0) expect.unreachable();
    if ((await client.getCommand("cmd-1")).disposition !== "applied") expect.unreachable();
  });

  // Why: Cancellation during receipt processing must release listeners.
  it("aborting as an accepted receipt arrives leaves no listener", async () => {
    const controller = new AbortController();
    const { signal } = controller;
    const client = sdk.createClient({ ...options, signal, onDeprecation: () => controller.abort() });
    replies(Response.json(fixture("commands/CommandReceipt/accepted-pending"), { headers: { Deprecation: "@1" } }));
    await expect(client.awaitDisposition("cmd-1")).rejects.toMatchObject({ name: "AbortError" });
    if (getEventListeners(signal, "abort").length !== 0) expect.unreachable();
  });

  // Why: A cached response could expose another run's private command.
  it("live command requires the requested run and an uncached answer", async () => {
    const output = fixture("session/RunCommand/live");
    const requests = replies(uncached(output), uncached(output), Response.json(output));
    const client = sdk.createClient(options);
    expect<unknown>(await client.getRunCommand("run-1")).toStrictEqual(output);
    expect(requests[0]?.url).toBe(`${baseUrl}/v1/projects/proj-1/runs/run-1/command`);
    if (requests[0]?.cache !== "no-store") expect.unreachable();
    await expect(client.getRunCommand("other")).rejects.toThrow(/Invalid response target/);
    await expect(client.getRunCommand("run-1")).rejects.toThrow(/Invalid API response/);
  });

  // Why: A cached response could expose another run's output.
  it("live output requires the requested run and an uncached answer", async () => {
    const output = fixture("session/RunOutput/live");
    const requests = replies(uncached(output), uncached(output), Response.json(output));
    const client = sdk.createClient(options);
    expect<unknown>(await client.getRunOutput("run-1")).toStrictEqual(output);
    expect(requests[0]?.url).toBe(`${baseUrl}/v1/projects/proj-1/runs/run-1/output`);
    if (requests[0]?.cache !== "no-store") expect.unreachable();
    await expect(client.getRunOutput("other")).rejects.toThrow(/Invalid response target/);
    await expect(client.getRunOutput("run-1")).rejects.toThrow(/Invalid API response/);
  });

  // Why: The owner must be able to tell silence from a missing interval.
  it("activity snapshots carry silence, gaps and replacement until access is denied", async () => {
    const { silence, gap, replacement, denial } = watch;
    const snapshots = [watch.beforeAttempt, silence, gap, watch.overlap, replacement];
    const requests = replies(
      ...snapshots.map(uncached),
      Response.json(denial, { status: 404, headers: { "Content-Type": "application/problem+json" } }),
    );
    const client = sdk.createClient(options);
    for (const snapshot of snapshots) expect<unknown>(await client.getRunActivity("run-1")).toStrictEqual(snapshot);
    expect(requests[0]?.url).toBe(`${baseUrl}/v1/projects/proj-1/runs/run-1/activity`);
    if (requests[0]?.cache !== "no-store") expect.unreachable();
    await expect(client.getRunActivity("run-1")).rejects.toMatchObject({ name: "ApiError", problem: denial });
  });

  // Why: Malformed activity cannot become evidence of progress.
  it("activity rejects another run, cacheable answers, extra text and oversized windows", async () => {
    const { gap } = watch;
    const row = gap.rows[1];
    if (!row) expect.unreachable();
    const invalid = [
      { ...gap, projectId: "other" },
      { ...gap, rows: Array.from({ length: 201 }, (_, i) => ({ ...row, sequence: i + 1 })) },
      { ...gap, role: "private text" },
      { ...gap, asOf: undefined },
      { ...gap, attemptId: null },
      { ...gap, rows: [{ ...row, call: null }] },
      { ...gap, rows: [{ ...row, phase: "turn", tool: null }] },
      { ...gap, rows: [{ ...row, phase: "turn", call: null }] },
      { ...gap, rows: [{ ...row, call: 2 }] },
      { ...gap, rows: [{ ...row, tool: "private/path" }] },
      { ...gap, rows: [{ ...row, call: 0 }] },
      ...["elapsedMs", "phase", "status"].map((key) => ({ ...gap, rows: [{ ...row, [key]: "private" }] })),
    ];
    const rejected = [Response.json(gap), ...invalid.map(uncached)];
    replies(uncached(gap), ...rejected);
    const client = sdk.createClient(options);
    await expect(client.getRunActivity("other")).rejects.toThrow(/Invalid response target/);
    for (const _ of rejected) await expect(client.getRunActivity("run-1")).rejects.toThrow(/Invalid API response/);
  });

  // Even a silent poll updates the clock. An overlapping window must never repeat an action.
  it("watch replays the window, reports gaps and starts over on the next turn", async () => {
    jest.useFakeTimers();
    const { beforeAttempt, gap, betweenTurns, overlap } = watch;
    const finished = { ...gap, freshness: "finished" };
    const ended = { ...betweenTurns, phase: "completed" };
    const requests = replies(
      capabilities(),
      ...[beforeAttempt, gap, finished, betweenTurns, overlap, ended].map(uncached),
    );
    const stream = sdk.createClient(options).watchRunActivity("run-1");
    expect<unknown>((await stream.next()).value).toStrictEqual(header(beforeAttempt));
    expect(requests[0]?.url).toBe(`${baseUrl}/v1/projects/proj-1/capabilities`);
    const pending = stream.next();
    jest.advanceTimersByTime(999);
    if (requests.length !== 2) expect.unreachable();
    jest.advanceTimersByTime(1);
    expect<unknown>((await pending).value).toStrictEqual(header(gap));
    expect<unknown>((await stream.next()).value).toStrictEqual({ kind: "row", row: gap.rows[0] });
    expect((await stream.next()).value).toStrictEqual({ kind: "gap", after: 1, before: 3 });
    expect<unknown>((await stream.next()).value).toStrictEqual({ kind: "row", row: gap.rows[1] });
    expect<unknown>(await nextPoll(stream)).toStrictEqual(header(finished));
    expect<unknown>(await nextPoll(stream)).toStrictEqual(header(betweenTurns));
    expect<unknown>(await nextPoll(stream)).toStrictEqual(header(overlap));
    expect((await stream.next()).value).toStrictEqual({ kind: "gap", after: 0, before: 2 });
    for (const row of overlap.rows) expect<unknown>((await stream.next()).value).toStrictEqual({ kind: "row", row });
    expect(await nextPoll(stream)).toStrictEqual({ kind: "end", reason: "ended" });
    if (!(await stream.next()).done) expect.unreachable();
  });

  // Why: A gap must stay visible even when the producer resumes.
  it("watch marks a break in observation when the same producer recovers", async () => {
    jest.useFakeTimers();
    const first = { ...watch.gap, rows: watch.gap.rows.slice(0, 1) };
    const resumed = {
      ...watch.gap,
      asOf: "2026-01-02T03:04:51.000Z",
      rows: [...first.rows, { ...watch.gap.rows[1], sequence: 2 }],
    };
    replies(capabilities(), ...[first, watch.stale, resumed].map(uncached));
    const stream = sdk.createClient(options).watchRunActivity("run-1");
    expect<unknown>((await stream.next()).value).toStrictEqual(header(first));
    expect<unknown>((await stream.next()).value).toStrictEqual({ kind: "row", row: first.rows[0] });
    expect<unknown>(await nextPoll(stream)).toStrictEqual(header(watch.stale));
    expect<unknown>(await nextPoll(stream)).toStrictEqual(header(resumed));
    expect((await stream.next()).value).toStrictEqual({ kind: "gap", after: 1, before: 2 });
    expect<unknown>((await stream.next()).value).toStrictEqual({ kind: "row", row: resumed.rows[1] });
    await stream.return();
  });

  for (const field of ["generation", "attemptId"] as const) {
    // Why: A viewer must stop when the identity of the observed stream changes.
    it(`watch closes before displaying a changed ${field}`, async () => {
      jest.useFakeTimers();
      const changed = { ...watch.gap, [field]: watch.replacement[field] };
      replies(capabilities(), uncached(watch.silence), uncached(changed));
      const stream = sdk.createClient(options).watchRunActivity("run-1");
      expect<unknown>((await stream.next()).value).toStrictEqual(header(watch.silence));
      expect(await nextPoll(stream)).toStrictEqual({ kind: "end", reason: "replaced" });
      if (!(await stream.next()).done) expect.unreachable();
    });
  }

  // Why: Discovery must prevent requests to an unavailable operation.
  it("watch skips an unavailable operation and ends on lost access", async () => {
    jest.useFakeTimers();
    const denied = Response.json(watch.denial, {
      status: 404,
      headers: { "Content-Type": "application/problem+json" },
    });
    const requests = replies(capabilities([]), capabilities(), uncached(watch.silence), denied);
    const client = sdk.createClient(options);
    const unavailable = client.watchRunActivity("run-1");
    expect((await unavailable.next()).value).toStrictEqual({ kind: "end", reason: "unavailable" });
    if (!(await unavailable.next()).done) expect.unreachable();
    if (requests.length !== 1) expect.unreachable();
    const stream = client.watchRunActivity("run-1");
    expect<unknown>((await stream.next()).value).toStrictEqual(header(watch.silence));
    expect(await nextPoll(stream)).toStrictEqual({ kind: "end", reason: "denied" });
    if (!(await stream.next()).done) expect.unreachable();
  });

  // Why: A stalled read must remain cancellable during discovery and streaming.
  it("watch applies the read deadline to stalled activity and cancels during discovery", async () => {
    const controller = new AbortController();
    const opening = Promise.withResolvers<AbortSignal>();
    let requests = 0;
    fakeFetch(async (_input: unknown, init: RequestInit) => {
      if (++requests === 1) return capabilities();
      if (!init.signal) expect.unreachable();
      if (requests === 3) opening.resolve(init.signal);
      return new Promise<Response>((_, reject) => {
        init.signal?.addEventListener(
          "abort",
          () => {
            reject(init.signal?.reason);
          },
          { once: true },
        );
      });
    });
    const client = sdk.createClient(options);
    deadlines();
    const stalled = client.watchRunActivity("run-1", { timeoutMs: 20 });
    expect(await expire(stalled.next().then((result) => result.value))).toStrictEqual({
      kind: "end",
      reason: "timeout",
    });
    if (!(await stalled.next()).done) expect.unreachable();
    const pending = client.watchRunActivity("run-1", { signal: controller.signal }).next();
    const request = await opening.promise;
    controller.abort();
    if (!request.aborted) expect.unreachable();
    expect((await pending).value).toStrictEqual({ kind: "end", reason: "cancelled" });
    if (requests !== 3) expect.unreachable();
  });

  // Why: A cancelled watcher must not publish a later snapshot.
  it("cancelling the client interrupts the delay and discards buffered rows", async () => {
    jest.useFakeTimers();
    const controller = new AbortController();
    const requests = replies(capabilities(), uncached(watch.silence), capabilities(), uncached(watch.gap));
    const client = sdk.createClient({ ...options, signal: controller.signal });
    const quiet = client.watchRunActivity("run-1");
    const busy = client.watchRunActivity("run-1");
    await quiet.next();
    const pending = quiet.next();
    await busy.next();
    controller.abort();
    expect((await pending).value).toStrictEqual({ kind: "end", reason: "cancelled" });
    expect((await busy.next()).value).toStrictEqual({ kind: "end", reason: "cancelled" });
    if (requests.length !== 4) expect.unreachable();
  });

  // Why: A stage history must describe the requested item.
  it("the work path binds the item and checks stage visits", async () => {
    const snapshot = fixture("work/WorkPath/step");
    const invalid = { ...snapshot, passes: [{ checkpoints: [] }] };
    const requests = replies(uncached(snapshot), uncached(snapshot), uncached(invalid));
    const client = sdk.createClient(options);
    expect<unknown>(await client.getWorkPath("item-1")).toStrictEqual(snapshot);
    expect(requests[0]?.url).toBe(`${baseUrl}/v1/projects/proj-1/work/item-1/path`);
    await expect(client.getWorkPath("other")).rejects.toThrow(/Invalid response target/);
    await expect(client.getWorkPath("item-1")).rejects.toThrow(/Invalid API response/);
  });

  // Why: Missing measurements must not be reported as elapsed time.
  it("work timing distinguishes missing measurements and binds the item", async () => {
    const missing = fixture("work/WorkTiming/unrecorded");
    const complete = fixture("work/WorkTiming/complete");
    const snapshots = [missing, complete, watch.running, watch.failed];
    replies(...snapshots.map(uncached), uncached(complete));
    const client = sdk.createClient(options);
    for (const snapshot of snapshots) expect<unknown>(await client.getWorkTiming("item-1")).toStrictEqual(snapshot);
    await expect(client.getWorkTiming("other")).rejects.toThrow(/Invalid response target/);
  });

  // Why: Combining different snapshots can invent a duration.
  it("timing requires the same snapshot's status, bounds and consistent measurements", async () => {
    const { running, failed } = watch;
    const invalid = [
      ...["status", "startedAt", "endedAt"].map((key) => ({ ...running, [key]: undefined })),
      { ...failed, toolCalls: 1 },
      { ...failed, coverage: "complete" },
      { ...failed, buckets: [{ kind: "tool", ms: null }] },
      { ...failed, buckets: [] },
    ];
    replies(...invalid.map(uncached));
    const client = sdk.createClient(options);
    for (const _ of invalid) await expect(client.getWorkTiming("item-1")).rejects.toThrow(/Invalid API response/);
  });

  // Why: a successful attach response must protect the grant, bind the run and display only its canonical command.
  it("attach grant reads require no-store, bind the run and reject tampered display commands", async () => {
    const view = fixture("attach/AttachViewResponse/local");
    const headers = { "Cache-Control": "private, No-Store" };
    const requests = replies(
      Response.json(view, { headers }),
      Response.json({ ...view, runId: "run-other" }, { headers }),
      Response.json({ ...view, displayCommand: "ssh -o ProxyCommand=none" }, { headers }),
    );
    const client = sdk.createClient(options);
    expect<unknown>(await client.getAttachInstructions("run-1")).toStrictEqual(view);
    expect(requests[0]?.url).toBe(`${baseUrl}/v1/projects/proj-1/runs/run-1/attach`);
    await expect(client.getAttachInstructions("run-1")).rejects.toThrow(/Invalid response target/);
    await expect(client.getAttachInstructions("run-1")).rejects.toThrow(/Invalid API response/);
    for (const cacheControl of [undefined, "public, max-age=60", 'extension="a, no-store, b"']) {
      let cancelled = false;
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(JSON.stringify(view)));
          controller.close();
        },
        cancel() {
          cancelled = true;
        },
      });
      const responseHeaders = new Headers({ "Content-Type": "application/json" });
      if (cacheControl !== undefined) responseHeaders.set("Cache-Control", cacheControl);
      const response = new Response(body, { headers: responseHeaders });
      const json = spyOn(response, "json");
      replies(response);
      await expect(client.getAttachInstructions("run-1")).rejects.toThrow(/Invalid API response/);
      expect(json.mock.calls.length).toBe(0);
      if (!cancelled) expect.unreachable();
    }
    if (requests[0]?.cache !== "no-store") expect.unreachable();
  });

  // Why: attach writes accept only typed commands and bind each receipt to the submitted operation.
  it("attach mutations reject flat inputs and return the matching receipt for each route", async () => {
    const receipt = { ...fixture("commands/CommandReceipt/applied"), disposition: "accepted", resultingRef: undefined };
    const id = "cmd-1";
    if (!validateCommandId(id)) expect.unreachable();
    const auditId = "audit-1";
    const interactive = {
      commandId: id,
      schemaId: "urn:factory:attach:AttachInteractivePayload:1",
      payload: { auditId },
    } as const;
    const instruction = {
      commandId: id,
      schemaId: "urn:factory:attach:AttachInstructionPayload:1",
      payload: { auditId, text: "Continue the review." },
    } as const;
    const close = {
      commandId: id,
      schemaId: "urn:factory:attach:AttachClosePayload:1",
      payload: { auditId },
    } as const;
    const requests = replies(
      ...(
        [
          ["RequestInteractiveAttach", interactive.schemaId],
          ["SubmitAttachInstruction", instruction.schemaId],
          ["CloseAttach", close.schemaId],
          ["RequestInteractiveAttach", close.schemaId],
        ] as const
      ).map(([operationName, originalSchemaId]) =>
        Response.json({ ...receipt, operationName, originalSchemaId }, { status: 202 }),
      ),
    );
    const client = sdk.createClient(options);
    // @ts-expect-error a flat payload is not a command, including at runtime
    await expect(client.requestInteractiveAttach("run-1", interactive.payload)).rejects.toThrow(/Invalid request/);
    // @ts-expect-error a flat payload is not a command, including at runtime
    await expect(client.submitAttachInstruction("run-1", instruction.payload)).rejects.toThrow(/Invalid request/);
    // @ts-expect-error a flat payload is not a command, including at runtime
    await expect(client.closeAttach("run-1", close.payload)).rejects.toThrow(/Invalid request/);
    if (requests.length !== 0) expect.unreachable();
    if ((await client.requestInteractiveAttach("run-1", interactive)).disposition !== "accepted") expect.unreachable();
    if ((await client.submitAttachInstruction("run-1", instruction)).disposition !== "accepted") expect.unreachable();
    if ((await client.closeAttach("run-1", close)).disposition !== "accepted") expect.unreachable();
    await expect(client.closeAttach("run-1", close)).rejects.toThrow(/Invalid response target/);
    expect(
      await Promise.all(
        requests.slice(0, 3).map(async (request) => {
          const body: unknown = await request.json();
          return [request.method, request.url, body];
        }),
      ),
    ).toStrictEqual([
      ["POST", `${baseUrl}/v1/projects/proj-1/runs/run-1/attach/interactive`, interactive],
      ["POST", `${baseUrl}/v1/projects/proj-1/runs/run-1/attach/instructions`, instruction],
      ["POST", `${baseUrl}/v1/projects/proj-1/runs/run-1/attach/close`, close],
    ]);
  });

  // Why: a caller stores its command ID here. A stored ID must mean that the request may have been sent.
  it("beforeSend runs once per valid call, and its failure, deadline or abort stops the request", async () => {
    const steps: string[] = [];
    let hook = async () => {
      steps.push("before");
    };
    const client = sdk.createClient({ ...options, beforeSend: () => hook() });
    const tooOld = { ...fixture("bootstrap/BootstrapProblem/client-too-old") };
    const status = "status" in tooOld ? Number(tooOld.status) : 0;
    const requests = replies(
      Response.json(tooOld, { status, headers: { "Content-Type": "application/problem+json" } }),
      Response.json(fixture("bootstrap/VersionsResponse/two-families")),
    );
    await expect(client.getCommand("not a valid id")).rejects.toThrow(TypeError);
    expect(steps).toStrictEqual([]);
    await expect(client.getCommand("cmd-1")).rejects.toThrow(
      expect.toSatisfy((error) => error instanceof sdk.ApiError && !!error.versions),
    );
    expect([steps.length, requests.length]).toStrictEqual([1, 2]);

    hook = async () => {
      throw new Error("store failed");
    };
    await expect(client.getCommand("cmd-1")).rejects.toThrow(/store failed/);
    hook = () => new Promise(() => {});
    deadlines();
    expect(await expire(client.getCommand("cmd-1", { timeoutMs: 5 }))).toMatchObject({ name: "TimeoutError" });
    const controller = new AbortController();
    const stopped = client.getCommand("cmd-1", { signal: controller.signal });
    controller.abort(new Error("stopped by the caller"));
    await expect(stopped).rejects.toThrow(/stopped by the caller/);
    if (requests.length !== 2) expect.unreachable();
  });

  // Why: project creation uses the existing activity payload and returns an instance receipt.
  it("the SDK submits project creation through the instance command route", async () => {
    const commandId = "cmd-1";
    if (!validateCommandId(commandId)) expect.unreachable();
    const body = {
      commandId,
      schemaId: "urn:factory:projects:CreateProjectRequest:1",
      payload: { requestId: commandId, name: "demo-project", kind: "ordinary" },
    } as const;
    const receipt = {
      instanceId: "inst-1",
      commandId,
      principalScopeId: "principal-1",
      operationName: "CreateProject",
      normalizedInputDigest: `sha256:${"ab".repeat(32)}`,
      originalSchemaId: body.schemaId,
      actorRef: { instanceId: "inst-1", actorId: "actor-1", kind: "human" },
      acceptedAt: "2026-12-22T10:00:00.000Z",
      disposition: "accepted",
      causationRef: { variant: "root", correlationId: "corr-1" },
      servingBuild: "build-1",
    };
    const fetch = fakeFetch(async (url: string, init?: RequestInit) => {
      const request = new Request(url, init);
      if (request.url !== "https://factory.example/v1/instance/projects") expect.unreachable();
      if (request.method !== "POST") expect.unreachable();
      expect(await request.json()).toStrictEqual(body);
      return Response.json(receipt, { status: 202 });
    });
    const client = sdk.createClient({ baseUrl: "https://factory.example", token: "example" });
    expect<unknown>(await client.createProject(body)).toStrictEqual(receipt);
    await expect(client.createProject({ ...body, payload: { ...body.payload, requestId: "other" } })).rejects.toThrow(
      TypeError,
    );
    expect(fetch.mock.calls.length).toBe(1);
  });

  // Why: an additional plain JSON operation must inherit the same checks from its schemas.
  it("plain JSON client generation checks input rules and binds a renamed operation's result", () => {
    const root = join(import.meta.dirname, "..");
    const { schemas } = inputs;
    const operation = catalogueOperations(root, new Map()).find(({ operationId }) => operationId === "RequestProject");
    if (!(schemas && operation)) expect.unreachable();
    const source = renderSdk([{ ...operation, operationId: "AddProject" }], schemas);
    expect(source).toMatch(/checkRules\(body, \{ schemaId: "urn:factory:projects:RequestProjectInput:1" \}\)/);
    expect(source).toMatch(/result\.requestId === body\.requestId/);
  });

  // Why: A successful submission must refer to the request the client sent.
  it("the SDK validates and sends a plain project request and binds the accepted request ID", async () => {
    const body = {
      requestId: "2f7b755a-3ca4-4a46-92c7-8fd5d76ff6fc",
      repository: "acme/docs",
      linearTeam: "Docs – Équipe",
    };
    const result = { requestId: body.requestId, name: "docs", state: "checking", since: "2026-12-27T14:02:11.000Z" };
    const requestUrl = `${baseUrl}/v1/instance/project-requests`;
    const urlBody = {
      ...body,
      repository: `https://github.com/${"a".repeat(39)}/${"b".repeat(100)}`,
      linearTeam: "É".repeat(100),
      name: "docs",
    };
    const accepted = () => Response.json(result, { status: 202 });
    const mismatched = Response.json({ ...result, requestId: "ccf66655-c353-4da7-a18d-c721c56e86ed" }, { status: 202 });
    const requests = replies(accepted(), accepted(), mismatched);
    const client = sdk.createClient(options);
    for (const input of [
      { ...body, requestId: "not-a-uuid" },
      { ...body, repository: "http://github.com/acme/docs" },
      { ...body, repository: "https://github.com.example/acme/docs" },
      { ...body, repository: "https://github.com/acme/docs?branch=main" },
      { ...body, repository: "acme/.." },
      { ...body, repository: "acme/docs\n" },
      { ...body, repository: `${"a".repeat(40)}/docs` },
      { ...body, repository: `acme/${"b".repeat(101)}` },
      { ...body, linearTeam: "" },
      { ...body, linearTeam: " Docs " },
      { ...body, linearTeam: "Docs\tTeam" },
      { ...body, linearTeam: "Docs\u0085Team" },
      { ...body, linearTeam: "Docs\u2028Team" },
      { ...body, linearTeam: "a".repeat(101) },
      { ...body, name: "Docs" },
      { ...body, commandId: body.requestId },
    ]) {
      await expect(client.requestProject(input)).rejects.toThrow(/Invalid request/);
    }
    if (requests.length !== 0) expect.unreachable();
    expect(await client.requestProject(body)).toStrictEqual(result);
    expect(await client.requestProject(urlBody)).toStrictEqual(result);
    await expect(client.requestProject(body)).rejects.toThrow(/Invalid response target/);
    for (const [i, request] of requests.entries()) {
      if (request.url !== requestUrl) expect.unreachable();
      if (request.method !== "POST") expect.unreachable();
      expect(request.headers.get("authorization")).toBe("Bearer example");
      expect(await request.json()).toStrictEqual(i === 1 ? urlBody : body);
    }
  });

  // Why: The caller needs both active projects and outstanding requests.
  it("the SDK lists projects and requests", async () => {
    const view = fixture("projects/InstanceProjects/projects-and-requests");
    const paused = {
      ...view,
      projects: [{ name: "docs", projectId: "51c046a4-4d4a-4a46-92c7-8fd5d76ff6fc", state: "paused", revision: "7" }],
    };

    const withModels = {
      ...paused,
      projects: [
        {
          ...paused.projects[0],
          state: "ready",
          modelChoices: {
            models: [{ id: "codex-sol", name: "Codex Sol", provider: "codex", efforts: ["medium"] }],
            providerProblems: [{ provider: "agy", reason: "The factory could not read the provider's models." }],
          },
        },
      ],
    };
    const requests = replies(Response.json(view), Response.json(paused), Response.json(withModels));
    const client = sdk.createClient(options);
    expect<unknown>(await client.listInstanceProjects()).toStrictEqual(view);
    expect<unknown>(await client.listInstanceProjects()).toStrictEqual(paused);
    expect<unknown>(await client.listInstanceProjects()).toStrictEqual(withModels);
    for (const request of requests) {
      expect(request.url).toBe(`${baseUrl}/v1/instance/projects`);
      if (request.method !== "GET") expect.unreachable();
      if (request.body !== null) expect.unreachable();
    }
  });

  // Why: one row that an older client can't read must not take all other projects from its user.
  it("the SDK reads the list and the answer to a request of a newer factory", async () => {
    const projectId = "a2fd46a4-4d4a-4a46-92c7-8fd5d76ff6fc";
    const view = fixture("projects/InstanceProjects/projects-and-requests");
    if (!("projects" in view && Array.isArray(view.projects))) expect.unreachable();
    const added = view.projects.find(({ found }) => found);
    const { found } = added;
    const problem = { step: "checking", code: "ticket_open", ticket: "DOC-12" };
    const down = { ...added, state: "down", problem: { step: "capacity", code: "setup_failed" } };
    const rows = {
      added: { ...added, problem: { step: "checking", code: "team_in_use" } },
      down,
      changed: { name: "docs", projectId, changeOf: projectId, state: "setting_up", problem },
      refused: { name: "docs", changeOf: projectId, state: "refused", problem },
      archived: { name: "docs", projectId, state: "archived", problem },
    };
    const matches = [{ key: "DOC", name: "Docs", added: 1 }];
    const grown = { ...found, team: { ...found.team, added: 1 }, added: 1 };
    const answers: object[] = Object.values(rows).flatMap(({ problem, ...row }) => [
      {
        ...view,
        added: 1,
        projects: [{ ...row, problem: { ...problem, code: "added", matches, added: 1 }, added: 1 }],
      },
      { ...view, projects: [{ ...row, problem, state: "added" }] },
      // Without an ID, as a request that is still being checked.
      {
        ...view,
        projects: [{ ...row, projectId: undefined, state: "added", problem: { step: "added", code: "added" } }],
      },
    ]);
    answers.push({ ...view, closedBecause: "added", projects: [{ ...added, found: grown }] });
    // A new field may name projects too. No rule about the fields known today is meant for it.
    const others = [projectId, "51c046a4-4d4a-4a46-92c7-8fd5d76ff6fc"].map((id) => ({ projectId: id }));
    const newer = others.map((latest, i) => ({ name: `docs-${i}`, ...latest, state: "ready", latest }));
    answers.push({ ...view, projects: newer });
    const expected: unknown[] = JSON.parse(JSON.stringify(answers));
    replies(...answers.map((answer) => Response.json(answer)));
    const client = sdk.createClient(options);
    for (const answer of expected) expect<unknown>(await client.listInstanceProjects()).toStrictEqual(answer);

    const body = fixture("projects/RequestProjectInput/docs");
    const result = { ...fixture("projects/RequestProjectResult/checking"), state: "added", added: others };
    replies(Response.json(result, { status: 202 }));
    expect<unknown>(await client.requestProject(body as Parameters<typeof client.requestProject>[0])).toStrictEqual(
      result,
    );
  });

  // Why: only what is new may pass. A known field keeps its form.
  it("the SDK refuses a project list whose known field has a wrong form", async () => {
    const row = { name: "docs", projectId: "a2fd46a4-4d4a-4a46-92c7-8fd5d76ff6fc", state: "ready", added: 1 };
    const bad = [{ state: 1 }, { name: undefined }, { revision: 3 }, { problem: { step: "checking" } }, { found: {} }];
    replies(...bad.map((fields) => Response.json({ acceptsProjects: true, projects: [{ ...row, ...fields }] })));
    const client = sdk.createClient(options);
    for (const _ of bad) await expect(client.listInstanceProjects()).rejects.toThrow(/Invalid API response/);
  });

  // Why: the SDK must send the credential once, with bounded bytes and authorization confined to headers.
  it("enrollment upload uses one binary request and drops failure and deprecation text", async () => {
    const operation = "UploadEnrollmentSecret";
    const requestId = "cmd-1";
    const nonce = "upload-canary";
    const bytes = new TextEncoder().encode("credential-canary");
    const notices: string[] = [];
    const receipt = {
      ...fixture("commands/CommandReceipt/accepted-pending"),
      commandId: requestId,
      operationName: operation,
      originalSchemaId: "urn:factory:settings:EnrollmentSecretUpload:1",
    };
    let attempts = 0;
    const fetch = fakeFetch(async (url: string, init?: RequestInit) => {
      const request = new Request(url, init);
      expect(request.url).toBe(`${baseUrl}/v1/projects/proj-1/enrollments/enr-1/secrets/private-key`);
      if (request.method !== "POST") expect.unreachable();
      if (request.redirect !== "error") expect.unreachable();
      expect(request.headers.get("authorization")).toBe("Bearer example");
      expect(request.headers.get("content-type")).toBe("application/octet-stream");
      expect(request.headers.get("factory-command-id")).toBe(requestId);
      expect(request.headers.get("factory-expected-revision")).toBe("4");
      expect(request.headers.get("factory-upload-nonce")).toBe(nonce);
      expect(new Uint8Array(await request.arrayBuffer())).toStrictEqual(bytes);
      attempts++;
      if (attempts === 1) return Response.json(receipt, { status: 202, headers: { Deprecation: nonce } });
      if (attempts === 2) throw new Error(nonce);
      return Response.json(
        { title: "credential-canary", detail: nonce },
        {
          status: 400,
          headers: { "Content-Type": "application/problem+json", Deprecation: nonce },
        },
      );
    });
    let hooks = 0;
    const beforeSend = async () => {
      hooks++;
    };
    const client = sdk.createClient({ ...options, beforeSend, onDeprecation: (notice) => notices.push(notice) });
    const upload = (body: Uint8Array, purpose = "private-key", revision = 4) =>
      client.uploadEnrollmentSecret("enr-1", purpose, body, requestId, revision, nonce);
    await expect(upload(new Uint8Array(0))).rejects.toThrow(TypeError);
    await expect(upload(new Uint8Array(1_048_577))).rejects.toThrow(TypeError);
    await expect(upload(bytes, "private/key")).rejects.toThrow(TypeError);
    await expect(upload(bytes, "private-key", 1.5)).rejects.toThrow(TypeError);
    expect([hooks, fetch.mock.calls.length]).toStrictEqual([0, 0]);
    expect<unknown>(await upload(bytes)).toStrictEqual(receipt);
    expect([hooks, fetch.mock.calls.length]).toStrictEqual([1, 1]);
    await expect(upload(bytes)).rejects.toMatchObject({ message: "Enrollment upload failed" });
    await expect(upload(bytes)).rejects.toMatchObject({ message: "Enrollment upload failed" });
    expect(fetch.mock.calls.length).toBe(3);
    expect(notices).toStrictEqual([]);
  });

  // The response must stay in the selected project and match the requested key.
  it("effective settings lists values and binds the selected key", async () => {
    const key = "project.configuration";
    const result = { projectId: "proj-1", settings: [{ key, value: "cfg-1", origin: "project" }] };
    const requests = replies(
      Response.json(result),
      Response.json(result),
      Response.json(result),
      Response.json({ ...result, projectId: "proj-2" }),
    );
    const client = sdk.createClient(options);
    expect<unknown>(await client.getEffectiveSettings()).toStrictEqual(result);
    expect<unknown>(await client.getEffectiveSettings({ key })).toStrictEqual(result);
    await expect(client.getEffectiveSettings({ key: "unknown.key" })).rejects.toThrow(/invalid/i);
    await expect(client.getEffectiveSettings()).rejects.toThrow(/invalid/i);
    expect(requests[0]?.url).toBe(`${baseUrl}/v1/projects/proj-1/settings/effective`);
    expect(requests[1]?.url).toBe(`${baseUrl}/v1/projects/proj-1/settings/effective?key=${key}`);
  });

  // Why: a settings verification carries both existing protected headers and only a digest in its payload.
  it("settings verification uses the shared step-up transport", async () => {
    const schemaId = "urn:factory:settings:VerifySettingsChallenge:1";
    const commandId = "cmd-1";
    if (!validateCommandId(commandId)) expect.unreachable();
    const body = { commandId, schemaId, payload: { expectedDigest: `sha256:${"ab".repeat(32)}` } } as const;
    const receipt = {
      ...fixture("commands/CommandReceipt/accepted-pending"),
      operationName: "VerifySettingsChallenge",
      originalSchemaId: schemaId,
    };
    const requests = replies(Response.json(receipt, { status: 202 }));
    const client = sdk.createClient(options);
    const stepUp = { challengeId: "challenge-1", proof: "000000" };
    expect<unknown>(await client.verifySettingsChallenge(body, { stepUp })).toStrictEqual(receipt);
    expect(requests[0]?.headers.get("Factory-Challenge-Id")).toBe(stepUp.challengeId);
    expect(requests[0]?.headers.get("Factory-Step-Up")).toBe(stepUp.proof);
    expect(await requests[0]?.json()).toStrictEqual(body);
  });

  // A different command's receipt must not confirm an answer.
  it("answerAsk binds the option and revision to the pipeline and checks the receipt", async () => {
    const receipt = fixture("commands/CommandReceipt/applied");
    const requests = replies(Response.json(receipt, { status: 202 }));
    const commandId = "cmd-1";
    if (!validateCommandId(commandId)) expect.unreachable();
    const body = {
      commandId,
      schemaId: "urn:factory:human-desk:AnswerAsk:1",
      expectedRevision: "v1",
      payload: { askId: "ask", replyTo: "ask", choice: { variant: "option", optionId: "o2" } },
    } as const;
    await expect(sdk.createClient(options).answerAsk("item", body)).rejects.toThrow(/Invalid response target/);
    expect(requests[0]?.url).toBe(`${baseUrl}/v1/projects/proj-1/pipelines/item/answers`);
    expect(await requests[0]?.json()).toStrictEqual(body);
  });
});

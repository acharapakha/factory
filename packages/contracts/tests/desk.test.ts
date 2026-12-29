// Exercise the desk through its published documents and client.
import { afterEach, describe, expect, it, mock } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Ajv } from "ajv";
import { Ajv2020 } from "ajv/dist/2020.js";
import { commandKey } from "../src/digest.ts";
import * as contracts from "../src/index.ts";
import { ApiError, createClient } from "../src/sdk.ts";
import { fakeFetch } from "./network.ts";

function read(file: string): Record<string, unknown> {
  const data: unknown = JSON.parse(readFileSync(join(import.meta.dirname, "..", file), "utf8"));
  if (!record(data)) expect.unreachable();
  return data;
}
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function get(value: unknown, ...keys: string[]): unknown {
  for (const key of keys) {
    if (!(record(value) && Object.hasOwn(value, key))) expect.unreachable(key);
    value = value[key];
  }
  return value;
}
function fixture(name: string) {
  const value = read(`fixtures/valid/${name}.json`).value;
  if (!record(value)) expect.unreachable();
  return value;
}
const api = read("documents/openapi.public.v1.json");
const base = "/v1/projects/{projectId}/";
function decodes(path: string, method: string, status: number, value: unknown) {
  const schema = get(
    api,
    "paths",
    base + path,
    method,
    "responses",
    String(status),
    "content",
    status >= 400 ? "application/problem+json" : "application/json",
    "schema",
  );
  if (!record(schema)) expect.unreachable();
  return new Ajv2020({ strict: false, validateFormats: false }).compile({ components: api.components, ...schema })(
    value,
  );
}
function server(...responses: Response[]) {
  const requests: Request[] = [];
  fakeFetch(async (input: RequestInfo | URL, init?: RequestInit) => {
    requests.push(new Request(input, init));
    const next = responses.shift();
    if (!next) expect.unreachable("unexpected fetch");
    return next;
  });
  return {
    requests,
    client: createClient({ baseUrl: "https://factory.example", token: "example", projectId: "proj-1" }),
  };
}

function attachmentResponse(value: unknown) {
  return Response.json(value, { headers: { "Content-Disposition": "attachment" } });
}

describe("desk", () => {
  afterEach(() => {
    mock.restore();
  });

  // Why: an action must be callable and opening a link must never execute a command.
  it("desk links and actions name exactly the published desk reads and writes", () => {
    const paths = api.paths;
    if (!record(paths)) expect.unreachable();
    const ids: Record<"get" | "post", string[]> = { get: [], post: [] };
    for (const [path, methods] of Object.entries(paths)) {
      if (
        !path.startsWith(base) ||
        // Read only between a session's own challenge and its answer, so no entry links to it.
        path.endsWith("/approvals/{id}/question") ||
        // Says more about an approval that an entry already links to.
        path.endsWith("/approvals/{id}/mark") ||
        // Entries still link to GetHumanStep. The terminal also reads its revision and notice.
        path.endsWith("/human-steps/{id}/details") ||
        // Newer than the closed list of actions that an entry can offer. A client asks the read for it instead.
        /\/approvals\/\{id\}\/(returns|send-back)$/.test(path) ||
        !/^(inbox|approvals|human-steps|pipelines\/\{id\}\/answers|work\/\{id\}\/(conversation|drafts|commands))(\/|$)/.test(
          path.slice(base.length),
        )
      )
        continue;
      if (!record(methods)) expect.unreachable();
      for (const method of ["get", "post"] as const) {
        const operation: unknown = methods[method];
        if (operation === undefined) continue;
        if (!(record(operation) && typeof operation.operationId === "string")) expect.unreachable();
        if (operation["x-factory-scope"] !== "project") expect.unreachable();
        ids[method].push(operation.operationId);
      }
    }
    for (const [name, values] of [
      ["DeskLink", ids.get],
      ["DeskAction", ids.post],
    ] as const) {
      const allowed = get(api, "components", "schemas", `${name}_v1`, "properties", "operationId", "enum");
      if (!Array.isArray(allowed)) expect.unreachable();
      expect([...allowed].sort()).toStrictEqual(values.sort());
    }
  });

  // Why: independent consumers must recover the same thread, available action, handover and problem.
  it("a run conversation and linked handover decode through OpenAPI and the SDK", async () => {
    const page = fixture("human-desk/ConversationPage/basic");
    const step = fixture("human-desk/HumanStepView/basic");
    const problem = fixture("common/Problem/stale-revision");
    const { client, requests } = server(
      Response.json(page),
      Response.json(step),
      Response.json(problem, { status: 409, headers: { "Content-Type": "application/problem+json" } }),
    );
    const runId = "run-1";
    if (!contracts.validateRunId(runId)) expect.unreachable();
    const thread = await client.getConversation("item-1", { runId, limit: 1 });
    expect<unknown>(thread).toStrictEqual(page);
    expect(new URL(requests[0]?.url ?? "").searchParams.get("runId")).toBe(runId);
    if (!decodes("work/{id}/conversation", "get", 200, thread)) expect.unreachable();
    const entry = thread.entries[0];
    if (entry?.actions[0]?.operationId !== "SubmitSteer") expect.unreachable();
    const link = entry?.links[0];
    if (!(link && link.operationId === "GetHumanStep")) expect.unreachable();
    const handover = await client.getHumanStep(link.targetId);
    expect<unknown>(handover).toStrictEqual(step);
    if (!decodes("human-steps/{id}", "get", 200, handover)) expect.unreachable();
    if (!decodes("work/{id}/drafts/{draftId}/discard", "post", 409, problem)) expect.unreachable();
    const commandId = "cmd-1";
    if (!contracts.validateCommandId(commandId)) expect.unreachable();
    await expect(
      client.discardDraft("item-1", "draft-1", {
        commandId,
        schemaId: "urn:factory:human-desk:DiscardDraft:1",
        payload: {},
        expectedRevision: "rev-1",
      }),
    ).rejects.toThrow(
      expect.toSatisfy((e: unknown) => e instanceof ApiError && e.problem.correlationId === problem.correlationId),
    );
  });

  // Why: a successful read must not silently switch targets or defer authorized inline detail.
  it("scoped reads reject unrelated or indirect results", async () => {
    const page = fixture("human-desk/ConversationPage/basic");
    const entry = fixture("human-desk/DeskEntry/basic");
    const body = entry.body;
    if (!record(body)) expect.unreachable();
    const projection = get(page, "snapshot", "projection");
    if (!record(projection)) expect.unreachable();
    const indirect = {
      ...entry,
      body: { ...body, value: { variant: "ref", ref: { ...projection, schemaId: body.schemaId } } },
    };
    if (!decodes("inbox/{entryId}", "get", 200, entry)) expect.unreachable();
    expect(decodes("inbox/{entryId}", "get", 200, indirect)).toBe(false);
    const evidence = fixture("human-desk/DeskEvidence/basic");
    const { client } = server(
      ...[
        page,
        page,
        entry,
        indirect,
        evidence,
        evidence,
        fixture("human-desk/ApprovalView/replacement"),
        fixture("human-desk/ApprovalChallenge/basic"),
        fixture("human-desk/ApprovalQuestion/basic"),
        fixture("human-desk/ApprovalMark/basic"),
        fixture("human-desk/ApprovalReturns/basic"),
        fixture("human-desk/HumanStepDetails/basic"),
      ].map((v) => (v === evidence ? attachmentResponse(v) : Response.json(v))),
    );
    const runId = "other";
    if (!contracts.validateRunId(runId)) expect.unreachable();
    await expect(client.getConversation("other")).rejects.toThrow(/Invalid response target/);
    await expect(client.getConversation("item-1", { runId })).rejects.toThrow(/Invalid response target/);
    await expect(client.getInboxEntry("other")).rejects.toThrow(/Invalid response target/);
    await expect(client.getInboxEntry("entry-1")).rejects.toThrow(/Invalid response target/);
    await expect(client.getEntryEvidence("other", "diff-1")).rejects.toThrow(/Invalid response target/);
    await expect(client.getEntryEvidence("entry-2", "other")).rejects.toThrow(/Invalid response target/);
    await expect(client.getApproval("appr-0")).rejects.toThrow(/Invalid response target/);
    await expect(client.getApprovalChallenge("other")).rejects.toThrow(/Invalid response target/);
    await expect(client.getApprovalQuestion("other")).rejects.toThrow(/Invalid response target/);
    await expect(client.getApprovalMark("other")).rejects.toThrow(/Invalid response target/);
    await expect(client.getApprovalReturns("other")).rejects.toThrow(/Invalid response target/);
    await expect(client.getHumanStepDetails("other")).rejects.toThrow(/Invalid response target/);
  });

  // Why: losing the reviewed revision would authorize stale writes across clients.
  it("the public command envelope and client require a reviewed revision for steer", async () => {
    const payload = fixture("work/SubmitSteer/relay");
    const commandId = "cmd-1";
    if (!(contracts.validateCommandId(commandId) && contracts.validateSubmitSteer(payload))) expect.unreachable();
    const body = { commandId, schemaId: "urn:factory:work:SubmitSteer:1", payload } as const;
    const { client, requests } = server(Response.json(fixture("commands/CommandReceipt/owner-steer"), { status: 202 }));
    // @ts-expect-error A JavaScript caller may omit the reviewed revision.
    await expect(client.submitSteer("item-1", body)).rejects.toThrow(/Invalid request/);
    if (requests.length !== 0) expect.unreachable();
    const reviewed = { ...body, expectedRevision: "rev-3" };
    if ((await client.submitSteer("item-1", reviewed)).disposition !== "applied") expect.unreachable();
    const schema = get(
      api,
      "paths",
      `${base}work/{id}/commands/steer`,
      "post",
      "requestBody",
      "content",
      "application/json",
      "schema",
    );
    if (!record(schema)) expect.unreachable();
    const validate = new Ajv2020({ strict: false, validateFormats: false }).compile({
      components: api.components,
      ...schema,
    });
    expect(validate(reviewed)).toBe(true);
    expect(validate(body)).toBe(false);
  });

  // Why: a notification only invalidates a projection and must retain the event envelope and major.
  it("the published desk event carries a versioned entry reference", () => {
    const doc = read("documents/asyncapi.v1.json");
    const type = "factory.desk.entry_changed.v1";
    const msg = get(doc, "components", "messages", type);
    expect(get(msg, "x-factory-producer")).toBe("human-desk");
    expect(get(msg, "x-factory-aggregate")).toBe("desk_entry");
    const ref = get(msg, "payload", "$ref");
    if (typeof ref !== "string") expect.unreachable();
    const validate = new Ajv({ strict: false, validateFormats: false }).compile({
      components: doc.components,
      $ref: `${ref}/schema`,
    });
    const receipt = fixture("commands/CommandReceipt/owner-steer");
    const event = {
      eventId: "evt-1",
      instanceId: receipt.instanceId,
      projectId: "proj-1",
      type,
      schemaId: "urn:factory:human-desk:DeskEntryChangedEvent:1",
      schemaVersion: "1.0.0",
      aggregate: { kind: "desk_entry", id: "entry-1", revision: 1 },
      causation: receipt.causation,
      correlationId: "corr-1",
      actor: receipt.actor,
      producer: "human-desk",
      servingBuild: "build-1",
      observedAt: receipt.acceptedAt,
      committedAt: receipt.acceptedAt,
      labels: get(receipt, "resultingRef", "labels"),
      provenanceRef: "prov-1",
      data: fixture("human-desk/DeskEntryChangedEvent/basic"),
    };
    if (!validate(event)) expect.unreachable(JSON.stringify(validate.errors));
    expect(contracts.checkRules(event)).toStrictEqual([]);
    if (!contracts.checkRules({ ...event, aggregate: { ...event.aggregate, id: "other" } }).length)
      expect.unreachable();
    expect(validate({ ...event, schemaId: "urn:factory:human-desk:DeskEntryChangedEvent:2" })).toBe(false);
  });

  // Why: checking only the page header would let another run's entries into an exact thread.
  it("a run conversation cannot contain another run's entries", async () => {
    const page = fixture("human-desk/ConversationPage/basic");
    const entry = fixture("human-desk/DeskEntry/basic");
    const foreign = { ...entry, thread: { itemId: "item-1", runId: "other" } };
    const { client } = server(Response.json({ ...page, entries: [foreign] }));
    const runId = "run-1";
    if (!contracts.validateRunId(runId)) expect.unreachable();
    await expect(client.getConversation("item-1", { runId })).rejects.toThrow(/Invalid API response/);
  });

  // Why: a replacement must display only the reviewed scope and retain all evidence labels.
  it("a linked approval retains its evidence labels and pinned member digest", async () => {
    const view = fixture("human-desk/ApprovalView/replacement");
    const evidence = fixture("human-desk/DeskEvidence/basic");
    const { client } = server(
      Response.json(view),
      attachmentResponse(evidence),
      Response.json({ ...view, labels: { untrusted: false, sensitive: false, uSources: [], sSources: [] } }),
    );
    const approval = await client.getApproval("appr-1");
    if (approval.previousApprovalId !== "appr-0") expect.unreachable();
    if (approval.successorApprovalId !== "appr-2") expect.unreachable();
    const member = approval.bundle.items[0];
    if (!member) expect.unreachable();
    const attachment = await client.getEntryEvidence(approval.entryId, member.ref.id);
    expect(attachment.digest).toBe(member.digest);
    expect(
      get(
        api,
        "paths",
        `${base}inbox/{entryId}/evidence/{id}`,
        "get",
        "responses",
        "200",
        "headers",
        "Content-Disposition",
        "schema",
        "const",
      ),
    ).toBe("attachment");
    await expect(client.getApproval("appr-1")).rejects.toThrow(/Invalid API response/);
  });

  // Why: the relay must preserve the owner's receipt identity, reviewed target and wording through publication.
  it("the published steer matches its owner confirmation and reviewed draft", () => {
    const receipt = fixture("commands/CommandReceipt/owner-steer");
    const update = fixture("pipeline/OwnerCommand/steer");
    const draft = fixture("human-desk/DeskBody/draft");
    const relay = fixture("work/SubmitSteer/relay");
    const posted = fixture("messaging/Message/owner-relay");
    if (!contracts.validateCommandReceipt(receipt)) expect.unreachable();
    if (!(contracts.validateOwnerCommand(update) && update.variant === "steer")) expect.unreachable();
    if (!(contracts.validateDeskBody(draft) && draft.variant === "draft" && draft.target.variant === "run"))
      expect.unreachable();
    const { instanceId, projectId, principalScopeId, commandId } = receipt;
    expect(update.commandKey).toBe(
      commandKey({ variant: "project", instanceId, projectId, principalScopeId, commandId }),
    );
    expect<unknown>(update.reviewedThrough).toBe(relay.reviewedThrough);
    expect(relay.reviewedThrough).toBe(draft.reviewedThrough);
    expect(relay.draftId).toBe(draft.draftId);
    expect<unknown>(update.messageId).toBe(posted.messageId);
    expect<unknown>(receipt.resultingRef?.id).toBe(posted.messageId);
    expect(posted.identity).toStrictEqual({ variant: "owner", principalScope: principalScopeId, commandId });
    expect(get(posted, "from", "actorId")).toBe(receipt.actor.actorId);
    expect(get(posted, "body", "value", "data", "text")).toBe(draft.interpretation);
    expect(posted.targetRef).toBe(draft.target.runId);
  });

  // Why: The owner must answer the exact question they reviewed.
  it("an owner answers the reviewed question through its pipeline and gets the matching receipt", async () => {
    const payload = fixture("human-desk/AnswerAsk/text");
    const commandId = "cmd-1";
    if (!(contracts.validateCommandId(commandId) && contracts.validateAnswerAsk(payload))) expect.unreachable();
    const body = { commandId, schemaId: "urn:factory:human-desk:AnswerAsk:1", payload } as const;
    const entry = fixture("human-desk/DeskEntry/question");
    if (!contracts.validateDeskEntry(entry)) expect.unreachable();
    const action = entry.actions[0];
    if (!(action?.operationId === "AnswerAsk" && action.expectedRevision === entry.revision)) expect.unreachable();
    expect<unknown>(action).toStrictEqual(fixture("human-desk/DeskAction/answer"));
    if (!contracts.checkRules({ ...entry, actions: [{ ...action, expectedRevision: "stale" }] }).length)
      expect.unreachable();
    const reviewed = { ...body, expectedRevision: action.expectedRevision };
    const receipt = fixture("commands/CommandReceipt/answer");
    const { client, requests } = server(
      Response.json(receipt, { status: 202 }),
      Response.json({ ...receipt, operationName: "SubmitMessage" }, { status: 202 }),
    );
    // @ts-expect-error The revision is required even if a JavaScript caller omits it.
    await expect(client.answerAsk(action.targetId, body)).rejects.toThrow(/Invalid request/);
    expect<unknown>(await client.answerAsk(action.targetId, reviewed)).toStrictEqual(receipt);
    if (requests[0]?.url !== "https://factory.example/v1/projects/proj-1/pipelines/pipe-1/answers")
      expect.unreachable();
    await expect(client.answerAsk(action.targetId, reviewed)).rejects.toThrow(/Invalid response target/);
    const post = get(api, "paths", `${base}pipelines/{id}/answers`, "post");
    expect(get(post, "x-factory-actors")).toStrictEqual(["owner"]);
    expect(get(post, "requestBody", "content", "application/json", "schema", "required")).toStrictEqual([
      "expectedRevision",
    ]);
  });

  // Why: The server needs both halves of a step-up proof.
  it("approval decisions may use paired step-up headers and settings verification requires both", () => {
    const instance = read("documents/openapi.instance.v1.json");
    for (const document of [api, instance]) {
      const schemes = get(document, "components", "securitySchemes");
      for (const [key, name] of [
        ["challengeId", "Factory-Challenge-Id"],
        ["stepUp", "Factory-Step-Up"],
      ] as const)
        expect(get(schemes, key)).toStrictEqual({ type: "apiKey", in: "header", name });
      const paths = get(document, "paths");
      if (!record(paths)) expect.unreachable();
      for (const methods of Object.values(paths)) {
        if (!record(methods)) expect.unreachable();
        for (const op of Object.values(methods)) {
          if (!record(op)) expect.unreachable();
          const paired = { bearer: [], challengeId: [], stepUp: [] };
          if (op.operationId === "SubmitApprovalDecision") expect(op.security).toStrictEqual([{ bearer: [] }, paired]);
          else if (op.operationId === "VerifySettingsChallenge" || op.operationId === "VerifyInstanceSettingsChallenge")
            expect(op.security).toStrictEqual([paired]);
          else expect(JSON.stringify(op.security ?? [])).not.toMatch(/stepUp|challengeId/);
        }
      }
    }
  });

  // Why: A failed decision must not expose credentials or reuse them on the next request.
  it("proof is paired, local to the decision and absent from bodies and diagnostics", async () => {
    const commandId = "cmd-1";
    const payload = fixture("security/SubmitApprovalDecision/basic");
    if (!(contracts.validateCommandId(commandId) && contracts.validateSubmitApprovalDecision(payload)))
      expect.unreachable();
    const body = { commandId, schemaId: "urn:factory:security:SubmitApprovalDecision:1", payload } as const;
    const stepUp = { challengeId: "challenge-fixture", proof: "123456" };
    const call = { timeoutMs: 1000, stepUp };
    const receipt = {
      ...fixture("commands/CommandReceipt/accepted-pending"),
      operationName: "SubmitApprovalDecision",
      originalSchemaId: body.schemaId,
    };
    const echo = {
      ...fixture("common/Problem/stale-revision"),
      title: stepUp.proof,
      correlationId: stepUp.challengeId,
    };
    const { client, requests } = server(
      Response.json(receipt, { status: 202 }),
      Response.json(receipt, { status: 202 }),
      Response.json(fixture("human-desk/ApprovalChallenge/basic")),
      Response.json(echo, { status: 409, headers: { "Content-Type": "application/problem+json" } }),
    );
    const submit = () => client.submitApprovalDecision("appr-1", body, call);
    await submit();
    await client.submitApprovalDecision("appr-1", body);
    await client.getApprovalChallenge("appr-1", call);
    expect(await requests[0]?.json()).toStrictEqual(body);
    for (const [i, request] of requests.entries()) {
      expect(request.headers.get("Factory-Challenge-Id")).toBe(i === 0 ? stepUp.challengeId : null);
      expect(request.headers.get("Factory-Step-Up")).toBe(i === 0 ? stepUp.proof : null);
    }
    const safe = (error: unknown) => !/challenge-fixture|123456/.test(String(error) + JSON.stringify(error));
    await expect(submit()).rejects.toSatisfy(safe);
    for (const incomplete of [
      { proof: stepUp.proof },
      { challengeId: stepUp.challengeId },
      { ...stepUp, proof: "123456\r\n" },
    ]) {
      // @ts-expect-error Incomplete pairs must also fail at runtime.
      await expect(client.submitApprovalDecision("appr-1", body, { stepUp: incomplete })).rejects.toSatisfy(safe);
    }
    await expect(
      client.submitApprovalDecision("appr-1", { ...body, payload: { ...payload, decision: "deny" } }, call),
    ).rejects.toThrow(/Invalid request/);
    if (requests.length !== 4) expect.unreachable();
    fakeFetch(() => {
      throw new Error(stepUp.proof);
    });
    await expect(submit()).rejects.toSatisfy(safe);
  });

  // Why: Missing scope cannot establish project ownership.
  it("project reads reject unscoped data even without a nested project reference", async () => {
    const unscoped = (name: string) => {
      const { projectId: _project, ...value } = fixture(`human-desk/${name}`);
      return value;
    };
    const view = unscoped("ApprovalView/replacement");
    const { client } = server(
      attachmentResponse(unscoped("DeskEvidence/basic")),
      Response.json(unscoped("DeskEntry/basic")),
      Response.json({ ...view, bundle: { operationKey: "op-0001", items: [], labels: view.labels } }),
      Response.json(unscoped("ApprovalChallenge/basic")),
      Response.json({ items: [] }),
    );
    await expect(client.getEntryEvidence("entry-2", "diff-1")).rejects.toThrow(/Invalid API response/);
    await expect(client.getInboxEntry("entry-1")).rejects.toThrow(/Invalid API response/);
    await expect(client.getApproval("appr-1")).rejects.toThrow(/Invalid API response/);
    await expect(client.getApprovalChallenge("appr-1")).rejects.toThrow(/Invalid API response/);
    await expect(client.listHumanSteps()).rejects.toThrow(/Invalid API response/);
  });

  // Why: Consumers need the declared encoding to interpret downloaded evidence.
  it("evidence requires an attachment with the declared decoded length", async () => {
    const value = fixture("human-desk/DeskEvidence/basic");
    const { client } = server(
      Response.json(value),
      Response.json(value, { headers: { "Content-Disposition": "inline" } }),
      attachmentResponse({ ...value, byteCount: 9999 }),
    );
    for (let i = 0; i < 3; i++)
      await expect(client.getEntryEvidence("entry-2", "diff-1")).rejects.toThrow(/Invalid API response/);
  });

  // Why: the check of a long answer used to run out of stack, so a large change could not be read at all.
  it("evidence may be as large as a stored change", () => {
    const value = fixture("human-desk/DeskEvidence/basic");
    const bytes = Buffer.alloc(8 * 1_048_576 - 1, "a").toString("base64");
    expect(contracts.validateDeskEvidence({ ...value, bytes })).toBe(true);
    for (const wrong of [`${bytes}A`, `${bytes.slice(0, -4)}A===`, "A", "AB=", "AB=A", "===="])
      expect(contracts.validateDeskEvidence({ ...value, bytes: wrong }), wrong.slice(-6)).toBe(false);
  });

  // Why: A stale review must never authorize a different approval.
  it("approval actions bind to the reviewed scope and state", () => {
    const { voidCause: _cause, ...view } = fixture("human-desk/ApprovalView/replacement");
    const action = {
      operationId: "SubmitApprovalDecision",
      targetId: "appr-1",
      expectedDigest: get(view, "scope", "scopeDigest"),
      stepUpRequired: true,
    };
    const pending = {
      ...view,
      state: "pending",
      actions: [action, { ...action, operationId: "IssueApprovalChallenge" }],
    };
    const withdraw = { ...action, operationId: "WithdrawApproval", stepUpRequired: false };
    const approved = { ...view, state: "approved", actions: [withdraw] };
    for (const valid of [pending, approved]) {
      if (!contracts.validateApprovalView(valid)) expect.unreachable();
      expect(contracts.checkRules(valid)).toStrictEqual([]);
    }
    for (const invalid of [
      { ...approved, withdrawal: { eligible: false, startedSteps: ["push"] } },
      { ...approved, actions: [action] },
      { ...approved, actions: [{ ...withdraw, stepUpRequired: true }] },
      { ...pending, actions: [{ ...action, expectedDigest: undefined }] },
      { ...pending, actions: [{ ...action, targetId: "other" }] },
    ])
      if (!contracts.checkRules(invalid).length) expect.unreachable(JSON.stringify(invalid.actions));
  });

  // Why: A fixture must catch lost scope and approval evidence before publication.
  it("the fixture gate covers conversation scope and approval label retention", () => {
    for (const [file, rule] of [
      ["ConversationPage/other-run", "desk-thread-bound"],
      ["ApprovalView/dropped-labels", "evidence-labels-retained"],
    ] as const) {
      const { value, rejectedBy } = read(`fixtures/invalid/human-desk/${file}.json`);
      if (rejectedBy !== rule) expect.unreachable();
      expect(contracts.checkRules(value).map((v) => v.rule)).toStrictEqual([rule]);
    }
  });

  // Why: Clients need the upload limits and authorization requirements before sending secrets.
  it("the enrollment upload publishes binary bounds and protected header authorization", () => {
    const post = get(api, "paths", `${base}enrollments/{enrollmentId}/secrets/{purpose}`, "post");
    expect(get(post, "security")).toStrictEqual([{ bearer: [], uploadNonce: [] }]);
    expect(get(api, "components", "securitySchemes", "uploadNonce")).toStrictEqual({
      type: "apiKey",
      in: "header",
      name: "Factory-Upload-Nonce",
    });
    expect(get(post, "requestBody", "content")).toStrictEqual({
      "application/octet-stream": { schema: { type: "string", format: "binary", minLength: 1, maxLength: 1_048_576 } },
    });
    const parameters = get(post, "parameters");
    if (!Array.isArray(parameters)) expect.unreachable();
    const revision = parameters.find(
      (parameter: unknown) => record(parameter) && parameter.name === "Factory-Expected-Revision",
    );
    expect(get(revision, "in")).toBe("header");
    expect(get(revision, "required")).toBe(true);
    expect(get(revision, "schema", "type")).toBe("integer");
    if (
      !parameters.some(
        (parameter: unknown) =>
          record(parameter) &&
          parameter.name === "Factory-Command-Id" &&
          parameter.in === "header" &&
          parameter.required,
      )
    )
      expect.unreachable();
    if (!get(post, "responses", "202", "content", "application/json")) expect.unreachable();
  });

  // Why: older callers omit checked, and an empty or ambiguous acknowledgement must never reach the desk.
  it("the decision can name distinct checked rules without extending the published mark", () => {
    const decision = { decision: "approve", expectedDigest: `sha256:${"a".repeat(64)}` };
    if (!contracts.validateSubmitApprovalDecision(decision)) expect.unreachable();
    if (!contracts.validateSubmitApprovalDecision({ ...decision, checked: ["stored_data", "open_finding"] }))
      expect.unreachable();
    for (const checked of [[], ["a", "a"], ["a,b"], [""], "a"])
      expect(contracts.validateSubmitApprovalDecision({ ...decision, checked })).toBe(false);
    expect(
      contracts.validateCriticalMark({
        hits: [{ rule: "stored_data", kind: "check", reason: "Data.", subjects: [], subjectCount: 0 }],
      }),
    ).toBe(false);
  });
});

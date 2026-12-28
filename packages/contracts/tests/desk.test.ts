// Exercise the desk through its published documents and client.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { Ajv } from "ajv";
import { Ajv2020 } from "ajv/dist/2020.js";
import { commandKey } from "../src/digest.ts";
import * as contracts from "../src/index.ts";
import { ApiError, createClient } from "../src/sdk.ts";

function read(file: string): Record<string, unknown> {
  const data: unknown = JSON.parse(readFileSync(join(import.meta.dirname, "..", file), "utf8"));
  assert.ok(record(data));
  return data;
}
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function get(value: unknown, ...keys: string[]): unknown {
  for (const key of keys) {
    assert.ok(record(value) && Object.hasOwn(value, key), key);
    value = value[key];
  }
  return value;
}
function fixture(name: string) {
  const value = read(`fixtures/valid/${name}.json`).value;
  assert.ok(record(value));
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
  assert.ok(record(schema));
  return new Ajv2020({ strict: false, validateFormats: false }).compile({ components: api.components, ...schema })(
    value,
  );
}
function server(t: TestContext, ...responses: Response[]) {
  const requests: Request[] = [];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    requests.push(new Request(input, init));
    const next = responses.shift();
    assert.ok(next, "unexpected fetch");
    return next;
  });
  return {
    requests,
    client: createClient({ baseUrl: "https://factory.example", token: "example", projectId: "proj-1" }),
  };
}

// Why: an action must be callable and opening a link must never execute a command.
test("desk links and actions name exactly the published desk reads and writes", () => {
  const paths = api.paths;
  assert.ok(record(paths));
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
    assert.ok(record(methods));
    for (const method of ["get", "post"] as const) {
      const operation: unknown = methods[method];
      if (operation === undefined) continue;
      assert.ok(record(operation) && typeof operation.operationId === "string");
      assert.equal(operation["x-factory-scope"], "project");
      ids[method].push(operation.operationId);
    }
  }
  for (const [name, values] of [
    ["DeskLink", ids.get],
    ["DeskAction", ids.post],
  ] as const) {
    const allowed = get(api, "components", "schemas", `${name}_v1`, "properties", "operationId", "enum");
    assert.ok(Array.isArray(allowed));
    assert.deepEqual([...allowed].sort(), values.sort());
  }
});

// Why: independent consumers must recover the same thread, available action, handover and problem.
test("a run conversation and linked handover decode through OpenAPI and the SDK", async (t) => {
  const page = fixture("human-desk/ConversationPage/basic");
  const step = fixture("human-desk/HumanStepView/basic");
  const problem = fixture("common/Problem/stale-revision");
  const { client, requests } = server(
    t,
    Response.json(page),
    Response.json(step),
    Response.json(problem, { status: 409, headers: { "Content-Type": "application/problem+json" } }),
  );
  const runId = "run-1";
  assert.ok(contracts.validateRunId(runId));
  const thread = await client.getConversation("item-1", { runId, limit: 1 });
  assert.deepEqual(thread, page);
  assert.equal(new URL(requests[0]?.url ?? "").searchParams.get("runId"), runId);
  assert.ok(decodes("work/{id}/conversation", "get", 200, thread));
  const entry = thread.entries[0];
  assert.equal(entry?.actions[0]?.operationId, "SubmitSteer");
  const link = entry?.links[0];
  assert.ok(link && link.operationId === "GetHumanStep");
  const handover = await client.getHumanStep(link.targetId);
  assert.deepEqual(handover, step);
  assert.ok(decodes("human-steps/{id}", "get", 200, handover));
  assert.ok(decodes("work/{id}/drafts/{draftId}/discard", "post", 409, problem));
  const commandId = "cmd-1";
  assert.ok(contracts.validateCommandId(commandId));
  await assert.rejects(
    client.discardDraft("item-1", "draft-1", {
      commandId,
      schemaId: "urn:factory:human-desk:DiscardDraft:1",
      payload: {},
      expectedRevision: "rev-1",
    }),
    (e: unknown) => e instanceof ApiError && e.problem.correlationId === problem.correlationId,
  );
});

// Why: a successful read must not silently switch targets or defer authorized inline detail.
test("scoped reads reject unrelated or indirect results", async (t) => {
  const page = fixture("human-desk/ConversationPage/basic");
  const entry = fixture("human-desk/DeskEntry/basic");
  const body = entry.body;
  assert.ok(record(body));
  const projection = get(page, "snapshot", "projection");
  assert.ok(record(projection));
  const indirect = {
    ...entry,
    body: { ...body, value: { variant: "ref", ref: { ...projection, schemaId: body.schemaId } } },
  };
  assert.ok(decodes("inbox/{entryId}", "get", 200, entry));
  assert.equal(decodes("inbox/{entryId}", "get", 200, indirect), false);
  const evidence = fixture("human-desk/DeskEvidence/basic");
  const { client } = server(
    t,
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
  assert.ok(contracts.validateRunId(runId));
  await assert.rejects(client.getConversation("other"), /Invalid response target/);
  await assert.rejects(client.getConversation("item-1", { runId }), /Invalid response target/);
  await assert.rejects(client.getInboxEntry("other"), /Invalid response target/);
  await assert.rejects(client.getInboxEntry("entry-1"), /Invalid response target/);
  await assert.rejects(client.getEntryEvidence("other", "diff-1"), /Invalid response target/);
  await assert.rejects(client.getEntryEvidence("entry-2", "other"), /Invalid response target/);
  await assert.rejects(client.getApproval("appr-0"), /Invalid response target/);
  await assert.rejects(client.getApprovalChallenge("other"), /Invalid response target/);
  await assert.rejects(client.getApprovalQuestion("other"), /Invalid response target/);
  await assert.rejects(client.getApprovalMark("other"), /Invalid response target/);
  await assert.rejects(client.getApprovalReturns("other"), /Invalid response target/);
  await assert.rejects(client.getHumanStepDetails("other"), /Invalid response target/);
});

// Why: losing the reviewed revision would authorize stale writes across clients.
test("the public command envelope and client require a reviewed revision for steer", async (t) => {
  const payload = fixture("work/SubmitSteer/relay");
  const commandId = "cmd-1";
  assert.ok(contracts.validateCommandId(commandId) && contracts.validateSubmitSteer(payload));
  const body = { commandId, schemaId: "urn:factory:work:SubmitSteer:1", payload } as const;
  const { client, requests } = server(
    t,
    Response.json(fixture("commands/CommandReceipt/owner-steer"), { status: 202 }),
  );
  // @ts-expect-error A JavaScript caller may omit the reviewed revision.
  await assert.rejects(client.submitSteer("item-1", body), /Invalid request/);
  assert.equal(requests.length, 0);
  const reviewed = { ...body, expectedRevision: "rev-3" };
  assert.equal((await client.submitSteer("item-1", reviewed)).disposition, "applied");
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
  assert.ok(record(schema));
  const validate = new Ajv2020({ strict: false, validateFormats: false }).compile({
    components: api.components,
    ...schema,
  });
  assert.equal(validate(reviewed), true);
  assert.equal(validate(body), false);
});

// Why: a notification only invalidates a projection and must retain the event envelope and major.
test("the published desk event carries a versioned entry reference", () => {
  const doc = read("documents/asyncapi.v1.json");
  const type = "factory.desk.entry_changed.v1";
  const msg = get(doc, "components", "messages", type);
  assert.equal(get(msg, "x-factory-producer"), "human-desk");
  assert.equal(get(msg, "x-factory-aggregate"), "desk_entry");
  const ref = get(msg, "payload", "$ref");
  assert.equal(typeof ref, "string");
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
  assert.ok(validate(event), JSON.stringify(validate.errors));
  assert.deepEqual(contracts.checkRules(event), []);
  assert.ok(contracts.checkRules({ ...event, aggregate: { ...event.aggregate, id: "other" } }).length);
  assert.equal(validate({ ...event, schemaId: "urn:factory:human-desk:DeskEntryChangedEvent:2" }), false);
});

// Why: checking only the page header would let another run's entries into an exact thread.
test("a run conversation cannot contain another run's entries", async (t) => {
  const page = fixture("human-desk/ConversationPage/basic");
  const entry = fixture("human-desk/DeskEntry/basic");
  const foreign = { ...entry, thread: { itemId: "item-1", runId: "other" } };
  const { client } = server(t, Response.json({ ...page, entries: [foreign] }));
  const runId = "run-1";
  assert.ok(contracts.validateRunId(runId));
  await assert.rejects(client.getConversation("item-1", { runId }), /Invalid API response/);
});

// Why: a replacement must display only the reviewed scope and retain all evidence labels.
test("a linked approval retains its evidence labels and pinned member digest", async (t) => {
  const view = fixture("human-desk/ApprovalView/replacement");
  const evidence = fixture("human-desk/DeskEvidence/basic");
  const { client } = server(
    t,
    Response.json(view),
    attachmentResponse(evidence),
    Response.json({ ...view, labels: { untrusted: false, sensitive: false, uSources: [], sSources: [] } }),
  );
  const approval = await client.getApproval("appr-1");
  assert.equal(approval.previousApprovalId, "appr-0");
  assert.equal(approval.successorApprovalId, "appr-2");
  const member = approval.bundle.items[0];
  assert.ok(member);
  const attachment = await client.getEntryEvidence(approval.entryId, member.ref.id);
  assert.equal(attachment.digest, member.digest);
  assert.equal(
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
    "attachment",
  );
  await assert.rejects(client.getApproval("appr-1"), /Invalid API response/);
});

// Why: the relay must preserve the owner's receipt identity, reviewed target and wording through publication.
test("the published steer matches its owner confirmation and reviewed draft", () => {
  const receipt = fixture("commands/CommandReceipt/owner-steer");
  const update = fixture("pipeline/OwnerCommand/steer");
  const draft = fixture("human-desk/DeskBody/draft");
  const relay = fixture("work/SubmitSteer/relay");
  const posted = fixture("messaging/Message/owner-relay");
  assert.ok(contracts.validateCommandReceipt(receipt));
  assert.ok(contracts.validateOwnerCommand(update) && update.variant === "steer");
  assert.ok(contracts.validateDeskBody(draft) && draft.variant === "draft" && draft.target.variant === "run");
  const { instanceId, projectId, principalScopeId, commandId } = receipt;
  assert.equal(
    update.commandKey,
    commandKey({ variant: "project", instanceId, projectId, principalScopeId, commandId }),
  );
  assert.equal(update.reviewedThrough, relay.reviewedThrough);
  assert.equal(relay.reviewedThrough, draft.reviewedThrough);
  assert.equal(relay.draftId, draft.draftId);
  assert.equal(update.messageId, posted.messageId);
  assert.equal(receipt.resultingRef?.id, posted.messageId);
  assert.deepEqual(posted.identity, { variant: "owner", principalScope: principalScopeId, commandId });
  assert.equal(get(posted, "from", "actorId"), receipt.actor.actorId);
  assert.equal(get(posted, "body", "value", "data", "text"), draft.interpretation);
  assert.equal(posted.targetRef, draft.target.runId);
});

function attachmentResponse(value: unknown) {
  return Response.json(value, { headers: { "Content-Disposition": "attachment" } });
}

test("an owner answers the reviewed question through its pipeline and gets the matching receipt", async (t) => {
  const payload = fixture("human-desk/AnswerAsk/text");
  const commandId = "cmd-1";
  assert.ok(contracts.validateCommandId(commandId) && contracts.validateAnswerAsk(payload));
  const body = { commandId, schemaId: "urn:factory:human-desk:AnswerAsk:1", payload } as const;
  const entry = fixture("human-desk/DeskEntry/question");
  assert.ok(contracts.validateDeskEntry(entry));
  const action = entry.actions[0];
  assert.ok(action?.operationId === "AnswerAsk" && action.expectedRevision === entry.revision);
  assert.deepEqual(action, fixture("human-desk/DeskAction/answer"));
  assert.ok(contracts.checkRules({ ...entry, actions: [{ ...action, expectedRevision: "stale" }] }).length);
  const reviewed = { ...body, expectedRevision: action.expectedRevision };
  const receipt = fixture("commands/CommandReceipt/answer");
  const { client, requests } = server(
    t,
    Response.json(receipt, { status: 202 }),
    Response.json({ ...receipt, operationName: "SubmitMessage" }, { status: 202 }),
  );
  // @ts-expect-error The revision is required even if a JavaScript caller omits it.
  await assert.rejects(client.answerAsk(action.targetId, body), /Invalid request/);
  assert.deepEqual(await client.answerAsk(action.targetId, reviewed), receipt);
  assert.equal(requests[0]?.url, "https://factory.example/v1/projects/proj-1/pipelines/pipe-1/answers");
  await assert.rejects(client.answerAsk(action.targetId, reviewed), /Invalid response target/);
  const post = get(api, "paths", `${base}pipelines/{id}/answers`, "post");
  assert.deepEqual(get(post, "x-factory-actors"), ["owner"]);
  assert.deepEqual(get(post, "requestBody", "content", "application/json", "schema", "required"), ["expectedRevision"]);
});

test("approval decisions may use paired step-up headers and settings verification requires both", () => {
  const instance = read("documents/openapi.instance.v1.json");
  for (const document of [api, instance]) {
    const schemes = get(document, "components", "securitySchemes");
    for (const [key, name] of [
      ["challengeId", "Factory-Challenge-Id"],
      ["stepUp", "Factory-Step-Up"],
    ] as const)
      assert.deepEqual(get(schemes, key), { type: "apiKey", in: "header", name });
    const paths = get(document, "paths");
    assert.ok(record(paths));
    for (const methods of Object.values(paths)) {
      assert.ok(record(methods));
      for (const op of Object.values(methods)) {
        assert.ok(record(op));
        const paired = { bearer: [], challengeId: [], stepUp: [] };
        if (op.operationId === "SubmitApprovalDecision") assert.deepEqual(op.security, [{ bearer: [] }, paired]);
        else if (op.operationId === "VerifySettingsChallenge" || op.operationId === "VerifyInstanceSettingsChallenge")
          assert.deepEqual(op.security, [paired]);
        else assert.doesNotMatch(JSON.stringify(op.security ?? []), /stepUp|challengeId/);
      }
    }
  }
});

test("proof is paired, local to the decision and absent from bodies and diagnostics", async (t) => {
  const commandId = "cmd-1";
  const payload = fixture("security/SubmitApprovalDecision/basic");
  assert.ok(contracts.validateCommandId(commandId) && contracts.validateSubmitApprovalDecision(payload));
  const body = { commandId, schemaId: "urn:factory:security:SubmitApprovalDecision:1", payload } as const;
  const stepUp = { challengeId: "challenge-fixture", proof: "123456" };
  const call = { timeoutMs: 1000, stepUp };
  const receipt = {
    ...fixture("commands/CommandReceipt/accepted-pending"),
    operationName: "SubmitApprovalDecision",
    originalSchemaId: body.schemaId,
  };
  const echo = { ...fixture("common/Problem/stale-revision"), title: stepUp.proof, correlationId: stepUp.challengeId };
  const { client, requests } = server(
    t,
    Response.json(receipt, { status: 202 }),
    Response.json(receipt, { status: 202 }),
    Response.json(fixture("human-desk/ApprovalChallenge/basic")),
    Response.json(echo, { status: 409, headers: { "Content-Type": "application/problem+json" } }),
  );
  const submit = () => client.submitApprovalDecision("appr-1", body, call);
  await submit();
  await client.submitApprovalDecision("appr-1", body);
  await client.getApprovalChallenge("appr-1", call);
  assert.deepEqual(await requests[0]?.json(), body);
  for (const [i, request] of requests.entries()) {
    assert.equal(request.headers.get("Factory-Challenge-Id"), i === 0 ? stepUp.challengeId : null);
    assert.equal(request.headers.get("Factory-Step-Up"), i === 0 ? stepUp.proof : null);
  }
  const safe = (error: unknown) => !/challenge-fixture|123456/.test(String(error) + JSON.stringify(error));
  await assert.rejects(submit(), safe);
  for (const incomplete of [
    { proof: stepUp.proof },
    { challengeId: stepUp.challengeId },
    { ...stepUp, proof: "123456\r\n" },
  ]) {
    // @ts-expect-error Incomplete pairs must also fail at runtime.
    await assert.rejects(client.submitApprovalDecision("appr-1", body, { stepUp: incomplete }), safe);
  }
  await assert.rejects(
    client.submitApprovalDecision("appr-1", { ...body, payload: { ...payload, decision: "deny" } }, call),
    /Invalid request/,
  );
  assert.equal(requests.length, 4);
  t.mock.method(globalThis, "fetch", () => {
    throw new Error(stepUp.proof);
  });
  await assert.rejects(submit(), safe);
});

test("project reads reject unscoped data even without a nested project reference", async (t) => {
  const unscoped = (name: string) => {
    const { projectId: _project, ...value } = fixture(`human-desk/${name}`);
    return value;
  };
  const view = unscoped("ApprovalView/replacement");
  const { client } = server(
    t,
    attachmentResponse(unscoped("DeskEvidence/basic")),
    Response.json(unscoped("DeskEntry/basic")),
    Response.json({ ...view, bundle: { operationKey: "op-0001", items: [], labels: view.labels } }),
    Response.json(unscoped("ApprovalChallenge/basic")),
    Response.json({ items: [] }),
  );
  await assert.rejects(client.getEntryEvidence("entry-2", "diff-1"), /Invalid API response/);
  await assert.rejects(client.getInboxEntry("entry-1"), /Invalid API response/);
  await assert.rejects(client.getApproval("appr-1"), /Invalid API response/);
  await assert.rejects(client.getApprovalChallenge("appr-1"), /Invalid API response/);
  await assert.rejects(client.listHumanSteps(), /Invalid API response/);
});

test("evidence requires an attachment with the declared decoded length", async (t) => {
  const value = fixture("human-desk/DeskEvidence/basic");
  const { client } = server(
    t,
    Response.json(value),
    Response.json(value, { headers: { "Content-Disposition": "inline" } }),
    attachmentResponse({ ...value, byteCount: 9999 }),
  );
  for (let i = 0; i < 3; i++)
    await assert.rejects(client.getEntryEvidence("entry-2", "diff-1"), /Invalid API response/);
});

// Why: the check of a long answer used to run out of stack, so a large change could not be read at all.
test("evidence may be as large as a stored change", () => {
  const value = fixture("human-desk/DeskEvidence/basic");
  const bytes = Buffer.alloc(8 * 1_048_576 - 1, "a").toString("base64");
  assert.equal(contracts.validateDeskEvidence({ ...value, bytes }), true);
  for (const wrong of [`${bytes}A`, `${bytes.slice(0, -4)}A===`, "A", "AB=", "AB=A", "===="])
    assert.equal(contracts.validateDeskEvidence({ ...value, bytes: wrong }), false, wrong.slice(-6));
});

test("approval actions bind to the reviewed scope and state", () => {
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
    assert.ok(contracts.validateApprovalView(valid));
    assert.deepEqual(contracts.checkRules(valid), []);
  }
  for (const invalid of [
    { ...approved, withdrawal: { eligible: false, startedSteps: ["push"] } },
    { ...approved, actions: [action] },
    { ...approved, actions: [{ ...withdraw, stepUpRequired: true }] },
    { ...pending, actions: [{ ...action, expectedDigest: undefined }] },
    { ...pending, actions: [{ ...action, targetId: "other" }] },
  ])
    assert.ok(contracts.checkRules(invalid).length, JSON.stringify(invalid.actions));
});

test("the fixture gate covers conversation scope and approval label retention", () => {
  for (const [file, rule] of [
    ["ConversationPage/other-run", "desk-thread-bound"],
    ["ApprovalView/dropped-labels", "evidence-labels-retained"],
  ] as const) {
    const { value, rejectedBy } = read(`fixtures/invalid/human-desk/${file}.json`);
    assert.equal(rejectedBy, rule);
    assert.deepEqual(
      contracts.checkRules(value).map((v) => v.rule),
      [rule],
    );
  }
});

test("the enrollment upload publishes binary bounds and protected header authorization", () => {
  const post = get(api, "paths", `${base}enrollments/{enrollmentId}/secrets/{purpose}`, "post");
  assert.deepEqual(get(post, "security"), [{ bearer: [], uploadNonce: [] }]);
  assert.deepEqual(get(api, "components", "securitySchemes", "uploadNonce"), {
    type: "apiKey",
    in: "header",
    name: "Factory-Upload-Nonce",
  });
  assert.deepEqual(get(post, "requestBody", "content"), {
    "application/octet-stream": { schema: { type: "string", format: "binary", minLength: 1, maxLength: 1_048_576 } },
  });
  const parameters = get(post, "parameters");
  assert.ok(Array.isArray(parameters));
  const revision = parameters.find(
    (parameter: unknown) => record(parameter) && parameter.name === "Factory-Expected-Revision",
  );
  assert.equal(get(revision, "in"), "header");
  assert.equal(get(revision, "required"), true);
  assert.equal(get(revision, "schema", "type"), "integer");
  assert.ok(
    parameters.some(
      (parameter: unknown) =>
        record(parameter) && parameter.name === "Factory-Command-Id" && parameter.in === "header" && parameter.required,
    ),
  );
  assert.ok(get(post, "responses", "202", "content", "application/json"));
});

// Why: older callers omit checked, and an empty or ambiguous acknowledgement must never reach the desk.
test("the decision can name distinct checked rules without extending the published mark", () => {
  const decision = { decision: "approve", expectedDigest: `sha256:${"a".repeat(64)}` };
  assert.ok(contracts.validateSubmitApprovalDecision(decision));
  assert.ok(contracts.validateSubmitApprovalDecision({ ...decision, checked: ["stored_data", "open_finding"] }));
  for (const checked of [[], ["a", "a"], ["a,b"], [""], "a"])
    assert.equal(contracts.validateSubmitApprovalDecision({ ...decision, checked }), false);
  assert.equal(
    contracts.validateCriticalMark({
      hits: [{ rule: "stored_data", kind: "check", reason: "Data.", subjects: [], subjectCount: 0 }],
    }),
    false,
  );
});

// HTTP declarations through the contracts CLI and the published documents.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { parse } from "yaml";
import instanceApi from "../documents/openapi.instance.v1.json" with { type: "json" };
import publicApi from "../documents/openapi.public.v1.json" with { type: "json" };
import type { ToolCatalogueEntry } from "../generated/index.ts";
import { HTTP_DOCUMENTS, type Operation } from "../scripts/http.ts";

const PACKAGE = resolve(import.meta.dirname, "..");
const CLI = join(PACKAGE, "scripts", "cli.ts");
const FILE = "http/operations.yaml";
const pendingWork = "urn:factory:work:ExtendWork:1";
const project = "/v1/projects/{projectId}";
const operations = readFileSync(join(PACKAGE, FILE), "utf8");
const rows = operations.split("  - operationId: ").slice(1);

function check(from: string, to: string) {
  const dir = mkdtempSync(join(tmpdir(), "contracts-http-"));
  try {
    for (const part of ["schemas", "settings", "http"])
      cpSync(join(PACKAGE, part), join(dir, part), { recursive: true });
    const text = readFileSync(join(dir, FILE), "utf8");
    assert.ok(text.includes(from), from);
    writeFileSync(join(dir, FILE), text.replace(from, to));
    const r = spawnSync(process.execPath, [CLI, "check", "--only", "http", "--root", dir, "--json"], {
      encoding: "utf8",
    });
    assert.equal(r.status, 1, r.stdout + r.stderr);
    const result: unknown = JSON.parse(r.stdout);
    assert.ok(result && typeof result === "object" && "findings" in result && Array.isArray(result.findings));
    return result.findings.map((f: unknown) => {
      assert.ok(f && typeof f === "object" && "rule" in f);
      return f.rule;
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Why: a placeholder must neither publish a missing contract nor keep a finished one hidden.
test("pending lasts exactly until the last schema exists", () => {
  assert.deepEqual(check("    pending: true\n", ""), ["unknown-schema"]);
  assert.deepEqual(check(pendingWork, "urn:factory:common:Id:1"), ["pending-resolved"]);
});

// Why: even a pending operation must have its own literal route and unique client name.
test("command paths cannot dispatch by name, wildcard or duplicate route", () => {
  for (const path of ["{name}", "{id}", "*", "stop"]) {
    assert.deepEqual(check("/commands/pause\n", `/commands/${path}\n`), [path === "stop" ? "duplicate-route" : "path"]);
  }
  assert.deepEqual(check("operationId: StopWork", "operationId: PauseWork"), ["duplicate-id"]);
});

// Why: clients must recover every write through the receipt in its own namespace.
test("a pending mutation must accept asynchronously with the correct receipt", () => {
  assert.deepEqual(check("status: 202", "status: 200"), ["receipt"]);
  assert.deepEqual(
    check(
      "outputSchemaId: urn:factory:commands:MachineCommandReceipt:1",
      "outputSchemaId: urn:factory:commands:CommandReceipt:1",
    ),
    ["receipt"],
  );
});

// Why: authority comes from the authenticated session, even through nested references.
test("a resolved input cannot give the caller authority", () => {
  assert.deepEqual(
    check(`inputSchemaId: ${pendingWork}\n    pending: true`, "inputSchemaId: urn:factory:common:Ref:1"),
    ["input-authority"],
  );
});

// Why: the pending list is actionable without blocking a clean check or leaking into client discovery.
test("the gate reports each missing schema and only ready operations are published", () => {
  const r = spawnSync(process.execPath, [CLI, "check", "--only", "http"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(rows.length, 104);
  const pending = rows.filter((row) => row.includes("pending: true"));
  assert.equal(pending.length, 11);
  for (const row of pending) {
    const id = row.split("\n")[0];
    const schema = row.match(/(?:input|output)SchemaId: (urn:factory:[^\s]+)/)?.[1];
    assert.ok(id && schema && r.stdout.split("\n").some((line) => line.includes(id) && line.includes(schema)), row);
  }
  const read = (file: string) => readFileSync(join(PACKAGE, "documents", file), "utf8");
  const pub = read("openapi.public.v1.json");
  const instance = read("openapi.instance.v1.json");
  for (const [doc, paths] of [
    [
      pub,
      [
        "/versions",
        "/v1/capabilities",
        ...[
          "capabilities",
          "intakes",
          "admission",
          "admission/drain",
          "admission/policy",
          "tickets",
          "tickets/{id}",
          "inbox",
          "inbox/{entryId}",
          "inbox/{entryId}/evidence/{id}",
          "work/{id}/conversation",
          "work/{id}/drafts/{draftId}/discard",
          "delivery-order",
          "work",
          "work/{id}/path",
          "work/{id}/progress",
          "work/{id}/reason",
          "work/{id}/review",
          "work/{id}/runs",
          "suggestions",
          "suggestions/work",
          "items/{id}/suggestions",
          "items/{id}/direction",
          "items/{id}/research",
          "items/{id}/result",
          "work/{id}/timing",
          "work/{id}/commands/steer",
          "work/{id}/commands/pause",
          "work/{id}/commands/stop",
          "work/{id}/commands/resume",
          "work/{id}/commands/cancel",
          "pipelines/{id}/answers",
          "approvals/{id}",
          "approvals/{id}/challenges",
          "approvals/{id}/challenge",
          "approvals/{id}/mark",
          "approvals/{id}/question",
          "approvals/{id}/returns",
          "approvals/{id}/responses",
          "approvals/{id}/send-back",
          "approvals/{id}/withdraw",
          "human-steps",
          "human-steps/{id}",
          "human-steps/{id}/details",
          "human-steps/{id}/reports",
          "work/{id}",
          "work/{id}/context",
          "work/{id}/spend",
          "spend",
          "work/{id}/talk",
          "work/{id}/talk/thread",
          "commands/{commandId}",
          "runs/{id}/activity",
          "runs/{id}/output",
          "runs/{id}/attach",
          "runs/{id}/attach/interactive",
          "runs/{id}/attach/instructions",
          "runs/{id}/attach/close",
          "resources",
          "resources/{resourceId}/retire",
          "leases",
          "leases/queue/{requestId}",
          "leases/{leaseId}/renew",
          "leases/{leaseId}/release",
          "leases/{leaseId}/force-release",
          "lifecycle",
          "changes",
          "enrollments/prepare",
          "enrollments/{enrollmentId}/control",
          "configuration/compose",
          "enrollments/{enrollmentId}/secrets/{purpose}",
          "settings",
          "settings/effective",
          "settings/challenges",
          "settings/challenges/verify",
          "settings/challenges/{challengeId}",
        ].map((p) => `${project}/${p}`),
      ],
    ],
    [
      instance,
      [
        "/v1/instance/commands/{commandId}",
        "/v1/instance/project-requests",
        "/v1/instance/projects",
        "/v1/instance/own",
        "/v1/instance/own/undo",
        "/v1/instance/settings/user",
        "/v1/instance/machines/{machineId}/settings",
        "/v1/instance/settings/effective",
        "/v1/instance/settings/challenges",
        "/v1/instance/settings/challenges/verify",
        "/v1/instance/settings/challenges/{challengeId}",
      ],
    ],
  ] as const) {
    const parsed: unknown = JSON.parse(doc);
    assert.ok(
      parsed && typeof parsed === "object" && "paths" in parsed && parsed.paths && typeof parsed.paths === "object",
    );
    assert.deepEqual(Object.keys(parsed.paths).sort(), [...paths].sort());
    assert.match(doc, /"scheme": "bearer"/);
    assert.doesNotMatch(doc, /"\$ref": "(?!#\/components\/schemas\/)/);
  }
  assert.match(pub, /"security": \[\]/);
  assert.match(pub, /"404":/);
  for (const doc of [pub, instance])
    assert.match(doc, /"503": *\{\s*"description": "POLICY_STORE_UNAVAILABLE, login_unavailable"/);
  const ids = (text: string) => [...text.matchAll(/"operationId": "(\w+)"/g)].map((m) => m[1]).sort();
  assert.deepEqual(ids(read("catalogue.json")), ids(pub + instance));
});

test("the project list and the request for a project are published in plain JSON", () => {
  const projectRequests = instanceApi.paths["/v1/instance/project-requests"].post;
  const projects = instanceApi.paths["/v1/instance/projects"];
  for (const operation of [projectRequests, projects.get]) {
    assert.equal(Object.hasOwn(operation, "x-factory-lifecycle"), false);
    assert.equal(operation["x-factory-scope"], "instance");
    assert.deepEqual(operation["x-factory-actors"], ["human_owner", "chat"]);
  }
  assert.deepEqual(projectRequests.requestBody.content["application/json"].schema, {
    $ref: "#/components/schemas/RequestProjectInput_v1",
  });
  assert.deepEqual(projectRequests.responses["202"].content["application/json"].schema, {
    $ref: "#/components/schemas/RequestProjectResult_v1",
  });
  assert.match(projectRequests.responses["409"].description, /IDEMPOTENCY_CONFLICT/);
  assert.deepEqual(projects.get.responses["200"].content["application/json"].schema, {
    $ref: "#/components/schemas/InstanceProjects_v1",
  });
  assert.deepEqual(instanceApi.components.schemas.InstanceProjects_v1.properties.projects.items.properties.revision, {
    $ref: "#/components/schemas/Id_v1",
  });
  assert.deepEqual(projects.post.requestBody.content["application/json"].schema, {
    $ref: "#/components/schemas/MachineCommandOfCreateProjectRequest_v1",
  });
});

test("a new baseline leaves draft calls and their exclusive components out", () => {
  const dir = mkdtempSync(join(tmpdir(), "contracts-draft-http-"));
  try {
    for (const part of ["schemas", "settings", "documents"]) symlinkSync(join(PACKAGE, part), join(dir, part), "dir");
    const r = spawnSync(process.execPath, [CLI, "baseline", "--root", dir], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const baseline = readFileSync(join(dir, "published/http/v1/openapi.instance.v1.json"), "utf8");
    assert.match(baseline, /"operationId": "ListInstanceProjects"/);
    assert.doesNotMatch(baseline, /"(?:operationId": "GetInstanceSettingsChallenge|InstanceSettingsChallenge_v1)"/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("plain JSON writes require status 202 and a result carrying the request ID", () => {
  assert.deepEqual(
    check(
      "status: 202\n    inputSchemaId: urn:factory:projects:RequestProjectInput:1",
      "status: 200\n    inputSchemaId: urn:factory:projects:RequestProjectInput:1",
    ),
    ["plain-json"],
  );
  assert.deepEqual(
    check(
      "outputSchemaId: urn:factory:projects:RequestProjectResult:1",
      "outputSchemaId: urn:factory:projects:InstanceProjects:1",
    ),
    // The result that no call answers with any more is left open for nobody.
    ["plain-json", "open-object"],
  );
});

// Why: an open object lets a misspelt field of a command pass unseen, and old clients refuse an answer that grew.
test("an open object is refused in what a client sends and in every answer that is not named", () => {
  const input = "inputSchemaId: urn:factory:projects:RequestProjectInput:1";
  assert.deepEqual(check(input, "inputSchemaId: urn:factory:projects:RequestProjectResult:1"), [
    "open-object",
    "input-authority",
  ]);
  const answer = "outputSchemaId: urn:factory:projects:Capabilities:1";
  assert.deepEqual(check(answer, "outputSchemaId: urn:factory:projects:InstanceProjects:1"), ["open-object"]);
});

// Why: a parameter reference into the wrong result would silently publish a dangling JSON pointer.
test("query parameters must resolve to a field of the declared result", () => {
  assert.deepEqual(check("urn:factory:usage:SpendRollup:1", "urn:factory:common:Id:1"), ["query"]);
});

// Why: a template is present but cannot be sent directly or used to defer an operation forever.
test("pending cannot name an existing template as a missing payload", () => {
  assert.deepEqual(check(pendingWork, "urn:factory:commands:Command:1"), ["template"]);
});

// Why: the checks also cover operations awaiting schemas, absent from both documents.
test("authenticated reads declare their failure codes", () => {
  assert.deepEqual(
    rows
      .filter(
        (row) =>
          row.includes("method: GET") && !row.includes("scope: bootstrap") && !row.includes("POLICY_STORE_UNAVAILABLE"),
      )
      .map((row) => row.split("\n")[0]),
    [],
  );
});

test("leases and messaging report stale attempts", () => {
  for (const name of ["AcquireLease", "SubmitMessage"])
    assert.ok(rows.find((row) => row.startsWith(name))?.includes("attempt_superseded"), name);
});

test("lease and resource operations share tool contracts and keep privileged commands human-only", () => {
  const { operations: declarations } = parse(operations) as { operations: Operation[] };
  const { tools } = parse(readFileSync(join(PACKAGE, "mcp/tools.yaml"), "utf8")) as {
    tools: ToolCatalogueEntry[];
  };
  const pairs = [
    ["RegisterResource", "resource_register", "resource_administrator", "administrator"],
    ["RetireResource", "resource_retire", "resource_administrator", "administrator"],
    ["AcquireLease", "lease_acquire", "run_gateway", "run"],
    ["ListLeases", "lease_list", "run_gateway", "run"],
    ["GetLeaseQueuePosition", "lease_queue_position", "requesting_run", "run"],
    ["RenewLease", "lease_renew", "holding_run", "run"],
    ["ReleaseLease", "lease_release", "holding_run", "run"],
    ["ForceReleaseLease", "lease_force_release", "human_owner", "human"],
  ] as const;
  // People follow these two over HTTP. The matching tools stay for runs only.
  const people: Readonly<Record<string, string[]>> = {
    ListLeases: ["reader", "run_gateway"],
    GetLeaseQueuePosition: ["requesting_run", "resource_administrator"],
  };
  const httpOnly = ["unauthenticated", "invalid_request", "unsupported_version", "client_too_old"];
  for (const [operationId, name, actor, audience] of pairs) {
    const operation = declarations.find((entry) => entry.operationId === operationId);
    const tool = tools.find((entry) => entry.name === name);
    assert.ok(operation && tool, operationId);
    assert.equal(operation.pending, undefined, operationId);
    assert.deepEqual(operation.actors, people[operationId] ?? [actor], operationId);
    assert.equal(tool.audience, audience, name);
    assert.deepEqual(tool.actors, [audience === "run" ? "run" : "human"], name);
    assert.equal(operation.inputSchemaId, tool.inputSchemaId, operationId);
    assert.equal(operation.resultSchemaId ?? operation.outputSchemaId, tool.outputSchemaId, operationId);
    assert.deepEqual([operation.idempotency], tool.idempotency, operationId);
    assert.deepEqual(
      operation.problems.filter((code) => !httpOnly.includes(code)).sort(),
      [...tool.failures].sort(),
      operationId,
    );
  }
  assert.deepEqual(declarations.find((entry) => entry.operationId === "ExtendVerificationHold")?.actors, [
    "human_owner",
  ]);
});

test("a read cannot publish an unrelated result", () => {
  const status = "urn:factory:work:WorkStatus:1";
  for (const shape of ["common:Id", "work:ItemLink", "work:LinkedOutcome"])
    assert.deepEqual(check(status, `urn:factory:${shape}:1`), ["target"], shape);
  assert.deepEqual(check("urn:factory:attach:AttachViewResponse:1", "urn:factory:evidence:WorkContext:1"), ["target"]);
});

test("the pending SSE route cannot accidentally be served as JSON", () => {
  assert.deepEqual(
    check("urn:factory:events:EventStream:1\n    pending: true", "urn:factory:events:StreamSnapshot:1"),
    ["event-stream"],
  );
});

test("the client cannot become a thenable or replace its polling method", () => {
  assert.deepEqual(check("operationId: StopWork", "operationId: Bad-Name"), ["malformed"]);
  assert.deepEqual(check("operationId: StopWork", "operationId: Then"), ["reserved-id"]);
  assert.deepEqual(check("operationId: StopWork", "operationId: AwaitDisposition"), ["duplicate-id"]);
});

function generated(text: string, exercise: string) {
  // The full gate verifies the committed outputs. Only renamed operations need
  // a new HTTP build. Keep each client in a fresh process for fetch isolation.
  if (text === operations) return exerciseClient(PACKAGE, exercise);
  const dir = mkdtempSync(join(tmpdir(), "contracts-sdk-"));
  try {
    for (const part of ["schemas", "settings", "generated", "node_modules"])
      symlinkSync(join(PACKAGE, part), join(dir, part), "dir");
    mkdirSync(join(dir, "http"));
    writeFileSync(join(dir, FILE), text);
    const built = HTTP_DOCUMENTS.build(dir);
    assert.deepEqual(built.findings, []);
    // Relative imports must resolve to the variant SDK and the shared schema registry.
    for (const part of ["src", "documents"]) cpSync(join(PACKAGE, part), join(dir, part), { recursive: true });
    assert.ok(built.documents.has("documents/sdk.ts"));
    for (const [path, content] of built.documents) writeFileSync(join(dir, path), content);
    return exerciseClient(dir, exercise);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function exerciseClient(dir: string, exercise: string) {
  const run = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
      import assert from "node:assert/strict";
      import { createClient } from "./src/sdk.ts";
      import fixture from ${JSON.stringify(join(PACKAGE, "fixtures/valid/commands/CommandReceipt/accepted-pending.json"))} with {type:"json"};
      const client=createClient({baseUrl:"https://factory.example",token:"example",projectId:"proj-1"});
      ${exercise}
    `,
    ],
    { cwd: dir, encoding: "utf8" },
  );
  assert.equal(run.status, 0, run.stderr);
  return readFileSync(join(dir, "documents/openapi.public.v1.json"), "utf8");
}

test("helper names cannot shadow path encoding", () => {
  generated(
    operations.replace("GetSpend", "Segment"),
    `
    assert.equal(typeof client.segment,"function");
    globalThis.fetch=async url=>{
      assert.equal(url,"https://factory.example/v1/projects/proj-1/commands/cmd-1");
      return Response.json(fixture.value);
    };
    assert.deepEqual(await client.getCommand("cmd-1"),fixture.value);
  `,
  );
});

test("locals and keywords can be emitted as client methods", () => {
  generated(
    operations.replace("GetWorkContext", "Request").replace("GetSpend", "Delete"),
    `
    for(const key of ["request","delete"]) assert.equal(typeof client[key],"function");
  `,
  );
});

// Why: exercise a ready work row with a known payload so a command can
// never bypass the closed envelope or turn acceptance into a synchronous result.
test("a resolved write publishes the command and validates it before sending", () => {
  const payload = "urn:factory:work:StopWork:1";
  const doc = generated(
    operations,
    `
      const body={commandId:"cmd-1",schemaId:"${payload}",payload:{runId:"run-1"}};
      const receipt={...fixture.value,originalSchemaId:body.schemaId};
      let calls=0;
      globalThis.fetch=async (url,init)=>{
        calls++;
        assert.equal(init.method,"POST");
        assert.deepEqual(JSON.parse(init.body),body);
        return Response.json(receipt,{status:202});
      };
      await assert.rejects(client.stopWork("item-1",{...body,actor:"foreign"}),/invalid/i);
      assert.equal(calls,0);
      assert.deepEqual(await client.stopWork("item-1",body),receipt);
      receipt.operationName="CancelWork";
      await assert.rejects(client.stopWork("item-1",body),/Invalid response target/);
    `,
  );
  assert.match(doc, /"202":/);
  assert.match(doc, /"\$ref": "#\/components\/schemas\/CommandOfStopWork_v1"/);
});

test("lease reads publish and validate the shared path and query inputs", () => {
  const doc = generated(
    operations,
    `
      let calls=0;
      globalThis.fetch=async (url, init)=>{
        calls++;
        assert.equal(init.method, "GET");
        assert.equal(init.body, undefined);
        const path=new URL(url);
        if(path.pathname.endsWith("/queue/req-1")) {
          return Response.json({requestId:calls===1?"req-1":"other",status:"queued",position:1,resourceIds:["res-1"]});
        }
        assert.equal(path.pathname,"/v1/projects/proj-1/leases");
        assert.equal(path.searchParams.get("limit"),"2");
        assert.equal(path.searchParams.get("cursor"),"a+b&c");
        return Response.json({items:[]});
      };
      assert.equal((await client.getLeaseQueuePosition("req-1")).requestId,"req-1");
      await assert.rejects(client.getLeaseQueuePosition("req-1"),/Invalid response target/);
      await assert.rejects(client.listLeases({limit:201}),/Invalid request/);
      await assert.rejects(client.listLeases({projectId:"foreign"}),/Invalid request/);
      assert.deepEqual(await client.listLeases({limit:2,cursor:"a+b&c"}),{items:[]});
      assert.equal(calls,3);
    `,
  );
  assert.match(doc, /LeaseQueuePositionInput_v1\/properties\/requestId/);
  assert.match(doc, /LeaseListInput_v1\/properties\/cursor/);
});

test("resource commands bind duplicated IDs and applied receipts to the declared result", () => {
  const doc = generated(
    operations,
    `
      const schemaId="urn:factory:tools:ResourceRetireInput:1";
      const body={commandId:"cmd-1",schemaId,payload:{commandId:"cmd-1",resourceId:"res-1",reason:"unused"}};
      let calls=0;
      globalThis.fetch=async (url,init)=>{
        calls++;
        assert.equal(url,"https://factory.example/v1/projects/proj-1/resources/res-1/retire");
        assert.deepEqual(JSON.parse(init.body),body);
        return Response.json({
          ...fixture.value,originalSchemaId:schemaId,operationName:"RetireResource",disposition:"applied",
          resultingRef:{projectId:"proj-1",kind:"resource",id:"res-1",provenanceRef:"prov-1",
            schemaId:calls===1?"urn:factory:tools:ResourceStatus:1":"urn:factory:common:Id:1",
            labels:{untrusted:false,sensitive:false,uSources:[],sSources:[]}}
        }, {status:202});
      };
      await assert.rejects(client.retireResource("other",body),/Invalid request/);
      await assert.rejects(client.retireResource("res-1",{...body,commandId:"other"}),/Invalid request/);
      assert.equal(calls,0);
      assert.equal((await client.retireResource("res-1",body)).disposition,"applied");
      await assert.rejects(client.retireResource("res-1",body),/Invalid response target/);
    `,
  );
  assert.match(doc, /"x-factory-result": \{\s*"\$ref": "#\/components\/schemas\/ResourceStatus_v1"/);
});

test("attach, watch, path and timing advertise owner access, scope isolation and no-store", () => {
  assert.equal(publicApi.paths["/v1/projects/{projectId}/work/{id}/path"].get["x-factory-lifecycle"], "draft");
  for (const path of ["runs/{id}/attach", "runs/{id}/activity", "work/{id}/path", "work/{id}/timing"] as const) {
    const route = publicApi.paths[`${project}/${path}`].get;
    if (path !== "runs/{id}/attach")
      assert.ok("description" in route && route.description.includes("GetProjectCapabilities"));
    assert.deepEqual(route["x-factory-actors"], ["owner"]);
    assert.equal(route.responses["404"].description, "access_denied");
    assert.equal(route.responses["200"].headers["Cache-Control"].schema.const, "no-store");
  }
});

// Older services have no project delivery read. Clients must discover it before asking for the current queue.
test("delivery order advertises a draft read for project readers", () => {
  const route = publicApi.paths[`${project}/delivery-order`].get;
  assert.equal(route["x-factory-lifecycle"], "draft");
  assert.ok(route.description.includes("GetProjectCapabilities"));
  assert.deepEqual(route["x-factory-actors"], ["reader"]);
  assert.equal(route.responses["200"].headers["Cache-Control"].schema.const, "no-store");
});

// Answering can expose private text to a scanner. The route must tell clients why a scan refused it.
test("the project owner answer declares both scan refusals", () => {
  const op = publicApi.paths["/v1/projects/{projectId}/pipelines/{id}/answers"].post;
  assert.equal(op.operationId, "AnswerAsk");
  assert.deepEqual(op["x-factory-actors"], ["owner"]);
  for (const code of ["quarantined", "scan_timeout"]) assert.ok(op["x-factory-problems"].includes(code));
});

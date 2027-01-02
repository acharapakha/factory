// HTTP declarations through the contracts CLI and the published documents.
import { afterEach, describe, expect, it, mock } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { validateCommandId, validateRunId } from "@acharapakha/factory-contracts";
import { createClient } from "@acharapakha/factory-contracts/sdk";
import { parse } from "yaml";
import instanceApi from "../documents/openapi.instance.v1.json" with { type: "json" };
import publicApi from "../documents/openapi.public.v1.json" with { type: "json" };
import fixture from "../fixtures/valid/commands/CommandReceipt/accepted-pending.json" with { type: "json" };
import type { ToolCatalogueEntry } from "../generated/index.ts";
import { HTTP_DOCUMENTS, httpCheck, type Operation } from "../scripts/http.ts";
import { runCli } from "./contracts-cli.ts";
import { inputs } from "./document-fixture.ts";
import { fakeFetch } from "./network.ts";

const PACKAGE = resolve(import.meta.dirname, "..");

const FILE = "http/operations.yaml";
const pendingWork = "urn:factory:work:ExtendWork:1";
const project = "/v1/projects/{projectId}";
const operations = readFileSync(join(PACKAGE, FILE), "utf8");
const rows = operations.split("  - operationId: ").slice(1);

async function check(from: string, to: string) {
  const dir = mkdtempSync(join(tmpdir(), "contracts-http-"));
  try {
    mkdirSync(join(dir, "http"));
    for (const part of ["schemas", "settings"]) symlinkSync(join(PACKAGE, part), join(dir, part), "dir");
    if (!operations.includes(from)) expect.unreachable(from);
    writeFileSync(join(dir, FILE), operations.replace(from, to));
    const r = await runCli(["check", "--only", "http", "--root", dir, "--json"], async (root, only, report) => {
      expect(only).toBe("http");
      return httpCheck(root, report, inputs);
    });
    expect(r.status, r.stdout + r.stderr).toBe(1);
    const result: unknown = JSON.parse(r.stdout);
    if (!(result && typeof result === "object" && "findings" in result && Array.isArray(result.findings)))
      expect.unreachable();
    return result.findings.map((f: unknown) => {
      if (!(f && typeof f === "object" && "rule" in f)) expect.unreachable();
      return f.rule;
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

type Client = ReturnType<typeof createClient>;

const sdkVariants = new Map<string, string>();
Bun.plugin({
  name: "generated SDK test variants",
  setup(build) {
    build.onResolve({ filter: /^\.\/openapi-sdk-(segment|keywords)\.ts$/ }, ({ path }) => {
      const file = sdkVariants.get(path);
      if (!file) throw new Error(`SDK variant not generated: ${path}`);
      return { path: file, namespace: "file" };
    });
  },
});

const renamedVariants = {
  segment: {
    specifier: "./openapi-sdk-segment.ts",
    load: () => import("./openapi-sdk-segment.ts"),
  },
  keywords: {
    specifier: "./openapi-sdk-keywords.ts",
    load: () => import("./openapi-sdk-keywords.ts"),
  },
};

async function generated(
  text: string,
  exercise: (client: Client) => void | Promise<void>,
  variant?: keyof typeof renamedVariants,
) {
  // The full gate verifies the committed outputs. Only renamed operations need
  // a new HTTP build.
  if (text === operations) return exerciseClient(PACKAGE, createClient, exercise);
  if (!variant) throw new Error("Renamed SDK needs a variant loader");
  const { specifier, load } = renamedVariants[variant];
  const dir = mkdtempSync(join(tmpdir(), "contracts-sdk-"));
  try {
    for (const part of ["schemas", "settings", "generated", "node_modules"])
      symlinkSync(join(PACKAGE, part), join(dir, part), "dir");
    mkdirSync(join(dir, "http"));
    writeFileSync(join(dir, FILE), text);
    const built = HTTP_DOCUMENTS.build(dir);
    expect(built.findings).toStrictEqual([]);
    // Relative imports must resolve to the variant SDK and the shared schema registry.
    for (const part of ["src", "documents"]) cpSync(join(PACKAGE, part), join(dir, part), { recursive: true });
    if (!built.documents.has("documents/sdk.ts")) expect.unreachable();
    for (const [path, content] of built.documents) writeFileSync(join(dir, path), content);
    const manifest = join(dir, "package.json");
    cpSync(join(PACKAGE, "package.json"), manifest);
    sdkVariants.set(specifier, join(dir, "src/sdk.ts"));
    const sdk = await load();
    return await exerciseClient(dir, sdk.createClient, exercise);
  } finally {
    sdkVariants.delete(specifier);
    rmSync(dir, { recursive: true, force: true });
  }
}

async function exerciseClient(
  dir: string,
  makeClient: typeof createClient,
  exercise: (client: Client) => void | Promise<void>,
) {
  const client = makeClient({ baseUrl: "https://factory.example", token: "example", projectId: "proj-1" });
  await exercise(client);
  return readFileSync(join(dir, "documents/openapi.public.v1.json"), "utf8");
}

describe("openapi", () => {
  afterEach(() => mock.restore());

  // Why: a placeholder must neither publish a missing contract nor keep a finished one hidden.
  it("pending lasts exactly until the last schema exists", async () => {
    expect(await check("    pending: true\n", "")).toStrictEqual(["unknown-schema"]);
    expect(await check(pendingWork, "urn:factory:common:Id:1")).toStrictEqual(["pending-resolved"]);
  });

  // Why: even a pending operation must have its own literal route and unique client name.
  it("command paths cannot dispatch by name, wildcard or duplicate route", async () => {
    for (const path of ["{name}", "{id}", "*", "stop"]) {
      expect(await check("/commands/pause\n", `/commands/${path}\n`)).toStrictEqual([
        path === "stop" ? "duplicate-route" : "path",
      ]);
    }
    expect(await check("operationId: StopWork", "operationId: PauseWork")).toStrictEqual(["duplicate-id"]);
  });

  // Why: clients must recover every write through the receipt in its own namespace.
  it("a pending mutation must accept asynchronously with the correct receipt", async () => {
    expect(await check("status: 202", "status: 200")).toStrictEqual(["receipt"]);
    expect(
      await check(
        "outputSchemaId: urn:factory:commands:MachineCommandReceipt:1",
        "outputSchemaId: urn:factory:commands:CommandReceipt:1",
      ),
    ).toStrictEqual(["receipt"]);
  });

  // Why: authority comes from the authenticated session, even through nested references.
  it("a resolved input cannot give the caller authority", async () => {
    expect(
      await check(`inputSchemaId: ${pendingWork}\n    pending: true`, "inputSchemaId: urn:factory:common:Ref:1"),
    ).toStrictEqual(["input-authority"]);
  });

  // Why: the pending list is actionable without blocking a clean check or leaking into client discovery.
  it("the gate reports each missing schema and only ready operations are published", async () => {
    const r = await runCli(["check", "--only", "http"]);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(rows).toHaveLength(119);
    const pending = rows.filter((row) => row.includes("pending: true"));
    if (pending.length !== 11) expect.unreachable();
    for (const row of pending) {
      const id = row.split("\n")[0];
      const schema = row.match(/(?:input|output)SchemaId: (urn:factory:[^\s]+)/)?.[1];
      if (!(id && schema && r.stdout.split("\n").some((line) => line.includes(id) && line.includes(schema))))
        expect.unreachable(row);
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
            "work/{id}/chat",
            "work/{id}/conversation",
            "work/{id}/drafts/{draftId}/discard",
            "delivery-order",
            "work",
            "work-with-ticket-urls",
            "work/{id}/path",
            "work/{id}/progress",
            "work/{id}/reason",
            "work/{id}/review",
            "work/{id}/reviews",
            "work/{id}/runs",
            "suggestions",
            "suggestions/work",
            "items/{id}/suggestions",
            "items/{id}/direction",
            "items/{id}/take-over",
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
            "handoffs",
            "items/{id}/handoffs/removal",
            "human-steps",
            "human-steps/{id}",
            "human-steps/{id}/details",
            "human-steps/{id}/reports",
            "work/{id}",
            "work/{id}/context",
            "work/{id}/spend",
            "work/{id}/run-spend",
            "work/{id}/run-history",
            "spend",
            "work/{id}/talk",
            "work/{id}/talk/thread",
            "commands/{commandId}",
            "runs/{id}/actions",
            "runs/{id}/activity",
            "runs/{id}/output",
            "runs/{id}/command",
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
            "place",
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
          "/v1/instance/new-version",
          "/v1/instance/open-run-folder",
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
      if (
        !(parsed && typeof parsed === "object" && "paths" in parsed && parsed.paths && typeof parsed.paths === "object")
      )
        expect.unreachable();
      expect(Object.keys(parsed.paths).sort()).toStrictEqual([...paths].sort());
      expect(doc).toMatch(/"scheme": "bearer"/);
      expect(doc).not.toMatch(/"\$ref": "(?!#\/components\/schemas\/)/);
    }
    expect(pub).toMatch(/"security": \[\]/);
    expect(pub).toMatch(/"404":/);
    for (const doc of [pub, instance])
      expect(doc).toMatch(/"503": *\{\s*"description": "POLICY_STORE_UNAVAILABLE, login_unavailable"/);
    const ids = (text: string) => [...text.matchAll(/"operationId": "(\w+)"/g)].map((m) => m[1]).sort();
    expect(ids(read("catalogue.json"))).toStrictEqual(ids(pub + instance));
  });

  it("the project list and the request for a project are published in plain JSON", () => {
    const projectRequests = instanceApi.paths["/v1/instance/project-requests"].post;
    const projects = instanceApi.paths["/v1/instance/projects"];
    for (const operation of [projectRequests, projects.get]) {
      expect(Object.hasOwn(operation, "x-factory-lifecycle")).toBe(false);
      if (operation["x-factory-scope"] !== "instance") expect.unreachable();
      expect(operation["x-factory-actors"]).toStrictEqual(["human_owner", "chat"]);
    }
    expect(projectRequests.requestBody.content["application/json"].schema).toStrictEqual({
      $ref: "#/components/schemas/RequestProjectInput_v1",
    });
    expect(projectRequests.responses["202"].content["application/json"].schema).toStrictEqual({
      $ref: "#/components/schemas/RequestProjectResult_v1",
    });
    expect(projectRequests.responses["409"].description).toMatch(/IDEMPOTENCY_CONFLICT/);
    expect(projects.get.responses["200"].content["application/json"].schema).toStrictEqual({
      $ref: "#/components/schemas/InstanceProjects_v1",
    });
    expect(
      instanceApi.components.schemas.InstanceProjects_v1.properties.projects.items.properties.revision,
    ).toStrictEqual({
      $ref: "#/components/schemas/Id_v1",
    });
    expect(projects.post.requestBody.content["application/json"].schema).toStrictEqual({
      $ref: "#/components/schemas/MachineCommandOfCreateProjectRequest_v1",
    });
  });

  it("a new baseline leaves draft calls and their exclusive components out", async () => {
    const dir = mkdtempSync(join(tmpdir(), "contracts-draft-http-"));
    try {
      for (const part of ["schemas", "settings", "documents"]) symlinkSync(join(PACKAGE, part), join(dir, part), "dir");
      const r = await runCli(["baseline", "--root", dir]);
      expect(r.status, r.stdout + r.stderr).toBe(0);
      const baseline = readFileSync(join(dir, "published/http/v1/openapi.instance.v1.json"), "utf8");
      expect(baseline).toMatch(/"operationId": "ListInstanceProjects"/);
      expect(baseline).not.toMatch(/"(?:operationId": "GetInstanceSettingsChallenge|InstanceSettingsChallenge_v1)"/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("plain JSON writes require status 202 and a result carrying the request ID", async () => {
    expect(
      await check(
        "status: 202\n    inputSchemaId: urn:factory:projects:RequestProjectInput:1",
        "status: 200\n    inputSchemaId: urn:factory:projects:RequestProjectInput:1",
      ),
    ).toStrictEqual(["plain-json"]);
    expect(
      await check(
        "outputSchemaId: urn:factory:projects:RequestProjectResult:1",
        "outputSchemaId: urn:factory:projects:InstanceProjects:1",
      ),
    ).toStrictEqual(["plain-json", "open-object"]);
  });

  // Why: an open object lets a misspelt field of a command pass unseen, and old clients refuse an answer that grew.
  it("an open object is refused in what a client sends and in every answer that is not named", async () => {
    const input = "inputSchemaId: urn:factory:projects:RequestProjectInput:1";
    expect(await check(input, "inputSchemaId: urn:factory:projects:RequestProjectResult:1")).toStrictEqual([
      "open-object",
      "input-authority",
    ]);
    const answer = "outputSchemaId: urn:factory:projects:Capabilities:1";
    expect(await check(answer, "outputSchemaId: urn:factory:projects:InstanceProjects:1")).toStrictEqual([
      "open-object",
    ]);
  });

  // Why: a parameter reference into the wrong result would silently publish a dangling JSON pointer.
  it("query parameters must resolve to a field of the declared result", async () => {
    expect(await check("urn:factory:usage:SpendRollup:1", "urn:factory:common:Id:1")).toStrictEqual(["query"]);
  });

  // Why: a template is present but cannot be sent directly or used to defer an operation forever.
  it("pending cannot name an existing template as a missing payload", async () => {
    expect(await check(pendingWork, "urn:factory:commands:Command:1")).toStrictEqual(["template"]);
  });

  // Why: the checks also cover operations awaiting schemas, absent from both documents.
  it("authenticated reads declare their failure codes", () => {
    expect(
      rows
        .filter(
          (row) =>
            row.includes("method: GET") &&
            !row.includes("scope: bootstrap") &&
            !row.includes("POLICY_STORE_UNAVAILABLE"),
        )
        .map((row) => row.split("\n")[0]),
    ).toStrictEqual([]);
  });

  it("leases and messaging report stale attempts", () => {
    for (const name of ["AcquireLease", "SubmitMessage"])
      if (!rows.find((row) => row.startsWith(name))?.includes("attempt_superseded")) expect.unreachable(name);
  });

  it("lease and resource operations share tool contracts and keep privileged commands human-only", () => {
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
      if (!(operation && tool)) expect.unreachable(operationId);
      expect(operation.pending, operationId).toBe(undefined);
      expect(operation.actors, operationId).toStrictEqual(people[operationId] ?? [actor]);
      expect(tool.audience, name).toBe(audience);
      expect(tool.actors, name).toStrictEqual([audience === "run" ? "run" : "human"]);
      expect(operation.inputSchemaId, operationId).toBe(tool.inputSchemaId);
      expect(operation.resultSchemaId ?? operation.outputSchemaId, operationId).toBe(tool.outputSchemaId);
      expect<unknown>([operation.idempotency], operationId).toStrictEqual(tool.idempotency);
      expect(operation.problems.filter((code) => !httpOnly.includes(code)).sort(), operationId).toStrictEqual(
        [...tool.failures].sort(),
      );
    }
    expect(declarations.find((entry) => entry.operationId === "ExtendVerificationHold")?.actors).toStrictEqual([
      "human_owner",
    ]);
  });

  it("a read cannot publish an unrelated result", async () => {
    const status = "urn:factory:work:WorkStatus:1";
    for (const shape of ["common:Id", "work:ItemLink", "work:LinkedOutcome"])
      expect(await check(status, `urn:factory:${shape}:1`), shape).toStrictEqual(["target"]);
    expect(await check("urn:factory:attach:AttachViewResponse:1", "urn:factory:evidence:WorkContext:1")).toStrictEqual([
      "target",
    ]);
  });

  it("the pending SSE route cannot accidentally be served as JSON", async () => {
    expect(
      await check("urn:factory:events:EventStream:1\n    pending: true", "urn:factory:events:StreamSnapshot:1"),
    ).toStrictEqual(["event-stream"]);
  });

  it("the client cannot become a thenable or replace its polling method", async () => {
    expect(await check("operationId: StopWork", "operationId: Bad-Name")).toStrictEqual(["malformed"]);
    expect(await check("operationId: StopWork", "operationId: Then")).toStrictEqual(["reserved-id"]);
    expect(await check("operationId: StopWork", "operationId: AwaitDisposition")).toStrictEqual(["duplicate-id"]);
  });

  it("helper names cannot shadow path encoding", async () => {
    await generated(
      operations.replace("GetSpend", "Segment"),
      async (client) => {
        expect(typeof Reflect.get(client, "segment")).toBe("function");
        fakeFetch(async (url) => {
          expect(url).toBe("https://factory.example/v1/projects/proj-1/commands/cmd-1");
          return Response.json(fixture.value);
        });
        expect<unknown>(await client.getCommand("cmd-1")).toStrictEqual(fixture.value);
      },
      "segment",
    );
  });

  it("locals and keywords can be emitted as client methods", async () => {
    await generated(
      operations.replace("GetWorkContext", "Request").replace("GetSpend", "Delete"),
      (client) => {
        for (const key of ["request", "delete"]) expect(typeof Reflect.get(client, key)).toBe("function");
      },
      "keywords",
    );
  });

  // Why: exercise a ready work row with a known payload so a command can
  // never bypass the closed envelope or turn acceptance into a synchronous result.
  it("a resolved write publishes the command and validates it before sending", async () => {
    const payload = "urn:factory:work:StopWork:1";
    const doc = await generated(operations, async (client) => {
      const commandId = "cmd-1";
      const runId = "run-1";
      if (!validateCommandId(commandId) || !validateRunId(runId)) expect.unreachable();
      const body = { commandId, schemaId: payload, payload: { runId } } as const;
      const receipt = { ...fixture.value, originalSchemaId: body.schemaId };
      let calls = 0;
      fakeFetch(async (_url, init) => {
        calls++;
        expect(init.method).toBe("POST");
        expect(JSON.parse(String(init.body))).toStrictEqual(body);
        return Response.json(receipt, { status: 202 });
      });
      const invalidBody = { ...body, actor: "foreign" };
      await expect(client.stopWork("item-1", invalidBody)).rejects.toThrow(/invalid/i);
      expect(calls).toBe(0);
      expect<unknown>(await client.stopWork("item-1", body)).toStrictEqual(receipt);
      receipt.operationName = "CancelWork";
      await expect(client.stopWork("item-1", body)).rejects.toThrow(/Invalid response target/);
    });
    expect(doc).toMatch(/"202":/);
    expect(doc).toMatch(/"\$ref": "#\/components\/schemas\/CommandOfStopWork_v1"/);
  });

  it("lease reads publish and validate the shared path and query inputs", async () => {
    const doc = await generated(operations, async (client) => {
      let calls = 0;
      fakeFetch(async (url, init) => {
        calls++;
        expect(init.method).toBe("GET");
        expect(init.body).toBe(undefined);
        const path = new URL(url);
        if (path.pathname.endsWith("/queue/req-1")) {
          return Response.json({
            requestId: calls === 1 ? "req-1" : "other",
            status: "queued",
            position: 1,
            resourceIds: ["res-1"],
          });
        }
        expect(path.pathname).toBe("/v1/projects/proj-1/leases");
        expect(path.searchParams.get("limit")).toBe("2");
        expect(path.searchParams.get("cursor")).toBe("a+b&c");
        return Response.json({ items: [] });
      });
      expect((await client.getLeaseQueuePosition("req-1")).requestId).toBe("req-1");
      await expect(client.getLeaseQueuePosition("req-1")).rejects.toThrow(/Invalid response target/);
      await expect(client.listLeases({ limit: 201 })).rejects.toThrow(/Invalid request/);
      const foreignScope = { limit: 2, projectId: "foreign" };
      await expect(client.listLeases(foreignScope)).rejects.toThrow(/Invalid request/);
      expect(await client.listLeases({ limit: 2, cursor: "a+b&c" })).toStrictEqual({ items: [] });
      expect(calls).toBe(3);
    });
    expect(doc).toMatch(/LeaseQueuePositionInput_v1\/properties\/requestId/);
    expect(doc).toMatch(/LeaseListInput_v1\/properties\/cursor/);
  });

  it("resource commands bind duplicated IDs and applied receipts to the declared result", async () => {
    const doc = await generated(operations, async (client) => {
      const schemaId = "urn:factory:tools:ResourceRetireInput:1";
      const commandId = "cmd-1";
      const other = "other";
      if (!validateCommandId(commandId) || !validateCommandId(other)) expect.unreachable();
      const body = { commandId, schemaId, payload: { commandId, resourceId: "res-1", reason: "unused" } } as const;
      let calls = 0;
      fakeFetch(async (url, init) => {
        calls++;
        expect(url).toBe("https://factory.example/v1/projects/proj-1/resources/res-1/retire");
        expect(JSON.parse(String(init.body))).toStrictEqual(body);
        return Response.json(
          {
            ...fixture.value,
            originalSchemaId: schemaId,
            operationName: "RetireResource",
            disposition: "applied",
            resultingRef: {
              projectId: "proj-1",
              kind: "resource",
              id: "res-1",
              provenanceRef: "prov-1",
              schemaId: calls === 1 ? "urn:factory:tools:ResourceStatus:1" : "urn:factory:common:Id:1",
              labels: { untrusted: false, sensitive: false, uSources: [], sSources: [] },
            },
          },
          { status: 202 },
        );
      });
      await expect(client.retireResource("other", body)).rejects.toThrow(/Invalid request/);
      await expect(client.retireResource("res-1", { ...body, commandId: other })).rejects.toThrow(/Invalid request/);
      expect(calls).toBe(0);
      expect((await client.retireResource("res-1", body)).disposition).toBe("applied");
      await expect(client.retireResource("res-1", body)).rejects.toThrow(/Invalid response target/);
    });
    expect(doc).toMatch(/"x-factory-result": \{\s*"\$ref": "#\/components\/schemas\/ResourceStatus_v1"/);
  });

  it("attach, watch, path and timing advertise owner access, scope isolation and no-store", () => {
    if (publicApi.paths["/v1/projects/{projectId}/work/{id}/path"].get["x-factory-lifecycle"] !== "draft")
      expect.unreachable();
    for (const path of ["runs/{id}/attach", "runs/{id}/activity", "work/{id}/path", "work/{id}/timing"] as const) {
      const route = publicApi.paths[`${project}/${path}`].get;
      if (path !== "runs/{id}/attach")
        if (!("description" in route && route.description.includes("GetProjectCapabilities"))) expect.unreachable();
      expect(route["x-factory-actors"]).toStrictEqual(["owner"]);
      if (route.responses["404"].description !== "access_denied") expect.unreachable();
      if (route.responses["200"].headers["Cache-Control"].schema.const !== "no-store") expect.unreachable();
    }
  });

  // Older services have no project delivery read. Clients must discover it before asking for the current queue.
  it("delivery order advertises a draft read for project readers", () => {
    const route = publicApi.paths[`${project}/delivery-order`].get;
    if (route["x-factory-lifecycle"] !== "draft") expect.unreachable();
    if (!route.description.includes("GetProjectCapabilities")) expect.unreachable();
    expect(route["x-factory-actors"]).toStrictEqual(["reader"]);
    if (route.responses["200"].headers["Cache-Control"].schema.const !== "no-store") expect.unreachable();
  });

  // Answering can expose private text to a scanner. The route must tell clients why a scan refused it.
  it("the project owner answer declares both scan refusals", () => {
    const op = publicApi.paths["/v1/projects/{projectId}/pipelines/{id}/answers"].post;
    if (op.operationId !== "AnswerAsk") expect.unreachable();
    expect(op["x-factory-actors"]).toStrictEqual(["owner"]);
    for (const code of ["quarantined", "scan_timeout"])
      if (!op["x-factory-problems"].includes(code)) expect.unreachable();
  });
});

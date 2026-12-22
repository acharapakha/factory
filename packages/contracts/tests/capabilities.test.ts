// Exercise discovery through the published OpenAPI document and the SDK.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import { checkRules } from "../src/index.ts";
import { createClient } from "../src/sdk.ts";

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function read(file: string): Record<string, unknown> {
  const value: unknown = JSON.parse(readFileSync(file, "utf8"));
  assert.ok(record(value), file);
  return value;
}

function get(value: unknown, ...keys: string[]): unknown {
  for (const key of keys) {
    assert.ok(record(value) && Object.hasOwn(value, key), key);
    value = value[key];
  }
  return value;
}

const root = join(import.meta.dirname, "..");
const api = read(join(root, "documents/openapi.public.v1.json"));
const instanceApi = read(join(root, "documents/openapi.instance.v1.json"));
const baseUrl = "https://factory.example";
const options = { baseUrl, token: "example" };

function decoder(path: string) {
  const operation = get(api, "paths", path, "get");
  assert.deepEqual(get(api, "security"), [{ bearer: [] }]);
  assert.ok(record(operation) && !Object.hasOwn(operation, "security"));
  const schema = get(operation, "responses", "200", "content", "application/json", "schema");
  assert.ok(record(schema));
  return new Ajv2020({ strict: false }).compile({ components: api.components, ...schema });
}

function reply(t: TestContext, value: unknown, path: string) {
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    assert.equal(request.url, baseUrl + path);
    assert.equal(request.method, "GET");
    assert.equal(request.headers.get("authorization"), "Bearer example");
    return Response.json(value);
  });
}

const discoveryPath = "/v1/capabilities";
const projectPath = "/v1/projects/{projectId}/capabilities";
const projectSchemaId = "urn:factory:projects:ProjectCapabilities:1";
const decodeDiscovery = decoder(discoveryPath);
const decodeProject = decoder(projectPath);

function fixture(kind: "valid" | "invalid", name: string) {
  return read(join(root, "fixtures", kind, "projects", `${name}.json`));
}

function assertPublishedOperations() {
  const paths = api.paths;
  const instancePaths = instanceApi.paths;
  assert.ok(record(paths) && record(instancePaths));
  const project: string[] = [];
  const instance: string[] = [];
  for (const methods of [...Object.values(paths), ...Object.values(instancePaths)]) {
    assert.ok(record(methods));
    for (const operation of Object.values(methods)) {
      assert.ok(record(operation) && typeof operation.operationId === "string");
      (operation["x-factory-scope"] === "project" ? project : instance).push(operation.operationId);
    }
  }
  for (const [name, item, ids] of [
    ["ProjectCapabilities", "ProjectOperationId_v1", project],
    ["Capabilities", "NonProjectOperationId_v1", instance],
  ] as const) {
    assert.equal(
      get(api, "components", "schemas", `${name}_v1`, "properties", "operations", "items", "$ref"),
      `#/components/schemas/${item}`,
    );
    const known = get(api, "components", "schemas", item, "x-extensible-enum");
    assert.ok(Array.isArray(known));
    assert.deepEqual([...known].sort(), ids.sort());
  }
}

// Why: independent consumers need the same choices, operation IDs and binding capabilities across project selection.
test("capabilities round-trip through OpenAPI and the SDK", async (t) => {
  const { value: discovery } = fixture("valid", "Capabilities/no-choices");
  assert.deepEqual(get(discovery, "authorizedChoices"), []);
  assert.deepEqual(get(discovery, "operations"), ["GetMachineCommand"]);
  assert.ok(decodeDiscovery(discovery));
  reply(t, discovery, discoveryPath);
  const instance = (await createClient(options).getCapabilities()) satisfies { operations: string[] };
  assert.deepEqual(instance, discovery);

  const { value } = fixture("valid", "ProjectCapabilities/available");
  const { value: create } = fixture("valid", "CreateProjectRequest/base");
  assert.ok(record(value) && Array.isArray(value.channels) && Array.isArray(value.operations));
  assert.equal(value.name, get(create, "name"));
  assert.deepEqual(
    value.channels.map((channel: unknown) => get(channel, "delivery")),
    ["available", "unavailable"],
  );
  assert.ok(
    value.channels.some((channel: unknown) =>
      ["buttons", "threads", "richContent", "push"].every((flag) => get(channel, flag) === true),
    ),
  );
  const project = { ...value, operations: [...value.operations, "GetFutureProjectView"] };
  assert.ok(decodeProject(project));
  reply(t, project, projectPath.replace("{projectId}", "proj-1"));
  const selected = (await createClient({ ...options, projectId: "proj-1" }).getProjectCapabilities()) satisfies {
    operations: string[];
  };
  assert.deepEqual(selected, project);
  assertPublishedOperations();
});

// Why: scope and binding identity still need checks on responses that satisfy JSON Schema.
test("the SDK rejects the wrong project and duplicate bindings", async (t) => {
  for (const name of ["wrong-project", "duplicate-binding"]) {
    const { value, projectId = "proj-1", rejectedBy } = fixture("invalid", `ProjectCapabilities/${name}`);
    assert.ok(typeof projectId === "string");
    assert.ok(decodeProject(value));
    assert.deepEqual(
      checkRules(value, { projectId }).map(({ rule }) => rule),
      [rejectedBy],
    );
    reply(t, value, projectPath.replace("{projectId}", projectId));
    await assert.rejects(createClient({ ...options, projectId }).getProjectCapabilities(), /Invalid API response/);
  }
});

// Why: a similarly named list in another contract cannot acquire a binding identity constraint.
test("keys-distinct leaves unrelated channels alone", () => {
  const { value } = fixture("invalid", "ProjectCapabilities/duplicate-binding");
  assert.ok(record(value));
  const other = { schemaId: "urn:factory:other:Wrapper:1" };
  const unrelated = { ...value, channels: ["a", "b"], extra: 42 };
  assert.deepEqual(checkRules({ wrapper: unrelated }, other), []);
  assert.deepEqual(checkRules(unrelated), []);
  assert.deepEqual(checkRules(value, other), []);
  assert.deepEqual(checkRules({ wrapper: value }, { schemaId: projectSchemaId }), []);
});

// Exercise discovery through the published OpenAPI document and the SDK.
import { afterEach, describe, expect, it, mock } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import { checkRules } from "../src/index.ts";
import { createClient } from "../src/sdk.ts";
import { fakeFetch } from "./network.ts";

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function read(file: string): Record<string, unknown> {
  const value: unknown = JSON.parse(readFileSync(file, "utf8"));
  if (!record(value)) expect.unreachable(file);
  return value;
}

function get(value: unknown, ...keys: string[]): unknown {
  for (const key of keys) {
    if (!(record(value) && Object.hasOwn(value, key))) expect.unreachable(key);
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
  expect(get(api, "security")).toStrictEqual([{ bearer: [] }]);
  if (!(record(operation) && !Object.hasOwn(operation, "security"))) expect.unreachable();
  const schema = get(operation, "responses", "200", "content", "application/json", "schema");
  if (!record(schema)) expect.unreachable();
  return new Ajv2020({ strict: false }).compile({ components: api.components, ...schema });
}

function reply(value: unknown, path: string) {
  fakeFetch(async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    expect(request.url).toBe(baseUrl + path);
    if (request.method !== "GET") expect.unreachable();
    expect(request.headers.get("authorization")).toBe("Bearer example");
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
  if (!(record(paths) && record(instancePaths))) expect.unreachable();
  const project: string[] = [];
  const instance: string[] = [];
  for (const methods of [...Object.values(paths), ...Object.values(instancePaths)]) {
    if (!record(methods)) expect.unreachable();
    for (const operation of Object.values(methods)) {
      if (!(record(operation) && typeof operation.operationId === "string")) expect.unreachable();
      (operation["x-factory-scope"] === "project" ? project : instance).push(operation.operationId);
    }
  }
  for (const [name, item, ids] of [
    // Clients call these operations directly to preserve the published capability lists.
    [
      "ProjectCapabilities",
      "ProjectOperationId_v1",
      project.filter((id) => id !== "GetItemRunSpend" && id !== "GetItemRunHistory" && id !== "GetRunActions"),
    ],
    ["Capabilities", "NonProjectOperationId_v1", instance.filter((id) => id !== "OpenRunFolder")],
  ] as const) {
    expect(get(api, "components", "schemas", `${name}_v1`, "properties", "operations", "items", "$ref")).toBe(
      `#/components/schemas/${item}`,
    );
    const known = get(api, "components", "schemas", item, "x-extensible-enum");
    if (!Array.isArray(known)) expect.unreachable();
    expect([...known].sort()).toStrictEqual(ids.sort());
  }
}

describe("capabilities", () => {
  afterEach(() => {
    mock.restore();
  });

  // Why: independent consumers need the same choices, operation IDs and binding capabilities across project selection.
  it("capabilities round-trip through OpenAPI and the SDK", async () => {
    const { value: discovery } = fixture("valid", "Capabilities/no-choices");
    expect(get(discovery, "authorizedChoices")).toStrictEqual([]);
    expect(get(discovery, "operations")).toStrictEqual(["GetMachineCommand"]);
    if (!decodeDiscovery(discovery)) expect.unreachable();
    reply(discovery, discoveryPath);
    const instance = (await createClient(options).getCapabilities()) satisfies { operations: string[] };
    expect<unknown>(instance).toStrictEqual(discovery);

    const { value } = fixture("valid", "ProjectCapabilities/available");
    const { value: create } = fixture("valid", "CreateProjectRequest/base");
    if (!(record(value) && Array.isArray(value.channels) && Array.isArray(value.operations))) expect.unreachable();
    expect(value.name).toBe(get(create, "name"));
    expect(value.channels.map((channel: unknown) => get(channel, "delivery"))).toStrictEqual([
      "available",
      "unavailable",
    ]);
    if (
      !value.channels.some((channel: unknown) =>
        ["buttons", "threads", "richContent", "push"].every((flag) => get(channel, flag) === true),
      )
    )
      expect.unreachable();
    const project = { ...value, operations: [...value.operations, "GetFutureProjectView"] };
    if (!decodeProject(project)) expect.unreachable();
    reply(project, projectPath.replace("{projectId}", "proj-1"));
    const selected = (await createClient({ ...options, projectId: "proj-1" }).getProjectCapabilities()) satisfies {
      operations: string[];
    };
    expect<unknown>(selected).toStrictEqual(project);
    assertPublishedOperations();
  });

  // Why: scope and binding identity still need checks on responses that satisfy JSON Schema.
  it("the SDK rejects the wrong project and duplicate bindings", async () => {
    for (const name of ["wrong-project", "duplicate-binding"]) {
      const { value, projectId = "proj-1", rejectedBy } = fixture("invalid", `ProjectCapabilities/${name}`);
      if (!(typeof projectId === "string")) expect.unreachable();
      if (!decodeProject(value)) expect.unreachable();
      expect<unknown>(checkRules(value, { projectId }).map(({ rule }) => rule)).toStrictEqual([rejectedBy]);
      reply(value, projectPath.replace("{projectId}", projectId));
      await expect(createClient({ ...options, projectId }).getProjectCapabilities()).rejects.toThrow(
        /Invalid API response/,
      );
    }
  });

  // Why: a similarly named list in another contract cannot acquire a binding identity constraint.
  it("keys-distinct leaves unrelated channels alone", () => {
    const { value } = fixture("invalid", "ProjectCapabilities/duplicate-binding");
    if (!record(value)) expect.unreachable();
    const other = { schemaId: "urn:factory:other:Wrapper:1" };
    const unrelated = { ...value, channels: ["a", "b"], extra: 42 };
    expect(checkRules({ wrapper: unrelated }, other)).toStrictEqual([]);
    expect(checkRules(unrelated)).toStrictEqual([]);
    expect(checkRules(value, other)).toStrictEqual([]);
    expect(checkRules({ wrapper: value }, { schemaId: projectSchemaId })).toStrictEqual([]);
  });
});

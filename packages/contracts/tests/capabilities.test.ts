// Exercise discovery through the published OpenAPI document and the SDK.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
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

for (const route of [
  {
    schema: "Capabilities",
    path: "/v1/capabilities",
    call: () => createClient(options).getCapabilities(),
  },
  {
    schema: "ProjectCapabilities",
    path: "/v1/projects/{projectId}/capabilities",
    call: () => createClient({ ...options, projectId: "proj-1" }).getProjectCapabilities(),
  },
]) {
  const path = route.path.replace("{projectId}", "proj-1");
  for (const kind of ["valid", "invalid"]) {
    const dir = join(root, "fixtures", kind, "projects", route.schema);
    for (const file of readdirSync(dir).sort()) {
      const { value, rejectedBy } = read(join(dir, file));
      test(`${route.schema} ${kind}: ${file.replace(/\.json$/, "")}`, async (t) => {
        reply(t, value, path);
        if (kind === "invalid") await assert.rejects(route.call, /Invalid API response/);
        else assert.deepEqual(await route.call(), value);
        // Project identity and uniqueness by binding require checks beyond JSON Schema.
        assert.equal(decoder(route.path)(value), rejectedBy !== "schema");
      });
    }
  }
}

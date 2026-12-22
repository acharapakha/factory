import assert from "node:assert/strict";
import { test } from "node:test";
import type { ConnectorResolver } from "@acharapakha/factory-ports/connector-resolver";

// Why: composition can inject the selected port and represent either refusal without loading runtime code.
test("the public resolver entry is type-only and scopes resolution to a project", async () => {
  assert.deepEqual(Object.keys(await import("@acharapakha/factory-ports/connector-resolver")), []);
  const port = { read: () => "ready" };
  const resolver: ConnectorResolver<typeof port> = {
    resolve: ({ projectId }) => {
      if (projectId === "selected") return { ok: true, value: port };
      if (projectId === "unconfigured") return { ok: false, error: "no_binding" };
      return { ok: false, error: "connector_disabled" };
    },
  };
  assert.deepEqual(resolver.resolve({ projectId: "selected" }), { ok: true, value: port });
  assert.deepEqual(resolver.resolve({ projectId: "unconfigured" }), { ok: false, error: "no_binding" });
  assert.deepEqual(resolver.resolve({ projectId: "other" }), { ok: false, error: "connector_disabled" });
});

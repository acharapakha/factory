import assert from "node:assert/strict";
import { test } from "node:test";
import { filterAuthorizedTools } from "@acharapakha/factory-domain/policy";
import { entry, run } from "./fixture.ts";

const catalogue = [entry("read"), entry("write"), { ...entry("ship"), effects: ["push"] }, entry("absent")];
const handlers = new Set(["read", "write", "ship"]);
const { assembly } = run(["write", "ship", "absent", "read"]);

// Why: the launch ceiling, current denies and installed handlers each narrow the same list.
test("only callable tools survive, in stable order without widening the ceiling", () => {
  for (const [hardDeny, value] of [
    [[], ["read", "ship", "write"]],
    [["tool:write"], ["read", "ship"]],
    [["effect:push"], ["read", "write"]],
    [["tool:read", "effect:push", "tool:write"], []],
  ] satisfies [string[], string[]][]) {
    assert.deepEqual(filterAuthorizedTools(assembly, { hardDeny }, catalogue, handlers), { ok: true, value });
  }
  assert.deepEqual(filterAuthorizedTools(run(["read"]).assembly, { hardDeny: [] }, catalogue, handlers), {
    ok: true,
    value: ["read"],
  });
});

// Why: dropping an unknown, ambiguous or privileged entry would make a broken assembly look valid.
test("every assembled tool must resolve uniquely at its pinned version and audience", () => {
  const filter = (entries: typeof catalogue, source = assembly) =>
    filterAuthorizedTools(source, { hardDeny: ["tool:absent"] }, entries, handlers);
  const unknown = { ok: false, error: "unknown_tool" };
  assert.deepEqual(filter(catalogue.slice(0, -1)), unknown);
  assert.deepEqual(filter([...catalogue, entry("write")]), unknown);
  assert.deepEqual(filter(catalogue.map((e) => ({ ...e, version: "1.1.0" }))), unknown);
  for (const ref of assembly.toolSchemaRefs)
    assert.deepEqual(filter(catalogue, { ...assembly, toolSchemaRefs: [ref] }), unknown);
  assert.deepEqual(filter(catalogue.map((e) => ({ ...e, audience: "human" }))), { ok: false, error: "access_denied" });
  assert.deepEqual(filter(catalogue.map((e) => ({ ...e, actors: ["human"] }))), { ok: false, error: "access_denied" });
  assert.deepEqual(filter(catalogue.map((e) => ({ ...e, audience: "human", actors: ["human"] }))), {
    ok: false,
    error: "access_denied",
  });
  assert.deepEqual(filter(catalogue.map((e) => ({ ...e, requiredScope: "resource.register" }))), {
    ok: false,
    error: "access_denied",
  });
  assert.deepEqual(filter(catalogue.map((e) => ({ ...e, requiredScope: "" }))), { ok: false, error: "access_denied" });
  assert.deepEqual(filterAuthorizedTools(assembly, { hardDeny: ["tool:read "] }, catalogue, handlers), {
    ok: false,
    error: "access_denied",
  });
});

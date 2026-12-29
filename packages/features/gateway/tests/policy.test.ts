import { describe, expect, it } from "bun:test";
import { filterAuthorizedTools } from "@acharapakha/factory-domain/policy";
import { entry, run } from "./fixture.ts";

const catalogue = [entry("read"), entry("write"), { ...entry("ship"), effects: ["push"] }, entry("absent")];
const handlers = new Set(["read", "write", "ship"]);
const { assembly } = run(["write", "ship", "absent", "read"]);

describe("policy", () => {
  // Why: the launch ceiling, current denies and installed handlers each narrow the same list.
  it("only callable tools survive, in stable order without widening the ceiling", () => {
    for (const [hardDeny, value] of [
      [[], ["read", "ship", "write"]],
      [["tool:write"], ["read", "ship"]],
      [["effect:push"], ["read", "write"]],
      [["tool:read", "effect:push", "tool:write"], []],
    ] satisfies [string[], string[]][]) {
      expect(filterAuthorizedTools(assembly, { hardDeny }, catalogue, handlers)).toStrictEqual({ ok: true, value });
    }
    expect(filterAuthorizedTools(run(["read"]).assembly, { hardDeny: [] }, catalogue, handlers)).toStrictEqual({
      ok: true,
      value: ["read"],
    });
  });

  // Why: dropping an unknown, ambiguous or privileged entry would make a broken assembly look valid.
  it("every assembled tool must resolve uniquely at its pinned version and audience", () => {
    const filter = (entries: typeof catalogue, source = assembly) =>
      filterAuthorizedTools(source, { hardDeny: ["tool:absent"] }, entries, handlers);
    const unknown = { ok: false, error: "unknown_tool" };
    expect<unknown>(filter(catalogue.slice(0, -1))).toStrictEqual(unknown);
    expect<unknown>(filter([...catalogue, entry("write")])).toStrictEqual(unknown);
    expect<unknown>(filter(catalogue.map((e) => ({ ...e, version: "1.1.0" })))).toStrictEqual(unknown);
    for (const ref of assembly.toolSchemaRefs)
      expect<unknown>(filter(catalogue, { ...assembly, toolSchemaRefs: [ref] })).toStrictEqual(unknown);
    expect(filter(catalogue.map((e) => ({ ...e, audience: "human" })))).toStrictEqual({
      ok: false,
      error: "access_denied",
    });
    expect(filter(catalogue.map((e) => ({ ...e, actors: ["human"] })))).toStrictEqual({
      ok: false,
      error: "access_denied",
    });
    expect(filter(catalogue.map((e) => ({ ...e, audience: "human", actors: ["human"] })))).toStrictEqual({
      ok: false,
      error: "access_denied",
    });
    expect(filter(catalogue.map((e) => ({ ...e, requiredScope: "resource.register" })))).toStrictEqual({
      ok: false,
      error: "access_denied",
    });
    expect(filter(catalogue.map((e) => ({ ...e, requiredScope: "" })))).toStrictEqual({
      ok: false,
      error: "access_denied",
    });
    expect(filterAuthorizedTools(assembly, { hardDeny: ["tool:read "] }, catalogue, handlers)).toStrictEqual({
      ok: false,
      error: "access_denied",
    });
  });
});

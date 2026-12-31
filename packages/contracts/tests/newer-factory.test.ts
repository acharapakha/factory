// Every call of the client reads the answer of a factory that is newer than the client.
import { afterEach, describe, expect, it, mock } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as sdk from "@acharapakha/factory-contracts/sdk";
import { closure } from "../scripts/events.ts";
import { expand } from "../scripts/generate.ts";
import { catalogueOperations, type Operation } from "../scripts/http.ts";
import { parseId } from "../scripts/schemas.ts";
import { pathParameterNames, queryOf, readFields, targetField } from "../scripts/sdk.ts";
import { inputs } from "./document-fixture.ts";
import { fakeFetch } from "./network.ts";

type Fields = Record<string, unknown>;
const root = join(import.meta.dirname, "..");
const operations = catalogueOperations(root, new Map());
const schemaOf = (id: string) => inputs.schemas?.find(({ schema }) => schema.$id === id)?.schema ?? {};

function fixtures(schemaId: string): { value: Fields }[] {
  const id = parseId(schemaId);
  const folder = join(root, "fixtures/valid", `${id?.family}/${id?.name}`);
  if (!existsSync(folder)) return [];
  const files = readdirSync(folder).filter((file) => file.endsWith(".json"));
  return files.map((file) => JSON.parse(readFileSync(join(folder, file), "utf8")));
}

const contributor = { layer: "user", revision: 1, mergeRule: "override", widenGate: "none" };
const model = { provider: "claude", model: "opus", effort: "high", modelClass: "large" };
/** One setting with its member, and the same setting as the map of all members. */
const profiles = {
  key: "user.model_profiles.{id}",
  value: { writer: model } as Fields,
  provenance: contributor,
  contributors: [contributor],
  revision: 1,
  policyVersion: 1,
  readiness: { status: "ready", codes: [] },
};
const profile = { ...profiles, member: "writer", value: model as Fields };

/** A new field in every object. It names another project and instance, which no rule may compare with known ones. */
const added = { projectId: "another", instanceId: "another", labels: { untrusted: true, uSources: [] } };
/** The keys of these objects are data. A setting's `value` beside its `key` has a form of its own (tested below). */
const isData = (key: string, parent: object) =>
  key === "parameters" || key === "memberOrigins" || (key === "value" && "key" in parent);
function grown(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(grown);
  if (typeof value !== "object" || value === null) return value;
  const fields = Object.entries(value).map(([key, inner]) => [key, isData(key, value) ? inner : grown(inner)]);
  return { ...Object.fromEntries(fields), addedLater: added };
}

const at = (value: Fields, path: string) =>
  path.split(".").reduce<unknown>((node, key) => (node as Fields)[key], value);

/** What to pass to the client so that `answer` is the answer to it. */
function call(o: Operation, answer: Fields): unknown[] {
  const input = o.inputSchemaId;
  const payload = input ? fixtures(input)[0]?.value : undefined;
  if (o.binaryUpload) return ["enr-1", "private-key", new Uint8Array([1]), answer.commandId, 4, "nonce-of-upload"];
  const target = targetField(o.path, schemaOf(o.outputSchemaId));
  const fields = input && o.method === "GET" ? readFields(o, schemaOf(input)) : undefined;
  const path = pathParameterNames(o.path)
    .filter((name) => name !== "projectId")
    .map((name) => {
      if (o.method !== "GET") return payload?.[name] ?? "item-1";
      if (name !== "id" && name !== "requestId") return answer[name];
      return target ? at(answer, target) : "item-1";
    });
  const query = queryOf(o);
  if (query) return [...path, answer[query]];
  if (o.method === "GET") {
    const known = fields?.filter(
      (field) => field.in === "query" && (field.required || field.name === "key" || field.name === "runId"),
    );
    if (!known) return path;
    const filters = known.flatMap(({ name }) => (answer[name] === undefined ? [] : [[name, answer[name]]]));
    if (o.operationId === "GetInstanceEffectiveSettings" && answer.member !== undefined)
      filters.push(["member", answer.member]);
    return [...path, Object.fromEntries(filters)];
  }
  if (o.plainJson) return [{ ...payload, requestId: answer.requestId }];
  const revision = o.requiresRevision ? { expectedRevision: "4" } : {};
  const stepUp = o.stepUp === "required" ? [{ stepUp: { challengeId: "challenge-1", proof: "000000" } }] : [];
  return [...path, { commandId: answer.commandId, schemaId: input, ...revision, payload }, ...stepUp];
}

/** The answers that the fixtures hold for this call. A receipt names the command that it is for. */
function answers(o: Operation) {
  // The fixtures of this answer hold no setting of the installation.
  if (o.operationId === "GetInstanceEffectiveSettings") return [{ value: profile }, { value: profiles }];
  const found = fixtures(o.outputSchemaId);
  if (o.method === "GET" || o.plainJson) return found;
  const payload = o.inputSchemaId ? fixtures(o.inputSchemaId)[0]?.value : undefined;
  const created = o.operationId === "CreateProject" ? payload?.requestId : undefined;
  return found
    .filter(({ value }) => value.disposition === "accepted")
    .map(({ value }) => ({
      value: {
        ...value,
        commandId: payload?.commandId ?? created ?? "command-of-this-call",
        operationName: o.operationId,
        originalSchemaId: o.inputSchemaId ?? "urn:factory:settings:EnrollmentSecretUpload:1",
      } as Fields,
    }));
}

function ask(o: Operation, answer: Fields, sent: unknown) {
  const headers = { "Cache-Control": "no-store", "Content-Disposition": "attachment" };
  fakeFetch(async () => Response.json(sent, { status: o.status, headers }));
  const client = sdk.createClient({
    baseUrl: "https://factory.example",
    token: "example",
    projectId: String(answer.projectId ?? "proj-1"),
  });
  const name = o.operationId.charAt(0).toLowerCase() + o.operationId.slice(1);
  const method = (client as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>)[name];
  if (!method) expect.unreachable(`the client has no ${name}`);
  return method(...call(o, answer));
}

describe("a newer factory", () => {
  afterEach(() => mock.restore());

  for (const o of operations) {
    // Why: one new field must not take a whole answer from an older board or app.
    it(`${o.operationId} is read with an unknown field in every object`, async () => {
      const all = answers(o);
      expect(all.length).toBeGreaterThan(0);
      for (const { value } of all) {
        const sent = grown(value);
        expect(await ask(o, value, sent)).toStrictEqual(sent);
      }
    });

    // Why: only what is new may pass, and the caller has to know which answer is missing.
    it(`${o.operationId} is refused without a needed field or with a wrong type`, async () => {
      const [first] = answers(o);
      if (!first) expect.unreachable();
      const { value } = first;
      const { required } = schemaOf(o.outputSchemaId);
      if (!Array.isArray(required) || !required.length) expect.unreachable();
      const refusal = o.binaryUpload ? "Enrollment upload failed" : `Invalid API response to ${o.operationId}`;
      for (const key of required.map(String)) {
        const { [key]: _, ...missing } = grown(value) as Fields;
        await expect(ask(o, value, missing), `without ${key}`).rejects.toThrow(refusal);
        await expect(ask(o, value, { ...missing, [key]: [null] }), key).rejects.toThrow(refusal);
      }
    });
  }

  const operation = (id: string) => operations.find((o) => o.operationId === id) ?? expect.unreachable();

  // Why: the keys of a map are data. One that has a wrong form is no new field, and none may get lost.
  it("a setting's value may grow in both of its forms, but the keys of a map stay checked", async () => {
    const o = operation("GetInstanceEffectiveSettings");
    for (const setting of [
      { ...profile, value: { ...model, addedLater: added, later: added } },
      { ...profiles, value: { writer: { ...model, addedLater: added }, reviewer: model } },
    ])
      expect<unknown>(await ask(o, setting, setting)).toStrictEqual(setting);
    for (const setting of [
      { ...profile, value: { ...model, addedLater: added, model: 1 } },
      { ...profiles, value: { Writer: model } },
      { ...profiles, value: { writer: { ...model, model: 1 }, addedLater: added } },
      { ...profiles, addedLater: added, value: { writer: model, Reviewer: model } },
    ])
      await expect(ask(o, setting, setting)).rejects.toThrow("Invalid API response to GetInstanceEffectiveSettings");

    const settings = operation("GetEffectiveSettings");
    const origins = (key: string) => ({
      projectId: "proj-1",
      settings: [{ key: "project.bindings.{role}", memberOrigins: { [key]: "project" }, addedLater: added }],
    });
    expect<unknown>(await ask(settings, { projectId: "proj-1" }, origins("lead"))).toStrictEqual(origins("lead"));
    await expect(ask(settings, { projectId: "proj-1" }, origins("Lead"))).rejects.toThrow(/Invalid API response/);
  });

  // Why: the schema doesn't describe a project setting's value, so a new field in it must not meet a rule by its name.
  it("a project setting's value may name another project, but the answer may not be one of another project", async () => {
    const o = operation("GetEffectiveSettings");
    const value = { lead: { chain: [model], ...added } };
    const setting = { key: "project.bindings.{role}", value, overridden: [{ origin: "project", value }] };
    const sent = { projectId: "proj-1", settings: [setting] };
    expect<unknown>(await ask(o, sent, sent)).toStrictEqual(sent);
    await expect(ask(o, sent, { ...sent, projectId: "another" })).rejects.toThrow(
      "Invalid API response to GetEffectiveSettings",
    );
  });

  // Why: the reader knows the maps in answers by name. One it doesn't know would lose the check of its keys.
  it("every map in an answer is one whose keys the client checks", () => {
    const maps = new Set<string>();
    const visit = (node: unknown, name: string): void => {
      if (typeof node !== "object" || node === null) return;
      if ("x-factory-map" in node) maps.add(name);
      for (const [key, inner] of Object.entries(node))
        visit(inner, /^(?:\d+|oneOf|items|properties)$/.test(key) ? name : key);
    };
    const roots = operations.map((o) => o.outputSchemaId);
    for (const { schema } of closure(expand(inputs.schemas ?? []), roots)) visit(schema, "");
    // The `value` is the one of a setting.
    expect([...maps].sort()).toStrictEqual(["memberOrigins", "parameters", "value"]);
  });

  // Why: this answer has a second part beside the receipt, and a fault in it must not hide a recorded takeover.
  it("a recorded takeover is read with unknown fields, and its details only if they are valid", async () => {
    const o = operation("TakeOverWork");
    const [review] = fixtures("urn:factory:work:WorkReview:1");
    const [progress] = fixtures("urn:factory:work:WorkProgress:1");
    const [accepted] = answers(o);
    if (!review || !progress || !accepted) expect.unreachable();
    const projectId = String((accepted.value as Fields).projectId);
    const applied = fixtures(o.outputSchemaId).find(({ value }) => value.disposition === "applied");
    const receipt: Fields = { ...applied?.value, ...accepted.value, disposition: "applied" };
    const ref = { ...(applied?.value.resultingRef as Fields), schemaId: o.resultSchemaId };
    receipt.resultingRef = ref;
    const itemId = (ref as Fields).id;
    const handoff = {
      actor: { kind: "owner" },
      at: "2026-01-02T03:04:05.000Z",
      branch: null,
      pullRequest: progress.value.pullRequest,
      review: { ...review.value, projectId, itemId },
      folders: [],
    };
    const headers = { "Cache-Control": "no-store" };
    const details: unknown[] = [];
    const client = sdk.createClient({ baseUrl: "https://factory.example", token: "example", projectId });
    const take = (answer: unknown) => {
      fakeFetch(async () => Response.json(answer, { status: 202, headers }));
      const [id, body] = call(o, receipt) as Parameters<typeof client.takeOverWork>;
      return client.takeOverWork(id, body, { onTakeoverDetails: (given) => details.push(given) });
    };
    const sent = grown(receipt);
    const { commandId: _, ...missing } = sent as Fields;
    // A complete receipt is the answer, whatever its new fields are called and hold.
    for (const fields of [
      { receipt: "later", handoff: "later" },
      { receipt: { source: "audit" }, handoff: { source: "audit" } },
      { receipt, handoff: { source: "audit" } },
    ]) {
      const bare = { ...(sent as Fields), ...fields };
      expect<unknown>(await take(bare)).toStrictEqual(bare);
    }
    expect(details).toStrictEqual([]);
    expect<unknown>(await take({ receipt: sent, handoff: grown(handoff), addedLater: added })).toStrictEqual(sent);
    expect(details).toStrictEqual([handoff]);
    // Valid details are passed on beside a complete receipt, too.
    const both = { ...(sent as Fields), receipt: sent, handoff: grown(handoff) };
    expect<unknown>(await take(both)).toStrictEqual(both);
    expect(details).toStrictEqual([handoff, handoff]);
    // Wrong details are left out and refuse nothing.
    const wrong = { ...handoff, review: { ...handoff.review, itemId: 1 } };
    expect<unknown>(await take({ receipt: sent, handoff: grown(wrong) })).toStrictEqual(sent);
    for (const inner of [missing, { ...(sent as Fields), operationName: 1 }])
      await expect(take({ receipt: inner, handoff: grown(handoff) })).rejects.toThrow(
        "Invalid API response to TakeOverWork",
      );
    expect(details.length).toBe(2);
  });

  // Why: a refusal has to keep its reason, whatever else a newer factory says about it.
  it("a problem is read with unknown fields and refused without its code", async () => {
    const [problem] = fixtures("urn:factory:common:Problem:1");
    if (!problem) expect.unreachable();
    const client = sdk.createClient({ baseUrl: "https://factory.example", token: "example", projectId: "proj-1" });
    const refuse = (value: Fields) => {
      const headers = { "Content-Type": "application/problem+json" };
      fakeFetch(async () => Response.json(value, { status: Number(problem.value.status), headers }));
      return client.getWorkPath("item-1");
    };
    await expect(refuse(grown(problem.value) as Fields)).rejects.toMatchObject({
      name: "ApiError",
      problem: { code: problem.value.code },
    });
    const { code: _, ...missing } = problem.value;
    await expect(refuse(missing)).rejects.toThrow("Invalid problem response to GetWorkPath");
  });

  // Why: the hint to upgrade is worth more than the versions, but their refusal must not look like a lost connection.
  it("a hint to upgrade names the refused answer about versions", async () => {
    const problem = fixtures("urn:factory:bootstrap:BootstrapProblem:1").find(
      ({ value }) => value.code === "client_too_old",
    );
    if (!problem) expect.unreachable();
    const headers = { "Content-Type": "application/problem+json" };
    fakeFetch(async (url: unknown) =>
      String(url).endsWith("/versions")
        ? Response.json({})
        : Response.json(problem.value, { status: Number(problem.value.status), headers }),
    );
    const client = sdk.createClient({ baseUrl: "https://factory.example", token: "example", projectId: "proj-1" });
    await expect(client.getWorkPath("item-1")).rejects.toMatchObject({
      name: "ApiError",
      problem: { code: "client_too_old" },
      versions: undefined,
      cause: { message: "Invalid API response to GetVersions" },
    });
  });

  // Why: a watch reports its end as an event. The caller has to learn from it which answer was refused.
  it("a watch that ends on a refused answer names it", async () => {
    const [capabilities] = answers(operation("GetProjectCapabilities"));
    const [activity] = answers(operation("GetRunActivity"));
    if (!capabilities || !activity) expect.unreachable();
    const known: Fields = { ...capabilities.value, operations: ["GetRunActivity"] };
    const projectId = String(known.projectId ?? "proj-1");
    const client = sdk.createClient({ baseUrl: "https://factory.example", token: "example", projectId });
    const end = async (first: Fields) => {
      fakeFetch(async (url: unknown) =>
        Response.json(String(url).endsWith("/capabilities") ? first : { ...activity.value, rows: "none" }, {
          headers: { "Cache-Control": "no-store" },
        }),
      );
      return (await client.watchRunActivity("run-1").next()).value;
    };
    const cases: [Fields, string][] = [
      [known, "GetRunActivity"],
      [{ ...known, operations: "none" }, "GetProjectCapabilities"],
    ];
    for (const [first, name] of cases)
      expect(await end(first)).toMatchObject({
        kind: "end",
        reason: "failed",
        error: { message: `Invalid API response to ${name}` },
      });
  });
});

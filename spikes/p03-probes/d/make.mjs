// Writes the oasdiff probe documents into d/docs/: a bundled OpenAPI 3.1 HTTP document, the synthetic
// compat document (each internal schema as a request body and as a response), and one revision per change.
import { mkdirSync, writeFileSync } from "node:fs";

const out = new URL("./docs/", import.meta.url);
mkdirSync(out, { recursive: true });
const clone = (v) => structuredClone(v);
const write = (name, doc) => writeFileSync(new URL(name, out), `${JSON.stringify(doc, null, 2)}\n`);

// One family of wire-profile schemas, already bundled: URN refs became #/components/schemas/<Name>_v<major>.
const schemas = {
  Instant_v1: {
    type: "string",
    format: "date-time",
    pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$",
  },
  RunView_v1: {
    type: "object",
    additionalProperties: false,
    required: ["runId", "state", "startedAt", "outcome"],
    properties: {
      runId: { type: "string", maxLength: 128 },
      state: { type: "string", enum: ["queued", "running", "done"] },
      startedAt: { $ref: "#/components/schemas/Instant_v1" },
      title: { type: "string", maxLength: 200 },
      outcome: {
        oneOf: [{ $ref: "#/components/schemas/OutcomeContinue_v1" }, { $ref: "#/components/schemas/OutcomeStop_v1" }],
        discriminator: { propertyName: "variant" },
      },
    },
  },
  OutcomeContinue_v1: {
    type: "object",
    additionalProperties: false,
    required: ["variant"],
    properties: { variant: { const: "continue" } },
  },
  OutcomeStop_v1: {
    type: "object",
    additionalProperties: false,
    required: ["variant", "reason"],
    properties: { variant: { const: "stop" }, reason: { type: "string" } },
  },
  StartRun_v1: {
    type: "object",
    additionalProperties: false,
    required: ["projectId"],
    properties: {
      projectId: { type: "string", maxLength: 128 },
      note: { type: "string", maxLength: 500 },
    },
  },
};

const json = (ref) => ({ "application/json": { schema: { $ref: `#/components/schemas/${ref}` } } });
const info = { title: "probe", version: "1.0.0" };

const http = (s) => ({
  openapi: "3.1.0",
  jsonSchemaDialect: "https://json-schema.org/draft/2020-12/schema",
  info,
  paths: {
    "/v1/runs": {
      post: {
        operationId: "startRun",
        requestBody: { required: true, content: json("StartRun_v1") },
        responses: { 201: { description: "created", content: json("RunView_v1") } },
      },
    },
    "/v1/runs/{runId}": {
      get: {
        operationId: "getRun",
        parameters: [{ name: "runId", in: "path", required: true, schema: { type: "string" } }],
        responses: { 200: { description: "ok", content: json("RunView_v1") } },
      },
    },
  },
  components: { schemas: s },
});

// Synthetic compat document: every internal schema is consumed (request) and produced (response).
const compat = (s) => {
  const paths = {};
  for (const name of ["RunView_v1", "StartRun_v1"]) {
    paths[`/compat/${name}/consume`] = {
      post: {
        operationId: `consume_${name}`,
        requestBody: { required: true, content: json(name) },
        responses: { 204: { description: "consumed" } },
      },
    };
    paths[`/compat/${name}/produce`] = {
      get: { operationId: `produce_${name}`, responses: { 200: { description: "produced", content: json(name) } } },
    };
  }
  return {
    openapi: "3.1.0",
    jsonSchemaDialect: "https://json-schema.org/draft/2020-12/schema",
    info,
    paths,
    components: { schemas: s },
  };
};

const changes = {
  // 1. removed response field: RunView loses `title`
  "removed-response-field": (s) => {
    delete s.RunView_v1.properties.title;
  },
  // 1b. removed required response field: RunView loses `startedAt`
  "removed-required-response-field": (s) => {
    delete s.RunView_v1.properties.startedAt;
    s.RunView_v1.required = s.RunView_v1.required.filter((k) => k !== "startedAt");
  },
  // 2. new required request field: StartRun requires `priority`
  "new-required-request-field": (s) => {
    s.StartRun_v1.properties.priority = { type: "integer", minimum: 0, maximum: 9 };
    s.StartRun_v1.required.push("priority");
  },
  // 3. response enum addition: RunView.state gains `paused`
  "response-enum-addition": (s) => {
    s.RunView_v1.properties.state.enum.push("paused");
  },
  // 4. tightened request: StartRun.note maxLength 500 -> 100
  "tightened-request": (s) => {
    s.StartRun_v1.properties.note.maxLength = 100;
  },
  // controls
  "control-no-change": () => {},
  "control-optional-request-field": (s) => {
    s.StartRun_v1.properties.tag = { type: "string" };
  },
  // a new tagged-union variant in a response (a closed output union: A5 calls this major)
  "response-union-variant-added": (s) => {
    s.OutcomeWait_v1 = {
      type: "object",
      additionalProperties: false,
      required: ["variant"],
      properties: { variant: { const: "wait" } },
    };
    s.RunView_v1.properties.outcome.oneOf.push({ $ref: "#/components/schemas/OutcomeWait_v1" });
  },
};

write("http.base.json", http(schemas));
write("compat.base.json", compat(schemas));
for (const [name, mutate] of Object.entries(changes)) {
  const s = clone(schemas);
  mutate(s);
  write(`http.${name}.json`, http(s));
  write(`compat.${name}.json`, compat(s));
}

// URN-ref variant: the unbundled form, with $id-bearing component schemas referenced by URN.
const urn = clone(schemas);
urn.Instant_v1.$id = "urn:factory:common:Instant:1";
urn.RunView_v1.properties.startedAt = { $ref: "urn:factory:common:Instant:1" };
write("http.urn-base.json", http(urn));
const urnRev = clone(urn);
urnRev.Instant_v1.pattern = "^\\d{4}-\\d{2}-\\d{2}$";
write("http.urn-rev-instant-pattern.json", http(urnRev));
// Same pattern change in the bundled form, for comparison.
const bundledRev = clone(schemas);
bundledRev.Instant_v1.pattern = "^\\d{4}-\\d{2}-\\d{2}$";
write("http.instant-pattern.json", http(bundledRev));
// HTTP only: an optional response field added to a closed object.
const added = clone(schemas);
added.RunView_v1.properties.progress = { type: "integer" };
write("http.response-optional-field-added.json", http(added));
// Open enum (x-factory-open): `enum` with a boolean marker, and the x-extensible-enum array form oasdiff reads.
const openFlag = clone(schemas);
openFlag.RunView_v1.properties.state["x-extensible-enum"] = true;
write("http.open-flag-base.json", http(openFlag));
const openFlagRev = clone(openFlag);
openFlagRev.RunView_v1.properties.state.enum.push("paused");
write("http.open-flag-enum-addition.json", http(openFlagRev));
const openArr = clone(schemas);
openArr.RunView_v1.properties.state["x-extensible-enum"] = openArr.RunView_v1.properties.state.enum;
delete openArr.RunView_v1.properties.state.enum;
write("http.open-array-base.json", http(openArr));
const openArrRev = clone(openArr);
openArrRev.RunView_v1.properties.state["x-extensible-enum"] = [
  ...openArr.RunView_v1.properties.state["x-extensible-enum"],
  "paused",
];
write("http.open-array-enum-addition.json", http(openArrRev));
console.log(Object.keys(changes).length, "changes written");

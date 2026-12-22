// Validates AsyncAPI 3.0 documents with draft-07 payloads against the official schema from @asyncapi/specs.
import { createRequire } from "node:module";
import { Ajv, type Options } from "ajv";

const require = createRequire(import.meta.url);
const specs = require("@asyncapi/specs") as { schemas: Record<string, object> };
const mode = process.argv[2] ?? "strict";

const schema = specs.schemas["3.0.0"];
if (schema === undefined) throw new Error("no 3.0.0 schema");
// The bundled 3.0.0 schema embeds the draft-07 meta-schema, so Ajv's own copy must be left out (meta: false).
const base: Options = { allErrors: true, meta: false, validateSchema: false };
// strict-formats: strict mode with the seven formats the AsyncAPI schema names registered as no-op checks.
const asyncapiFormats = ["uri", "email", "uri-reference", "regex", "uri-template", "uuid", "int64"];
const opts: Options =
  mode === "strict"
    ? { ...base, strict: true }
    : mode === "strict-formats"
      ? { ...base, strict: true, formats: Object.fromEntries(asyncapiFormats.map((f) => [f, true])) }
      : { ...base, strict: false, validateFormats: false };
let validate: ReturnType<Ajv["compile"]>;
try {
  validate = new Ajv(opts).compile(schema);
} catch (e) {
  console.log(`compile (${mode}) threw: ${(e as Error).message.slice(0, 300)}`);
  process.exit(2);
}

// A draft-07 payload: closed object, tagged union by `variant` const (wire profile §6.2).
const payload = (discriminator: unknown) => ({
  $schema: "http://json-schema.org/draft-07/schema#",
  type: "object",
  additionalProperties: false,
  required: ["eventId", "body"],
  properties: {
    eventId: { type: "string", pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
    body: {
      ...(discriminator === undefined ? {} : { discriminator }),
      oneOf: [
        {
          type: "object",
          additionalProperties: false,
          required: ["variant"],
          properties: { variant: { const: "continue" } },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["variant", "reason"],
          properties: { variant: { const: "stop" }, reason: { type: "string" } },
        },
      ],
    },
  },
});

const doc = (p: object, extra: Record<string, unknown> = {}) => ({
  asyncapi: "3.0.0",
  info: { title: "probe", version: "1.0.0" },
  channels: {
    runEvents: {
      address: "factory.run.{runId}.events",
      parameters: { runId: { description: "run id" } },
      messages: {
        RunEvent: {
          name: "RunEvent",
          contentType: "application/json",
          payload: { schemaFormat: "application/schema+json;version=draft-07", schema: p },
        },
      },
    },
  },
  operations: {
    publishRunEvent: {
      action: "send",
      channel: { $ref: "#/channels/runEvents" },
      messages: [{ $ref: "#/channels/runEvents/messages/RunEvent" }],
    },
  },
  ...extra,
});

const cases: ReadonlyArray<readonly [string, unknown, boolean]> = [
  ["valid 3.0 doc, draft-07 payload, no discriminator", doc(payload(undefined)), true],
  [
    "valid 3.0 doc, payload with discriminator {propertyName} (OpenAPI form)",
    doc(payload({ propertyName: "variant" })),
    true,
  ],
  ['valid 3.0 doc, payload with discriminator "variant" (AsyncAPI string form)', doc(payload("variant")), true],
  [
    "default AsyncAPI-schema payload (no schemaFormat) with discriminator {propertyName}",
    (() => {
      const d = doc(payload(undefined));
      const { $schema: _s, ...p } = payload({ propertyName: "variant" });
      d.channels.runEvents.messages.RunEvent.payload = p as never;
      return d;
    })(),
    false,
  ],
  [
    "invalid: operation action 'publish' (2.x word)",
    { ...doc(payload(undefined)), operations: { x: { action: "publish", channel: { $ref: "#/channels/runEvents" } } } },
    false,
  ],
  ["invalid: missing info", (({ info: _i, ...rest }) => rest)(doc(payload(undefined))), false],
  ["invalid: unknown top-level field", doc(payload(undefined), { bogus: 1 }), false],
];
let failed = 0;
for (const [name, d, expected] of cases) {
  const ok = validate(d);
  const pass = ok === expected;
  if (!pass) failed++;
  const err = ok ? "" : ` first error: ${validate.errors?.[0]?.instancePath} ${validate.errors?.[0]?.message}`;
  console.log(`${pass ? "OK  " : "FAIL"} ${name}: valid=${ok}${err}`);
}
process.exit(failed ? 1 : 0);

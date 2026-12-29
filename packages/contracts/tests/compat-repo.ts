import { expect } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { JsonObject } from "../scripts/schemas.ts";
import { compatibilityFixture } from "./compat-fixture.ts";

const PACKAGE = resolve(import.meta.dirname, "..");
const { commitAll, writeOasdiffStub, run, forget } = compatibilityFixture();

export { commitAll, run, writeOasdiffStub };

export function minimalOas(
  title: string,
  paths: Record<string, unknown> = {},
  schemas: Record<string, unknown> = {},
): string {
  return JSON.stringify({
    openapi: "3.1.0",
    info: { title, version: "1.0.0" },
    paths,
    components: { schemas },
  });
}

/** Builds a minimal git-tracked contracts tree with schemas, declarations, events and HTTP docs. */
export function withMiniRepo(
  body: (ctx: { readonly dir: string; readonly stub: string; readonly logFile: string }) => void,
  options: { readonly commitBaseline?: boolean; readonly initialLifecycle?: string; readonly monorepo?: boolean } = {},
): void {
  const outer = mkdtempSync(join(tmpdir(), "contracts-compat-"));
  const repo = join(outer, "repo");
  const dir = options.monorepo ? join(repo, "packages", "contracts") : repo;
  const logFile = join(outer, "oasdiff.log");
  const stub = writeOasdiffStub(outer, logFile);
  try {
    mkdirSync(join(dir, "schemas", "common"), { recursive: true });
    mkdirSync(join(dir, "schemas", "events"), { recursive: true });
    mkdirSync(join(dir, "schemas", "demo"), { recursive: true });
    mkdirSync(join(dir, "fixtures", "valid", "demo", "Item"), { recursive: true });
    mkdirSync(join(dir, "fixtures", "valid", "demo", "Status"), { recursive: true });
    mkdirSync(join(dir, "fixtures", "valid", "demo", "DraftNote"), { recursive: true });
    mkdirSync(join(dir, "fixtures", "valid", "demo", "DraftInput"), { recursive: true });
    mkdirSync(join(dir, "fixtures", "valid", "demo", "DemoEventData"), { recursive: true });
    mkdirSync(join(dir, "temporal", "activities"), { recursive: true });
    mkdirSync(join(dir, "events"), { recursive: true });
    mkdirSync(join(dir, "documents"), { recursive: true });
    mkdirSync(join(dir, "machines"), { recursive: true });

    cpSync(
      join(PACKAGE, "machines", "contract_lifecycle.machine.json"),
      join(dir, "machines", "contract_lifecycle.machine.json"),
    );
    cpSync(
      join(PACKAGE, "schemas", "common", "Digest.schema.yaml"),
      join(dir, "schemas", "common", "Digest.schema.yaml"),
    );
    writeFileSync(
      join(dir, "schemas", "events", "FactEvent.schema.yaml"),
      `$schema: https://json-schema.org/draft/2020-12/schema
$id: urn:factory:events:FactEvent:1
title: FactEvent
description: Minimal fact event envelope template.
type: object
additionalProperties: false
required: [type, schemaId, data]
properties:
  type: { type: string, minLength: 1 }
  schemaId: { type: string, minLength: 1 }
  data: { x-factory-param: true }
`,
    );
    writeFileSync(
      join(dir, "schemas", "demo", "Status.schema.yaml"),
      `$schema: https://json-schema.org/draft/2020-12/schema
$id: urn:factory:demo:Status:1
title: Status
description: Closed status enum.
type: string
enum: [open, closed]
`,
    );
    writeFileSync(
      join(dir, "schemas", "demo", "Item.schema.yaml"),
      `$schema: https://json-schema.org/draft/2020-12/schema
$id: urn:factory:demo:Item:1
title: Item
description: A published demo shape.
type: object
additionalProperties: false
required: [id, status]
properties:
  id: { type: string, pattern: "^[a-z0-9-]+$" }
  status: { $ref: "urn:factory:demo:Status:1" }
  note: { type: string, maxLength: 100 }
`,
    );
    writeFileSync(
      join(dir, "schemas", "demo", "DraftNote.schema.yaml"),
      `$schema: https://json-schema.org/draft/2020-12/schema
$id: urn:factory:demo:DraftNote:1
$comment: "lifecycle: draft. Unreferenced draft shape."
title: DraftNote
description: An unreferenced draft shape.
type: object
additionalProperties: false
required: [text]
properties:
  text: { type: string, maxLength: 100 }
`,
    );
    writeFileSync(
      join(dir, "schemas", "demo", "DraftInput.schema.yaml"),
      `$schema: https://json-schema.org/draft/2020-12/schema
$id: urn:factory:demo:DraftInput:1
$comment: "lifecycle: draft. Used as input of a published activity."
title: DraftInput
description: A draft-commented schema bound to a published declaration.
type: object
additionalProperties: false
required: [from, provider, inputDigest]
properties:
  from: { type: string, enum: [observed, reconciling] }
  provider: { type: string, pattern: "^[a-z][a-z0-9_-]{0,63}$" }
  inputDigest: { $ref: "urn:factory:common:Digest:1", x-factory-digest: canonical }
`,
    );
    writeFileSync(
      join(dir, "schemas", "demo", "DemoEventData.schema.yaml"),
      `$schema: https://json-schema.org/draft/2020-12/schema
$id: urn:factory:demo:DemoEventData:1
title: DemoEventData
description: Payload of demo.item_updated.v1.
type: object
additionalProperties: false
required: [id]
properties:
  id: { type: string, pattern: "^[a-z0-9-]+$" }
`,
    );

    writeFileSync(join(dir, "fixtures", "valid", "demo", "Status", "open.json"), JSON.stringify({ value: "open" }));
    writeFileSync(
      join(dir, "fixtures", "valid", "demo", "Item", "base.json"),
      JSON.stringify({ value: { id: "item-1", status: "open", note: "hello" } }),
    );
    writeFileSync(
      join(dir, "fixtures", "valid", "demo", "DraftNote", "base.json"),
      JSON.stringify({ value: { text: "draft" } }),
    );
    writeFileSync(
      join(dir, "fixtures", "valid", "demo", "DraftInput", "base.json"),
      JSON.stringify({
        value: {
          from: "observed",
          provider: "acme",
          inputDigest: "sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
        },
      }),
    );
    writeFileSync(
      join(dir, "fixtures", "valid", "demo", "DemoEventData", "base.json"),
      JSON.stringify({ value: { id: "item-1" } }),
    );

    const lifecycle = options.initialLifecycle ?? "published";
    writeFileSync(
      join(dir, "temporal", "activities", "demo.getItem.v1.yaml"),
      `id: demo.getItem.v1
kind: activity
execution: control
owner: demo
callers: [demo.Worker]
input: urn:factory:demo:Item:1
output: urn:factory:demo:Status:1
identity: stepKey
authority: none
evidence: []
failures: []
lifecycle: ${lifecycle}
version: 1.0.0
semantics: "open means active; closed means finished"
`,
    );
    writeFileSync(
      join(dir, "temporal", "activities", "demo.probe.v1.yaml"),
      `id: demo.probe.v1
kind: activity
execution: control
owner: demo
callers: [demo.Worker]
input: urn:factory:demo:DraftInput:1
output: urn:factory:demo:Status:1
identity: none
authority: none
evidence: []
failures: []
lifecycle: ${lifecycle}
version: 1.0.0
`,
    );
    writeFileSync(
      join(dir, "events", "events.yaml"),
      `events:
  - type: factory.demo.item_updated.v1
    version: 1.0.0
    summary: A demo item changed.
    data: urn:factory:demo:DemoEventData:1
    aggregate: demo
    producer: demo
    consumers: [gateway]
`,
    );

    const itemSchema = {
      type: "object",
      additionalProperties: false,
      required: ["id", "status"],
      properties: {
        id: { type: "string" },
        status: { type: "string", enum: ["open", "closed"] },
        note: { type: "string" },
      },
    };
    const pubPaths = {
      "/v1/items": {
        post: {
          operationId: "CreateItem",
          requestBody: {
            required: true,
            content: { "application/json": { schema: { $ref: "#/components/schemas/Req" } } },
          },
          responses: {
            "200": {
              description: "OK",
              content: { "application/json": { schema: { $ref: "#/components/schemas/Res" } } },
            },
          },
        },
      },
    };
    writeFileSync(
      join(dir, "documents", "openapi.public.v1.json"),
      minimalOas("Public", pubPaths, { Req: itemSchema, Res: itemSchema }),
    );
    writeFileSync(join(dir, "documents", "openapi.instance.v1.json"), minimalOas("Instance"));

    if (options.commitBaseline !== false) {
      const baseRes = run(["baseline", "--root", dir]);
      expect(baseRes.code, `baseline failed: ${baseRes.out}\n${baseRes.err}`).toBe(0);
    }
    commitAll(dir, "base", options.monorepo ? "packages/contracts/" : "");

    body({ dir, stub, logFile });
  } finally {
    forget(dir);
    rmSync(outer, { recursive: true, force: true });
  }
}

export function checkClosedObjectChanges(checkReal?: (root: string) => void) {
  withMiniRepo(
    ({ dir, stub }) => {
      const item = join(dir, "schemas", "demo", "Item.schema.yaml");
      const original = readFileSync(item, "utf8");
      const req = join(dir, "schemas", "demo", "Req.schema.yaml");
      const reqSchema = original.replaceAll("Item", "Req");
      writeFileSync(req, reqSchema);
      const toolReq = join(dir, "schemas", "demo", "ToolReq.schema.yaml");
      const toolSchema = reqSchema.replaceAll("Req", "ToolReq");
      writeFileSync(toolReq, toolSchema);
      writeFileSync(
        join(dir, "documents", "mcp-catalogue.v1.json"),
        JSON.stringify({
          tools: [
            {
              name: "lookup",
              inputSchemaId: "urn:factory:demo:ToolReq:1",
              outputSchemaId: "urn:factory:demo:Status:1",
            },
            {
              name: "record",
              inputSchemaId: "urn:factory:demo:DemoEventData:1",
              outputSchemaId: "urn:factory:demo:Status:1",
            },
          ],
        }),
      );
      const document = join(dir, "documents", "openapi.public.v1.json");
      writeFileSync(
        document,
        readFileSync(document, "utf8").replaceAll('"Req"', '"Req_v1"').replace('/Req"', '/Req_v1"'),
      );
      const publishedHttp: {
        paths: { "/v1/items": { post: Record<string, JsonObject> } };
        components: { schemas: Record<string, JsonObject> };
      } = JSON.parse(readFileSync(document, "utf8"));
      const operation = publishedHttp.paths["/v1/items"].post;
      operation["x-factory-result"] = {
        $ref: "#/components/schemas/DemoEventData_v1",
        properties: { id: { maxLength: 20 } },
      };
      publishedHttp.components.schemas.DemoEventData_v1 = {
        type: "object",
        additionalProperties: false,
        properties: { id: { type: "string" } },
      };
      writeFileSync(document, JSON.stringify(publishedHttp));
      const variant = (tag: string) => `        - type: object
          additionalProperties: false
          required: [variant]
          properties:
            variant: { const: ${tag} }
            ${tag}: { type: string }
`;
      const details = `  details:
    type: array
    items:
      type: object
      discriminator: { propertyName: variant }
      oneOf:
`;
      const text = variant("text");
      const link = variant("link");
      writeFileSync(item, original + details + text + link);
      const baseline = run(["baseline", "--root", dir]);
      expect(baseline.code, baseline.err).toBe(0);
      commitAll(dir, "publish item details");

      const check = () => run(["compat", "--root", dir, "--base", "HEAD", "--oasdiff", stub, "--json"]);
      writeFileSync(item, original + details + link + text);
      const activity = join(dir, "temporal", "activities", "demo.getItem.v1.yaml");
      writeFileSync(activity, readFileSync(activity, "utf8").replace("version: 1.0.0", "version: 1.1.0"));
      writeFileSync(req, `${reqSchema}  extra: { type: string }\n`);
      writeFileSync(toolReq, `${toolSchema}  extra: { type: string }\n`);
      const fixtureDir = join(dir, "fixtures", "valid", "demo", "Req");
      mkdirSync(fixtureDir);
      writeFileSync(
        join(fixtureDir, "extra.json"),
        JSON.stringify({ value: { id: "item-1", status: "open", extra: "yes" } }),
      );
      const http: {
        components: { schemas: Record<"Req_v1" | "Res" | "DemoEventData_v1", { properties: Record<string, unknown> }> };
      } = JSON.parse(readFileSync(document, "utf8"));
      http.components.schemas.Req_v1.properties.extra = { type: "string" };
      writeFileSync(document, JSON.stringify(http));
      expect(check().findings).toStrictEqual([]);
      checkReal?.(dir);

      writeFileSync(
        item,
        `${original}  extra: { type: string }\n${details}${link}${text}            summary: { type: string }\n`,
      );
      const event = join(dir, "schemas", "demo", "DemoEventData.schema.yaml");
      writeFileSync(event, `${readFileSync(event, "utf8")}  extra: { type: string }\n`);
      http.components.schemas.Res.properties.extra = { type: "string" };
      http.components.schemas.DemoEventData_v1.properties.extra = { type: "string" };
      writeFileSync(document, JSON.stringify(http));
      const r = check();
      expect(r.code, JSON.stringify(r.findings)).toBe(1);
      expect(
        r.findings.filter((f) => f.rule === "closed-object-field-added").map(({ file, what }) => [file, what]),
      ).toStrictEqual([
        ["schemas/demo/DemoEventData.schema.yaml", "urn:factory:demo:DemoEventData:1 adds /properties/extra"],
        ["schemas/demo/Item.schema.yaml", "urn:factory:demo:Item:1 adds /properties/extra"],
        [
          "schemas/demo/Item.schema.yaml",
          "urn:factory:demo:Item:1 adds /properties/details/items/oneOf/variant=text/properties/summary",
        ],
        ["http/operations.yaml", "POST /v1/items 200 application/json #/components/schemas/Res adds /properties/extra"],
      ]);
      expect(r.findings.find((f) => f.rule === "closed-object-field-added")?.fix ?? "").toMatch(
        /old closed validators reject unknown fields.*new major version.*new contract or route/,
      );
      if (r.findings.some((f) => f.rule.startsWith("directional-"))) expect.unreachable(JSON.stringify(r.findings));
    },
    { commitBaseline: false },
  );
}

// Black-box tests for `contracts baseline` and `contracts compat` through the contracts CLI.
// Uses real git repositories so compat always reads the trusted baseline from `--base` via git.

import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { JsonObject } from "../scripts/schemas.ts";
import { digest } from "../src/digest.ts";

const PACKAGE = resolve(import.meta.dirname, "..");
const CLI = join(PACKAGE, "scripts", "cli.ts");
const OASDIFF_BIN = process.env.OASDIFF_BIN;
const SKIP_REAL_OASDIFF = OASDIFF_BIN || process.env.CI ? false : "OASDIFF_BIN environment variable is not set";

interface CliFinding {
  readonly check: string;
  readonly rule: string;
  readonly file: string;
  readonly what: string;
  readonly fix: string;
}

function run(args: readonly string[]) {
  const r = spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8" });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

function compatJson(args: readonly string[]): {
  readonly code: number | null;
  readonly findings: readonly CliFinding[];
  readonly err: string;
} {
  const r = run(["compat", ...args, "--json"]);
  const parsed: { findings: CliFinding[] } = JSON.parse(r.out);
  return { code: r.code, findings: parsed.findings, err: r.err };
}

function git(dir: string, args: readonly string[]): void {
  const r = spawnSync("git", ["-C", dir, ...args], { encoding: "utf8" });
  expect(r.status, `git ${args.join(" ")} failed: ${r.stderr}`).toBe(0);
}

function initGitRepo(dir: string): void {
  git(dir, ["init"]);
  git(dir, ["config", "user.email", "test@example.com"]);
  git(dir, ["config", "user.name", "Test"]);
  git(dir, ["config", "commit.gpgsign", "false"]);
}

function commitAll(dir: string, msg: string): void {
  git(dir, ["add", "-A"]);
  git(dir, ["commit", "--no-verify", "-m", msg]);
}

function writeOasdiffStub(dir: string, logFile: string, probeStatus = 0): string {
  const script = join(dir, "oasdiff-stub.mjs");
  writeFileSync(
    script,
    `#!/usr/bin/env node
import { appendFileSync } from "node:fs";
if (process.argv[2] === "--version") { process.stdout.write("oasdiff version 1.46.0\\n"); process.exit(${probeStatus}); }
appendFileSync(${JSON.stringify(logFile)}, JSON.stringify(process.argv.slice(2)) + "\\n");
`,
  );
  chmodSync(script, 0o755);
  return script;
}

function minimalOas(title: string, paths: Record<string, unknown> = {}, schemas: Record<string, unknown> = {}): string {
  return JSON.stringify({
    openapi: "3.1.0",
    info: { title, version: "1.0.0" },
    paths,
    components: { schemas },
  });
}

/** Builds a minimal git-tracked contracts tree with schemas, declarations, events and HTTP docs. */
function withMiniRepo(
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

    initGitRepo(repo);
    if (options.commitBaseline !== false) {
      const baseRes = run(["baseline", "--root", dir]);
      expect(baseRes.code, `baseline failed: ${baseRes.out}\n${baseRes.err}`).toBe(0);
    }
    commitAll(dir, "base");

    body({ dir, stub, logFile });
  } finally {
    rmSync(outer, { recursive: true, force: true });
  }
}

test("monorepo compares all three documents and catches a demotion against HEAD^1", () => {
  withMiniRepo(
    ({ dir, stub, logFile }) => {
      const p = join(dir, "temporal", "activities", "demo.getItem.v1.yaml");
      writeFileSync(p, readFileSync(p, "utf8").replace("lifecycle: published", "lifecycle: draft"));
      commitAll(dir, "demote");
      const r = compatJson(["--root", dir, "--base", "HEAD^1", "--oasdiff", stub]);
      expect(r.code, r.err).toBe(1);
      if (!r.findings.some((f) => f.rule === "invalid-lifecycle-transition")) expect.unreachable();
      if (readFileSync(logFile, "utf8").trim().split("\n").length !== 3) expect.unreachable();
    },
    { monorepo: true },
  );
});

for (const [label, bin] of [
  ["failed", "/usr/bin/false"],
  ["nonzero exit with correct version", undefined],
  ["empty", "/usr/bin/true"],
  ["wrong version", process.execPath],
] as const) {
  test(`first baseline rejects oasdiff probe (${label})`, () => {
    withMiniRepo(
      ({ dir }) => {
        const probe = bin ?? writeOasdiffStub(dir, join(dir, "log"), 1);
        const r = compatJson(["--root", dir, "--base", "HEAD", "--oasdiff", probe]);
        expect(r.code, r.err).toBe(1);
        if (!r.findings.some((f) => f.rule === "unavailable")) expect.unreachable();
      },
      { commitBaseline: false },
    );
  });
}

test("first baseline requires complete generated output", () => {
  withMiniRepo(
    ({ dir, stub }) => {
      const check = () => compatJson(["--root", dir, "--base", "HEAD", "--oasdiff", stub]);
      if (check().code !== 1) expect.unreachable();
      if (run(["baseline", "--root", dir]).code !== 0) expect.unreachable();
      writeFileSync(join(dir, "published", "compat", "v1", "openapi.compat.v1.json"), "{}");
      if (check().code !== 1) expect.unreachable();
    },
    { commitBaseline: false },
  );
});

// Why: a missing oasdiff binary must fail closed as unavailable rather than silently passing.
test("compat reports unavailable and exits 1 when oasdiff cannot run", () => {
  withMiniRepo(({ dir }) => {
    const r = compatJson(["--root", dir, "--base", "HEAD", "--oasdiff", "/nonexistent/oasdiff-binary"]);
    if (r.code !== 1) expect.unreachable();
    if (!r.findings.some((f) => f.check === "compat" && f.rule === "unavailable")) expect.unreachable();
  });
});

// Why: an unreadable base ref or non-git tree must fail closed as unavailable, never silently pass.
test("compat reports unavailable when the base ref cannot be read via git", () => {
  withMiniRepo(({ dir, stub }) => {
    const r = compatJson(["--root", dir, "--base", "refs/heads/does-not-exist", "--oasdiff", stub]);
    if (r.code !== 1) expect.unreachable();
    if (!r.findings.some((f) => f.check === "compat" && f.rule === "unavailable")) expect.unreachable();
  });
});

// Why: the first PR introducing baselines has no non-bootstrap baseline on the base branch; compat
// must report "first baseline" and pass rather than blocking bootstrap.
test("compat reports first baseline and passes when the base ref has no baseline", () => {
  withMiniRepo(
    ({ dir, stub }) => {
      const baseRes = run(["baseline", "--root", dir]);
      expect(baseRes.code, baseRes.err).toBe(0);

      const text = run(["compat", "--root", dir, "--base", "HEAD", "--oasdiff", stub]);
      expect(text.code, text.err).toBe(0);
      expect(text.out).toMatch(/first baseline/i);

      const json = compatJson(["--root", dir, "--base", "HEAD", "--oasdiff", stub]);
      if (json.code !== 0) expect.unreachable();
      expect(json.findings).toStrictEqual([]);
      expect(json.err).toMatch(/first baseline/i);
    },
    { commitBaseline: false },
  );
});

// Why: removing a field and regenerating published/ baselines must still fail because compat reads
// the trusted baseline from git and rejects edits to existing base-branch baseline files.
test("compat reads baseline from git so regenerating published/ cannot hide a breaking change", () => {
  withMiniRepo(({ dir, stub }) => {
    const itemPath = join(dir, "schemas", "demo", "Item.schema.yaml");
    writeFileSync(itemPath, readFileSync(itemPath, "utf8").replace(/ {2}note:.*\n/, ""));
    writeFileSync(
      join(dir, "fixtures", "valid", "demo", "Item", "base.json"),
      JSON.stringify({ value: { id: "item-1", status: "open" } }),
    );
    rmSync(join(dir, "published"), { recursive: true });
    const regen = run(["baseline", "--root", dir]);
    expect(regen.code, regen.err).toBe(0);

    const r = compatJson(["--root", dir, "--base", "HEAD", "--oasdiff", stub]);
    if (r.code !== 1) expect.unreachable();
    if (!r.findings.some((f) => f.rule === "baseline-modified")) expect.unreachable(JSON.stringify(r.findings));
    if (!r.findings.some((f) => f.rule === "directional-old-to-new")) expect.unreachable(JSON.stringify(r.findings));
  });
});

// Why: one published list was opened on purpose. The exception must not excuse any other change, even beside it.
test("only the provider of a model profile may turn from a list into an ID", () => {
  withMiniRepo(({ dir, stub }) => {
    const activity = join(dir, "temporal", "activities", "demo.getItem.v1.yaml");
    const edit = (from: string, to: string) =>
      writeFileSync(activity, readFileSync(activity, "utf8").replace(from, to));
    const list = "{ type: string, enum: [claude, codex, agy] }";
    const id = '{ type: string, pattern: "^[a-z][a-z0-9_-]{0,63}$" }';
    const schema = (family: string, name: string, provider: string, model: string) => {
      mkdirSync(join(dir, "schemas", family), { recursive: true });
      writeFileSync(
        join(dir, "schemas", family, `${name}.schema.yaml`),
        `$schema: https://json-schema.org/draft/2020-12/schema
$id: urn:factory:${family}:${name}:1
title: ${name}
description: A model profile.
type: object
additionalProperties: false
required: [provider]
properties:
  provider: ${provider}
  model: ${model}
  effort: { type: string }
  modelClass: { type: string }
`,
      );
    };
    const write = (provider: string, model: string, elsewhere: string) => {
      schema("settings", "SettingsPatch", provider, model);
      schema("demo", "Profile", elsewhere, "{ type: string }");
    };
    const rules = () => {
      const { findings } = compatJson(["--root", dir, "--base", "HEAD", "--oasdiff", stub]);
      return [...new Set(findings.map(({ rule }) => rule))];
    };
    const publish = () => expect(run(["baseline", "--root", dir]).code).toBe(0);
    write(list, list, list);
    edit("output: urn:factory:demo:Status:1", "output: urn:factory:settings:SettingsPatch:1");
    rmSync(join(dir, "published"), { recursive: true });
    publish();
    commitAll(dir, "publish a profile");

    write(id, list, list);
    publish();
    expect(rules()).toStrictEqual(["version-bump-required"]);
    edit("version: 1.0.0", "version: 1.1.0");
    expect(rules()).toStrictEqual([]);
    commitAll(dir, "open the provider");
    expect(rules()).toStrictEqual([]);

    write(id, id, id);
    publish();
    const published = readFileSync(join(dir, "published", "compat", "v1", "openapi.compat.v1.json"), "utf8");
    if (JSON.stringify(JSON.parse(published)).split('"enum":["claude","codex","agy"]').length - 1 !== 2)
      expect.unreachable();
  });
});

// Why: old validators reject extra fields even when the new fixtures never use them.
test("compat rejects new fields in published closed objects independently of oasdiff and fixtures", () => {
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

      const check = () => compatJson(["--root", dir, "--base", "HEAD", "--oasdiff", stub]);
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
      if (OASDIFF_BIN)
        expect(compatJson(["--root", dir, "--base", "HEAD", "--oasdiff", OASDIFF_BIN]).findings).toStrictEqual([]);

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
});

// Why: an answer that may grow is worth its marker only if a new field passes, and only as long as nothing that a client
// or an earlier factory relies on changes with it. oasdiff alone judges removed fields and changed types.
for (const [label, rule, needsOasdiff, edit] of [
  ["a new optional field", undefined, false, (text: string) => `${text}  extra: { type: string }\n`],
  [
    "a new required field",
    "open-object-field-required",
    false,
    (text: string) => `${text.replace("required: [", "required: [extra, ")}  extra: { type: string }\n`,
  ],
  [
    "a field that becomes required",
    "open-object-field-required",
    false,
    (text: string) => text.replace("required: [", "required: [note, "),
  ],
  ["a removed field", "breaking", true, (text: string) => text.replace(/ {2}note:.*\n/, "")],
  ["a changed type", "breaking", true, (text: string) => text.replace(/ {2}note:.*\n/, "  note: { type: boolean }\n")],
] as const) {
  test.skipIf(Boolean(needsOasdiff && SKIP_REAL_OASDIFF))(`an answer that may grow: ${label}`, () => {
    withMiniRepo(
      ({ dir, stub }) => {
        const item = join(dir, "schemas", "demo", "Item.schema.yaml");
        const open = readFileSync(item, "utf8").replace("additionalProperties: false", "x-factory-open: true");
        writeFileSync(item, open);
        if (run(["baseline", "--root", dir]).code !== 0) expect.unreachable();
        commitAll(dir, "publish an item that may grow");
        const changed = edit(open);
        expect(changed).not.toBe(open);
        writeFileSync(item, changed);
        const activity = join(dir, "temporal", "activities", "demo.getItem.v1.yaml");
        writeFileSync(activity, readFileSync(activity, "utf8").replace("version: 1.0.0", "version: 1.1.0"));
        if (run(["baseline", "--root", dir]).code !== 0) expect.unreachable();
        const { findings } = compatJson(["--root", dir, "--base", "HEAD", "--oasdiff", OASDIFF_BIN ?? stub]);
        if (rule === undefined) expect(findings).toStrictEqual([]);
        else if (!findings.some((finding) => finding.rule === rule)) expect.unreachable(JSON.stringify(findings));
      },
      { commitBaseline: false },
    );
  });
}

// Why: a field that a client reads since the second version is as much of a promise as one of the first.
for (const [label, rule, edit] of [
  ["removed", "breaking", (text: string) => text.replace(/ {2}extra:.*\n/, "")],
  ["of another type", "breaking", (text: string) => text.replace(/extra:.*/, "extra: { type: boolean }")],
  [
    "given a field of its own",
    "closed-object-field-added",
    (text: string) => text.replace("{ a: {", "{ b: { type: string }, a: {"),
  ],
  ["unchanged", undefined, (text: string) => text],
] as const) {
  test.skipIf(Boolean(rule === "breaking" && SKIP_REAL_OASDIFF))(
    `a field that a growing answer gained is then ${label}`,
    () => {
      withMiniRepo(
        ({ dir, stub }) => {
          const item = join(dir, "schemas", "demo", "Item.schema.yaml");
          const activity = join(dir, "temporal", "activities", "demo.getItem.v1.yaml");
          const judge = () => compatJson(["--root", dir, "--base", "HEAD", "--oasdiff", OASDIFF_BIN ?? stub]).findings;
          const publish = (text: string, version: string) => {
            writeFileSync(item, text);
            writeFileSync(activity, readFileSync(activity, "utf8").replace(/version: 1\.\d\.0/, `version: ${version}`));
            if (run(["baseline", "--root", dir]).code !== 0) expect.unreachable();
          };
          const open = readFileSync(item, "utf8").replace("additionalProperties: false", "x-factory-open: true");
          publish(open, "1.0.0");
          commitAll(dir, "publish an item that may grow");
          const extra = "{ type: object, additionalProperties: false, properties: { a: { type: string } } }";
          const second = `${open}  extra: ${extra}\n`;
          writeFileSync(item, second);
          if (!judge().some((finding) => finding.rule === "baseline-modified"))
            expect.unreachable("the new field has to be published");
          publish(second, "1.1.0");
          expect(judge()).toStrictEqual([]);
          commitAll(dir, "publish the new field");
          publish(edit(second), rule ? "1.2.0" : "1.1.0");
          const findings = judge();
          if (rule === undefined) expect(findings).toStrictEqual([]);
          else if (!findings.some((finding) => finding.rule === rule)) expect.unreachable(JSON.stringify(findings));
        },
        { commitBaseline: false },
      );
    },
  );
}

test("compat checks the authored target when a response field switches references", () => {
  withMiniRepo(
    ({ dir, stub }) => {
      const path = (name: string) => join(dir, "schemas", "demo", `${name}.schema.yaml`);
      const draft = readFileSync(path("DraftNote"), "utf8");
      const original = readFileSync(path("Item"), "utf8");
      const item = (name: string) => `${original}  child: { $ref: "urn:factory:demo:${name}:1" }\n`;
      writeFileSync(path("Item"), item("DraftNote"));
      if (run(["baseline", "--root", dir]).code !== 0) expect.unreachable();
      commitAll(dir, "publish item child");
      writeFileSync(path("DraftReply"), `${draft.replaceAll("DraftNote", "DraftReply")}  extra: { type: string }\n`);
      writeFileSync(path("Item"), item("DraftReply"));
      const { findings } = compatJson(["--root", dir, "--base", "HEAD", "--oasdiff", stub]);
      if (
        !findings.some(
          ({ rule, file, what }) =>
            rule === "closed-object-field-added" &&
            file === "schemas/demo/Item.schema.yaml" &&
            what.endsWith("/properties/child/properties/extra"),
        )
      )
        expect.unreachable(JSON.stringify(findings));
    },
    { commitBaseline: false },
  );
});

test("compat compares the schemas served by each HTTP operation", () => {
  withMiniRepo(
    ({ dir, stub }) => {
      const file = join(dir, "documents", "openapi.public.v1.json");
      const str = { type: "string" };
      const closed = (properties: JsonObject): JsonObject => ({
        type: "object",
        additionalProperties: false,
        properties,
      });
      const simple = closed({ name: str });
      const extra = closed({ name: str, extra: str });
      const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
      const tag = (kind: string, schema: JsonObject) => closed({ kind: { const: kind }, data: schema });
      const tagged = (oneOf: readonly JsonObject[]) => ({ discriminator: { propertyName: "kind" }, oneOf });
      const conditional = (properties: JsonObject) => ({
        ...simple,
        if: { required: ["name"] },
        // biome-ignore lint/suspicious/noThenProperty: JSON Schema conditional keyword.
        then: { properties },
      });
      const base: Record<string, JsonObject> = {
        switched: ref("Old"),
        inline: ref("Old"),
        sibling: ref("Old"),
        combined: { allOf: [simple] },
        conditional: conditional({ name: str }),
        dependent: { ...simple, dependentSchemas: { name: { properties: { name: str } } } },
        alternate: { anyOf: [simple] },
        tuple: { prefixItems: [simple] },
        local: { $ref: "#/components/schemas/Local/$defs/old" },
        recursive: ref("Recursive"),
        opening: simple,
        allowing: closed({ name: str }),
        addingPattern: simple,
        tagged: tagged([tag("text", simple), tag("link", closed({ url: str }))]),
        map: { additionalProperties: false, patternProperties: { "^x": simple } },
      };
      const next: Record<string, JsonObject> = {
        switched: ref("New"),
        inline: extra,
        sibling: { ...ref("Old"), properties: { extra: str } },
        combined: { allOf: [simple, { properties: { extra: str } }] },
        conditional: conditional({ name: str, extra: str }),
        dependent: { ...simple, dependentSchemas: { name: { properties: { extra: str } } } },
        alternate: { anyOf: [extra] },
        tuple: { prefixItems: [extra] },
        local: { $ref: "#/components/schemas/Local/$defs/new" },
        recursive: ref("Recursive"),
        opening: { type: "object", properties: { name: str } },
        allowing: { type: "object", additionalProperties: true, properties: { name: str } },
        addingPattern: { ...simple, patternProperties: { "^x": str } },
        tagged: tagged([tag("link", closed({ url: str })), tag("text", extra)]),
        map: { additionalProperties: false, patternProperties: { "^y": extra } },
      };
      const content = (schema: JsonObject, type = "application/json") => ({
        description: "OK",
        content: { [type]: { schema } },
      });
      const write = (current: boolean) => {
        const responses = Object.fromEntries(
          Object.entries(current ? next : base).map(([name, schema]) => [
            `/v1/${name}`,
            { get: { responses: { "200": content(schema) } } },
          ]),
        );
        const paths = {
          ...responses,
          "/v1/command": {
            post: {
              requestBody: content(current ? simple : { type: "object", properties: { name: str } }),
              "x-factory-result": current ? extra : simple,
              responses: {
                "200": content(current ? simple : { type: "object", properties: { name: str } }),
                "409": content({ anyOf: [current ? extra : simple] }, "application/problem+json"),
              },
            },
          },
          "/v1/widen": {
            post: {
              requestBody: content(current ? { type: "object" } : simple),
              responses: { "200": { description: "OK" } },
            },
          },
          "/v1/draft": {
            get: { "x-factory-lifecycle": "draft", responses: { "200": content(current ? extra : simple) } },
          },
        };
        writeFileSync(
          file,
          minimalOas("Public", paths, {
            ...(current ? { New: extra } : {}),
            Old: simple,
            Local: { $defs: { old: simple, new: extra } },
            Recursive: closed({ child: ref("Recursive"), node: current ? extra : simple }),
          }),
        );
      };
      write(false);
      if (run(["baseline", "--root", dir]).code !== 0) expect.unreachable();
      commitAll(dir, "publish HTTP operations");
      write(true);
      // Appending the new component preserves the existing published routes.
      if (run(["baseline", "--root", dir]).code !== 0) expect.unreachable();
      const { findings } = compatJson(["--root", dir, "--base", "HEAD", "--oasdiff", stub]);
      const changes = findings.map(({ what }) => what);
      const expected = [
        ["GET /v1/switched", "/properties/extra"],
        ["GET /v1/inline", "/properties/extra"],
        ["GET /v1/sibling", "/properties/extra"],
        ["GET /v1/combined", "/properties/extra"],
        ["GET /v1/conditional", "/then/properties/extra"],
        ["GET /v1/dependent", "/dependentSchemas/name/properties/extra"],
        ["GET /v1/alternate", "/anyOf/0/properties/extra"],
        ["GET /v1/tuple", "/prefixItems/0/properties/extra"],
        ["GET /v1/local", "/properties/extra"],
        ["GET /v1/recursive", "/properties/node/properties/extra"],
        ["GET /v1/opening", "opens /"],
        ["GET /v1/allowing", "opens /"],
        ["GET /v1/addingPattern", "opens /"],
        ["GET /v1/tagged", "/oneOf/kind=text/properties/data/properties/extra"],
        ["GET /v1/map", "/patternProperties/^y/properties/extra"],
        ["POST /v1/command request", "closes /"],
        ["POST /v1/command result", "/properties/extra"],
        ["POST /v1/command 409 application/problem+json", "/anyOf/0/properties/extra"],
      ] as const;
      const mismatches = expected.filter(
        ([prefix, suffix]) =>
          changes.filter((change) => change.startsWith(prefix) && change.endsWith(suffix)).length !== 1,
      );
      expect(mismatches, JSON.stringify(findings)).toStrictEqual([]);
      expect(findings.length, JSON.stringify(findings)).toBe(18);
    },
    { commitBaseline: false },
  );
});

test("compat reports a missing generated HTTP document", () => {
  withMiniRepo(({ dir, stub, logFile }) => {
    rmSync(join(dir, "documents", "openapi.instance.v1.json"));
    const { code, findings } = compatJson(["--root", dir, "--base", "HEAD", "--oasdiff", stub]);
    if (code !== 1) expect.unreachable();
    expect(findings.map(({ rule, file }) => [rule, file])).toStrictEqual([
      ["missing-document", "documents/openapi.instance.v1.json"],
    ]);
    expect(existsSync(logFile)).toBe(false);
  });
});

// Why: deleting a baseline HTTP doc or family manifest in the working tree must fail both baseline
// immutability and the actual comparison against the git base.
test("compat rejects deleted working-tree baselines and tampered base digests", () => {
  withMiniRepo(({ dir, stub }) => {
    rmSync(join(dir, "published", "http", "v1", "openapi.public.v1.json"));
    rmSync(join(dir, "published", "baseline.json"));

    const r = compatJson(["--root", dir, "--base", "HEAD", "--oasdiff", stub]);
    if (r.code !== 1) expect.unreachable();
    if (!r.findings.some((f) => f.rule === "baseline-modified" && f.file.includes("openapi.public.v1.json")))
      expect.unreachable(JSON.stringify(r.findings));
    if (!r.findings.some((f) => f.rule === "baseline-modified" && f.file.includes("baseline.json")))
      expect.unreachable(JSON.stringify(r.findings));
  });

  withMiniRepo(({ dir, stub }) => {
    const bPath = join(dir, "published", "baseline.json");
    const b: { families: Record<string, { schemas: Record<string, { digest: string }> }> } = JSON.parse(
      readFileSync(bPath, "utf8"),
    );
    for (const fam of Object.values(b.families)) {
      for (const entry of Object.values(fam.schemas)) {
        entry.digest = "sha256:0000000000000000000000000000000000000000000000000000000000000000";
      }
    }
    writeFileSync(bPath, JSON.stringify(b, null, 2));
    commitAll(dir, "tampered base");

    const r = compatJson(["--root", dir, "--base", "HEAD", "--oasdiff", stub]);
    if (r.code !== 1) expect.unreachable();
    if (!r.findings.some((f) => f.rule === "baseline-invalid")) expect.unreachable(JSON.stringify(r.findings));
  });
});

// Why: a truly unreferenced draft schema may change freely, whereas a draft-commented schema bound
// to a published declaration is part of the published wire surface and must be checked.
test("unreferenced draft schemas are free to change, but draft inputs of published declarations are checked", () => {
  withMiniRepo(({ dir, stub }) => {
    writeFileSync(
      join(dir, "schemas", "demo", "DraftNote.schema.yaml"),
      `$schema: https://json-schema.org/draft/2020-12/schema
$id: urn:factory:demo:DraftNote:1
$comment: "lifecycle: draft. Free to change."
title: DraftNote
description: Changed unreferenced draft shape.
type: object
additionalProperties: false
required: [body]
properties:
  body: { type: string, maxLength: 50 }
`,
    );
    writeFileSync(
      join(dir, "fixtures", "valid", "demo", "DraftNote", "base.json"),
      JSON.stringify({ value: { body: "x" } }),
    );

    const clean = compatJson(["--root", dir, "--base", "HEAD", "--oasdiff", stub]);
    expect(clean.code, JSON.stringify(clean.findings)).toBe(0);

    const inputPath = join(dir, "schemas", "demo", "DraftInput.schema.yaml");
    writeFileSync(
      inputPath,
      readFileSync(inputPath, "utf8").replace("x-factory-digest: canonical", "x-factory-digest: bytes"),
    );

    const digestChanged = compatJson(["--root", dir, "--base", "HEAD", "--oasdiff", stub]);
    if (digestChanged.code !== 1) expect.unreachable();
    if (!digestChanged.findings.some((f) => f.rule === "digest-rule-changed"))
      expect.unreachable(JSON.stringify(digestChanged.findings));
  });
});

test("new published schema needs a generated append and is protected on the next PR", () => {
  withMiniRepo(({ dir, stub }) => {
    writeFileSync(
      join(dir, "schemas", "demo", "Added.schema.yaml"),
      `$schema: https://json-schema.org/draft/2020-12/schema
$id: urn:factory:demo:Added:1
title: Added
description: Purely added shape.
type: object
additionalProperties: false
required: [code]
properties:
  code: { type: string, minLength: 1 }
`,
    );
    mkdirSync(join(dir, "fixtures", "valid", "demo", "Added"), { recursive: true });
    writeFileSync(
      join(dir, "fixtures", "valid", "demo", "Added", "one.json"),
      JSON.stringify({ value: { code: "ok" } }),
    );

    const check = () => compatJson(["--root", dir, "--base", "HEAD", "--oasdiff", OASDIFF_BIN ?? stub]);
    const missing = check();
    expect(missing.code, "unbaselined addition passed").toBe(1);
    if (!missing.findings.some((f) => f.rule === "baseline-modified")) expect.unreachable();
    if (run(["baseline", "--root", dir]).code !== 0) expect.unreachable();
    const manifest = join(dir, "published", "baseline.json");
    const good = readFileSync(manifest, "utf8");
    writeFileSync(manifest, good.replace('"ok"', '"forged"'));
    if (check().code !== 1) expect.unreachable();
    writeFileSync(manifest, good);
    expect(check().findings).toStrictEqual([]);
    commitAll(dir, "publish Added");
    rmSync(join(dir, "schemas", "demo", "Added.schema.yaml"));
    if (!check().findings.some((f) => f.rule === "schema-removed" && f.file.includes("Added"))) expect.unreachable();
  });
});

test("publication appends declarations, events and HTTP methods without replacing existing entries", () => {
  withMiniRepo(({ dir, stub }) => {
    const check = () => compatJson(["--root", dir, "--base", "HEAD", "--oasdiff", OASDIFF_BIN ?? stub]);
    const manifest = join(dir, "published", "baseline.json");
    const activity = join(dir, "temporal", "activities", "demo.getItem.v1.yaml");
    const original = readFileSync(activity, "utf8");
    writeFileSync(activity, original.replace("lifecycle: published", "lifecycle: deprecated"));
    writeFileSync(join(dir, "temporal", "activities", "demo.other.v1.yaml"), original.replace("getItem", "other"));
    const events = join(dir, "events", "events.yaml");
    const catalogue = readFileSync(events, "utf8");
    writeFileSync(events, catalogue + catalogue.slice("events:\n".length).replace("item_updated", "item_created"));
    const path = join(dir, "documents", "openapi.public.v1.json");
    const http: { paths: { "/v1/items": { get?: unknown } } } = JSON.parse(readFileSync(path, "utf8"));
    http.paths["/v1/items"].get = { operationId: "ListItems", responses: { "200": { description: "OK" } } };
    writeFileSync(path, JSON.stringify(http));
    const missing = check();
    if (!missing.findings.some((f) => f.file.endsWith("baseline.json"))) expect.unreachable();
    if (!missing.findings.some((f) => f.file.endsWith("openapi.public.v1.json"))) expect.unreachable();
    if (run(["baseline", "--root", dir]).code !== 0) expect.unreachable();
    const doc: {
      families: { "demo/v1": { declarations: { "demo.getItem.v1": { lifecycle: string }; "demo.other.v1": unknown } } };
      events: Record<string, unknown>;
    } = JSON.parse(readFileSync(manifest, "utf8"));
    const declarations = doc.families["demo/v1"].declarations;
    if (declarations["demo.getItem.v1"].lifecycle !== "published") expect.unreachable();
    if (!declarations["demo.other.v1"]) expect.unreachable();
    if (!doc.events["factory.demo.item_created.v1"]) expect.unreachable();
    expect(check().findings).toStrictEqual([]);
    declarations["demo.getItem.v1"].lifecycle = "deprecated";
    writeFileSync(manifest, JSON.stringify(doc));
    if (!check().findings.some((f) => f.rule === "baseline-modified")) expect.unreachable();
  });
});

test("empty or incomplete committed inventory is never a first baseline", () => {
  withMiniRepo(
    ({ dir, stub }) => {
      const manifest = join(dir, "published", "baseline.json");
      const doc: { families: unknown } = JSON.parse(readFileSync(manifest, "utf8"));
      doc.families = {};
      writeFileSync(manifest, JSON.stringify(doc));
      for (const msg of ["empty inventory", "missing manifest"]) {
        if (msg === "missing manifest") rmSync(manifest);
        commitAll(dir, msg);
        const r = compatJson(["--root", dir, "--base", "HEAD", "--oasdiff", stub]);
        if (!r.findings.some((f) => f.rule === "baseline-invalid")) expect.unreachable();
        expect(r.err).not.toMatch(/first baseline/);
      }
    },
    { monorepo: true },
  );
});

// Why: declaration identity, input/output bindings, single-step lifecycle transitions, retirement
// records and per-schema historical fixtures must each fail when violated.
for (const [name, expectedRule, mutate, opts] of [
  [
    "identity changed",
    "identity-changed",
    (dir: string) => {
      const p = join(dir, "temporal", "activities", "demo.getItem.v1.yaml");
      writeFileSync(p, readFileSync(p, "utf8").replace("identity: stepKey", "identity: none"));
    },
    {},
  ],
  [
    "input binding replaced",
    "binding-changed",
    (dir: string) => {
      const p = join(dir, "temporal", "activities", "demo.getItem.v1.yaml");
      writeFileSync(
        p,
        readFileSync(p, "utf8").replace("input: urn:factory:demo:Item:1", "input: urn:factory:demo:DraftInput:1"),
      );
    },
    {},
  ],
  [
    "output binding replaced",
    "binding-changed",
    (dir: string) => {
      const p = join(dir, "temporal", "activities", "demo.getItem.v1.yaml");
      writeFileSync(
        p,
        readFileSync(p, "utf8").replace("output: urn:factory:demo:Status:1", "output: urn:factory:demo:Item:1"),
      );
    },
    {},
  ],
  [
    "published to draft",
    "invalid-lifecycle-transition",
    (dir: string) => {
      const p = join(dir, "temporal", "activities", "demo.getItem.v1.yaml");
      writeFileSync(p, readFileSync(p, "utf8").replace("lifecycle: published", "lifecycle: draft"));
    },
    {},
  ],
  [
    "published directly to retired (skips states)",
    "invalid-lifecycle-transition",
    (dir: string) => {
      const p = join(dir, "temporal", "activities", "demo.getItem.v1.yaml");
      writeFileSync(p, readFileSync(p, "utf8").replace("lifecycle: published", "lifecycle: retired"));
    },
    {},
  ],
  [
    "historical_only to retired without retirement record",
    "retirement-unavailable",
    (dir: string) => {
      const p = join(dir, "temporal", "activities", "demo.getItem.v1.yaml");
      writeFileSync(p, readFileSync(p, "utf8").replace("lifecycle: historical_only", "lifecycle: retired"));
    },
    { initialLifecycle: "historical_only" },
  ],
  [
    "renamed published event",
    "event-removed",
    (dir: string) => {
      const p = join(dir, "events", "events.yaml");
      writeFileSync(p, readFileSync(p, "utf8").replace("factory.demo.item_updated.v1", "factory.demo.item_renamed.v1"));
    },
    {},
  ],
] as const) {
  test(`compat rejects ${name} with ${expectedRule}`, () => {
    withMiniRepo(({ dir, stub }) => {
      mutate(dir);
      const r = compatJson(["--root", dir, "--base", "HEAD", "--oasdiff", stub]);
      expect(r.code, `expected failure for ${name}, got ${JSON.stringify(r.findings)}`).toBe(1);
      if (!r.findings.some((f) => f.rule === expectedRule))
        expect.unreachable(`expected ${expectedRule} in ${JSON.stringify(r.findings)}`);
    }, opts);
  });
}

// Why: historical_only requires retained fixtures for each affected schema specifically, not merely
// one unrelated fixture somewhere in the family.
test("compat rejects historical_only when an affected schema lacks retained fixtures", () => {
  withMiniRepo(
    ({ dir, stub }) => {
      rmSync(join(dir, "fixtures", "valid", "demo", "Item", "base.json"));
      const baseRes = run(["baseline", "--root", dir]);
      expect(baseRes.code, baseRes.err).toBe(0);
      commitAll(dir, "base-no-item-fixture");

      const p = join(dir, "temporal", "activities", "demo.getItem.v1.yaml");
      writeFileSync(p, readFileSync(p, "utf8").replace("lifecycle: deprecated", "lifecycle: historical_only"));

      const r = compatJson(["--root", dir, "--base", "HEAD", "--oasdiff", stub]);
      if (r.code !== 1) expect.unreachable();
      if (!r.findings.some((f) => f.rule === "missing-historical-fixtures" && f.what.includes("Item:1")))
        expect.unreachable(JSON.stringify(r.findings));
    },
    { commitBaseline: false, initialLifecycle: "deprecated" },
  );
});

test("compat accepts a legal single-step lifecycle transition", () => {
  withMiniRepo(({ dir, stub }) => {
    const p = join(dir, "temporal", "activities", "demo.getItem.v1.yaml");
    writeFileSync(p, readFileSync(p, "utf8").replace("lifecycle: published", "lifecycle: deprecated"));
    const r = compatJson(["--root", dir, "--base", "HEAD", "--oasdiff", stub]);
    expect(r.code, JSON.stringify(r.findings)).toBe(0);
  });
});

test("fabricated retirement cannot excuse deletion or clearing the event manifest", () => {
  withMiniRepo(
    ({ dir, stub }) => {
      const p = join(dir, "temporal", "activities", "demo.getItem.v1.yaml");
      rmSync(p);
      const manifest = join(dir, "published", "baseline.json");
      const doc: { events: unknown } = JSON.parse(readFileSync(manifest, "utf8"));
      doc.events = {};
      writeFileSync(manifest, JSON.stringify(doc));
      mkdirSync(join(dir, "retired", "demo"), { recursive: true });
      writeFileSync(
        join(dir, "retired", "demo", "v1.json"),
        JSON.stringify({
          family: "demo",
          major: 1,
          candidateRelease: "rel-1",
          publicWindowCheck: "passed",
          liveConsumers: [],
          historicalRepresentations: [],
          compatibilityEvidenceRefs: ["ev-1"],
          unresolvedDependencies: [],
          decision: "retire",
        }),
      );
      const r = compatJson(["--root", dir, "--base", "HEAD", "--oasdiff", stub]);
      expect(r.code, JSON.stringify(r.findings)).toBe(1);
      if (!r.findings.some((f) => f.rule === "declaration-removed")) expect.unreachable();
      if (!r.findings.some((f) => f.rule === "retirement-unavailable" && /trusted/.test(f.what))) expect.unreachable();
      if (!r.findings.some((f) => f.rule === "baseline-modified")) expect.unreachable();
    },
    { initialLifecycle: "historical_only" },
  );
});

// Why: regenerating baselines must never alter the frozen bootstrap v1 baseline.
test("baseline leaves published/bootstrap/v1 untouched", () => {
  withMiniRepo(({ dir }) => {
    mkdirSync(join(dir, "published", "bootstrap", "v1"), { recursive: true });
    const sentinel = join(dir, "published", "bootstrap", "v1", "sentinel.json");
    writeFileSync(sentinel, '{"keep":true}\n');

    const res = run(["baseline", "--root", dir]);
    expect(res.code, res.err).toBe(0);
    if (!existsSync(sentinel)) expect.unreachable();
    expect(readFileSync(sentinel, "utf8")).toBe('{"keep":true}\n');
  });
});

for (const [label, oldDraft, newDraft, removed, shared, expectCode] of [
  ["old draft changes shape", true, false, false, false, 0],
  ["old draft is removed", true, false, true, false, 0],
  ["published operation is marked draft and changes shape", false, true, false, false, 1],
  ["published operation changes shape", false, false, false, false, 1],
  ["published operation shares a changed schema with a draft", true, true, false, true, 1],
] as const) {
  test.skipIf(Boolean(SKIP_REAL_OASDIFF))(`real oasdiff: ${label}`, () => {
    if (!OASDIFF_BIN) expect.unreachable();
    withMiniRepo(({ dir }) => {
      const rel = "http/v1/openapi.public.v1.json";
      const frozen = join(dir, "published", rel);
      const manifest = join(dir, "published", "baseline.json");
      const current = join(dir, "documents", "openapi.public.v1.json");
      const path = "/v1/items";
      const sharedPath = "/v1/shared";
      const before = JSON.parse(readFileSync(frozen, "utf8"));
      if (shared) {
        before.paths[sharedPath] = { post: { ...before.paths[path].post, operationId: "CreateSharedItem" } };
      }
      if (oldDraft) before.paths[path].post["x-factory-lifecycle"] = "draft";
      writeFileSync(frozen, JSON.stringify(before));
      const baseline = JSON.parse(readFileSync(manifest, "utf8"));
      baseline.files[rel] = digest(before);
      writeFileSync(manifest, JSON.stringify(baseline));
      commitAll(dir, "seed frozen HTTP operations");

      const after = structuredClone(before);
      if (removed) {
        delete after.paths[path];
      } else {
        if (newDraft) after.paths[path].post["x-factory-lifecycle"] = "draft";
        else delete after.paths[path].post["x-factory-lifecycle"];
        delete after.components.schemas.Res.properties.note;
        after.components.schemas.Res.properties.extra = { type: "string" };
      }
      writeFileSync(current, JSON.stringify(after));
      if (run(["baseline", "--root", dir]).code !== 0) expect.unreachable();
      if (oldDraft && !newDraft && !removed) {
        expect(JSON.parse(readFileSync(frozen, "utf8")).paths[path]).toStrictEqual(after.paths[path]);
      }
      const r = compatJson(["--root", dir, "--base", "HEAD", "--oasdiff", OASDIFF_BIN]);
      expect(r.code, JSON.stringify(r.findings)).toBe(expectCode);
      if (expectCode === 1) {
        if (!r.findings.some((f) => f.rule === "breaking")) expect.unreachable(JSON.stringify(r.findings));
        if (
          !r.findings.some(
            (f) => f.what.startsWith(`POST ${shared ? sharedPath : path} 200`) && f.what.endsWith("/properties/extra"),
          )
        )
          expect.unreachable(JSON.stringify(r.findings));
      } else {
        expect(r.findings).toStrictEqual([]);
      }
    });
  });
}

// Why: real oasdiff 1.46.0 must judge request vs response evolution accurately on real OpenAPI 3.1
// documents: optional request fields and new request enum values pass; optional response fields,
// new response enum values and removed fields fail as breaking.
for (const [label, expectCode, editPublicDoc] of [
  [
    "optional field added to request",
    0,
    (doc: { components: { schemas: { Req: { properties: Record<string, unknown> } } } }) => {
      doc.components.schemas.Req.properties.extra = { type: "string" };
    },
  ],
  [
    "optional field added to response",
    1,
    (doc: { components: { schemas: { Res: { properties: Record<string, unknown> } } } }) => {
      doc.components.schemas.Res.properties.extra = { type: "string" };
    },
  ],
  [
    "new enum value in request",
    0,
    (doc: { components: { schemas: { Req: { properties: { status: { enum: string[] } } } } } }) => {
      doc.components.schemas.Req.properties.status.enum.push("paused");
    },
  ],
  [
    "new enum value in response",
    1,
    (doc: { components: { schemas: { Res: { properties: { status: { enum: string[] } } } } } }) => {
      doc.components.schemas.Res.properties.status.enum.push("paused");
    },
  ],
  [
    "removed optional field",
    1,
    (doc: {
      components: {
        schemas: { Req: { properties: Record<string, unknown> }; Res: { properties: Record<string, unknown> } };
      };
    }) => {
      delete doc.components.schemas.Req.properties.note;
      delete doc.components.schemas.Res.properties.note;
    },
  ],
] as const) {
  test.skipIf(Boolean(SKIP_REAL_OASDIFF))(`real oasdiff: ${label}`, () => {
    if (!OASDIFF_BIN) expect.unreachable();
    withMiniRepo(({ dir }) => {
      const pubPath = join(dir, "documents", "openapi.public.v1.json");
      const doc = JSON.parse(readFileSync(pubPath, "utf8"));
      editPublicDoc(doc);
      writeFileSync(pubPath, JSON.stringify(doc, null, 2));

      const r = compatJson(["--root", dir, "--base", "HEAD", "--oasdiff", OASDIFF_BIN]);
      expect(r.code, `${label}: ${JSON.stringify(r.findings)}`).toBe(expectCode);
      if (expectCode === 1) {
        if (!r.findings.some((f) => f.rule === "breaking")) expect.unreachable(JSON.stringify(r.findings));
      }
    });
  });
}

// Why: real oasdiff must catch breaking changes on draft-commented inputs of published activities
// (removing an enum value or tightening a pattern) even when existing valid fixtures still pass.
test.skipIf(Boolean(SKIP_REAL_OASDIFF))(
  "real oasdiff: catches enum removal and pattern tightening on draft inputs of published activities",
  () => {
    if (!OASDIFF_BIN) expect.unreachable();
    withMiniRepo(({ dir }) => {
      const p = join(dir, "schemas", "demo", "DraftInput.schema.yaml");
      writeFileSync(p, readFileSync(p, "utf8").replace("[observed, reconciling]", "[observed]"));
      const r = compatJson(["--root", dir, "--base", "HEAD", "--oasdiff", OASDIFF_BIN]);
      if (r.code !== 1) expect.unreachable();
      if (!r.findings.some((f) => f.rule === "breaking")) expect.unreachable(JSON.stringify(r.findings));
    });

    withMiniRepo(({ dir }) => {
      const p = join(dir, "schemas", "demo", "DraftInput.schema.yaml");
      writeFileSync(p, readFileSync(p, "utf8").replace("^[a-z][a-z0-9_-]{0,63}$", "^[a-z][a-z0-9-]{0,63}$"));
      const r = compatJson(["--root", dir, "--base", "HEAD", "--oasdiff", OASDIFF_BIN]);
      if (r.code !== 1) expect.unreachable();
      if (!r.findings.some((f) => f.rule === "breaking")) expect.unreachable(JSON.stringify(r.findings));
    });
  },
);

// The profile lint and generator, directly and through the contracts CLI, plus the two generator
// steps whose failures no input schema can reach (the ESM rewrite and the bundle).

import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import {
  appendFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import type { ProjectId, TurnSeq } from "@acharapakha/factory-contracts/kernel";
import { type Envelope, type Probe, validateEnvelope, validateProbe } from "../fixtures/generator/generated/index.ts";
import type { Content } from "../fixtures/generator/src/generics.ts";
import { DOCUMENT_SOURCES } from "../scripts/checks.ts";
import { writeDocuments } from "../scripts/documents.ts";
import { bundle, expand, freshness, toEsm, writeGenerated } from "../scripts/generate.ts";
import { isTemplate, profile } from "../scripts/profile.ts";
import { type Authored, isObject, loadSchemas } from "../scripts/schemas.ts";

const PACKAGE = resolve(import.meta.dirname, "..");
const SET = join(PACKAGE, "fixtures", "generator");
const NEGATIVE = join(PACKAGE, "fixtures", "negative", "profile");

const raw = (files: ReadonlyMap<string, string>) => new Map(files);

async function generate(root: string) {
  try {
    await writeGenerated(root, raw);
    writeDocuments(root, DOCUMENT_SOURCES, (text) => text);
    return { code: 0, err: "" };
  } catch (error) {
    return { code: 2, err: String(error) };
  }
}

async function findings(root: string, check: "profile" | "freshness") {
  const found = check === "profile" ? profile(root) : await freshness(root, raw);
  return { code: Number(found.length > 0), rules: found.map((f) => f.rule), files: found.map((f) => f.file) };
}

function generatedFiles(root: string) {
  const dir = join(root, "generated");
  return new Map(
    readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => {
        const path = join(entry.parentPath, entry.name);
        return [relative(dir, path), readFileSync(path, "utf8")];
      }),
  );
}

async function withCopyOfSet(body: (dir: string) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "contracts-set-"));
  try {
    cpSync(SET, dir, { recursive: true });
    await body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** A one-schema root with one declared property, for single-defect checks. */
async function withProperty(property: string, body: (dir: string) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "contracts-one-"));
  try {
    mkdirSync(join(dir, "schemas", "t"), { recursive: true });
    writeFileSync(
      join(dir, "schemas", "t", "Shape.schema.yaml"),
      [
        "$schema: https://json-schema.org/draft/2020-12/schema",
        "$id: urn:factory:t:Shape:1",
        "type: object",
        "additionalProperties: false",
        "required: [p]",
        "properties:",
        `  p: ${property}`,
        "",
      ].join("\n"),
    );
    await body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("generator", () => {
  // Why: the profile lint's acceptance criteria: each allowed-keyword rule (and each load rule) fails its own fixture, alone,
  // so a rule that never fires or fires on its neighbours' fixtures is caught.
  it("each profile rule fails its own fixture and nothing else", () => {
    const dirs = readdirSync(NEGATIVE).sort();
    expect([...new Set(dirs.map((d) => d.split(".")[0]))].sort()).toStrictEqual([
      "annotation-placement",
      "annotation-unknown",
      "brand-pattern",
      "closed-objects",
      "content-free-machine",
      "file-name",
      "format-closed",
      "generic-template",
      "id-matches-path",
      "instant-pattern",
      "integer-bounds",
      "keyword-not-allowed",
      "meta-schema",
      "name-unique",
      "no-exclusive-bounds",
      "no-local-defs",
      "parse",
      "pattern-invalid",
      "ref-alone",
      "ref-unresolved",
      "root-only",
      "tagged-unions-only",
      "type-single",
    ]);
    for (const dir of dirs) {
      const rule = dir.split(".")[0];
      const found = profile(join(NEGATIVE, dir));
      expect<unknown>(
        found.map((f) => [f.check, f.rule]),
        dir,
      ).toStrictEqual([["profile", rule]]);
    }
  });

  it("the profile refuses an unknown digest annotation value on a Digest reference", async () => {
    await withCopyOfSet(async (dir) => {
      const file = "schemas/sample/Envelope.schema.yaml";
      const path = join(dir, file);
      const schema = readFileSync(path, "utf8");
      const invalid = schema.replace("x-factory-digest: bytes", "x-factory-digest: unknown");
      expect(invalid).not.toBe(schema);
      writeFileSync(path, invalid);

      expect(await findings(dir, "profile")).toStrictEqual({
        code: 1,
        rules: ["meta-schema"],
        files: [file],
      });
    });
  });

  describe("with dir", () => {
    const makeFixture = () => mkdtempSync(join(tmpdir(), "contracts-pack-sets-"));
    let dir: Awaited<ReturnType<typeof makeFixture>>;
    let closeFixture: (() => unknown) | undefined;
    beforeEach(() => {
      dir = makeFixture();
      closeFixture = () => rmSync(dir, { recursive: true, force: true });
    });
    afterEach(async () => {
      const close = closeFixture;
      closeFixture = undefined;
      await close?.();
    });

    // Why: a new set must be sorted for pack digests, while ordered arrays must stay ordered.
    it("the generator collects set fields from pack schemas and WorkDefinition", async () => {
      for (const [family, name] of [
        ["packs", "Example"],
        ["work", "WorkDefinition"],
      ] as const) {
        const folder = join(dir, "schemas", family);
        mkdirSync(folder, { recursive: true });
        writeFileSync(
          join(folder, `${name}.schema.yaml`),
          `$schema: https://json-schema.org/draft/2020-12/schema
$id: urn:factory:${family}:${name}:1
title: ${name}
description: Nested set and ordered fields.
type: object
additionalProperties: false
properties:
  ordered:
    type: array
    items:
      type: object
      additionalProperties: false
      properties:
        ${family}Set: { type: array, uniqueItems: true, x-factory-set: true, items: { type: string } }
`,
        );
      }
      const generated = await generate(dir);
      expect(generated.code, generated.err).toBe(0);
      const fields = readFileSync(join(dir, "documents/pack-sets.ts"), "utf8");
      expect(fields).toMatch(/"packsSet"/);
      expect(fields).toMatch(/"workSet"/);
      expect(fields).not.toMatch(/"ordered"/);
    });
  });

  // Why: the wire key pattern is checked at runtime, but callers must not be able to mutate a map.
  it("a declared map generates a readonly record", async () => {
    await withCopyOfSet(async (dir) => {
      const generated = await generate(dir);
      expect(generated.code, generated.err).toBe(0);
      const source = readFileSync(join(dir, "generated/types/sample/Envelope.ts"), "utf8");
      expect(source).toMatch(/labels: Readonly<Record<string, string>>/);
    });
  });

  // Why: a map of free values has no value schema keyword; the generator must type it unknown, not crash.
  it("a map whose value schema is empty generates unknown values", async () => {
    await withProperty(
      '{ type: object, x-factory-map: { key: "^[a-z]+$" }, additionalProperties: {} }',
      async (dir) => {
        const generated = await generate(dir);
        expect(generated.code, generated.err).toBe(0);
        expect(readFileSync(join(dir, "generated/types/t/Shape.ts"), "utf8")).toMatch(
          /p: Readonly<Record<string, unknown>>/,
        );
      },
    );
  });

  // Why: a literal that already pins the value to safe integers needs no range beside it.
  it("typed integer literals that are all safe need no minimum and maximum", async () => {
    for (const property of [
      "{ type: integer, const: 1 }",
      "{ type: integer, enum: [1, 2, 3] }",
      '{ type: [integer, "null"], enum: [1, 2, null] }',
    ]) {
      await withProperty(property, async (dir) => {
        expect(await findings(dir, "profile"), property).toStrictEqual({
          code: 0,
          rules: [],
          files: [],
        });
      });
    }
  });

  // Why: a typed integer literal outside the safe range is still unsafe, range or no range.
  it("a typed integer enum with an unsafe member fails integer-bounds", async () => {
    await withProperty("{ type: integer, enum: [1, 9007199254740992] }", async (dir) => {
      expect((await findings(dir, "profile")).rules).toStrictEqual(["integer-bounds"]);
    });
  });

  // Why: the shared set uses every construct the profile allows; a false positive would block real schemas.
  it("the test schema set passes the profile and its committed output is fresh", async () => {
    expect(await findings(SET, "profile")).toStrictEqual({ code: 0, rules: [], files: [] });
    expect(await findings(SET, "freshness")).toStrictEqual({ code: 0, rules: [], files: [] });
  });

  // Why: the generated validators are the runtime gate; each case is a profile construct the standalone
  // ESM code must still enforce after the rewrite (formats through the package's own src/formats.ts,
  // runtime helpers, discriminator, map keys, generic instances, branded counts).
  it("the generated validators accept the valid fixtures and reject each invalid one", () => {
    const present: Probe = { variant: "present", projectId: "p-1" as ProjectId, tags: ["a", "b"] };
    const valid: Envelope = {
      requestId: "0b6f3c1e-8f0a-4c43-9a8e-2f7d5b1c9e10",
      source: "https://example.org/a",
      channel: "web",
      probe: { variant: "absent", authoritative: true, at: "2026-12-22T10:00:00.000Z" },
      note: null,
      retryAfterMs: 0,
      labels: { "a-b": "€😀" },
      literal: { "x-factory-open": true, enum: ["a"], $ref: "urn:factory:common:Instant:1" },
      body: { value: "2026-12-22T10:00:00.000Z", sensitive: false, schemaId: "urn:factory:common:Instant:1" },
      bodyDigest: `sha256:${"0".repeat(64)}`,
      turn: 3 as TurnSeq,
    };
    expect(validateEnvelope(valid)).toBe(true);
    expect(validateProbe(present)).toBe(true);
    expect(validateProbe({ variant: "none" })).toBe(true);
    expect(validateEnvelope({ ...valid, channel: "sms" }), "an open enum accepts a member it does not know").toBe(true);

    const invalid: [string, unknown, string][] = [
      ["extra field", { ...valid, extra: 1 }, "additionalProperties"],
      [
        "instant spelling",
        { ...valid, probe: { variant: "absent", authoritative: true, at: "2026-12-22T10:00:00Z" } },
        "pattern",
      ],
      ["uuid format", { ...valid, requestId: "not-a-uuid" }, "format"],
      ["uri format", { ...valid, source: "relative/path" }, "format"],
      ["map key pattern", { ...valid, labels: { Upper: "x" } }, "additionalProperties"],
      ["unknown variant", { ...valid, probe: { variant: "other" } }, "discriminator"],
      ["duplicate set entry", { ...valid, probe: { ...present, tags: ["a", "a"] } }, "uniqueItems"],
      ["string too long", { ...valid, probe: { ...present, tags: ["x".repeat(17)] } }, "maxLength"],
      ["absent is not null", { ...valid, source: null }, "type"],
      ["generic argument", { ...valid, body: { ...valid.body, value: "yesterday" } }, "pattern"],
      ["generic instance is closed", { ...valid, body: { ...valid.body, extra: 1 } }, "additionalProperties"],
      ["branded count", { ...valid, turn: -1 }, "minimum"],
      ["literal data is exact", { ...valid, literal: { "x-factory-open": true, enum: ["b"] } }, "const"],
    ];
    for (const [name, data, keyword] of invalid) {
      expect(validateEnvelope(data), name).toBe(false);
      if (!validateEnvelope.errors?.some((e) => e.keyword === keyword))
        expect.unreachable(`${name}: expected a ${keyword} error`);
    }
  });

  // Why: an instance names the shape it carries; if its schemaId could be left out or name another shape,
  // a value encoded in one schema would pass as another. Each case breaks one instance, alone or in an
  // array, and must fail with exactly that error, so the template that has no schemaId of its own gets one.
  it("a generic instance requires its argument's schemaId, alone and inside an array", () => {
    const ID = "urn:factory:common:Instant:1";
    const body: Content<string, typeof ID> = { value: "2026-12-22T10:00:00.000Z", sensitive: false, schemaId: ID };
    const { schemaId: _id, ...noId } = body;
    const other = { ...body, schemaId: "urn:factory:common:Channel:1" };
    const base = { requestId: "0b6f3c1e-8f0a-4c43-9a8e-2f7d5b1c9e10", probe: { variant: "none" }, labels: {} };
    const valid = { ...base, retryAfterMs: 0, body, bodies: [body, body] };
    expect(validateEnvelope(valid)).toBe(true);
    const cases: [unknown, string][] = [
      [{ ...valid, body: noId }, "/body required"],
      [{ ...valid, body: other }, "/body/schemaId const"],
      [{ ...valid, bodies: [body, noId] }, "/bodies/1 required"],
      [{ ...valid, bodies: [other, body] }, "/bodies/0/schemaId const"],
    ];
    for (const [data, error] of cases) {
      expect(validateEnvelope(data), error).toBe(false);
      expect(validateEnvelope.errors?.map((e) => `${e.instancePath} ${e.keyword}`)).toStrictEqual([error]);
    }
  });

  // Why: the pinning must hold for this package's own templates, not only the test set's: an instance
  // whose schemaId could be absent or name another schema would let a payload pass as the wrong shape.
  it("every template of this package publishes instances with a required schemaId pinned to the argument", () => {
    const own = loadSchemas(PACKAGE).schemas;
    const templates = own.filter((s) => isTemplate(s.schema));
    expect(templates.map((s) => s.name).sort()).toStrictEqual([
      "Command",
      "Content",
      "FactEvent",
      "MachineCommand",
      "MachineFactEvent",
    ]);
    const arg = "urn:factory:common:Text:1";
    const user: Authored = {
      file: "schemas/t/User.schema.yaml",
      family: "t",
      name: "User",
      schema: {
        $id: "urn:factory:t:User:1",
        type: "object",
        additionalProperties: false,
        properties: Object.fromEntries(templates.map((s) => [s.name, { "x-factory-generic": { of: s.name, arg } }])),
      },
    };
    const expanded = expand([...own, user]);
    for (const s of templates) {
      const instance = expanded.find((e) => e.name === `${s.name}OfText`)?.schema;
      if (!(isObject(instance) && isObject(instance.properties) && Array.isArray(instance.required)))
        expect.unreachable(s.name);
      const pinned = instance.properties.schemaId;
      expect(isObject(pinned) ? pinned.const : undefined, s.name).toBe(arg);
      if (!instance.required.includes("schemaId")) expect.unreachable(s.name);
    }
  });

  // Why: the Digest type is spelled by hand beside its schema's pattern; if the pattern changes alone,
  // the type would silently describe another wire format, so generation must refuse.
  it("generate refuses a Digest schema whose pattern no longer matches its spelled type", async () => {
    await withCopyOfSet(async (dir) => {
      const file = join(dir, "schemas", "common", "Digest.schema.yaml");
      writeFileSync(file, readFileSync(file, "utf8").replace("^sha256:[0-9a-f]{64}$", "^sha512:[0-9a-f]{128}$"));
      const generated = await generate(dir);
      if (generated.code !== 2) expect.unreachable();
      expect(generated.err).toMatch(/its TS type spells the pattern \^sha256:\[0-9a-f\]\{64\}\$; change both together/);
    });
  });

  // Why: freshness is the CI gate that stops hand edits and forgotten regenerations.
  it("a hand-edited, a missing and a stray generated file each fail freshness; generate repairs them", async () => {
    await withCopyOfSet(async (dir) => {
      appendFileSync(join(dir, "generated", "types", "sample", "Probe.ts"), "// edited by hand\n");
      rmSync(join(dir, "generated", "validators", "common.d.ts"));
      writeFileSync(join(dir, "generated", "stray.ts"), "export {};\n");

      const r = await findings(dir, "freshness");
      if (r.code !== 1) expect.unreachable();
      expect(r.rules.map((rule, i) => `${rule} ${r.files[i]}`)).toStrictEqual([
        "extra generated/stray.ts",
        "stale generated/types/sample/Probe.ts",
        "missing generated/validators/common.d.ts",
      ]);

      const generated = await generate(dir);
      expect(generated.code, generated.err).toBe(0);
      expect((await findings(dir, "freshness")).rules).toStrictEqual([]);
    });
  });

  // Why: freshness compares generator output, so it must not run on schemas the profile rejects.
  it("freshness reports blocked, and generate refuses, while the profile has findings", async () => {
    await withCopyOfSet(async (dir) => {
      cpSync(join(NEGATIVE, "closed-objects", "schemas", "t"), join(dir, "schemas", "t"), { recursive: true });
      expect((await findings(dir, "freshness")).rules).toStrictEqual(["blocked"]);
      const generated = await generate(dir);
      if (generated.code !== 2) expect.unreachable();
      expect(generated.err).toMatch(/the profile has 1 finding/);
    });
  });

  // Why: one family's validator module must not change when another family gains a schema, or
  // unrelated PRs churn each other's generated files; and Finder's dotfiles are not schemas.
  it("adding a schema to one family leaves the other family's validators unchanged; dotfiles are ignored", async () => {
    await withCopyOfSet(async (dir) => {
      writeFileSync(join(dir, "schemas", ".DS_Store"), "");
      writeFileSync(join(dir, "schemas", "sample", ".DS_Store"), "");
      writeFileSync(
        join(dir, "schemas", "common", "Note.schema.yaml"),
        "$schema: https://json-schema.org/draft/2020-12/schema\n$id: urn:factory:common:Note:1\ntype: string\nmaxLength: 8\n",
      );
      const generated = await generate(dir);
      expect(generated.code, generated.err).toBe(0);
      const r = await findings(dir, "freshness");
      expect(r.rules).toStrictEqual([]);
      const before = generatedFiles(SET);
      const after = generatedFiles(dir);
      expect([...before.keys()].filter((file) => !after.has(file))).toStrictEqual([]);
      expect([...after.keys()].filter((file) => !before.has(file)).sort()).toStrictEqual(["types/common/Note.ts"]);
      expect([...before.keys()].filter((file) => before.get(file) !== after.get(file)).sort()).toStrictEqual([
        "index.ts",
        "validators/common.d.ts",
        "validators/common.js",
      ]);
    });
  });

  // Why: freshness must not pass a generated/ that holds something other than generated regular files.
  it("a symlink inside generated/, or a symlinked generated/, fails freshness", async () => {
    await withCopyOfSet(async (dir) => {
      symlinkSync("index.ts", join(dir, "generated", "link.ts"));
      expect((await findings(dir, "freshness")).rules).toStrictEqual(["not-a-file"]);
      rmSync(join(dir, "generated", "link.ts"));
      renameSync(join(dir, "generated"), join(dir, "real"));
      symlinkSync("real", join(dir, "generated"));
      expect((await findings(dir, "freshness")).rules).toStrictEqual(["not-a-file"]);
    });
  });

  // Why: a wrong --root must not wipe committed output and report success.
  it("generate refuses a root without a schemas folder", async () => {
    const dir = mkdtempSync(join(tmpdir(), "contracts-empty-"));
    try {
      mkdirSync(join(dir, "generated"));
      writeFileSync(join(dir, "generated", "keep.ts"), "export {};\n");
      const generated = await generate(dir);
      if (generated.code !== 2) expect.unreachable();
      expect(generated.err).toMatch(/has no schemas\/ folder/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // Why: an instance's name is derived from its template and argument; a clash with an authored shape
  // would silently merge two meanings, so generate must refuse it.
  it("generate refuses a generic instance whose name an authored schema already has", async () => {
    await withCopyOfSet(async (dir) => {
      writeFileSync(
        join(dir, "schemas", "common", "ContentOfInstant.schema.yaml"),
        "$schema: https://json-schema.org/draft/2020-12/schema\n$id: urn:factory:common:ContentOfInstant:1\ntype: string\n",
      );
      const generated = await generate(dir);
      if (generated.code !== 2) expect.unreachable();
      expect(generated.err).toMatch(/the instance ContentOfInstant clashes with an authored schema/);
    });
  });

  // Why: Ajv's standalone ESM still emits require(); a leftover one breaks every importer at load
  // time, so the rewrite must cover expression positions and fail on anything it cannot rewrite.
  it("the ESM rewrite turns each require into one import, and fails on a leftover require(", () => {
    const out = toEsm(
      'const f = require("../../src/formats.ts")["date-time"];const g = require("../../src/formats.ts").uri;' +
        'const h = require("ajv/dist/runtime/equal").default;',
    );
    expect(out).not.toMatch(/require\(/);
    expect(out).toMatch(/^import \* as req0__ns from "\.\.\/\.\.\/src\/formats\.ts";$/m);
    expect(out).toMatch(/^import \* as req1__ns from "ajv\/dist\/runtime\/equal\.js";$/m);
    expect(out).toMatch(/const f = req0\["date-time"\];const g = req0\.uri;const h = req1\.default;/);

    expect(() => toEsm("const m = 'x'; const x = require(m);")).toThrow(/still holds require\(/);
    // Schema data is not code: strings that spell require( stay as they are, imports come only from calls.
    const data = 'const e = ["require(", ")"]; const d = "Do not require(\\"x\\")";';
    const kept = toEsm(`${data}const h = require("ajv/dist/runtime/equal").default;`);
    if (!kept.includes(data)) expect.unreachable(kept);
    if (kept.match(/^import /gm)?.length !== 1) expect.unreachable();
  });

  // Why: oasdiff refuses urn: references (found by a toolchain probe), so the bundled form must hold none, and no
  // component may carry an $id that would change the base URI of its local references.
  it("bundle turns URN references into component references and drops $id", () => {
    const schema = (family: string, name: string, extra: Record<string, unknown>): Authored => ({
      file: `schemas/${family}/${name}.schema.yaml`,
      family,
      name,
      schema: JSON.parse(
        JSON.stringify({
          $schema: "https://json-schema.org/draft/2020-12/schema",
          $id: `urn:factory:${family}:${name}:1`,
          ...extra,
        }),
      ),
    });
    const out = bundle([
      schema("common", "Instant", { type: "string" }),
      schema("sample", "Event", {
        type: "object",
        additionalProperties: false,
        properties: { at: { $ref: "urn:factory:common:Instant:1" } },
      }),
    ]);
    expect(out).toStrictEqual({
      Instant_v1: { type: "string" },
      Event_v1: {
        type: "object",
        additionalProperties: false,
        properties: { at: { $ref: "#/components/schemas/Instant_v1" } },
      },
    });
    expect(() => bundle([schema("a", "Same", {}), schema("b", "Same", {})])).toThrow(/both bundle as Same_v1/);
  });

  // Why: expand and bundle rewrite schemas; literal values (const, enum, examples) that happen to look
  // like schemas, and property names that look like keywords, are data and must come out unchanged.
  it("expand and bundle leave literal data and property names alone", () => {
    const literal = { "x-factory-open": true, enum: ["a"], $ref: "urn:factory:common:Instant:1" };
    const shape: Authored = {
      file: "schemas/t/Shape.schema.yaml",
      family: "t",
      name: "Shape",
      schema: JSON.parse(
        JSON.stringify({
          $id: "urn:factory:t:Shape:1",
          type: "object",
          additionalProperties: false,
          properties: { enum: { const: literal }, $ref: { type: "string", examples: [literal] } },
        }),
      ),
    };
    const [expanded] = expand([shape]);
    expect(expanded?.schema).toStrictEqual(shape.schema);
    const bundled = bundle([shape]).Shape_v1;
    expect(bundled?.properties).toStrictEqual(shape.schema.properties);
  });
});

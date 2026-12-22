// The profile lint and generator, directly and through the contracts CLI, plus the two generator
// steps whose failures no input schema can reach (the ESM rewrite and the bundle).

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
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
import { join, resolve } from "node:path";
import { test } from "node:test";
import type { ProjectId, TurnSeq } from "@acharapakha/factory-contracts/kernel";
import { type Envelope, type Probe, validateEnvelope, validateProbe } from "../fixtures/generator/generated/index.ts";
import type { Content } from "../fixtures/generator/src/generics.ts";
import { bundle, expand, toEsm } from "../scripts/generate.ts";
import { isTemplate, profile } from "../scripts/profile.ts";
import { type Authored, isObject, loadSchemas } from "../scripts/schemas.ts";

const PACKAGE = resolve(import.meta.dirname, "..");
const CLI = join(PACKAGE, "scripts", "cli.ts");
const SET = join(PACKAGE, "fixtures", "generator");
const NEGATIVE = join(PACKAGE, "fixtures", "negative", "profile");

function run(args: readonly string[]) {
  const r = spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8" });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

function findings(args: readonly string[]): { code: number | null; rules: string[]; files: string[] } {
  const r = run([...args, "--json"]);
  const parsed: { findings: { rule: string; file: string }[] } = JSON.parse(r.out);
  return { code: r.code, rules: parsed.findings.map((f) => f.rule), files: parsed.findings.map((f) => f.file) };
}

function withCopyOfSet(body: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), "contracts-set-"));
  try {
    cpSync(SET, dir, { recursive: true });
    body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Why: the profile lint's acceptance criteria: each allowed-keyword rule (and each load rule) fails its own fixture, alone,
// so a rule that never fires or fires on its neighbours' fixtures is caught.
test("each profile rule fails its own fixture and nothing else", () => {
  const dirs = readdirSync(NEGATIVE).sort();
  assert.deepEqual([...new Set(dirs.map((d) => d.split(".")[0]))].sort(), [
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
    assert.deepEqual(
      found.map((f) => [f.check, f.rule]),
      [["profile", rule]],
      dir,
    );
  }
});

test("the profile refuses an unknown digest annotation value on a Digest reference", () => {
  withCopyOfSet((dir) => {
    const file = "schemas/sample/Envelope.schema.yaml";
    const path = join(dir, file);
    const schema = readFileSync(path, "utf8");
    const invalid = schema.replace("x-factory-digest: bytes", "x-factory-digest: unknown");
    assert.notEqual(invalid, schema);
    writeFileSync(path, invalid);

    assert.deepEqual(findings(["check", "--only", "profile", "--root", dir]), {
      code: 1,
      rules: ["meta-schema"],
      files: [file],
    });
  });
});

// Why: a new set must be sorted for pack digests, while ordered arrays must stay ordered.
test("the generator collects set fields from pack schemas and WorkDefinition", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "contracts-pack-sets-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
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
  const generated = run(["generate", "--root", dir]);
  assert.equal(generated.code, 0, generated.err);
  const fields = readFileSync(join(dir, "documents/pack-sets.ts"), "utf8");
  assert.match(fields, /"packsSet"/);
  assert.match(fields, /"workSet"/);
  assert.doesNotMatch(fields, /"ordered"/);
});

// Why: the wire key pattern is checked at runtime, but callers must not be able to mutate a map.
test("a declared map generates a readonly record", () => {
  withCopyOfSet((dir) => {
    const generated = run(["generate", "--root", dir]);
    assert.equal(generated.code, 0, generated.err);
    const source = readFileSync(join(dir, "generated/types/sample/Envelope.ts"), "utf8");
    assert.match(source, /labels: Readonly<Record<string, string>>/);
  });
});

/** A one-schema root with one declared property, for single-defect checks. */
function withProperty(property: string, body: (dir: string) => void): void {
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
    body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Why: a map of free values has no value schema keyword; the generator must type it unknown, not crash.
test("a map whose value schema is empty generates unknown values", () => {
  withProperty('{ type: object, x-factory-map: { key: "^[a-z]+$" }, additionalProperties: {} }', (dir) => {
    const generated = run(["generate", "--root", dir]);
    assert.equal(generated.code, 0, generated.err);
    assert.match(readFileSync(join(dir, "generated/types/t/Shape.ts"), "utf8"), /p: Readonly<Record<string, unknown>>/);
  });
});

// Why: a literal that already pins the value to safe integers needs no range beside it.
test("typed integer literals that are all safe need no minimum and maximum", () => {
  for (const property of [
    "{ type: integer, const: 1 }",
    "{ type: integer, enum: [1, 2, 3] }",
    '{ type: [integer, "null"], enum: [1, 2, null] }',
  ]) {
    withProperty(property, (dir) => {
      assert.deepEqual(
        findings(["check", "--only", "profile", "--root", dir]),
        { code: 0, rules: [], files: [] },
        property,
      );
    });
  }
});

// Why: a typed integer literal outside the safe range is still unsafe, range or no range.
test("a typed integer enum with an unsafe member fails integer-bounds", () => {
  withProperty("{ type: integer, enum: [1, 9007199254740992] }", (dir) => {
    assert.deepEqual(findings(["check", "--only", "profile", "--root", dir]).rules, ["integer-bounds"]);
  });
});

// Why: the shared set uses every construct the profile allows; a false positive would block real schemas.
test("the test schema set passes the profile and its committed output is fresh", () => {
  assert.deepEqual(findings(["check", "--only", "profile", "--root", SET]), { code: 0, rules: [], files: [] });
  assert.deepEqual(findings(["check", "--only", "freshness", "--root", SET]), { code: 0, rules: [], files: [] });
});

// Why: the generated validators are the runtime gate; each case is a profile construct the standalone
// ESM code must still enforce after the rewrite (formats through the package's own src/formats.ts,
// runtime helpers, discriminator, map keys, generic instances, branded counts).
test("the generated validators accept the valid fixtures and reject each invalid one", () => {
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
  assert.equal(validateEnvelope(valid), true);
  assert.equal(validateProbe(present), true);
  assert.equal(validateProbe({ variant: "none" }), true);
  assert.equal(validateEnvelope({ ...valid, channel: "sms" }), true, "an open enum accepts a member it does not know");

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
    assert.equal(validateEnvelope(data), false, name);
    assert.ok(
      validateEnvelope.errors?.some((e) => e.keyword === keyword),
      `${name}: expected a ${keyword} error`,
    );
  }
});

// Why: an instance names the shape it carries; if its schemaId could be left out or name another shape,
// a value encoded in one schema would pass as another. Each case breaks one instance, alone or in an
// array, and must fail with exactly that error, so the template that has no schemaId of its own gets one.
test("a generic instance requires its argument's schemaId, alone and inside an array", () => {
  const ID = "urn:factory:common:Instant:1";
  const body: Content<string, typeof ID> = { value: "2026-12-22T10:00:00.000Z", sensitive: false, schemaId: ID };
  const { schemaId: _id, ...noId } = body;
  const other = { ...body, schemaId: "urn:factory:common:Channel:1" };
  const base = { requestId: "0b6f3c1e-8f0a-4c43-9a8e-2f7d5b1c9e10", probe: { variant: "none" }, labels: {} };
  const valid = { ...base, retryAfterMs: 0, body, bodies: [body, body] };
  assert.equal(validateEnvelope(valid), true);
  const cases: [unknown, string][] = [
    [{ ...valid, body: noId }, "/body required"],
    [{ ...valid, body: other }, "/body/schemaId const"],
    [{ ...valid, bodies: [body, noId] }, "/bodies/1 required"],
    [{ ...valid, bodies: [other, body] }, "/bodies/0/schemaId const"],
  ];
  for (const [data, error] of cases) {
    assert.equal(validateEnvelope(data), false, error);
    assert.deepEqual(
      validateEnvelope.errors?.map((e) => `${e.instancePath} ${e.keyword}`),
      [error],
    );
  }
});

// Why: the pinning must hold for this package's own templates, not only the test set's: an instance
// whose schemaId could be absent or name another schema would let a payload pass as the wrong shape.
test("every template of this package publishes instances with a required schemaId pinned to the argument", () => {
  const own = loadSchemas(PACKAGE).schemas;
  const templates = own.filter((s) => isTemplate(s.schema));
  assert.deepEqual(templates.map((s) => s.name).sort(), [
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
    assert.ok(isObject(instance) && isObject(instance.properties) && Array.isArray(instance.required), s.name);
    const pinned = instance.properties.schemaId;
    assert.equal(isObject(pinned) ? pinned.const : undefined, arg, s.name);
    assert.ok(instance.required.includes("schemaId"), s.name);
  }
});

// Why: the Digest type is spelled by hand beside its schema's pattern; if the pattern changes alone,
// the type would silently describe another wire format, so generation must refuse.
test("generate refuses a Digest schema whose pattern no longer matches its spelled type", () => {
  withCopyOfSet((dir) => {
    const file = join(dir, "schemas", "common", "Digest.schema.yaml");
    writeFileSync(file, readFileSync(file, "utf8").replace("^sha256:[0-9a-f]{64}$", "^sha512:[0-9a-f]{128}$"));
    const generated = run(["generate", "--root", dir]);
    assert.equal(generated.code, 2);
    assert.match(generated.err, /its TS type spells the pattern \^sha256:\[0-9a-f\]\{64\}\$; change both together/);
  });
});

// Why: freshness is the CI gate that stops hand edits and forgotten regenerations.
test("a hand-edited, a missing and a stray generated file each fail freshness; generate repairs them", () => {
  withCopyOfSet((dir) => {
    appendFileSync(join(dir, "generated", "types", "sample", "Probe.ts"), "// edited by hand\n");
    rmSync(join(dir, "generated", "validators", "common.d.ts"));
    writeFileSync(join(dir, "generated", "stray.ts"), "export {};\n");

    const r = findings(["check", "--only", "freshness", "--root", dir]);
    assert.equal(r.code, 1);
    assert.deepEqual(
      r.rules.map((rule, i) => `${rule} ${r.files[i]}`),
      ["extra generated/stray.ts", "stale generated/types/sample/Probe.ts", "missing generated/validators/common.d.ts"],
    );

    const generated = run(["generate", "--root", dir]);
    assert.equal(generated.code, 0, generated.err);
    assert.deepEqual(findings(["check", "--only", "freshness", "--root", dir]).rules, []);
  });
});

// Why: freshness compares generator output, so it must not run on schemas the profile rejects.
test("freshness reports blocked, and generate refuses, while the profile has findings", () => {
  withCopyOfSet((dir) => {
    cpSync(join(NEGATIVE, "closed-objects", "schemas", "t"), join(dir, "schemas", "t"), { recursive: true });
    assert.deepEqual(findings(["check", "--only", "freshness", "--root", dir]).rules, ["blocked"]);
    const generated = run(["generate", "--root", dir]);
    assert.equal(generated.code, 2);
    assert.match(generated.err, /the profile has 1 finding/);
  });
});

// Why: one family's validator module must not change when another family gains a schema, or
// unrelated PRs churn each other's generated files; and Finder's dotfiles are not schemas.
test("adding a schema to one family leaves the other family's validators unchanged; dotfiles are ignored", () => {
  withCopyOfSet((dir) => {
    writeFileSync(join(dir, "schemas", ".DS_Store"), "");
    writeFileSync(join(dir, "schemas", "sample", ".DS_Store"), "");
    writeFileSync(
      join(dir, "schemas", "common", "Note.schema.yaml"),
      "$schema: https://json-schema.org/draft/2020-12/schema\n$id: urn:factory:common:Note:1\ntype: string\nmaxLength: 8\n",
    );
    const generated = run(["generate", "--root", dir]);
    assert.equal(generated.code, 0, generated.err);
    const r = findings(["check", "--only", "freshness", "--root", dir]);
    assert.deepEqual(r.rules, []);
    const changed = spawnSync("diff", ["-rq", join(SET, "generated"), join(dir, "generated")], { encoding: "utf8" });
    assert.deepEqual(
      changed.stdout
        .trim()
        .split("\n")
        .map((l) => l.replace(dir, "<copy>").replace(SET, "<set>"))
        .sort(),
      [
        "Files <set>/generated/index.ts and <copy>/generated/index.ts differ",
        "Files <set>/generated/validators/common.d.ts and <copy>/generated/validators/common.d.ts differ",
        "Files <set>/generated/validators/common.js and <copy>/generated/validators/common.js differ",
        "Only in <copy>/generated/types/common: Note.ts",
      ],
    );
  });
});

// Why: freshness must not pass a generated/ that holds something other than generated regular files.
test("a symlink inside generated/, or a symlinked generated/, fails freshness", () => {
  withCopyOfSet((dir) => {
    symlinkSync("index.ts", join(dir, "generated", "link.ts"));
    assert.deepEqual(findings(["check", "--only", "freshness", "--root", dir]).rules, ["not-a-file"]);
    rmSync(join(dir, "generated", "link.ts"));
    renameSync(join(dir, "generated"), join(dir, "real"));
    symlinkSync("real", join(dir, "generated"));
    assert.deepEqual(findings(["check", "--only", "freshness", "--root", dir]).rules, ["not-a-file"]);
  });
});

// Why: a wrong --root must not wipe committed output and report success.
test("generate refuses a root without a schemas folder", () => {
  const dir = mkdtempSync(join(tmpdir(), "contracts-empty-"));
  try {
    mkdirSync(join(dir, "generated"));
    writeFileSync(join(dir, "generated", "keep.ts"), "export {};\n");
    const generated = run(["generate", "--root", dir]);
    assert.equal(generated.code, 2);
    assert.match(generated.err, /has no schemas\/ folder/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Why: an instance's name is derived from its template and argument; a clash with an authored shape
// would silently merge two meanings, so generate must refuse it.
test("generate refuses a generic instance whose name an authored schema already has", () => {
  withCopyOfSet((dir) => {
    writeFileSync(
      join(dir, "schemas", "common", "ContentOfInstant.schema.yaml"),
      "$schema: https://json-schema.org/draft/2020-12/schema\n$id: urn:factory:common:ContentOfInstant:1\ntype: string\n",
    );
    const generated = run(["generate", "--root", dir]);
    assert.equal(generated.code, 2);
    assert.match(generated.err, /the instance ContentOfInstant clashes with an authored schema/);
  });
});

// Why: Ajv's standalone ESM still emits require(); a leftover one breaks every importer at load
// time, so the rewrite must cover expression positions and fail on anything it cannot rewrite.
test("the ESM rewrite turns each require into one import, and fails on a leftover require(", () => {
  const out = toEsm(
    'const f = require("../../src/formats.ts")["date-time"];const g = require("../../src/formats.ts").uri;' +
      'const h = require("ajv/dist/runtime/equal").default;',
  );
  assert.doesNotMatch(out, /require\(/);
  assert.match(out, /^import \* as req0__ns from "\.\.\/\.\.\/src\/formats\.ts";$/m);
  assert.match(out, /^import \* as req1__ns from "ajv\/dist\/runtime\/equal\.js";$/m);
  assert.match(out, /const f = req0\["date-time"\];const g = req0\.uri;const h = req1\.default;/);

  assert.throws(() => toEsm("const m = 'x'; const x = require(m);"), /still holds require\(/);
  // Schema data is not code: strings that spell require( stay as they are, imports come only from calls.
  const data = 'const e = ["require(", ")"]; const d = "Do not require(\\"x\\")";';
  const kept = toEsm(`${data}const h = require("ajv/dist/runtime/equal").default;`);
  assert.ok(kept.includes(data), kept);
  assert.equal(kept.match(/^import /gm)?.length, 1);
});

// Why: oasdiff refuses urn: references (found by a toolchain probe), so the bundled form must hold none, and no
// component may carry an $id that would change the base URI of its local references.
test("bundle turns URN references into component references and drops $id", () => {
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
  assert.deepEqual(out, {
    Instant_v1: { type: "string" },
    Event_v1: {
      type: "object",
      additionalProperties: false,
      properties: { at: { $ref: "#/components/schemas/Instant_v1" } },
    },
  });
  assert.throws(() => bundle([schema("a", "Same", {}), schema("b", "Same", {})]), /both bundle as Same_v1/);
});

// Why: expand and bundle rewrite schemas; literal values (const, enum, examples) that happen to look
// like schemas, and property names that look like keywords, are data and must come out unchanged.
test("expand and bundle leave literal data and property names alone", () => {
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
  assert.deepEqual(expanded?.schema, shape.schema);
  const bundled = bundle([shape]).Shape_v1;
  assert.deepEqual(bundled?.properties, shape.schema.properties);
});

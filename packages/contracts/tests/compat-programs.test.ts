// Compatibility assertions at the oasdiff command boundary.

import { describe, expect, it } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { Answer } from "@acharapakha/factory-testkit-processes";
import type { OpenApiDocument } from "../scripts/baseline.ts";
import { httpShapes } from "../scripts/compat-shapes.ts";
import { isObject, type JsonObject } from "../scripts/schemas.ts";
import { digest } from "../src/digest.ts";

import { checkClosedObjectChanges, commitAll, run, withMiniRepo } from "./compat-repo.ts";

const OASDIFF_BIN = "oasdiff-fixture";

function component(doc: OpenApiDocument, schema: JsonObject): JsonObject {
  if (
    typeof schema.$ref === "string" &&
    schema.$ref.startsWith("#/components/schemas/") &&
    isObject(doc.components) &&
    isObject(doc.components.schemas)
  ) {
    const target = doc.components.schemas[schema.$ref.split("/").at(-1) ?? ""];
    if (isObject(target)) return target;
  }
  return schema;
}

function variants(schema: JsonObject): Map<string, JsonObject> {
  const cases = new Map<string, JsonObject>();
  if (Array.isArray(schema.oneOf)) {
    for (const variant of schema.oneOf) {
      if (!isObject(variant) || !isObject(variant.properties)) continue;
      const tag = variant.properties.variant;
      if (isObject(tag) && typeof tag.const === "string") cases.set(tag.const, variant);
    }
  }
  return cases;
}

function changedField(before: JsonObject, after: JsonObject, input: boolean): string | undefined {
  const oldProperties = isObject(before.properties) ? before.properties : {};
  const newProperties = isObject(after.properties) ? after.properties : {};
  const oldRequired = Array.isArray(before.required) ? before.required : [];
  const newRequired = Array.isArray(after.required) ? after.required : [];
  const added = Object.keys(newProperties).find((key) => !Object.hasOwn(oldProperties, key));
  // An explicitly growing synthetic response permits an added optional field.
  if (added && (input ? newRequired.includes(added) : before["x-factory-open"] !== true)) return `/properties/${added}`;
  if (newRequired.some((key) => input && !oldRequired.includes(key))) return "/required";
  if (!isDeepStrictEqual(before.type, after.type)) return "/type";
  if (before.pattern !== after.pattern) return "/pattern";
  const oldEnum = Array.isArray(before.enum) ? before.enum : [];
  const newEnum = Array.isArray(after.enum) ? after.enum : [];
  if (input ? oldEnum.some((v) => !newEnum.includes(v)) : newEnum.some((v) => !oldEnum.includes(v))) return "/enum";
  for (const [key, old] of Object.entries(oldProperties)) {
    const next = newProperties[key];
    if (next === undefined) return `/properties/${key}`;
    if (isObject(old) && isObject(next)) {
      const field = changedField(old, next, input);
      if (field) return `/properties/${key}${field}`;
    }
  }
  if (isObject(before.items) && isObject(after.items)) {
    const field = changedField(before.items, after.items, input);
    if (field) return `/items${field}`;
  }
  const oldVariants = variants(before);
  const newVariants = variants(after);
  for (const [label, oldVariant] of oldVariants) {
    const newVariant = newVariants.get(label);
    if (!newVariant) return `/oneOf/${label}`;
    const field = changedField(oldVariant, newVariant, input);
    if (field) return `/oneOf/${label}${field}`;
  }
}

function compatJson(args: readonly string[]) {
  const answer = (argv: readonly string[]): Answer => {
    if (argv[0] === "--version") return { stdout: "oasdiff version 1.46.0\n" };
    expect(argv.slice(0, 4)).toEqual(["breaking", "--fail-on", "WARN", "--severity-levels"]);
    const [, , , , severity, base, current] = argv;
    if (!base || !current || !severity) throw new Error("Missing oasdiff inputs");
    expect(severity).toEndWith("/oasdiff-severity-levels.txt");
    const before: OpenApiDocument = JSON.parse(readFileSync(base, "utf8"));
    const after: OpenApiDocument = JSON.parse(readFileSync(current, "utf8"));
    const newShapes = httpShapes(after);
    const changes: string[] = [];
    for (const [label, { schema, input }] of httpShapes(before)) {
      const next = newShapes.get(label);
      const field = next ? changedField(component(before, schema), component(after, next.schema), input) : "/removed";
      if (field) changes.push(`${label} ${field}`);
    }
    return { status: Number(changes.length > 0), stdout: changes.join("\n") };
  };
  return run(["compat", ...args, "--json"], (bin, argv) => {
    expect(bin).toBe(OASDIFF_BIN);
    const { status = 0, stdout = "", stderr = "" } = answer(argv);
    return { status, stdout, stderr };
  });
}

describe("compat programs", () => {
  it("real oasdiff accepts additions to request bodies and reordered variants", () => {
    checkClosedObjectChanges((dir) => {
      expect(compatJson(["--root", dir, "--base", "HEAD", "--oasdiff", OASDIFF_BIN]).findings).toStrictEqual([]);
    });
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
    [
      "a changed type",
      "breaking",
      true,
      (text: string) => text.replace(/ {2}note:.*\n/, "  note: { type: boolean }\n"),
    ],
  ] as const) {
    if (!needsOasdiff) continue;
    it(`an answer that may grow: ${label}`, () => {
      withMiniRepo(
        ({ dir }) => {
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
          const { findings } = compatJson(["--root", dir, "--base", "HEAD", "--oasdiff", OASDIFF_BIN]);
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
    if (!(rule === "breaking")) continue;
    it(`a field that a growing answer gained is then ${label}`, () => {
      withMiniRepo(
        ({ dir }) => {
          const item = join(dir, "schemas", "demo", "Item.schema.yaml");
          const activity = join(dir, "temporal", "activities", "demo.getItem.v1.yaml");
          const judge = () => compatJson(["--root", dir, "--base", "HEAD", "--oasdiff", OASDIFF_BIN]).findings;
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
    });
  }

  for (const [label, oldDraft, newDraft, removed, shared, expectCode] of [
    ["old draft changes shape", true, false, false, false, 0],
    ["old draft is removed", true, false, true, false, 0],
    ["published operation is marked draft and changes shape", false, true, false, false, 1],
    ["published operation changes shape", false, false, false, false, 1],
    ["published operation shares a changed schema with a draft", true, true, false, true, 1],
  ] as const) {
    it(`real oasdiff: ${label}`, () => {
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
              (f) =>
                f.what.startsWith(`POST ${shared ? sharedPath : path} 200`) && f.what.endsWith("/properties/extra"),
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
    it(`real oasdiff: ${label}`, () => {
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
  it("real oasdiff: catches enum removal and pattern tightening on draft inputs of published activities", () => {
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
  });
});

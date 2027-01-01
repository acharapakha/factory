// Baseline and compatibility checks against committed snapshots behind a Git command stand-in.

import { describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { JsonObject } from "../scripts/schemas.ts";

import { checkClosedObjectChanges, commitAll, minimalOas, run, withMiniRepo, writeOasdiffStub } from "./compat-repo.ts";

function compatJson(args: readonly string[]) {
  return run(["compat", ...args, "--json"]);
}

describe("compat", () => {
  it("monorepo compares all three documents and catches a demotion against HEAD^1", () => {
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
    it(`first baseline rejects oasdiff probe (${label})`, () => {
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

  it("first baseline requires complete generated output", () => {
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
  it("compat reports unavailable and exits 1 when oasdiff cannot run", () => {
    withMiniRepo(({ dir }) => {
      const r = compatJson(["--root", dir, "--base", "HEAD", "--oasdiff", "/nonexistent/oasdiff-binary"]);
      if (r.code !== 1) expect.unreachable();
      if (!r.findings.some((f) => f.check === "compat" && f.rule === "unavailable")) expect.unreachable();
    });
  });

  // Why: an unreadable base ref or non-git tree must fail closed as unavailable, never silently pass.
  it("compat reports unavailable when the base ref cannot be read via git", () => {
    withMiniRepo(({ dir, stub }) => {
      const r = compatJson(["--root", dir, "--base", "refs/heads/does-not-exist", "--oasdiff", stub]);
      if (r.code !== 1) expect.unreachable();
      if (!r.findings.some((f) => f.check === "compat" && f.rule === "unavailable")) expect.unreachable();
    });
  });

  // Why: the first PR introducing baselines has no non-bootstrap baseline on the base branch; compat
  // must report "first baseline" and pass rather than blocking bootstrap.
  it("compat reports first baseline and passes when the base ref has no baseline", () => {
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
  it("compat reads baseline from git so regenerating published/ cannot hide a breaking change", () => {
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
  it("only the provider of a model profile may turn from a list into an ID", () => {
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
  it("compat rejects new fields in published closed objects independently of oasdiff and fixtures", () => {
    checkClosedObjectChanges();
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
    if (needsOasdiff) continue;
    it(`an answer that may grow: ${label}`, () => {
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
          const { findings } = compatJson(["--root", dir, "--base", "HEAD", "--oasdiff", stub]);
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
    if (rule === "breaking") continue;
    it(`a field that a growing answer gained is then ${label}`, () => {
      withMiniRepo(
        ({ dir, stub }) => {
          const item = join(dir, "schemas", "demo", "Item.schema.yaml");
          const activity = join(dir, "temporal", "activities", "demo.getItem.v1.yaml");
          const judge = () => compatJson(["--root", dir, "--base", "HEAD", "--oasdiff", stub]).findings;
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

  it("compat checks the authored target when a response field switches references", () => {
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

  it("compat compares the schemas served by each HTTP operation", () => {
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

  it("compat reports a missing generated HTTP document", () => {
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
  it("compat rejects deleted working-tree baselines and tampered base digests", () => {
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
  it("unreferenced draft schemas are free to change, but draft inputs of published declarations are checked", () => {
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

  it("new published schema needs a generated append and is protected on the next PR", () => {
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

      const check = () => compatJson(["--root", dir, "--base", "HEAD", "--oasdiff", stub]);
      const checkWithoutOasdiff = () =>
        compatJson(["--root", dir, "--base", "HEAD", "--oasdiff", "/nonexistent/oasdiff", "--allow-missing-oasdiff"]);
      const missing = check();
      expect(missing.code, "unbaselined addition passed").toBe(1);
      const partial = checkWithoutOasdiff();
      expect(partial.code).toBe(1);
      expect(partial.findings).toStrictEqual(missing.findings);
      expect(partial.err).toContain("Skipped oasdiff compatibility comparisons");
      if (!missing.findings.some((f) => f.rule === "baseline-modified")) expect.unreachable();
      if (run(["baseline", "--root", dir]).code !== 0) expect.unreachable();
      const manifest = join(dir, "published", "baseline.json");
      const good = readFileSync(manifest, "utf8");
      writeFileSync(manifest, good.replace('"ok"', '"forged"'));
      if (check().code !== 1) expect.unreachable();
      writeFileSync(manifest, good);
      expect(check().findings).toStrictEqual([]);
      expect(checkWithoutOasdiff().code).toBe(0);
      commitAll(dir, "publish Added");
      rmSync(join(dir, "schemas", "demo", "Added.schema.yaml"));
      if (!check().findings.some((f) => f.rule === "schema-removed" && f.file.includes("Added"))) expect.unreachable();
    });
  });

  it("publication appends declarations, events and HTTP methods without replacing existing entries", () => {
    withMiniRepo(({ dir, stub }) => {
      const check = () => compatJson(["--root", dir, "--base", "HEAD", "--oasdiff", stub]);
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
        families: {
          "demo/v1": { declarations: { "demo.getItem.v1": { lifecycle: string }; "demo.other.v1": unknown } };
        };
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

  it("empty or incomplete committed inventory is never a first baseline", () => {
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
        writeFileSync(
          p,
          readFileSync(p, "utf8").replace("factory.demo.item_updated.v1", "factory.demo.item_renamed.v1"),
        );
      },
      {},
    ],
  ] as const) {
    it(`compat rejects ${name} with ${expectedRule}`, () => {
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
  it("compat rejects historical_only when an affected schema lacks retained fixtures", () => {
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

  it("compat accepts a legal single-step lifecycle transition", () => {
    withMiniRepo(({ dir, stub }) => {
      const p = join(dir, "temporal", "activities", "demo.getItem.v1.yaml");
      writeFileSync(p, readFileSync(p, "utf8").replace("lifecycle: published", "lifecycle: deprecated"));
      const r = compatJson(["--root", dir, "--base", "HEAD", "--oasdiff", stub]);
      expect(r.code, JSON.stringify(r.findings)).toBe(0);
    });
  });

  it("fabricated retirement cannot excuse deletion or clearing the event manifest", () => {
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
        if (!r.findings.some((f) => f.rule === "retirement-unavailable" && /trusted/.test(f.what)))
          expect.unreachable();
        if (!r.findings.some((f) => f.rule === "baseline-modified")) expect.unreachable();
      },
      { initialLifecycle: "historical_only" },
    );
  });

  // Why: regenerating baselines must never alter the frozen bootstrap v1 baseline.
  it("baseline leaves published/bootstrap/v1 untouched", () => {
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
});

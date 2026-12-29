// The family fixtures, black box: through the contracts CLI's `fixtures` check, and through the
// generated validators the package exports.

import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import * as contracts from "../src/index.ts";

const PACKAGE = resolve(import.meta.dirname, "..");
const CLI = join(PACKAGE, "scripts", "cli.ts");
const FIXTURES = join(PACKAGE, "fixtures");

function isRecord(v: unknown): v is Readonly<Record<string, unknown>> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** A fixture file, parsed and narrowed. */
function readJson(path: string): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!isRecord(parsed)) expect.unreachable(path);
  return parsed;
}

/** Visible names in a folder: the gate skips dotfiles, so the test does too. */
function visible(dir: string): string[] {
  return readdirSync(dir).filter((n) => !n.startsWith("."));
}

interface Finding {
  readonly rule: string;
  readonly file: string;
  readonly what: string;
}

function fixtureFindings(root: string): { code: number | null; findings: Finding[] } {
  const r = spawnSync(process.execPath, [CLI, "check", "--only", "fixtures", "--root", root, "--json"], {
    encoding: "utf8",
  });
  const parsed: unknown = JSON.parse(r.stdout);
  if (!(isRecord(parsed) && Array.isArray(parsed.findings))) expect.unreachable(r.stdout);
  const findings = parsed.findings.filter(
    (f): f is Finding =>
      isRecord(f) && typeof f.rule === "string" && typeof f.file === "string" && typeof f.what === "string",
  );
  return { code: r.status, findings };
}

/** A copy of this package's schemas, settings catalogue and family fixtures, to change without touching the real tree. */
function withCopy(body: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), "contracts-fixtures-"));
  try {
    cpSync(join(PACKAGE, "schemas"), join(dir, "schemas"), { recursive: true });
    cpSync(join(PACKAGE, "settings"), join(dir, "settings"), { recursive: true });
    for (const kind of ["valid", "invalid"]) {
      cpSync(join(FIXTURES, kind), join(dir, "fixtures", kind), { recursive: true });
    }
    body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Why: an invalid fixture proves nothing unless the gate fails when it is accepted, or rejected for a
// different reason; and a schema with no valid fixture has no proof that it accepts anything.
test("the gate fails an accepted invalid fixture, a rejection by the wrong check, and a schema with no valid fixture", () => {
  withCopy((dir) => {
    const invalid = join(dir, "fixtures", "invalid", "common");
    const labels = join(invalid, "Labels", "nx-missing-sensitive-source.json");
    const fixture = readJson(labels);
    if (!isRecord(fixture.value)) expect.unreachable();
    writeFileSync(labels, JSON.stringify({ ...fixture, value: { ...fixture.value, sSources: ["src-1"] } }));
    const ref = join(invalid, "Ref", "nx-cross-project-ref.json");
    writeFileSync(ref, JSON.stringify({ ...readJson(ref), rejectedBy: "sensitive-sources" }));
    renameSync(join(dir, "fixtures", "valid", "common", "Fence"), join(dir, "fence-aside"));

    const r = fixtureFindings(dir);
    if (r.code !== 1) expect.unreachable();
    expect(r.findings.map((f) => [f.rule, f.file])).toStrictEqual([
      ["invalid-not-alone", "fixtures/invalid/common/Labels/nx-missing-sensitive-source.json"],
      ["invalid-not-alone", "fixtures/invalid/common/Ref/nx-cross-project-ref.json"],
      ["missing", "schemas/common/Fence.schema.yaml"],
    ]);
    expect(r.findings[0]?.what ?? "").toMatch(/expected rejection by sensitive-sources alone, got none/);
    expect(r.findings[1]?.what ?? "").toMatch(/expected rejection by sensitive-sources alone, got ref-in-project/);
  });
});

// Why: a fixture the gate cannot read, a stray file, or a folder for a template or an unknown schema
// must be a finding, never skipped and never a crash.
test("the gate rejects malformed fixtures and folders that name no schema", () => {
  withCopy((dir) => {
    const labels = join(dir, "fixtures", "valid", "common", "Labels");
    writeFileSync(join(labels, "broken.json"), "{");
    writeFileSync(join(labels, "claims.json"), JSON.stringify({ value: {}, rejectedBy: "schema" }));
    mkdirSync(join(dir, "fixtures", "valid", "common", "Content"));
    writeFileSync(join(dir, "fixtures", "valid", "README.md"), "stray\n");
    const r = fixtureFindings(dir);
    expect(r.findings.map((f) => [f.rule, f.file])).toStrictEqual([
      ["malformed", "fixtures/valid/README.md"],
      ["unknown-schema", "fixtures/valid/common/Content"],
      ["malformed", "fixtures/valid/common/Labels/broken.json"],
      ["malformed", "fixtures/valid/common/Labels/claims.json"],
    ]);
  });
});

function isValidator(v: unknown): v is (data: unknown) => boolean {
  return typeof v === "function";
}

// Why: the gate compiles validators in-process; services run the committed standalone modules, which
// import src/formats.ts. Both must give the same schema verdict on every fixture, or the gate proves
// something the runtime does not do.
test("the generated validators give the gate's schema verdict on every family fixture", () => {
  const exported = new Map<string, unknown>(Object.entries(contracts));
  let count = 0;
  for (const kind of ["valid", "invalid"] as const) {
    for (const family of visible(join(FIXTURES, kind))) {
      for (const name of visible(join(FIXTURES, kind, family))) {
        const validate = exported.get(`validate${name}`);
        if (!isValidator(validate)) expect.unreachable(`validate${name} is exported`);
        for (const file of visible(join(FIXTURES, kind, family, name))) {
          const { value, rejectedBy } = readJson(join(FIXTURES, kind, family, name, file));
          expect(validate(value), `${kind}/${family}/${name}/${file}`).toBe(rejectedBy !== "schema");
          count += 1;
        }
      }
    }
  }
  if (!(count >= 40)) expect.unreachable(`only ${count} fixtures`);
});

// Why: Content is a template with no fixtures of its own; a field that instantiates it must accept a
// value typed with the hand-written Content<T, S> (so the TS generic and the YAML template agree), and
// must reject a wrong argument, a missing or foreign schemaId (alone, in an array, or beside a
// reference), a reference to another shape or another project (wherever the
// record's project sits), and an envelope whose labels lose what the referenced object carries.
test("a Content<Instant> field accepts typed Content and rejects wrong shapes, foreign projects and label loss", () => {
  withCopy((dir) => {
    mkdirSync(join(dir, "schemas", "t"));
    writeFileSync(
      join(dir, "schemas", "t", "Note.schema.yaml"),
      [
        "$schema: https://json-schema.org/draft/2020-12/schema",
        "$id: urn:factory:t:Note:1",
        "type: object",
        "additionalProperties: false",
        "required: [scope, at]",
        "properties:",
        '  scope: { $ref: "urn:factory:common:Scope:1" }',
        '  at: { x-factory-generic: { of: Content, arg: "urn:factory:common:Instant:1" } }',
        "  more:",
        "    type: array",
        '    items: { x-factory-generic: { of: Content, arg: "urn:factory:common:Instant:1" } }',
        "",
      ].join("\n"),
    );
    const clean = { untrusted: false, sensitive: false, uSources: [], sSources: [] };
    const marked = { untrusted: true, sensitive: true, uSources: ["prov-1"], sSources: ["src-1"] };
    const ID = "urn:factory:common:Instant:1";
    const inline: contracts.Content<contracts.Instant, typeof ID> = {
      schemaId: ID,
      value: { variant: "inline", data: "2026-12-22T10:00:00.000Z" },
      labels: clean,
      provenanceRef: "prov-1",
      disclosureScopeRef: "ds-1",
    };
    const refTo = (projectId: string, schemaId = "urn:factory:common:Instant:1"): contracts.Ref => ({
      projectId: projectId as contracts.ProjectId,
      kind: "artifact",
      id: "art-1",
      schemaId,
      labels: marked,
      provenanceRef: "prov-1",
    });
    const byRef: contracts.Content<contracts.Instant, typeof ID> = {
      ...inline,
      value: { variant: "ref", ref: refTo("proj-1") },
      labels: { ...marked, uSources: ["prov-0", "prov-1"] },
      released: "rr-1",
    };
    const at = (content: object, projectId = "proj-1"): object => ({ scope: { projectId }, at: content });
    const OTHER = "urn:factory:common:Labels:1";
    const noId = ({ schemaId: _id, ...rest }: contracts.Content<contracts.Instant, typeof ID>): object => rest;
    const cases: [string, string | undefined, object, string?][] = [
      ["inline", undefined, at(inline)],
      ["by-ref", undefined, { ...at(byRef), more: [byRef, inline] }],
      ["bad-arg", "schema", at({ ...inline, value: { variant: "inline", data: "today" } })],
      ["id-missing", "schema", at(noId(inline))],
      ["id-of-other-shape", "schema", at({ ...inline, schemaId: OTHER })],
      ["id-missing-in-array", "schema", { ...at(byRef), more: [inline, noId(byRef)] }],
      ["id-of-other-shape-in-array", "schema", { ...at(byRef), more: [{ ...inline, schemaId: OTHER }] }],
      ["id-of-other-shape-beside-ref", "schema", at({ ...byRef, schemaId: OTHER })],
      [
        "ref-to-other-shape",
        "schema",
        at({ ...byRef, value: { variant: "ref", ref: refTo("proj-1", "urn:factory:common:Labels:1") } }),
      ],
      ["cross-project-context", "ref-in-project", at(byRef, "proj-2"), "proj-2"],
      ["cross-project-sibling", "ref-in-project", at(byRef, "proj-2")],
      [
        "cross-project-in-array",
        "ref-in-project",
        { ...at(byRef), more: [{ ...byRef, value: { variant: "ref", ref: refTo("proj-2") } }] },
      ],
      [
        "untrusted-dropped",
        "content-labels-retained",
        at({ ...byRef, labels: { ...byRef.labels, untrusted: false, uSources: [] } }),
      ],
      [
        "sensitive-dropped",
        "content-labels-retained",
        at({ ...byRef, labels: { ...byRef.labels, sensitive: false, sSources: [] } }),
      ],
      ["source-dropped", "content-labels-retained", at({ ...byRef, labels: { ...byRef.labels, sSources: ["src-9"] } })],
    ];
    for (const [name, rejectedBy, value, projectId] of cases) {
      const kind = rejectedBy === undefined ? "valid" : "invalid";
      mkdirSync(join(dir, "fixtures", kind, "t", "Note"), { recursive: true });
      writeFileSync(
        join(dir, "fixtures", kind, "t", "Note", `${name}.json`),
        JSON.stringify({
          value,
          ...(rejectedBy === undefined ? {} : { rejectedBy }),
          ...(projectId === undefined ? {} : { projectId }),
        }),
      );
    }
    expect(fixtureFindings(dir)).toStrictEqual({ code: 0, findings: [] });
  });
});

/** True only when A and B are the same type, neither wider. */
type Same<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

// Why: the validator refuses an instance whose schemaId names another shape; the generated types must
// refuse it at compile time too, so each concrete generic use carries its argument's ID as a literal.
test("generated generic uses type schemaId as the argument's literal schema ID", () => {
  const ids: [
    Same<contracts.Message["body"]["schemaId"], "urn:factory:messaging:TypedMessageBody:1">,
    Same<NonNullable<contracts.Problem["message"]>["schemaId"], "urn:factory:common:Text:1">,
  ] = [true, true];
  // @ts-expect-error another schema's ID is not this body's
  const wrong: contracts.Message["body"]["schemaId"] = "urn:factory:common:Text:1";
  expect<unknown>([...ids, wrong]).toStrictEqual([true, true, "urn:factory:common:Text:1"]);
});

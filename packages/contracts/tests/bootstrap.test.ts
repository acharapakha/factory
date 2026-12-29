// The error bootstrap and negotiation shapes, black box: the exported validators and status map, and the
// the `frozen` check over a changed copy of the bootstrap family.

import { describe, expect, it } from "bun:test";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import { frozen as checkFrozen } from "../scripts/frozen.ts";
import * as contracts from "../src/index.ts";
import {
  type BootstrapProblem,
  decodeProblemCore,
  formats,
  HTTP_STATUS,
  type Problem,
  problemType,
  validateBootstrapProblem,
} from "../src/index.ts";

const PACKAGE = resolve(import.meta.dirname, "..");

function readJson(path: string): { readonly value: unknown } {
  const parsed: { value: unknown } = JSON.parse(readFileSync(path, "utf8"));
  return parsed;
}

async function frozen(root: string) {
  const findings = await checkFrozen(root);
  return { code: findings.length ? 1 : 0, findings };
}
/** A copy of the bootstrap family, its frozen baseline and the format predicates, to change without touching the real tree. */
async function withCopy(body: (dir: string) => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), "contracts-frozen-"));
  try {
    cpSync(join(PACKAGE, "schemas", "bootstrap"), join(dir, "schemas", "bootstrap"), { recursive: true });
    cpSync(join(PACKAGE, "published", "bootstrap"), join(dir, "published", "bootstrap"), { recursive: true });
    for (const file of [
      "package.json",
      "src/formats.ts",
      "scripts/generate.ts",
      "scripts/schemas.ts",
      "scripts/vocabulary.ts",
    ]) {
      cpSync(join(PACKAGE, file), join(dir, file));
    }
    await body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function replaceIn(path: string, from: string, to: string): void {
  const text = readFileSync(path, "utf8");
  if (!text.includes(from)) expect.unreachable(`${path} contains ${from}`);
  writeFileSync(path, text.replace(from, to));
}

function edit(dir: string, name: string, from: string, to: string): void {
  replaceIn(join(dir, "schemas", "bootstrap", `${name}.schema.yaml`), from, to);
}

const BASELINE = "published/bootstrap/v1";

function isValidator(v: unknown): v is (data: unknown) => boolean {
  return typeof v === "function";
}

describe("bootstrap", () => {
  // Why: the bootstrap exists so that an old client can read the answer of a newer server; a client that
  // rejects a code it does not know could not even show the upgrade hint.
  it("a client decodes a bootstrap problem with a code it does not know, and still rejects a malformed one", () => {
    const later: unknown = JSON.parse(
      JSON.stringify({
        type: "urn:factory:problem:quota_exhausted",
        title: "Quota exhausted",
        status: 429,
        code: "quota_exhausted",
        retryable: true,
        correlationId: "corr-1",
        retryAfterMs: 1000,
      }),
    );
    expect(validateBootstrapProblem(later)).toBe(true);
    if (!validateBootstrapProblem(later)) return;
    const code: BootstrapProblem["code"] = later.code;
    if (code !== "quota_exhausted") expect.unreachable();

    const extraMember = { ...later, detail: "a member major 1 never had" };
    const notACode = { ...later, code: "quota exhausted" };
    expect(validateBootstrapProblem(extraMember)).toBe(false);
    expect(validateBootstrapProblem(notACode)).toBe(false);
  });

  // Why: a business Problem has members the closed bootstrap does not know; an old client must still read
  // its core (code, title, status) instead of failing to decode the error at all.
  it("the bootstrap core of a business problem decodes, and a body without a valid core does not", () => {
    const stale = readJson(join(PACKAGE, "fixtures", "valid", "common", "Problem", "stale-revision.json")).value;
    if (!(typeof stale === "object" && stale !== null)) expect.unreachable();
    expect(validateBootstrapProblem(stale)).toBe(false);
    expect(decodeProblemCore(stale)).toStrictEqual({
      type: "urn:factory:problem:stale_revision",
      title: "Stale revision",
      status: 409,
      code: "stale_revision",
      retryable: false,
      correlationId: "corr-7",
    });
    expect(decodeProblemCore({ code: "stale_revision", title: "Stale revision" })).toBe(undefined);
    const withGetter = Object.defineProperty({ ...stale }, "message", {
      enumerable: true,
      get() {
        throw new Error("a business member was read");
      },
    });
    if (decodeProblemCore(withGetter)?.code !== "stale_revision") expect.unreachable();
  });

  // Why: the status map is what every HTTP adapter answers with; access_denied answers 404 so a forbidden
  // target looks like a missing one, and a version error must use the codes clients branch on.
  it("the status map answers each code with its documented status", () => {
    expect([
      HTTP_STATUS.access_denied,
      HTTP_STATUS.unauthenticated,
      HTTP_STATUS.login_unavailable,
      HTTP_STATUS.client_too_old,
      HTTP_STATUS.unsupported_version,
      HTTP_STATUS.POLICY_STORE_UNAVAILABLE,
    ]).toStrictEqual([404, 401, 503, 410, 400, 503]);
    const stale: Problem = {
      type: problemType("stale_revision"),
      title: "Stale revision",
      status: HTTP_STATUS.stale_revision,
      code: "stale_revision",
      retryable: false,
      correlationId: "corr-2",
    };
    expect([stale.type, stale.status]).toStrictEqual(["urn:factory:problem:stale_revision", 409]);
  });

  // Why: rate_limited is a bootstrap code only (reserved, 429); a business Problem cannot carry it until it
  // joins ProblemCode, while a bootstrap problem can.
  it("rate_limited has a status and is a bootstrap code, not a business one", () => {
    const limited = {
      type: problemType("rate_limited"),
      title: "Rate limited",
      status: HTTP_STATUS.rate_limited,
      code: "rate_limited",
      retryable: true,
      correlationId: "corr-3",
    };
    if (limited.status !== 429) expect.unreachable();
    expect(validateBootstrapProblem(limited)).toBe(true);
    expect(contracts.validateProblem(limited)).toBe(false);
  });

  // Why: new codes and better documentation are the only changes an old client survives; they must pass.
  it("the frozen check accepts a new code and changed documentation", async () => {
    await withCopy(async (dir) => {
      edit(dir, "BootstrapProblem", "        rate_limited,\n", "        rate_limited,\n        quota_exhausted,\n");
      edit(dir, "VersionsResponse", "description: Every major served", "description: All majors served");
      expect(await frozen(dir)).toStrictEqual({ code: 0, findings: [] });
    });
  });

  // Why: every other change breaks a client that already decodes major 1, and each must be caught however
  // it is made: in the schema at any depth (a changed or added field, also one named description, a
  // removed code, a new code outside the code pattern, a reference into a family that moves on its own, a
  // shape gone or new), in the baseline edited along with it or deleted with it, or in the code that
  // turns the text into a validator (format predicates, generator, format and annotation lists, Ajv version), which the text does not show.
  it("the frozen check rejects any other change to the bootstrap family, at each place it can be made", async () => {
    const schema = (name: string): string => `schemas/bootstrap/${name}.schema.yaml`;
    const cases: [string, (dir: string) => void, [string, ...string[]]][] = [
      [
        "field type",
        (d) => edit(d, "BootstrapProblem", "retryable: { type: boolean }", "retryable: { type: string }"),
        [schema("BootstrapProblem")],
      ],
      [
        "optional member",
        (d) => edit(d, "BootstrapProblem", "  retryable:", "  detail: { type: string }\n  retryable:"),
        [schema("BootstrapProblem")],
      ],
      [
        "member named like a documentation keyword",
        (d) =>
          edit(d, "VersionsResponse", "        current:", "        description: { type: string }\n        current:"),
        [schema("VersionsResponse")],
      ],
      ["nested field", (d) => edit(d, "VersionsResponse", "minItems: 1", "minItems: 0"), [schema("VersionsResponse")]],
      ["removed code", (d) => edit(d, "BootstrapProblem", "        rate_limited,\n", ""), [schema("BootstrapProblem")]],
      [
        "new code outside the code pattern",
        (d) => edit(d, "BootstrapProblem", "        rate_limited,\n", "        rate_limited,\n        bad-code,\n"),
        [schema("BootstrapProblem")],
      ],
      [
        "ref out of the family",
        (d) =>
          edit(
            d,
            "BootstrapProblem",
            'correlationId: { type: string, pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" }',
            'correlationId: { $ref: "urn:factory:common:Id:1" }',
          ),
        [schema("BootstrapProblem")],
      ],
      [
        "removed shape",
        (d) => rmSync(join(d, "schemas", "bootstrap", "VersionsResponse.schema.yaml")),
        [schema("VersionsResponse")],
      ],
      [
        "new shape",
        (d) =>
          cpSync(
            join(d, "schemas", "bootstrap", "VersionsResponse.schema.yaml"),
            join(d, "schemas", "bootstrap", "Extra.schema.yaml"),
          ),
        [schema("Extra")],
      ],
      [
        "baseline edited with the schema",
        (d) => {
          edit(d, "BootstrapProblem", "maxLength: 200", "maxLength: 199");
          replaceIn(join(d, BASELINE, "BootstrapProblem.schema.json"), '"maxLength": 200', '"maxLength": 199');
        },
        [`${BASELINE}/BootstrapProblem.schema.json`],
      ],
      [
        "baseline deleted with the schema",
        (d) => {
          rmSync(join(d, "schemas", "bootstrap", "VersionsResponse.schema.yaml"));
          rmSync(join(d, BASELINE, "VersionsResponse.schema.json"));
        },
        [`${BASELINE}/VersionsResponse.schema.json`, schema("VersionsResponse")],
      ],
      [
        "sample corpus edited",
        (d) => replaceIn(join(d, BASELINE, "corpus.json"), '"corr-1"', '"corr-x"'),
        [`${BASELINE}/corpus.json`],
      ],
      [
        "format predicate changed",
        (d) =>
          replaceIn(
            join(d, "src", "formats.ts"),
            "export function uri(value: string): boolean {",
            'export function uri(value: string): boolean {\n  if (value.startsWith("urn:")) return false;',
          ),
        ["src/formats.ts", `${BASELINE}/corpus.json`],
      ],
      [
        "format predicate narrowed to a case no hand-picked sample had",
        (d) =>
          replaceIn(
            join(d, "src", "formats.ts"),
            "export function uri(value: string): boolean {",
            "export function uri(value: string): boolean {\n  if (/:v[0-9]+$/.test(value)) return false;",
          ),
        ["src/formats.ts", `${BASELINE}/corpus.json`],
      ],
      [
        "generator changed",
        (d) =>
          replaceIn(
            join(d, "scripts", "generate.ts"),
            "export function expand(",
            "// changed\nexport function expand(",
          ),
        ["scripts/generate.ts"],
      ],
      [
        "format list changed",
        (d) => replaceIn(join(d, "scripts", "vocabulary.ts"), '"uri", "uuid"]', '"uri", "uuid", "email"]'),
        ["scripts/vocabulary.ts"],
      ],
      [
        "validator library changed",
        (d) => replaceIn(join(d, "package.json"), '"ajv": "8.20.0"', '"ajv": "8.20.1"'),
        ["package.json"],
      ],
    ];
    for (const [name, change, files] of cases) {
      await withCopy(async (dir) => {
        change(dir);
        const r = await frozen(dir);
        expect(r.code, name).toBe(1);
        expect(
          r.findings.map((f) => [f.rule, f.file]),
          name,
        ).toStrictEqual(files.map((file) => ["bootstrap-frozen", file]));
      });
    }
  });

  // Why: the frozen check runs its corpus through validators it compiles itself; services run the
  // committed generated ones, and a consumer of the published baseline runs any standard validator. All
  // must give the same verdict on every frozen sample (an unknown code included).
  it("the generated validators and the published baseline accept and reject exactly the frozen samples", () => {
    const corpus: Readonly<Record<string, { readonly accept: unknown[]; readonly reject: unknown[] }>> = JSON.parse(
      readFileSync(join(PACKAGE, BASELINE, "corpus.json"), "utf8"),
    );
    const exported = new Map<string, unknown>(Object.entries(contracts));
    for (const [name, sets] of Object.entries(corpus)) {
      const validate = exported.get(`validate${name}`);
      if (!isValidator(validate)) expect.unreachable(name);
      const { accept, reject } = sets;
      const standard = new Ajv2020({ strict: false, formats }).compile(
        JSON.parse(readFileSync(join(PACKAGE, BASELINE, `${name}.schema.json`), "utf8")),
      );
      for (const check of [validate, standard]) {
        for (const sample of accept) expect(check(sample), `${name} accepts ${JSON.stringify(sample)}`).toBe(true);
        for (const sample of reject) expect(check(sample), `${name} rejects ${JSON.stringify(sample)}`).toBe(false);
      }
    }
  });
});

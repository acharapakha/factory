// The generator (spec §8.3): expand, bundle, types, validators with the ESM rewrite, Biome format,
// and the freshness check that compares its output with the committed generated/. Dev-only.

import { spawnSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { parse as parseJs } from "acorn";
import { _, Ajv2020 } from "ajv/dist/2020.js";
import standaloneModule from "ajv/dist/standalone/index.js";
import { compile } from "json-schema-to-typescript";
import type { Finding } from "./checks.ts";
import { ANNOTATIONS, FORMATS, lintSchemas } from "./profile.ts";
import { type Authored, isObject, type JsonObject, loadSchemas, mapSchema, parseId } from "./schemas.ts";

// Ajv's standalone module is CommonJS: its module.exports is the function, and `.default` points at it too.
const standalone = standaloneModule.default;

/** The generator cannot run on this input; the CLI reports it as an input error (exit 2). */
export class GenerationError extends Error {}

/** The kernel module that branded ID types come from (§6.3 `x-factory-brand`). */
const KERNEL = "@acharapakha/factory-kernel";

/**
 * Where the generated validators find the §6.5 format predicates, relative to generated/validators/.
 * The module must provide each name in FORMATS as a `(value: string) => boolean`, either as the default
 * export (a record keyed by format name) or as named exports with those exact names.
 * TODO(P03-T03): src/formats.ts is written by P03-T03; this ticket only points at it.
 */
const FORMATS_MODULE = "../../src/formats.ts";

function idOf(s: Authored): string {
  return String(s.schema.$id);
}

/**
 * Step 3, expand, into the published form:
 * - a declared map (`x-factory-map` with `additionalProperties: <value>`) becomes
 *   `patternProperties: { <key>: <value> }` with `additionalProperties: false`;
 * - an open enum (`x-factory-open`) keeps its known members as `x-extensible-enum`, the form oasdiff
 *   reads (P03-T01 d), and drops `enum`, so a consumer's validator accepts a member it does not know.
 * `x-factory-generic` needs the generic templates of the `common` family, which P03-T05 writes;
 * until then a schema that uses it fails loudly here rather than generating something partial.
 */
export function expand(schemas: readonly Authored[]): Authored[] {
  return schemas.map((s) => {
    const schema = mapSchema(s.schema, (node) => {
      if (node["x-factory-generic"] !== undefined) {
        throw new GenerationError(
          `${s.file}: x-factory-generic is not expanded yet; the generic templates arrive with P03-T05`,
        );
      }
      if (node["x-factory-open"] === true && Array.isArray(node.enum)) {
        const { enum: known, ...rest } = node;
        return { ...rest, "x-extensible-enum": known };
      }
      const map = node["x-factory-map"];
      if (!isObject(map) || typeof map.key !== "string" || !isObject(node.additionalProperties)) return node;
      return { ...node, patternProperties: { [map.key]: node.additionalProperties }, additionalProperties: false };
    });
    return { ...s, schema };
  });
}

/** OpenAPI component name of a schema ID: `<Name>_v<major>` (§8.3 step 4). */
function componentName(id: string): string {
  const p = parseId(id);
  if (p === undefined) throw new GenerationError(`${id} is not a schema URN`);
  return `${p.name}_v${p.major}`;
}

/**
 * Step 4, bundle: the components for an OpenAPI or AsyncAPI document. Each URN `$ref` becomes
 * `#/components/schemas/<Name>_v<major>`, and `$id`/`$schema` are dropped so no component changes the
 * base URI. oasdiff refuses `urn:` references (P03-T01 d), so this is the only form those tools see.
 */
export function bundle(schemas: readonly Authored[]): Record<string, JsonObject> {
  const out: Record<string, JsonObject> = {};
  const owner = new Map<string, string>();
  for (const s of schemas) {
    const name = componentName(idOf(s));
    const clash = owner.get(name);
    if (clash !== undefined) {
      throw new GenerationError(`${s.file} and ${clash} both bundle as ${name}; rename one of them`);
    }
    owner.set(name, s.file);
    const { $id: _id, $schema: _schema, ...rest } = s.schema;
    out[name] = mapSchema(rest, (node) =>
      typeof node.$ref === "string" ? { ...node, $ref: `#/components/schemas/${componentName(node.$ref)}` } : node,
    );
  }
  return out;
}

/** Step 5, types: one module per schema, generated/types/<family>/<Name>.ts. */
async function emitTypes(schemas: readonly Authored[]): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  for (const s of schemas) {
    const imports = new Map<string, Set<string>>();
    const need = (module: string, name: string): void => {
      const names = imports.get(module) ?? new Set<string>();
      names.add(name);
      imports.set(module, names);
    };
    const used = new Map<string, string>();
    const prepared = mapSchema(s.schema, (node) => {
      if (typeof node.$ref === "string") {
        const p = parseId(node.$ref);
        if (p === undefined) throw new GenerationError(`${s.file}: ${node.$ref} is not a schema URN`);
        const prior = used.get(p.name);
        if (prior !== undefined && prior !== node.$ref) {
          throw new GenerationError(`${s.file} refers to two schemas named ${p.name}; rename one of them`);
        }
        used.set(p.name, node.$ref);
        if (p.family !== s.family || p.name !== s.name) need(`../${p.family}/${p.name}.ts`, p.name);
        return { tsType: p.name };
      }
      const brand = node["x-factory-brand"];
      if (typeof brand === "string") {
        // Aliased: a schema may share its name with the brand it carries. PascalCase names have no "_".
        need(KERNEL, `${brand} as Kernel_${brand}`);
        return { ...node, tsType: `Kernel_${brand}` };
      }
      if (node["x-factory-open"] === true && Array.isArray(node.enum)) {
        return { ...node, tsType: [...node.enum.map((v) => JSON.stringify(v)), "(string & {})"].join(" | ") };
      }
      // Literal values are data: json-schema-to-typescript would otherwise read a "$ref" inside a
      // const or enum as a reference. Non-primitive literals become their JSON spelled as a TS type.
      const literals = node.const !== undefined ? [node.const] : Array.isArray(node.enum) ? node.enum : [];
      if (literals.some((v) => typeof v === "object" && v !== null)) {
        const { const: _const, enum: _enum, examples: _examples, ...rest } = node;
        return { ...rest, tsType: literals.map((v) => JSON.stringify(v)).join(" | ") };
      }
      if (node.examples !== undefined) {
        const { examples: _examples, ...rest } = node;
        return rest;
      }
      // A nested title would become its own declaration and could clash with an imported name;
      // only the root names a declaration.
      if (node !== s.schema && node.title !== undefined) {
        const { title: _title, ...rest } = node;
        return rest;
      }
      return node;
    });
    const { $id: _id, $schema: _schema, ...root } = prepared;
    const ts = await compile({ ...root, title: s.name }, s.name, {
      bannerComment: "",
      additionalProperties: false,
      declareExternallyReferenced: true,
      format: false,
      ignoreMinAndMaxItems: true,
      strictIndexSignatures: true,
      unknownAny: true,
    });
    const head = [...imports]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([module, names]) => `import type { ${[...names].sort().join(", ")} } from "${module}";\n`)
      .join("");
    files.set(`types/${s.family}/${s.name}.ts`, `${head}${head === "" ? "" : "\n"}${ts}`);
  }
  return files;
}

/** A `require(<string literal>)` call in generated code: where it sits and what it loads. */
interface RequireCall {
  readonly start: number;
  readonly end: number;
  readonly module: string | undefined;
}

/** Every call of `require` in a module, found by parsing it: string data that spells require( is not a call. */
function requireCalls(source: string): RequireCall[] {
  const calls: RequireCall[] = [];
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const v of value) visit(v);
      return;
    }
    if (typeof value !== "object" || value === null) return;
    if (
      "type" in value &&
      value.type === "CallExpression" &&
      "callee" in value &&
      typeof value.callee === "object" &&
      value.callee !== null &&
      "name" in value.callee &&
      value.callee.name === "require" &&
      "start" in value &&
      typeof value.start === "number" &&
      "end" in value &&
      typeof value.end === "number" &&
      "arguments" in value &&
      Array.isArray(value.arguments)
    ) {
      const [arg, ...rest] = value.arguments;
      const literal =
        rest.length === 0 && typeof arg === "object" && arg !== null && "value" in arg && typeof arg.value === "string"
          ? arg.value
          : undefined;
      calls.push({ start: value.start, end: value.end, module: literal });
    }
    for (const child of Object.values(value)) visit(child);
  };
  visit(parseJs(source, { ecmaVersion: "latest", sourceType: "module" }));
  return calls;
}

/**
 * Turns Ajv's standalone output into ESM: every `require("<m>")` call expression (not statement:
 * formats appear as `require(...)["date-time"]`) becomes a hoisted static import, and
 * `ajv/dist/runtime/*` gets its `.js`. Throws on a call it cannot rewrite (§8.3 step 6).
 */
export function toEsm(source: string): string {
  const names = new Map<string, string>(); // module specifier -> binding
  const calls = requireCalls(source)
    .sort((a, b) => a.start - b.start)
    .map((call) => {
      const m = call.module;
      if (m === undefined) {
        throw new GenerationError("the standalone validator code still holds require( with a non-literal argument");
      }
      const spec = m.startsWith("ajv/dist/runtime/") && !m.endsWith(".js") ? `${m}.js` : m;
      const name = names.get(spec) ?? `req${names.size}`;
      names.set(spec, name);
      return { ...call, name };
    });
  let body = source;
  for (const call of calls.reverse()) body = `${body.slice(0, call.start)}${call.name}${body.slice(call.end)}`;
  if (requireCalls(body).length > 0) {
    throw new GenerationError("the standalone validator code still holds require( after the ESM rewrite");
  }
  const imports = [...names].map(
    ([spec, name]) =>
      `import * as ${name}__ns from ${JSON.stringify(spec)};\nconst ${name} = ${name}__ns.default ?? ${name}__ns;\n`,
  );
  return `${imports.join("")}${body}`;
}

/** Step 6, validators: one standalone module per family, generated/validators/<family>.js + .d.ts. */
function emitValidators(schemas: readonly Authored[]): Map<string, string> {
  const stub = (): boolean => true; // compile-time only: the code refers to FORMATS_MODULE instead
  // One Ajv per family: its counters (validateN, schemaN) then depend only on what that family's
  // module reaches, so adding a schema elsewhere does not rewrite this family's file.
  const ajvFor = (): Ajv2020 => {
    const ajv = new Ajv2020({
      strict: true,
      allErrors: true,
      discriminator: true,
      code: { source: true, esm: true, formats: _`require(${FORMATS_MODULE})` },
      formats: Object.fromEntries(FORMATS.map((f) => [f, stub])),
    });
    for (const keyword of [...ANNOTATIONS, "x-extensible-enum"]) ajv.addKeyword(keyword);
    for (const s of schemas) ajv.addSchema(s.schema, idOf(s));
    return ajv;
  };

  const files = new Map<string, string>();
  const families = [...new Set(schemas.map((s) => s.family))].sort();
  for (const family of families) {
    const members = schemas.filter((s) => s.family === family);
    const exportsMap = Object.fromEntries(members.map((s) => [`validate${s.name}`, idOf(s)]));
    let source: string;
    try {
      source = standalone(ajvFor(), exportsMap);
    } catch (e) {
      throw new GenerationError(
        `family ${family}: Ajv refused the schemas: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
    files.set(`validators/${family}.js`, toEsm(source));
    const types = members.map((s) => `import type { ${s.name} } from "../types/${family}/${s.name}.ts";\n`).join("");
    const decls = members.map((s) => `export declare const validate${s.name}: Validator<${s.name}>;\n`).join("");
    files.set(
      `validators/${family}.d.ts`,
      `import type { ErrorObject } from "ajv";\n${types}\n` +
        "/** A standalone Ajv validator: a type guard that leaves its errors on the function. */\n" +
        "interface Validator<T> {\n  (data: unknown): data is T;\n  errors?: ErrorObject[] | null;\n}\n\n" +
        decls,
    );
  }
  return files;
}

/** generated/index.ts: every type and validator, for the package entry to re-export. */
function emitIndex(schemas: readonly Authored[]): Map<string, string> {
  if (schemas.length === 0) return new Map();
  const lines = schemas.flatMap((s) => [
    `export type { ${s.name} } from "./types/${s.family}/${s.name}.ts";`,
    `export { validate${s.name} } from "./validators/${s.family}.js";`,
  ]);
  return new Map([["index.ts", `${lines.join("\n")}\n`]]);
}

function findUp(from: string, name: string): string {
  for (let dir = from; ; dir = dirname(dir)) {
    if (existsSync(join(dir, name))) return join(dir, name);
    if (dirname(dir) === dir) throw new GenerationError(`no ${name} above ${from}`);
  }
}

function writeTree(dir: string, files: ReadonlyMap<string, string>): void {
  for (const [path, content] of files) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
}

/** The regular files under `dir`, and the paths of anything else (symlinks, sockets) found there. */
function readTree(dir: string): { readonly files: Map<string, string>; readonly odd: string[] } {
  const files = new Map<string, string>();
  const odd: string[] = [];
  if (!existsSync(dir)) return { files, odd };
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    const path = join(entry.parentPath, entry.name);
    const rel = relative(dir, path).split("\\").join("/");
    if (entry.isFile()) files.set(rel, readFileSync(path, "utf8"));
    else if (!entry.isDirectory()) odd.push(rel);
  }
  return { files, odd };
}

/**
 * Step 9: format with the repo's Biome config, assists (import order) included and the linter off,
 * so the output is a fixed point of the repo's own `biome check --write` and passes `biome ci`.
 */
function format(files: ReadonlyMap<string, string>): Map<string, string> {
  if (files.size === 0) return new Map();
  const dir = mkdtempSync(join(tmpdir(), "contracts-gen-"));
  try {
    writeTree(dir, files);
    const biome = createRequire(import.meta.url).resolve("@biomejs/biome/bin/biome");
    const config = findUp(import.meta.dirname, "biome.json");
    const r = spawnSync(
      process.execPath,
      [biome, "check", "--write", "--linter-enabled=false", "--config-path", config, dir],
      {
        encoding: "utf8",
      },
    );
    if (r.status !== 0) throw new GenerationError(`biome check --write failed: ${r.stderr || r.stdout}`);
    return readTree(dir).files;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Loads and lints once; `undefined` when the profile has findings. */
function lintedSchemas(root: string): { readonly schemas: readonly Authored[] | undefined; readonly count: number } {
  const loaded = loadSchemas(root);
  const count = loaded.findings.length + lintSchemas(loaded.schemas).length;
  return { schemas: count === 0 ? loaded.schemas : undefined, count };
}

/** Every generated file, formatted, keyed by its path under generated/. */
async function generateFrom(schemas: readonly Authored[]): Promise<Map<string, string>> {
  const authored = [...schemas].sort((a, b) => (idOf(a) < idOf(b) ? -1 : 1));
  const published = expand(authored);
  // Types read the authored form: a map's `additionalProperties: <value>` is already the TS index signature.
  const files = new Map([...(await emitTypes(authored)), ...emitValidators(published), ...emitIndex(authored)]);
  return format(files);
}

/** `contracts generate`: replaces <root>/generated with fresh output. */
export async function writeGenerated(root: string): Promise<number> {
  if (!existsSync(join(root, "schemas"))) {
    throw new GenerationError(`${root} has no schemas/ folder; refusing to clear generated/`);
  }
  const { schemas, count } = lintedSchemas(root);
  if (schemas === undefined) {
    throw new GenerationError(`the profile has ${count} finding(s); run "contracts check --only profile"`);
  }
  const files = await generateFrom(schemas);
  rmSync(join(root, "generated"), { recursive: true, force: true });
  writeTree(join(root, "generated"), files);
  return files.size;
}

const REGENERATE =
  'Run "pnpm --filter @acharapakha/factory-contracts run generate"; never edit generated files by hand';

/** The `freshness` check: the committed generated/ equals what the generator writes now. */
export async function freshness(root: string): Promise<readonly Finding[]> {
  const { schemas } = lintedSchemas(root);
  if (schemas === undefined) {
    return [
      {
        check: "freshness",
        rule: "blocked",
        file: "schemas",
        what: "the generator cannot run while the profile has findings",
        fix: "Fix the profile findings first",
      },
    ];
  }
  const want = await generateFrom(schemas);
  const out = join(root, "generated");
  const notAFile = (file: string): Finding => ({
    check: "freshness",
    rule: "not-a-file",
    file,
    what: "generated/ holds only directories and regular files the generator writes",
    fix: 'Remove it, then run "pnpm --filter @acharapakha/factory-contracts run generate"',
  });
  if (existsSync(out) && lstatSync(out).isSymbolicLink()) return [notAFile("generated")];
  const { files: have, odd } = readTree(out);
  const findings: Finding[] = odd.sort().map((path) => notAFile(`generated/${path}`));
  for (const path of [...new Set([...want.keys(), ...have.keys()])].sort()) {
    const file = `generated/${path}`;
    const w = want.get(path);
    const h = have.get(path);
    if (w === h) continue;
    if (h === undefined) {
      findings.push({
        check: "freshness",
        rule: "missing",
        file,
        what: "the generator writes this file but it is not committed",
        fix: REGENERATE,
      });
    } else if (w === undefined) {
      findings.push({
        check: "freshness",
        rule: "extra",
        file,
        what: "this file is not something the generator writes",
        fix: REGENERATE,
      });
    } else {
      findings.push({
        check: "freshness",
        rule: "stale",
        file,
        what: "this file differs from what the generator writes",
        fix: REGENERATE,
      });
    }
  }
  return findings;
}

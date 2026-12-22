// Compatibility gate (`contracts compat`) and baseline generator (`contracts baseline`).
// Compares current schemas, HTTP OpenAPI documents and Temporal declarations against frozen
// baselines in published/:
// - runs oasdiff on public HTTP, instance HTTP and a synthetic compat OpenAPI 3.1 document
//   (fails closed with `unavailable` when oasdiff is not installed);
// - runs directional fixtures (old fixtures through new validators, new fixtures through old
//   validators);
// - checks declaration semantics digests, contract_lifecycle transitions, version bumps and
//   historical_only fixture retention.
// Purely added contracts pass without manual baseline edits; `contracts baseline` regenerates
// all non-bootstrap baselines in one step, leaving the frozen published/bootstrap/v1/ untouched.
// Dev-only.

import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parseDocument } from "yaml";
import { digest } from "../src/digest.ts";
import formats from "../src/formats.ts";
import type { Finding } from "./checks.ts";
import { DOCUMENTS, formatJson } from "./documents.ts";
import { closure } from "./events.ts";
import { bundle, expand, lintedSchemas, validatorAjv } from "./generate.ts";
import { isTemplate } from "./profile.ts";
import { type Authored, isJson, isObject, type Json, type JsonObject, parseId } from "./schemas.ts";

const CHECK = "compat";
const PUBLISHED = "published";
const SEVERITY_LEVELS = join(import.meta.dirname, "oasdiff-severity-levels.txt");
const DOC_KEYS: ReadonlySet<string> = new Set(["description", "$comment", "examples"]);
const DATA_KEYS: ReadonlySet<string> = new Set(["const", "enum", "examples"]);
const NAME_KEYS: ReadonlySet<string> = new Set(["properties", "patternProperties"]);

interface BaselineFixture {
  readonly name: string;
  readonly value: Json;
  readonly projectId?: string;
}

interface BaselineDeclaration {
  readonly id: string;
  readonly version: string;
  readonly lifecycle: string;
  readonly input: string;
  readonly output: readonly string[];
  readonly semanticsDigest?: string;
}

interface BaselineManifest {
  readonly family: string;
  readonly major: number;
  readonly lifecycle: string;
  readonly schemas: Readonly<Record<string, { readonly name: string; readonly digest: string }>>;
  readonly declarations: Readonly<Record<string, BaselineDeclaration>>;
}

interface LoadedDecl {
  readonly file: string;
  readonly id: string;
  readonly version: string;
  readonly lifecycle: string;
  readonly input: string;
  readonly output: readonly string[];
  readonly semanticsDigest?: string;
}

function finding(rule: string, file: string, what: string, fix: string): Finding {
  return { check: CHECK, rule, file, what, fix };
}

/** A schema whose `$comment` marks it `lifecycle: draft` is free to change before publication. */
export function isDraftSchema(schema: JsonObject): boolean {
  return typeof schema.$comment === "string" && /\blifecycle:\s*draft\b/.test(schema.$comment);
}

/**
 * Builds the synthetic OpenAPI 3.1 compat document: every published (non-draft, non-template)
 * schema appears as both a request body (consumer side) and a 200 response (producer side),
 * with all transitive `$ref` targets bundled under `#/components/schemas/`.
 */
export function buildCompatDocument(allExpanded: readonly Authored[]): JsonObject {
  const published = allExpanded
    .filter((s) => !isTemplate(s.schema) && !isDraftSchema(s.schema))
    .sort((a, b) => (String(a.schema.$id) < String(b.schema.$id) ? -1 : 1));

  const roots = published.map((s) => String(s.schema.$id));
  const paths: Record<string, JsonObject> = {};

  for (const s of published) {
    const id = String(s.schema.$id);
    const parsed = parseId(id);
    if (parsed === undefined) continue;
    const component = `${parsed.name}_v${parsed.major}`;
    const ref = { $ref: `#/components/schemas/${component}` };
    const path = `/schemas/${parsed.family}/${parsed.name}/v${parsed.major}`;
    paths[path] = {
      post: {
        operationId: component,
        requestBody: {
          required: true,
          content: { "application/json": { schema: ref } },
        },
        responses: {
          "200": {
            description: "OK",
            content: { "application/json": { schema: ref } },
          },
        },
      },
    };
  }

  return {
    openapi: "3.1.0",
    info: { title: "Factory compat", version: "1.0.0" },
    paths,
    components: {
      schemas: bundle(closure(allExpanded, roots)),
    },
  };
}

/** Reads valid fixtures under `fixtures/valid/<family>/<Name>/*.json`. */
function readValidFixtures(root: string, schemas: readonly Authored[]): Map<string, BaselineFixture[]> {
  const byKey = new Map(schemas.map((s) => [`${s.family}/${s.name}`, String(s.schema.$id)]));
  const out = new Map<string, BaselineFixture[]>();
  const validRoot = join(root, "fixtures", "valid");
  if (!existsSync(validRoot)) return out;

  for (const family of readdirSync(validRoot).sort()) {
    const famDir = join(validRoot, family);
    if (family.startsWith(".") || !statSync(famDir).isDirectory()) continue;
    for (const name of readdirSync(famDir).sort()) {
      const shapeDir = join(famDir, name);
      if (name.startsWith(".") || !statSync(shapeDir).isDirectory()) continue;
      const id = byKey.get(`${family}/${name}`);
      if (id === undefined) continue;
      const list: BaselineFixture[] = [];
      for (const file of readdirSync(shapeDir).sort()) {
        if (!file.endsWith(".json") || file.startsWith(".")) continue;
        const parsed: unknown = JSON.parse(readFileSync(join(shapeDir, file), "utf8"));
        if (!isJson(parsed) || !isObject(parsed) || !("value" in parsed)) continue;
        const projectId = typeof parsed.projectId === "string" ? parsed.projectId : undefined;
        list.push({
          name: file.slice(0, -5),
          value: parsed.value,
          ...(projectId !== undefined ? { projectId } : {}),
        });
      }
      if (list.length > 0) out.set(id, list);
    }
  }
  return out;
}

/** Loads Temporal declarations from `temporal/{activities,children,signals,updates}/*.yaml`. */
function loadDeclarations(root: string): LoadedDecl[] {
  const base = join(root, "temporal");
  if (!existsSync(base)) return [];
  const out: LoadedDecl[] = [];
  for (const folder of ["activities", "children", "signals", "updates"]) {
    const dir = join(base, folder);
    if (!existsSync(dir) || !statSync(dir).isDirectory()) continue;
    for (const file of readdirSync(dir).sort()) {
      if (!file.endsWith(".yaml") || file.startsWith(".")) continue;
      const rel = `temporal/${folder}/${file}`;
      const doc = parseDocument(readFileSync(join(dir, file), "utf8"), { uniqueKeys: true, prettyErrors: false });
      if (doc.errors.length > 0) continue;
      const raw: unknown = doc.toJS();
      if (!isJson(raw) || !isObject(raw)) continue;
      const { id, version, lifecycle, input, output, semantics } = raw;
      if (
        typeof id !== "string" ||
        typeof version !== "string" ||
        typeof lifecycle !== "string" ||
        typeof input !== "string"
      ) {
        continue;
      }
      const outs: string[] =
        typeof output === "string"
          ? [output]
          : Array.isArray(output)
            ? output.filter((x): x is string => typeof x === "string")
            : [];
      out.push({
        file: rel,
        id,
        version,
        lifecycle,
        input,
        output: outs,
        ...(typeof semantics === "string" ? { semanticsDigest: digest(semantics) } : {}),
      });
    }
  }
  return out.sort((a, b) => (a.id < b.id ? -1 : 1));
}

function writeFormattedJson(path: string, value: unknown, rel: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, formatJson(value, rel));
}

/**
 * Generates `published/` baselines in one step, leaving the frozen `published/bootstrap/` untouched.
 * Returns the list of written paths relative to `root`.
 */
export function writeBaselines(root: string): readonly string[] {
  const { schemas, settingsFindings } = lintedSchemas(root);
  if (schemas === undefined) {
    const detail =
      settingsFindings.length > 0
        ? settingsFindings.map((f) => `${f.check} ${f.rule} ${f.file}: ${f.what}. ${f.fix}`).join("\n")
        : "profile or settings check has findings; run `contracts check` first";
    throw new Error(detail);
  }

  const expanded = expand(schemas);
  const validFixtures = readValidFixtures(root, expanded);
  const declarations = loadDeclarations(root).filter((d) => d.lifecycle !== "draft");

  // Clean non-bootstrap baselines so stale files never linger; keep published/bootstrap untouched.
  const pubDir = join(root, PUBLISHED);
  if (existsSync(pubDir)) {
    for (const entry of readdirSync(pubDir)) {
      if (entry === "bootstrap") continue;
      rmSync(join(pubDir, entry), { recursive: true, force: true });
    }
  }

  const written: string[] = [];

  // Include every published (non-draft, non-template) schema plus its transitive $ref closure
  // so old baseline validators always resolve every reference.
  const publishedRoots = expanded
    .filter((s) => !isTemplate(s.schema) && !isDraftSchema(s.schema))
    .map((s) => String(s.schema.$id));
  const publishedSet = new Set(publishedRoots);
  const closed = closure(expanded, publishedRoots);

  // Group non-bootstrap schemas in the published closure by `<family>/v<major>`.
  const groups = new Map<string, { family: string; major: number; schemas: Authored[] }>();
  for (const s of closed) {
    if (s.family === "bootstrap" || isTemplate(s.schema)) continue;
    const parsed = parseId(String(s.schema.$id));
    if (parsed === undefined) continue;
    const key = `${parsed.family}/v${parsed.major}`;
    const group = groups.get(key) ?? { family: parsed.family, major: parsed.major, schemas: [] };
    group.schemas.push(s);
    groups.set(key, group);
  }

  // Group published declarations by their input schema's family and major.
  const declsByGroup = new Map<string, BaselineDeclaration[]>();
  for (const d of declarations) {
    const parsed = parseId(d.input);
    if (parsed === undefined) continue;
    const key = `${parsed.family}/v${parsed.major}`;
    const list = declsByGroup.get(key) ?? [];
    list.push({
      id: d.id,
      version: d.version,
      lifecycle: d.lifecycle,
      input: d.input,
      output: d.output,
      ...(d.semanticsDigest !== undefined ? { semanticsDigest: d.semanticsDigest } : {}),
    });
    declsByGroup.set(key, list);
  }

  for (const [key, group] of [...groups].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const sorted = [...group.schemas].sort((a, b) => (String(a.schema.$id) < String(b.schema.$id) ? -1 : 1));
    const schemaMap: Record<string, JsonObject> = {};
    const manifestSchemas: Record<string, { readonly name: string; readonly digest: string }> = {};
    const fixtureMap: Record<string, readonly BaselineFixture[]> = {};

    for (const s of sorted) {
      const id = String(s.schema.$id);
      schemaMap[id] = s.schema;
      if (!publishedSet.has(id)) continue;
      manifestSchemas[id] = { name: s.name, digest: digest(s.schema) };
      const fx = validFixtures.get(id);
      if (fx !== undefined && fx.length > 0) fixtureMap[id] = fx;
    }

    const manifestDecls: Record<string, BaselineDeclaration> = {};
    for (const d of declsByGroup.get(key) ?? []) {
      manifestDecls[d.id] = d;
    }

    const manifest: BaselineManifest = {
      family: group.family,
      major: group.major,
      lifecycle: "published",
      schemas: manifestSchemas,
      declarations: manifestDecls,
    };

    const dirRel = `${PUBLISHED}/${key}`;
    for (const [name, data] of [
      ["manifest.json", manifest],
      ["schemas.json", schemaMap],
      ["fixtures.json", fixtureMap],
    ] as const) {
      const rel = `${dirRel}/${name}`;
      writeFormattedJson(join(root, rel), data, rel);
      written.push(rel);
    }
  }

  // Snapshot HTTP OpenAPI documents if present.
  for (const surface of ["public", "instance"] as const) {
    const src = join(root, DOCUMENTS, `openapi.${surface}.v1.json`);
    if (!existsSync(src)) continue;
    const rel = `${PUBLISHED}/http/v1/openapi.${surface}.v1.json`;
    const parsed: unknown = JSON.parse(readFileSync(src, "utf8"));
    writeFormattedJson(join(root, rel), parsed, rel);
    written.push(rel);
  }

  // Snapshot the synthetic compat OpenAPI 3.1 document.
  const compatRel = `${PUBLISHED}/compat/v1/openapi.compat.v1.json`;
  writeFormattedJson(join(root, compatRel), buildCompatDocument(expanded), compatRel);
  written.push(compatRel);

  return written.sort();
}

/** Loads the contract_lifecycle transition graph from `machines/contract_lifecycle.machine.json`. */
function loadLifecycleTransitions(root: string): Map<string, Set<string>> {
  const local = join(root, "machines", "contract_lifecycle.machine.json");
  const fallback = join(import.meta.dirname, "..", "machines", "contract_lifecycle.machine.json");
  const path = existsSync(local) ? local : fallback;
  const raw: unknown = JSON.parse(readFileSync(path, "utf8"));
  const edges = new Map<string, Set<string>>();
  if (isJson(raw) && isObject(raw) && Array.isArray(raw.transitions)) {
    for (const t of raw.transitions) {
      if (isObject(t) && typeof t.from === "string" && typeof t.to === "string") {
        const next = edges.get(t.from) ?? new Set<string>();
        next.add(t.to);
        edges.set(t.from, next);
      }
    }
  }
  return edges;
}

/** Whether `to` is reachable from `from` in the contract_lifecycle machine (including `from === to`). */
function canReachLifecycle(edges: ReadonlyMap<string, ReadonlySet<string>>, from: string, to: string): boolean {
  if (from === to) return true;
  const seen = new Set<string>([from]);
  const queue = [from];
  while (queue.length > 0) {
    const cur = queue.shift();
    if (cur === undefined) break;
    for (const next of edges.get(cur) ?? []) {
      if (next === to) return true;
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return false;
}

type Position = "node" | "names" | "data";

function childPosition(position: Position, key: string): Position {
  if (position === "data") return "data";
  if (position === "names") return "node";
  if (DATA_KEYS.has(key)) return "data";
  return NAME_KEYS.has(key) ? "names" : "node";
}

/** Whether two schemas are structurally equal (ignoring documentation-only keys on schema nodes). */
function structurallyEqual(a: Json | undefined, b: Json | undefined, position: Position = "node"): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => structurallyEqual(item, b[i], position));
  }
  if (isObject(a) && isObject(b)) {
    const skip = position === "node" ? DOC_KEYS : new Set<string>();
    const keysA = Object.keys(a).filter((k) => !skip.has(k));
    const keysB = Object.keys(b).filter((k) => !skip.has(k));
    if (keysA.length !== keysB.length) return false;
    return keysA.every((k) => Object.hasOwn(b, k) && structurallyEqual(a[k], b[k], childPosition(position, k)));
  }
  return a === b;
}

function parseSemver(version: string): readonly [number, number, number] | undefined {
  const m = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(version);
  if (m === null) return undefined;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

type Bump = "none" | "patch" | "minor" | "major";

function bumpRank(b: Bump): number {
  return b === "none" ? 0 : b === "patch" ? 1 : b === "minor" ? 2 : 3;
}

function semverBump(oldVer: string, newVer: string): Bump {
  const a = parseSemver(oldVer);
  const b = parseSemver(newVer);
  if (a === undefined || b === undefined) return "none";
  if (b[0] > a[0]) return "major";
  if (b[0] === a[0] && b[1] > a[1]) return "minor";
  if (b[0] === a[0] && b[1] === a[1] && b[2] > a[2]) return "patch";
  return "none";
}

/** Runs oasdiff on one (base, revision) OpenAPI pair. */
function runOasdiff(
  bin: string,
  basePath: string,
  revPath: string,
  label: string,
): { readonly unavailable: boolean; readonly findings: readonly Finding[] } {
  const r = spawnSync(bin, ["breaking", "--fail-on", "WARN", "--severity-levels", SEVERITY_LEVELS, basePath, revPath], {
    encoding: "utf8",
  });
  if (r.error !== undefined) {
    return {
      unavailable: true,
      findings: [
        finding(
          "unavailable",
          "oasdiff",
          `oasdiff could not run (${r.error.message})`,
          "Install oasdiff 1.46.0 (or pass --oasdiff <path>) so compatibility checks can run",
        ),
      ],
    };
  }
  if (r.status === 0) return { unavailable: false, findings: [] };
  const detail = (r.stdout || r.stderr || `exited with status ${r.status}`).trim().split("\n").slice(0, 3).join("; ");
  if (r.status === 1) {
    return {
      unavailable: false,
      findings: [finding("breaking", label, detail, "Revert the breaking change or publish a new major version")],
    };
  }
  return {
    unavailable: false,
    findings: [
      finding(
        "oasdiff-error",
        label,
        `oasdiff exited ${r.status ?? "null"}: ${detail}`,
        "Check that both OpenAPI documents are valid OpenAPI 3.1",
      ),
    ],
  };
}

function parseManifest(raw: JsonObject): BaselineManifest | undefined {
  if (typeof raw.family !== "string" || typeof raw.major !== "number" || typeof raw.lifecycle !== "string") {
    return undefined;
  }
  const schemas: Record<string, { readonly name: string; readonly digest: string }> = {};
  if (isObject(raw.schemas)) {
    for (const [id, entry] of Object.entries(raw.schemas)) {
      if (isObject(entry) && typeof entry.name === "string" && typeof entry.digest === "string") {
        schemas[id] = { name: entry.name, digest: entry.digest };
      }
    }
  }
  const declarations: Record<string, BaselineDeclaration> = {};
  if (isObject(raw.declarations)) {
    for (const [id, entry] of Object.entries(raw.declarations)) {
      if (
        isObject(entry) &&
        typeof entry.id === "string" &&
        typeof entry.version === "string" &&
        typeof entry.lifecycle === "string" &&
        typeof entry.input === "string" &&
        Array.isArray(entry.output)
      ) {
        declarations[id] = {
          id: entry.id,
          version: entry.version,
          lifecycle: entry.lifecycle,
          input: entry.input,
          output: entry.output.filter((x): x is string => typeof x === "string"),
          ...(typeof entry.semanticsDigest === "string" ? { semanticsDigest: entry.semanticsDigest } : {}),
        };
      }
    }
  }
  return { family: raw.family, major: raw.major, lifecycle: raw.lifecycle, schemas, declarations };
}

export interface CompatOptions {
  readonly oasdiffBin?: string;
}

/** Runs the full compatibility gate against `published/` baselines. */
export function compatCheck(root: string, options: CompatOptions = {}): readonly Finding[] {
  const { schemas } = lintedSchemas(root);
  if (schemas === undefined) {
    return [
      finding(
        "blocked",
        "schemas",
        "compatibility checks cannot run while profile or settings checks have findings",
        "Fix the profile and settings findings first",
      ),
    ];
  }

  const out: Finding[] = [];
  const pubDir = join(root, PUBLISHED);
  const baseCompatPath = join(pubDir, "compat", "v1", "openapi.compat.v1.json");
  if (!existsSync(baseCompatPath)) {
    return [
      finding(
        "missing-baseline",
        `${PUBLISHED}/compat/v1/openapi.compat.v1.json`,
        "no published compatibility baseline exists",
        'Run "pnpm --filter @acharapakha/factory-contracts run baseline" to create the baseline',
      ),
    ];
  }

  const expanded = expand(schemas);
  const currentById = new Map(expanded.map((s) => [String(s.schema.$id), s]));

  // 1. Run oasdiff on public HTTP, instance HTTP and synthetic compat OpenAPI documents.
  const oasdiffBin = options.oasdiffBin ?? "oasdiff";
  const tmpDir = mkdtempSync(join(tmpdir(), "contracts-compat-"));
  try {
    const revCompatPath = join(tmpDir, "openapi.compat.v1.json");
    writeFileSync(revCompatPath, JSON.stringify(buildCompatDocument(expanded), null, 2));

    const pairs: { readonly label: string; readonly base: string; readonly rev: string }[] = [];
    for (const surface of ["public", "instance"] as const) {
      const base = join(pubDir, "http", "v1", `openapi.${surface}.v1.json`);
      const rev = join(root, DOCUMENTS, `openapi.${surface}.v1.json`);
      if (existsSync(base) && existsSync(rev)) {
        pairs.push({ label: `${DOCUMENTS}/openapi.${surface}.v1.json`, base, rev });
      }
    }
    pairs.push({ label: `${PUBLISHED}/compat/v1/openapi.compat.v1.json`, base: baseCompatPath, rev: revCompatPath });

    for (const pair of pairs) {
      const res = runOasdiff(oasdiffBin, pair.base, pair.rev, pair.label);
      out.push(...res.findings);
      if (res.unavailable) break;
    }
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }

  // 2. Load all baseline family schemas, fixtures and manifests (plus frozen bootstrap schemas for $ref resolution).
  const baselineAuthored: Authored[] = [];
  const baselineSchemas = new Map<string, JsonObject>();
  const publishedBaselineIds = new Set<string>();
  const baselineFixtures = new Map<string, { readonly file: string; readonly fixtures: readonly BaselineFixture[] }>();
  const baselineManifests = new Map<string, { readonly dir: string; readonly manifest: BaselineManifest }>();

  const bootDir = join(pubDir, "bootstrap", "v1");
  if (existsSync(bootDir)) {
    for (const file of readdirSync(bootDir).sort()) {
      if (!file.endsWith(".schema.json")) continue;
      const parsed: unknown = JSON.parse(readFileSync(join(bootDir, file), "utf8"));
      if (isJson(parsed) && isObject(parsed) && typeof parsed.$id === "string") {
        baselineAuthored.push({
          file: `${PUBLISHED}/bootstrap/v1/${file}`,
          family: "bootstrap",
          name: file.slice(0, -12),
          schema: parsed,
        });
      }
    }
  }

  for (const family of readdirSync(pubDir).sort()) {
    if (family === "bootstrap" || family === "http" || family === "compat" || family.startsWith(".")) continue;
    const famDir = join(pubDir, family);
    if (!statSync(famDir).isDirectory()) continue;
    for (const ver of readdirSync(famDir).sort()) {
      const verDir = join(famDir, ver);
      if (!ver.startsWith("v") || !statSync(verDir).isDirectory()) continue;
      const key = `${family}/${ver}`;
      const schemasPath = join(verDir, "schemas.json");
      const fixturesPath = join(verDir, "fixtures.json");
      const manifestPath = join(verDir, "manifest.json");

      if (existsSync(schemasPath)) {
        const raw: unknown = JSON.parse(readFileSync(schemasPath, "utf8"));
        if (isJson(raw) && isObject(raw)) {
          for (const [id, schema] of Object.entries(raw)) {
            if (!isObject(schema)) continue;
            const parsed = parseId(id);
            baselineSchemas.set(id, schema);
            baselineAuthored.push({
              file: `${PUBLISHED}/${key}/schemas.json`,
              family,
              name: parsed?.name ?? id,
              schema,
            });
          }
        }
      }
      if (existsSync(fixturesPath)) {
        const raw: unknown = JSON.parse(readFileSync(fixturesPath, "utf8"));
        if (isJson(raw) && isObject(raw)) {
          for (const [id, list] of Object.entries(raw)) {
            if (!Array.isArray(list)) continue;
            const entries: BaselineFixture[] = [];
            for (const item of list) {
              if (isObject(item) && typeof item.name === "string" && "value" in item) {
                entries.push({
                  name: item.name,
                  value: item.value,
                  ...(typeof item.projectId === "string" ? { projectId: item.projectId } : {}),
                });
              }
            }
            baselineFixtures.set(id, { file: `${PUBLISHED}/${key}/fixtures.json`, fixtures: entries });
          }
        }
      }
      if (existsSync(manifestPath)) {
        const raw: unknown = JSON.parse(readFileSync(manifestPath, "utf8"));
        const manifest = isJson(raw) && isObject(raw) ? parseManifest(raw) : undefined;
        if (manifest !== undefined) {
          for (const id of Object.keys(manifest.schemas)) publishedBaselineIds.add(id);
          baselineManifests.set(key, {
            dir: `${PUBLISHED}/${key}`,
            manifest,
          });
        }
      }
    }
  }

  // 3. Directional fixtures & removed-schema checks.
  const newAjv = validatorAjv(expanded, { formats });
  const oldAjv = baselineAuthored.length > 0 ? validatorAjv(baselineAuthored, { formats }) : undefined;
  const breakingSchemas = new Set<string>();

  for (const id of [...publishedBaselineIds].sort()) {
    if (!currentById.has(id)) {
      breakingSchemas.add(id);
      out.push(
        finding(
          "schema-removed",
          id,
          `published schema ${id} was removed`,
          "Restore the schema or retire its major through the contract lifecycle",
        ),
      );
    }
  }

  // Old baseline fixtures through new validators.
  for (const [id, { file, fixtures }] of [...baselineFixtures].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const validate = newAjv.getSchema(id);
    if (validate === undefined) continue;
    for (const fx of fixtures) {
      if (!validate(fx.value)) {
        breakingSchemas.add(id);
        const err = validate.errors?.[0];
        const why = err ? ` (${err.instancePath || "/"} ${err.message ?? ""})` : "";
        out.push(
          finding(
            "directional-old-to-new",
            file,
            `baseline fixture "${fx.name}" for ${id} is now rejected${why}`,
            "Revert the breaking schema change or publish a new major version",
          ),
        );
      }
    }
  }

  // Current valid fixtures through old baseline validators (only for schemas present in baseline;
  // purely added schemas have no baseline validator and pass without manual work).
  if (oldAjv !== undefined) {
    const currentFixtures = readValidFixtures(root, expanded);
    for (const [id, fixtures] of [...currentFixtures].sort(([a], [b]) => (a < b ? -1 : 1))) {
      if (!publishedBaselineIds.has(id)) continue;
      const validate = oldAjv.getSchema(id);
      if (validate === undefined) continue;
      const current = currentById.get(id);
      for (const fx of fixtures) {
        if (!validate(fx.value)) {
          breakingSchemas.add(id);
          const err = validate.errors?.[0];
          const why = err ? ` (${err.instancePath || "/"} ${err.message ?? ""})` : "";
          const file = current ? `fixtures/valid/${current.family}/${current.name}/${fx.name}.json` : id;
          out.push(
            finding(
              "directional-new-to-old",
              file,
              `current fixture "${fx.name}" for ${id} is rejected by the published baseline validator${why}`,
              "Revert the breaking schema change or publish a new major version",
            ),
          );
        }
      }
    }
  }

  // 4. Declaration lifecycle transitions, semantics digests, version bumps and historical_only checks.
  const currentDecls = new Map(loadDeclarations(root).map((d) => [d.id, d]));
  const lifecycleEdges = loadLifecycleTransitions(root);

  for (const [key, { dir, manifest }] of [...baselineManifests].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const hasFixtures =
      existsSync(join(root, dir, "fixtures.json")) &&
      (() => {
        const raw: unknown = JSON.parse(readFileSync(join(root, dir, "fixtures.json"), "utf8"));
        return isJson(raw) && isObject(raw) && Object.values(raw).some((v) => Array.isArray(v) && v.length > 0);
      })();

    if (manifest.lifecycle === "historical_only" && !hasFixtures) {
      out.push(
        finding(
          "missing-historical-fixtures",
          `${dir}/fixtures.json`,
          `historical_only baseline ${key} has no retained fixtures`,
          "Retain fixtures for every historical_only major until it is retired",
        ),
      );
    }

    for (const [declId, baseDecl] of Object.entries(manifest.declarations ?? {})) {
      const cur = currentDecls.get(declId);
      if (cur === undefined) {
        out.push(
          finding(
            "declaration-removed",
            declId,
            `published declaration ${declId} was removed without retirement`,
            "Restore the declaration or retire it through the contract lifecycle",
          ),
        );
        continue;
      }

      if (!canReachLifecycle(lifecycleEdges, baseDecl.lifecycle, cur.lifecycle)) {
        out.push(
          finding(
            "invalid-lifecycle-transition",
            cur.file,
            `${declId} cannot move from ${baseDecl.lifecycle} to ${cur.lifecycle}`,
            "Follow the contract_lifecycle state machine transitions",
          ),
        );
      }

      if (cur.lifecycle === "historical_only" && !hasFixtures) {
        out.push(
          finding(
            "missing-historical-fixtures",
            `${dir}/fixtures.json`,
            `${declId} is historical_only but ${key} has no retained fixtures`,
            "Keep baseline fixtures for every historical_only major",
          ),
        );
      }

      const actualBump = semverBump(baseDecl.version, cur.version);
      if (baseDecl.semanticsDigest !== cur.semanticsDigest && actualBump !== "major") {
        out.push(
          finding(
            "semantics-changed",
            cur.file,
            `${declId} changed semantics without a major version bump`,
            "Revert the semantic change or publish a new major version",
          ),
        );
      }

      // Compute required bump across the declaration's input and output schemas.
      let requiredBump: Bump = "none";
      for (const schemaId of [baseDecl.input, ...baseDecl.output]) {
        const baseSchema = baselineSchemas.get(schemaId);
        const curSchema = currentById.get(schemaId)?.schema;
        if (baseSchema === undefined || curSchema === undefined) continue;
        if (digest(baseSchema) === digest(curSchema)) continue;
        if (breakingSchemas.has(schemaId)) {
          requiredBump = "major";
        } else if (structurallyEqual(baseSchema, curSchema)) {
          if (bumpRank("patch") > bumpRank(requiredBump)) requiredBump = "patch";
        } else if (bumpRank("minor") > bumpRank(requiredBump)) {
          requiredBump = "minor";
        }
      }

      if (requiredBump !== "none" && bumpRank(actualBump) < bumpRank(requiredBump)) {
        out.push(
          finding(
            "version-bump-required",
            cur.file,
            `${declId} requires a ${requiredBump} version bump, but version stayed ${cur.version}`,
            `Bump version in ${cur.file} (or publish a new major) to match the change`,
          ),
        );
      }
    }
  }

  return out;
}

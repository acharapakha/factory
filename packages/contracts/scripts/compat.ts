// Compare published contracts with the base commit, including both fixture directions.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { digest } from "../src/digest.ts";
import formats from "../src/formats.ts";
import {
  CONTRACT_LIFECYCLE_EVENTS,
  CONTRACT_LIFECYCLE_STATES,
  type ContractLifecycleTag,
  contractLifecycleStep,
} from "../src/machines/contract_lifecycle.generated.ts";
import {
  BASELINE,
  buildBaselines,
  COMPAT_REL,
  collectPublished,
  currentDocuments,
  DOCUMENT_PATHS,
  HTTP,
  isBaseline,
  isDocument,
  type OpenApiDocument,
  PUB,
  parseObject,
  readObject,
} from "./baseline.ts";
import type { Finding } from "./checks.ts";
import { closure, EVENTS_FILE } from "./events.ts";
import type { ValidFixture } from "./fixtures.ts";
import { validatorAjv } from "./generate.ts";
import { type Authored, isObject, type Json, type JsonObject, subschemas } from "./schemas.ts";
import { outputsOf } from "./temporal.ts";

const SEVERITY = join(import.meta.dirname, "oasdiff-severity-levels.txt");
const DOC_KEYS = new Set(["description", "$comment", "examples"]);
const DATA_KEYS = new Set(["const", "enum", "examples"]);
const NAME_KEYS = new Set(["properties", "patternProperties"]);
const DIGEST_KEYS = ["x-factory-digest", "x-factory-set"] as const;
const FIX: Readonly<Record<string, string>> = {
  unavailable: "Install oasdiff 1.46.0 (or pass --oasdiff) and provide a readable git --base ref",
  blocked: "Fix upstream check findings first",
  "baseline-invalid": "Repair the corrupted baseline on the base branch",
  "baseline-modified": "Restore the base files and run contracts baseline to append new publications",
  "missing-document": "Regenerate documents/ with contracts generate",
  breaking: "Revert the breaking change or publish a new major version",
  "oasdiff-error": "Ensure both OpenAPI 3.1 documents are valid",
  "schema-removed": "Restore the published schema",
  "closed-object-field-added": "Keep the published shape and introduce a new schema for the additional field",
  "digest-rule-changed": "Revert the x-factory-digest or x-factory-set change or publish a new major",
  "directional-old-to-new": "Revert the breaking schema change or publish a new major",
  "directional-new-to-old": "Revert the breaking schema change or publish a new major",
  "declaration-removed": "Restore the declaration until trusted retirement evidence is available",
  "invalid-lifecycle-transition": "Follow one allowed step in contract_lifecycle",
  "retirement-unavailable": "Keep the contract until release preflight provides trusted retirement evidence",
  "missing-historical-fixtures": "Retain baseline fixtures for every affected schema",
  "identity-changed": "Keep declaration identity stable on the same major",
  "binding-changed": "Keep declaration input/output bindings stable on the same major",
  "semantics-changed": "Revert the semantic change or publish a new major",
  "version-bump-required": "Bump the version to match the required change level",
  "event-removed": "Restore the published event type",
  "event-binding-changed": "Keep event data schema and envelope stable on the same major",
};

export interface CompatOptions {
  readonly oasdiffBin?: string;
  readonly baseRef?: string;
}

const fail = (rule: string, file: string, what: string): Finding => ({
  check: "compat",
  rule,
  file,
  what,
  fix: FIX[rule] ?? "Fix the compatibility finding",
});
const git = (root: string, args: readonly string[]) => {
  const r = spawnSync("git", ["-C", root, ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return { ok: r.status === 0 && r.error === undefined, out: r.stdout ?? "", err: r.stderr ?? r.error?.message ?? "" };
};

function loadBaseFromGit(root: string, baseRef: string | undefined) {
  const unavail = (what: string) => ({ status: "unavailable" as const, finding: fail("unavailable", PUB, what) });
  const rev =
    baseRef !== undefined
      ? git(root, ["rev-parse", "--verify", `${baseRef}^{commit}`])
      : git(root, ["merge-base", "HEAD", "origin/main"]);
  const commit = rev.out.trim();
  if (!rev.ok || !commit) return unavail(`cannot resolve base ref ${baseRef ?? "origin/main"} (${rev.err.trim()})`);
  const pref = git(root, ["rev-parse", "--show-prefix"]);
  if (!pref.ok || !pref.out.endsWith("\n")) return unavail(`cannot inspect git prefix (${pref.err.trim()})`);
  // Address the package tree directly. Only a positive listing of its contents can prove absence.
  const pkg = `${commit}:${pref.out.slice(0, -1)}`;
  const entries = git(root, ["ls-tree", "--full-tree", "-z", "--name-only", pkg]);
  const names = entries.out.split("\0").filter(Boolean);
  if (!entries.ok || !entries.out.endsWith("\0") || !names.length) return unavail(`cannot list package at ${pkg}`);
  const first = { status: "first-baseline" as const };
  if (!names.includes(PUB)) return first;
  const tree = git(root, ["ls-tree", "--full-tree", "-rz", "--name-only", pkg + PUB]);
  if (!tree.ok || !tree.out.endsWith("\0")) return unavail(`cannot list ${PUB} at ${pkg}`);
  const allRels = tree.out.split("\0").filter(Boolean);
  if (!allRels.length) return unavail(`empty ${PUB} tree at ${pkg}`);
  const nonBoot = allRels.filter((r) => !r.startsWith("bootstrap/"));
  if (nonBoot.length === 0) return first;
  const show = (rel: string) => {
    const r = git(root, ["show", `${pkg}${PUB}/${rel}`]);
    return r.ok ? parseObject(r.out) : undefined;
  };
  const doc = show(BASELINE);
  if (doc === undefined || !isBaseline(doc))
    return {
      status: "invalid" as const,
      findings: [fail("baseline-invalid", `${PUB}/${BASELINE}`, "base baseline missing or malformed")],
    };
  const findings: Finding[] = [];
  const bad = (file: string, what: string) => findings.push(fail("baseline-invalid", `${PUB}/${file}`, what));
  const documents = new Map<string, OpenApiDocument>();
  if (
    doc.compat !== COMPAT_REL ||
    !isDeepStrictEqual(doc.http, HTTP) ||
    !isDeepStrictEqual(Object.keys(doc.files).sort(), [...DOCUMENT_PATHS].sort()) ||
    !isDeepStrictEqual(nonBoot.sort(), [BASELINE, ...DOCUMENT_PATHS].sort())
  )
    bad(BASELINE, "unexpected or incomplete document inventory");
  for (const rel of DOCUMENT_PATHS) {
    const data = show(rel);
    if (!isDocument(data) || (rel === COMPAT_REL && Object.keys(data.paths).length === 0))
      bad(rel, "missing or invalid document on base");
    else if (digest(data) !== doc.files[rel]) bad(rel, "digest does not match baseline");
    else documents.set(rel, data);
  }
  const authored: Authored[] = [];
  for (const rel of allRels.filter((r) => r.startsWith("bootstrap/v1/") && r.endsWith(".schema.json"))) {
    const data = show(rel);
    if (!data || typeof data.$id !== "string") bad(rel, "missing or invalid bootstrap schema");
    else authored.push({ file: `${PUB}/${rel}`, family: "bootstrap", name: rel.slice(13, -12), schema: data });
  }
  const schemas = new Map<string, JsonObject>();
  const fixtures = new Map<string, readonly ValidFixture[]>();
  for (const [key, fam] of Object.entries(doc.families)) {
    for (const [id, e] of Object.entries(fam.schemas)) {
      if (digest(e.schema) !== e.digest) bad(BASELINE, `digest mismatch for ${id} in ${key}`);
      schemas.set(id, e.schema);
      authored.push({ file: `${PUB}/${BASELINE}`, family: fam.family, name: e.name, schema: e.schema });
    }
    for (const [id, list] of Object.entries(fam.fixtures)) fixtures.set(id, list);
  }
  if (!schemas.size) bad(BASELINE, "empty schema inventory");
  return findings.length > 0
    ? { status: "invalid" as const, findings }
    : { status: "loaded" as const, doc, documents, schemas, authored, fixtures };
}

type Pos = "node" | "names" | "data";
type Bump = "none" | "patch" | "minor" | "major";
const RANK: Readonly<Record<Bump, number>> = { none: 0, patch: 1, minor: 2, major: 3 };
const nextPos = (p: Pos, k: string): Pos =>
  p === "data" ? "data" : p === "names" ? "node" : DATA_KEYS.has(k) ? "data" : NAME_KEYS.has(k) ? "names" : "node";
const structurallyEqual = (a: Json | undefined, b: Json | undefined, pos: Pos = "node"): boolean => {
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((x, i) => structurallyEqual(x, b[i], pos));
  if (!isObject(a) || !isObject(b)) return a === b;
  const keys = (o: JsonObject) => Object.keys(o).filter((k) => pos !== "node" || !DOC_KEYS.has(k));
  const ka = keys(a);
  return (
    ka.length === keys(b).length &&
    ka.every((k) => Object.hasOwn(b, k) && structurallyEqual(a[k], b[k], nextPos(pos, k)))
  );
};
const digestRuleChanged = (a: Json | undefined, b: Json | undefined, pos: Pos = "node"): boolean => {
  if (Array.isArray(a) && Array.isArray(b)) return a.some((x, i) => digestRuleChanged(x, b[i], pos));
  if (!isObject(a) || !isObject(b)) return false;
  return (
    (pos === "node" && DIGEST_KEYS.some((k) => a[k] !== b[k])) ||
    Object.keys(a).some((k) => Object.hasOwn(b, k) && digestRuleChanged(a[k], b[k], nextPos(pos, k)))
  );
};

// Match tagged variants by their wire tag so rearranging oneOf does not change which fields are compared.
function childKey(path: string, schema: JsonObject): string {
  const variant = path.startsWith("/oneOf/") && isObject(schema.properties) ? schema.properties.variant : undefined;
  return isObject(variant) && typeof variant.const === "string" ? `/oneOf/variant=${variant.const}` : path;
}

function* addedFields(before: JsonObject, after: JsonObject, path = ""): Iterable<string> {
  if (before.additionalProperties === false && before.patternProperties === undefined && isObject(after.properties)) {
    const known = isObject(before.properties) ? before.properties : {};
    for (const name of Object.keys(after.properties)) {
      if (!Object.hasOwn(known, name)) yield `${path}/properties/${name}`;
    }
  }
  const previous = new Map(subschemas(before, "").map(([key, schema]) => [childKey(key, schema), schema]));
  for (const [key, schema] of subschemas(after, "")) {
    const old = previous.get(childKey(key, schema));
    if (old !== undefined) yield* addedFields(old, schema, path + key);
  }
}

// Published HTTP responses can refer to schemas that still carry a draft comment in the source.
function responseComponents(doc: OpenApiDocument): ReadonlySet<string> {
  const prefix = "#/components/schemas/";
  const names = new Set<string>();
  const values = (value: Json | undefined) => (isObject(value) ? Object.values(value) : []);
  const visit = (schema: Json | undefined): void => {
    if (!isObject(schema)) return;
    if (typeof schema.$ref === "string" && schema.$ref.startsWith(prefix)) {
      const name = schema.$ref.slice(prefix.length);
      if (!names.has(name)) {
        names.add(name);
        visit(doc.components.schemas[name]);
      }
    }
    for (const [, child] of subschemas(schema, "")) visit(child);
  };
  for (const path of Object.values(doc.paths)) {
    for (const operation of values(path)) {
      if (!isObject(operation) || operation["x-factory-lifecycle"] === "draft") continue;
      for (const response of values(operation.responses)) {
        const json =
          isObject(response) && isObject(response.content) ? response.content["application/json"] : undefined;
        if (isObject(json)) visit(json.schema);
      }
    }
  }
  return names;
}

const isStepAllowed = (from: string, to: string): boolean =>
  from === to ||
  ((CONTRACT_LIFECYCLE_STATES as readonly string[]).includes(from) &&
    CONTRACT_LIFECYCLE_EVENTS.some((ev) =>
      [false, true].some((g) => contractLifecycleStep(from as ContractLifecycleTag, ev, () => g)?.to === to),
    ));
const semverBump = (oldV: string, newV: string): Bump => {
  const p = (v: string) => /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(v)?.slice(1).map(Number);
  const [a, b] = [p(oldV), p(newV)];
  if (!a || !b) return "none";
  return (b[0] ?? 0) > (a[0] ?? 0)
    ? "major"
    : b[0] === a[0] && (b[1] ?? 0) > (a[1] ?? 0)
      ? "minor"
      : b[0] === a[0] && b[1] === a[1] && (b[2] ?? 0) > (a[2] ?? 0)
        ? "patch"
        : "none";
};
const runOasdiff = (bin: string, basePath: string, revPath: string, label: string): Finding[] => {
  const r = spawnSync(bin, ["breaking", "--fail-on", "WARN", "--severity-levels", SEVERITY, basePath, revPath], {
    encoding: "utf8",
  });
  if (r.error !== undefined) return [fail("unavailable", "oasdiff", `oasdiff failed (${r.error.message})`)];
  if (r.status === 0) return [];
  const d = (r.stdout || r.stderr || `exited ${r.status}`).trim().split("\n").slice(0, 3).join("; ");
  return [
    fail(
      r.status === 1 ? "breaking" : "oasdiff-error",
      label,
      r.status === 1 ? d : `oasdiff exited ${r.status ?? "null"}: ${d}`,
    ),
  ];
};

export function compatCheck(
  root: string,
  options: CompatOptions = {},
  report?: (line: string) => void,
): readonly Finding[] {
  const bin = options.oasdiffBin ?? process.env.OASDIFF_BIN ?? "oasdiff";
  const probe = spawnSync(bin, ["--version"], { encoding: "utf8" });
  if (probe.error || probe.status !== 0 || probe.stdout.trim() !== "oasdiff version 1.46.0")
    return [
      fail(
        "unavailable",
        "oasdiff",
        probe.error?.message ??
          `expected oasdiff version 1.46.0, got exit ${probe.status} and ${JSON.stringify(probe.stdout.trim())}`,
      ),
    ];
  const col = collectPublished(root);
  if (typeof col === "string") return [fail("blocked", "schemas", `blocked: ${col}`)];
  const base = loadBaseFromGit(root, options.baseRef);
  if (base.status === "unavailable") return [base.finding];
  if (base.status === "invalid") return base.findings;
  const out: Finding[] = [];
  const push = (r: string, f: string, w: string) => out.push(fail(r, f, w));
  const retired = "retirement refused because no trusted release preflight evidence is available";
  if (existsSync(join(root, "retired"))) push("retirement-unavailable", "retired", retired);
  for (const { file, declaration } of col.decls)
    if (declaration.lifecycle === "retired") push("retirement-unavailable", file, retired);

  const current = currentDocuments(root, col);
  if (typeof current === "string") return [...out, fail("missing-document", current, `missing or invalid ${current}`)];
  const expected = buildBaselines(col, current, base.status === "loaded" ? base : undefined);
  const dir = join(root, PUB);
  const verify = (rel: string, data: unknown) => {
    if (!isDeepStrictEqual(readObject(join(dir, rel)), data))
      push("baseline-modified", `${PUB}/${rel}`, "expected the frozen baseline plus generated additions");
  };
  verify(BASELINE, expected.doc);
  for (const [rel, data] of expected.documents) verify(rel, data);
  if (existsSync(dir)) {
    for (const file of readdirSync(dir, { recursive: true, withFileTypes: true })) {
      const rel = relative(dir, join(file.parentPath, file.name)).replaceAll("\\", "/");
      if (!file.isDirectory() && !rel.startsWith("bootstrap/") && rel !== BASELINE && !expected.documents.has(rel))
        push("baseline-modified", `${PUB}/${rel}`, "unexpected file");
    }
  }
  if (base.status === "first-baseline") {
    if (!Object.values(expected.doc.families).some((f) => Object.keys(f.schemas).length))
      push("baseline-invalid", PUB, "empty initial publication");
    if (!out.length) report?.("compat: first baseline");
    return out;
  }

  const tmp = mkdtempSync(join(tmpdir(), "contracts-compat-"));
  try {
    for (const [rel, before] of base.documents) {
      const b = join(tmp, "base.json");
      const r = join(tmp, "current.json");
      const after = current.get(rel);
      writeFileSync(b, JSON.stringify(before));
      writeFileSync(r, JSON.stringify(after));
      out.push(...runOasdiff(bin, b, r, `${PUB}/${rel}`));
      if (rel === COMPAT_REL || after === undefined) continue;
      for (const name of responseComponents(before)) {
        const old = before.components.schemas[name];
        const next = after.components.schemas[name];
        if (!isObject(old) || !isObject(next)) continue;
        for (const path of addedFields(old, next))
          push("closed-object-field-added", `${PUB}/${rel}`, `${name} adds ${path}`);
      }
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }

  const curById = new Map(col.expanded.map((s) => [String(s.schema.$id), s]));
  const breaking = new Set<string>();
  for (const [id, oldS] of base.schemas) {
    const cur = curById.get(id);
    if (cur === undefined) {
      breaking.add(id);
      push("schema-removed", id, `removed ${id}`);
      continue;
    }
    if (digestRuleChanged(oldS, cur.schema)) {
      breaking.add(id);
      push("digest-rule-changed", cur.file, `${id} changed digest annotation`);
    }
    for (const path of addedFields(oldS, cur.schema)) {
      breaking.add(id);
      push("closed-object-field-added", cur.file, `${id} adds ${path}`);
    }
  }
  const runFixtures = (
    ajv: ReturnType<typeof validatorAjv>,
    sets: ReadonlyMap<string, readonly ValidFixture[]>,
    rule: string,
    fileOf: (id: string, name: string) => string,
  ) => {
    for (const [id, list] of sets) {
      if (!base.schemas.has(id)) continue;
      const validate = ajv.getSchema(id);
      if (!validate) {
        push("blocked", id, `missing validator for ${id}`);
        continue;
      }
      for (const fx of list) {
        if (validate(fx.value)) continue;
        breaking.add(id);
        const e = validate.errors?.[0];
        push(
          rule,
          fileOf(id, fx.name),
          `"${fx.name}" for ${id} rejected (${e?.instancePath || "/"} ${e?.message ?? ""})`,
        );
      }
    }
  };
  runFixtures(validatorAjv(col.expanded, { formats }), base.fixtures, "directional-old-to-new", (id) => id);
  runFixtures(validatorAjv(base.authored, { formats }), col.fixtures, "directional-new-to-old", (id, name) => {
    const c = curById.get(id);
    return c ? `fixtures/valid/${c.family}/${c.name}/${name}.json` : id;
  });

  const curDecls = new Map(col.decls.map((d) => [d.declaration.id, d]));
  const bumpFor = (roots: readonly string[]): Bump => {
    let req: Bump = "none";
    for (const s of closure(
      col.expanded,
      roots.filter((id) => curById.has(id)),
    )) {
      const id = String(s.schema.$id);
      const oldS = base.schemas.get(id);
      if (oldS === undefined || digest(oldS) === digest(s.schema)) continue;
      const need: Bump = breaking.has(id) ? "major" : structurallyEqual(oldS, s.schema) ? "patch" : "minor";
      if (RANK[need] > RANK[req]) req = need;
    }
    return req;
  };
  const needFx = (label: string, ids: readonly string[]) => {
    for (const id of ids)
      if ((base.fixtures.get(id)?.length ?? 0) === 0)
        push("missing-historical-fixtures", `${PUB}/${BASELINE}`, `${label}: ${id} has no fixtures`);
  };
  for (const m of Object.values(base.doc.families)) {
    if (m.lifecycle === "historical_only") needFx("historical_only", Object.keys(m.schemas));
    for (const [declId, b] of Object.entries(m.declarations)) {
      const cur = curDecls.get(declId);
      if (cur === undefined) {
        push("declaration-removed", declId, `removed ${declId}`);
        continue;
      }
      const d = cur.declaration;
      if (!isStepAllowed(b.lifecycle, d.lifecycle))
        push("invalid-lifecycle-transition", cur.file, `${declId}: ${b.lifecycle} -> ${d.lifecycle}`);
      if (d.lifecycle === "historical_only") needFx(declId, [b.input, ...b.output]);
      const actual = semverBump(b.version, d.version);
      if (b.identity !== d.identity && actual !== "major")
        push("identity-changed", cur.file, `${declId}: ${b.identity} -> ${d.identity}`);
      const curOut = outputsOf(d);
      if (
        (b.input !== d.input || curOut.length !== b.output.length || curOut.some((x, i) => x !== b.output[i])) &&
        actual !== "major"
      )
        push("binding-changed", cur.file, `${declId} changed I/O binding`);
      const curSem = d.semantics !== undefined ? digest(d.semantics) : undefined;
      if (b.semanticsDigest !== curSem && actual !== "major")
        push("semantics-changed", cur.file, `${declId} changed semantics`);
      const req = bumpFor([b.input, ...b.output]);
      if (req !== "none" && RANK[actual] < RANK[req])
        push("version-bump-required", cur.file, `${declId} needs ${req} bump`);
    }
  }
  const curEvents = new Map(col.events.map((e) => [e.type, e]));
  for (const [type, b] of Object.entries(base.doc.events)) {
    const curEv = curEvents.get(type);
    if (curEv === undefined) {
      push("event-removed", EVENTS_FILE, `removed event ${type}`);
      continue;
    }
    if (curEv.data !== b.data || col.envelopes.get(type) !== b.envelope)
      push("event-binding-changed", EVENTS_FILE, `${type} changed data or envelope`);
    const req = bumpFor([b.envelope]);
    if (req !== "none" && RANK[semverBump(b.version, curEv.version)] < RANK[req])
      push("version-bump-required", EVENTS_FILE, `${type} needs ${req} bump`);
  }
  return out;
}

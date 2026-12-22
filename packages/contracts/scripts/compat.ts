// Compatibility gate (`contracts compat`) and baseline generator (`contracts baseline`).
// Reads the trusted baseline from git (`--base`, default merge-base with origin/main), never from
// working-tree files. Compares published schemas and everything they reach (draft or not), both
// HTTP documents, declarations (identity, bindings, semantics, 1-step lifecycle, retirement
// records, per-schema historical fixtures) and events (name and envelope). Dev-only.

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import { digest } from "../src/digest.ts";
import formats from "../src/formats.ts";
import { checkRules, validateRetirementReport } from "../src/index.ts";
import {
  CONTRACT_LIFECYCLE_EVENTS,
  CONTRACT_LIFECYCLE_STATES,
  type ContractLifecycleTag,
  contractLifecycleStep,
} from "../src/machines/contract_lifecycle.generated.ts";
import type { Finding } from "./checks.ts";
import { DOCUMENTS, formatJson } from "./documents.ts";
import { closure, EVENTS_FILE, type EventEntry, expandEventEnvelopes, loadEvents } from "./events.ts";
import { loadValidFixtures, type ValidFixture } from "./fixtures.ts";
import { bundle, expand, lintedSchemas, validatorAjv } from "./generate.ts";
import { isTemplate } from "./profile.ts";
import { type Authored, isJson, isObject, type Json, type JsonObject, parseId } from "./schemas.ts";
import { loadDeclarations, outputsOf, TEMPORAL_DIR, type TemporalDeclaration } from "./temporal.ts";

const PUB = "published";
const BASELINE = "baseline.json";
const COMPAT_REL = "compat/v1/openapi.compat.v1.json";
const HTTP_SURFACES = ["public", "instance"] as const;
const SEVERITY = join(import.meta.dirname, "oasdiff-severity-levels.txt");
const DOC_KEYS = new Set(["description", "$comment", "examples"]);
const DATA_KEYS = new Set(["const", "enum", "examples"]);
const NAME_KEYS = new Set(["properties", "patternProperties"]);
const DIGEST_KEYS = ["x-factory-digest", "x-factory-set"] as const;
const FIX: Readonly<Record<string, string>> = {
  unavailable: "Install oasdiff 1.46.0 (or pass --oasdiff) and provide a readable git --base ref",
  blocked: "Fix upstream check findings first",
  "baseline-invalid": "Repair the corrupted baseline on the base branch",
  "baseline-modified": "Keep base baselines immutable; publish a new major or retire with a RetirementReport",
  "missing-document": "Regenerate documents/ with contracts generate",
  breaking: "Revert the breaking change or publish a new major version",
  "oasdiff-error": "Ensure both OpenAPI 3.1 documents are valid",
  "schema-removed": "Restore the schema or retire its major",
  "digest-rule-changed": "Revert the x-factory-digest or x-factory-set change or publish a new major",
  "directional-old-to-new": "Revert the breaking schema change or publish a new major",
  "directional-new-to-old": "Revert the breaking schema change or publish a new major",
  "declaration-removed": "Move to historical_only and add a valid retired/<family>/v<major>.json first",
  "invalid-lifecycle-transition": "Follow one allowed step in contract_lifecycle",
  "missing-retirement-record": "Add a valid RetirementReport with decision retire at retired/<family>/v<major>.json",
  "missing-historical-fixtures": "Retain baseline fixtures for every affected schema",
  "identity-changed": "Keep declaration identity stable on the same major",
  "binding-changed": "Keep declaration input/output bindings stable on the same major",
  "semantics-changed": "Revert the semantic change or publish a new major",
  "version-bump-required": "Bump the version to match the required change level",
  "event-removed": "Restore the event type or retire its major",
  "event-binding-changed": "Keep event data schema and envelope stable on the same major",
};

interface BaselineDecl {
  readonly id: string;
  readonly version: string;
  readonly lifecycle: string;
  readonly identity: string;
  readonly input: string;
  readonly output: readonly string[];
  readonly semanticsDigest?: string;
}
interface BaselineEvent {
  readonly type: string;
  readonly version: string;
  readonly data: string;
  readonly envelope: string;
}
interface FamilyBaseline {
  readonly family: string;
  readonly major: number;
  readonly lifecycle: string;
  readonly schemas: Readonly<
    Record<string, { readonly name: string; readonly digest: string; readonly schema: JsonObject }>
  >;
  readonly declarations: Readonly<Record<string, BaselineDecl>>;
  readonly fixtures: Readonly<Record<string, readonly ValidFixture[]>>;
}
interface BaselineDoc {
  readonly version: 1;
  readonly compat: string;
  readonly http: readonly string[];
  readonly files: Readonly<Record<string, string>>;
  readonly families: Readonly<Record<string, FamilyBaseline>>;
  readonly events: Readonly<Record<string, BaselineEvent>>;
}
export interface CompatOptions {
  readonly oasdiffBin?: string;
  readonly baseRef?: string;
}

const isBaseline = new Ajv2020({ strict: true }).compile<BaselineDoc>(
  JSON.parse(readFileSync(join(import.meta.dirname, "baseline.schema.json"), "utf8")),
);
const fail = (rule: string, file: string, what: string): Finding => ({
  check: "compat",
  rule,
  file,
  what,
  fix: FIX[rule] ?? "Fix the compatibility finding",
});
const isDraft = (s: JsonObject): boolean => typeof s.$comment === "string" && /\blifecycle:\s*draft\b/.test(s.$comment);
const byKey = <T>(xs: readonly T[], k: (x: T) => string): T[] =>
  [...xs].sort((a, b) => (k(a) < k(b) ? -1 : k(a) > k(b) ? 1 : 0));
const parseJson = (text: string): Json | undefined => {
  try {
    const v: unknown = JSON.parse(text);
    return isJson(v) ? v : undefined;
  } catch {
    return undefined;
  }
};
const git = (root: string, args: readonly string[]) => {
  const r = spawnSync("git", ["-C", root, ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return { ok: r.status === 0 && r.error === undefined, out: r.stdout ?? "", err: r.stderr ?? r.error?.message ?? "" };
};

function collectPublished(root: string) {
  const { schemas, settingsFindings } = lintedSchemas(root);
  if (schemas === undefined) {
    return settingsFindings.length > 0
      ? settingsFindings.map((f) => `${f.check} ${f.rule} ${f.file}: ${f.what}. ${f.fix}`).join("\n")
      : "profile or settings check has findings";
  }
  const declLoad = existsSync(join(root, TEMPORAL_DIR)) ? loadDeclarations(root) : { loaded: [], findings: [] };
  if (declLoad.findings.length > 0) return "temporal declarations have findings";
  const ev = existsSync(join(root, EVENTS_FILE)) ? loadEvents(root) : { events: [] };
  if (Array.isArray(ev)) return "event catalogue has findings";
  const { expanded, envelopes } =
    ev.events.length > 0
      ? expandEventEnvelopes(ev, schemas)
      : { expanded: expand(schemas), envelopes: new Map<string, string>() };
  const ids = new Set(expanded.map((s) => String(s.schema.$id)));
  const roots = new Set<string>();
  for (const s of expanded)
    if (!isTemplate(s.schema) && s.family !== "bootstrap" && !isDraft(s.schema)) roots.add(String(s.schema.$id));
  for (const { declaration: d } of declLoad.loaded)
    if (d.lifecycle !== "draft") for (const id of [d.input, ...outputsOf(d)]) if (ids.has(id)) roots.add(id);
  for (const envId of envelopes.values()) if (ids.has(envId)) roots.add(envId);
  return {
    expanded,
    published: closure(expanded, [...roots].sort()),
    decls: declLoad.loaded,
    events: ev.events,
    envelopes,
  };
}

export function buildCompatDocument(
  published: readonly Authored[],
  events: readonly EventEntry[] = [],
  envelopes: ReadonlyMap<string, string> = new Map(),
): JsonObject {
  const paths: Record<string, JsonObject> = {};
  const route = (path: string, operationId: string, component: string) => {
    const schema = { $ref: `#/components/schemas/${component}` };
    paths[path] = {
      post: {
        operationId,
        requestBody: { required: true, content: { "application/json": { schema } } },
        responses: { "200": { description: "OK", content: { "application/json": { schema } } } },
      },
    };
  };
  for (const s of byKey(published, (x) => String(x.schema.$id))) {
    const p = s.family === "bootstrap" || isTemplate(s.schema) ? undefined : parseId(String(s.schema.$id));
    if (p !== undefined)
      route(`/schemas/${p.family}/${p.name}/v${p.major}`, `${p.name}_v${p.major}`, `${p.name}_v${p.major}`);
  }
  for (const ev of byKey(events, (x) => x.type)) {
    const p = parseId(envelopes.get(ev.type) ?? "");
    if (p !== undefined) route(`/events/${ev.type}`, `event_${ev.type.replaceAll(".", "_")}`, `${p.name}_v${p.major}`);
  }
  return {
    openapi: "3.1.0",
    info: { title: "Factory compat", version: "1.0.0" },
    paths,
    components: { schemas: bundle(published) },
  };
}

export function writeBaselines(root: string): readonly string[] {
  const col = collectPublished(root);
  if (typeof col === "string") throw new Error(col);
  const validFx = loadValidFixtures(root, col.expanded);
  const pubDir = join(root, PUB);
  if (existsSync(pubDir))
    for (const e of readdirSync(pubDir))
      if (e !== "bootstrap") rmSync(join(pubDir, e), { recursive: true, force: true });
  const files: Record<string, string> = {};
  const write = (rel: string, data: Json): void => {
    mkdirSync(dirname(join(pubDir, rel)), { recursive: true });
    writeFileSync(join(pubDir, rel), formatJson(data, `${PUB}/${rel}`));
    files[rel] = digest(data);
  };
  const http: string[] = [];
  for (const s of HTTP_SURFACES) {
    const src = join(root, DOCUMENTS, `openapi.${s}.v1.json`);
    const parsed = existsSync(src) ? parseJson(readFileSync(src, "utf8")) : undefined;
    if (parsed !== undefined) {
      const rel = `http/v1/openapi.${s}.v1.json`;
      write(rel, parsed);
      http.push(rel);
    }
  }
  write(COMPAT_REL, buildCompatDocument(col.published, col.events, col.envelopes));

  const groups = new Map<
    string,
    { family: string; major: number; schemas: Authored[]; decls: TemporalDeclaration[] }
  >();
  const groupOf = (family: string, major: number) => {
    const key = `${family}/v${major}`;
    const existing = groups.get(key);
    if (existing !== undefined) return existing;
    const created = { family, major, schemas: [] as Authored[], decls: [] as TemporalDeclaration[] };
    groups.set(key, created);
    return created;
  };
  for (const s of col.published) {
    const p = s.family === "bootstrap" || isTemplate(s.schema) ? undefined : parseId(String(s.schema.$id));
    if (p !== undefined) groupOf(p.family, p.major).schemas.push(s);
  }
  for (const { declaration: d } of col.decls) {
    const p = d.lifecycle === "draft" ? undefined : parseId(d.input);
    if (p !== undefined) groupOf(p.family, p.major).decls.push(d);
  }
  const families: Record<string, JsonObject> = {};
  for (const [key, g] of [...groups].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const schemas: Record<string, JsonObject> = {};
    const fixtures: Record<string, Json[]> = {};
    for (const s of byKey(g.schemas, (x) => String(x.schema.$id))) {
      const id = String(s.schema.$id);
      schemas[id] = { name: s.name, digest: digest(s.schema), schema: s.schema };
      const fx = validFx.get(id);
      if (fx !== undefined && fx.length > 0) {
        fixtures[id] = fx.map((f) => ({
          name: f.name,
          value: f.value,
          ...(f.projectId !== undefined ? { projectId: f.projectId } : {}),
        }));
      }
    }
    const declarations = Object.fromEntries(
      byKey(g.decls, (d) => d.id).map((d) => [
        d.id,
        {
          id: d.id,
          version: d.version,
          lifecycle: d.lifecycle,
          identity: d.identity,
          input: d.input,
          output: [...outputsOf(d)],
          ...(d.semantics !== undefined ? { semanticsDigest: digest(d.semantics) } : {}),
        },
      ]),
    );
    families[key] = { family: g.family, major: g.major, lifecycle: "published", schemas, declarations, fixtures };
  }
  const events = Object.fromEntries(
    byKey(col.events, (x) => x.type).flatMap((ev) => {
      const envelope = col.envelopes.get(ev.type);
      return envelope !== undefined ? [[ev.type, { type: ev.type, version: ev.version, data: ev.data, envelope }]] : [];
    }),
  );
  writeFileSync(
    join(pubDir, BASELINE),
    formatJson({ version: 1, compat: COMPAT_REL, http, files, families, events }, `${PUB}/${BASELINE}`),
  );
  return [BASELINE, ...Object.keys(files)].map((r) => `${PUB}/${r}`).sort();
}

function loadBaseFromGit(root: string, baseRef: string | undefined) {
  const unavail = (what: string) => ({ status: "unavailable" as const, finding: fail("unavailable", PUB, what) });
  const rev =
    baseRef !== undefined
      ? git(root, ["rev-parse", "--verify", `${baseRef}^{commit}`])
      : git(root, ["merge-base", "HEAD", "origin/main"]);
  if (!rev.ok) return unavail(`cannot resolve base ref ${baseRef ?? "origin/main"} (${rev.err.trim()})`);
  const commit = rev.out.trim();
  const pref = git(root, ["rev-parse", "--show-prefix"]);
  if (!pref.ok) return unavail(`cannot inspect git prefix (${pref.err.trim()})`);
  const pubPrefix = `${pref.out.trim()}${PUB}/`;
  const tree = git(root, ["ls-tree", "-r", "--name-only", commit, "--", pubPrefix.slice(0, -1)]);
  if (!tree.ok) return unavail(`cannot list ${pubPrefix} at ${commit} (${tree.err.trim()})`);
  const allRels = tree.out
    .split("\n")
    .filter((l) => l.startsWith(pubPrefix))
    .map((l) => l.slice(pubPrefix.length));
  const nonBoot = allRels.filter((r) => !r.startsWith("bootstrap/"));
  if (nonBoot.length === 0) return { status: "first-baseline" as const };
  const show = (rel: string) => {
    const r = git(root, ["show", `${commit}:${pubPrefix}${rel}`]);
    return r.ok ? parseJson(r.out) : undefined;
  };
  const doc = show(BASELINE);
  if (doc === undefined || !isBaseline(doc))
    return {
      status: "invalid" as const,
      findings: [fail("baseline-invalid", `${PUB}/${BASELINE}`, "base baseline missing or malformed")],
    };
  const findings: Finding[] = [];
  const bad = (file: string, what: string) => findings.push(fail("baseline-invalid", `${PUB}/${file}`, what));
  const rawFiles = new Map<string, Json>([[BASELINE, doc]]);
  for (const s of HTTP_SURFACES)
    if (!doc.http.includes(`http/v1/openapi.${s}.v1.json`)) bad(BASELINE, `omits http/v1/openapi.${s}.v1.json`);
  for (const r of [doc.compat, ...doc.http]) if (!Object.hasOwn(doc.files, r)) bad(BASELINE, `files map omits ${r}`);
  for (const r of nonBoot)
    if (r !== BASELINE && !Object.hasOwn(doc.files, r)) bad(r, "untracked baseline file on base");
  for (const [rel, exp] of Object.entries(doc.files)) {
    const data = show(rel);
    if (data === undefined) bad(rel, "missing or invalid JSON on base");
    else if (digest(data) !== exp) bad(rel, "digest does not match baseline");
    else rawFiles.set(rel, data);
  }
  const authored: Authored[] = [];
  for (const rel of allRels.filter((r) => r.startsWith("bootstrap/v1/") && r.endsWith(".schema.json"))) {
    const data = show(rel);
    if (isObject(data) && typeof data.$id === "string")
      authored.push({ file: `${PUB}/${rel}`, family: "bootstrap", name: rel.slice(13, -12), schema: data });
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
  return findings.length > 0
    ? { status: "invalid" as const, findings }
    : { status: "loaded" as const, doc, rawFiles, schemas, authored, fixtures };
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
const hasValidRetirement = (root: string, family: string, major: number): boolean => {
  const path = join(root, "retired", family, `v${major}.json`);
  const raw = existsSync(path) ? parseJson(readFileSync(path, "utf8")) : undefined;
  return (
    raw !== undefined &&
    validateRetirementReport(raw) &&
    raw.decision === "retire" &&
    raw.family === family &&
    raw.major === major &&
    checkRules(raw).length === 0
  );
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
  const bin = options.oasdiffBin ?? "oasdiff";
  const probe = spawnSync(bin, ["--version"], { encoding: "utf8" });
  if (probe.error !== undefined) return [fail("unavailable", "oasdiff", `oasdiff failed (${probe.error.message})`)];
  const col = collectPublished(root);
  if (typeof col === "string") return [fail("blocked", "schemas", `blocked: ${col}`)];
  const base = loadBaseFromGit(root, options.baseRef);
  if (base.status === "unavailable") return [base.finding];
  if (base.status === "invalid") return base.findings;
  if (base.status === "first-baseline") {
    report?.("compat: first baseline");
    return [];
  }

  const out: Finding[] = [];
  const push = (r: string, f: string, w: string) => out.push(fail(r, f, w));
  const retired = new Set<string>();
  for (const [key, m] of Object.entries(base.doc.families)) {
    const ds = Object.values(m.declarations);
    if (
      (m.lifecycle === "historical_only" || (ds.length > 0 && ds.every((d) => d.lifecycle === "historical_only"))) &&
      hasValidRetirement(root, m.family, m.major)
    )
      retired.add(key);
  }
  for (const [rel, baseJson] of base.rawFiles) {
    const cur = existsSync(join(root, PUB, rel)) ? parseJson(readFileSync(join(root, PUB, rel), "utf8")) : undefined;
    if (cur !== undefined && digest(cur) === digest(baseJson)) continue;
    if (
      rel === BASELINE &&
      retired.size > 0 &&
      isObject(cur) &&
      isObject(baseJson) &&
      isObject(cur.families) &&
      isObject(baseJson.families) &&
      Object.entries(baseJson.families).every(
        ([k, f]) =>
          retired.has(k) ||
          (isObject(cur.families) &&
            Object.hasOwn(cur.families, k) &&
            cur.families[k] !== undefined &&
            digest(cur.families[k]) === digest(f)),
      )
    ) {
      continue;
    }
    push("baseline-modified", `${PUB}/${rel}`, "base baseline deleted or modified");
  }

  const tmp = mkdtempSync(join(tmpdir(), "contracts-compat-"));
  try {
    const [revC, baseC] = [join(tmp, "rev.compat.json"), join(tmp, "base.compat.json")];
    writeFileSync(revC, JSON.stringify(buildCompatDocument(col.published, col.events, col.envelopes)));
    writeFileSync(baseC, JSON.stringify(base.rawFiles.get(base.doc.compat)));
    for (const rel of base.doc.http) {
      const docRel = `${DOCUMENTS}/${rel.split("/").at(-1)}`;
      if (!existsSync(join(root, docRel))) {
        push("missing-document", docRel, `missing ${docRel}`);
        continue;
      }
      const bPath = join(tmp, `base.${rel.replaceAll("/", "_")}`);
      writeFileSync(bPath, JSON.stringify(base.rawFiles.get(rel)));
      out.push(...runOasdiff(bin, bPath, join(root, docRel), docRel));
    }
    out.push(...runOasdiff(bin, baseC, revC, `${PUB}/${base.doc.compat}`));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }

  const curById = new Map(col.expanded.map((s) => [String(s.schema.$id), s]));
  const schemaToKey = new Map<string, string>();
  for (const [key, m] of Object.entries(base.doc.families))
    for (const id of Object.keys(m.schemas)) schemaToKey.set(id, key);
  const breaking = new Set<string>();
  for (const [id, famKey] of [...schemaToKey].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (retired.has(famKey)) continue;
    const cur = curById.get(id);
    const oldS = base.schemas.get(id);
    if (cur === undefined) {
      breaking.add(id);
      push("schema-removed", id, `removed ${id}`);
    } else if (oldS !== undefined && digestRuleChanged(oldS, cur.schema)) {
      breaking.add(id);
      push("digest-rule-changed", cur.file, `${id} changed digest annotation`);
    }
  }
  const runDir = (
    ajv: ReturnType<typeof validatorAjv>,
    sets: ReadonlyMap<string, readonly ValidFixture[]>,
    rule: string,
    fileOf: (id: string, name: string) => string,
    onlyBase: boolean,
  ) => {
    for (const [id, list] of [...sets].sort(([a], [b]) => (a < b ? -1 : 1))) {
      if (onlyBase && !schemaToKey.has(id)) continue;
      const validate = ajv.getSchema(id);
      if (validate === undefined) continue;
      for (const fx of list) {
        if (!validate(fx.value)) {
          breaking.add(id);
          const e = validate.errors?.[0];
          push(
            rule,
            fileOf(id, fx.name),
            `"${fx.name}" for ${id} rejected (${e?.instancePath || "/"} ${e?.message ?? ""})`,
          );
        }
      }
    }
  };
  runDir(validatorAjv(col.expanded, { formats }), base.fixtures, "directional-old-to-new", (id) => id, false);
  if (base.authored.length > 0) {
    runDir(
      validatorAjv(base.authored, { formats }),
      loadValidFixtures(root, col.expanded),
      "directional-new-to-old",
      (id, name) => {
        const c = curById.get(id);
        return c ? `fixtures/valid/${c.family}/${c.name}/${name}.json` : id;
      },
      true,
    );
  }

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
  for (const [, m] of Object.entries(base.doc.families).sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (m.lifecycle === "historical_only") needFx("historical_only", Object.keys(m.schemas));
    for (const [declId, b] of Object.entries(m.declarations)) {
      const cur = curDecls.get(declId);
      if (cur === undefined) {
        if (!(b.lifecycle === "historical_only" && hasValidRetirement(root, m.family, m.major)))
          push("declaration-removed", declId, `removed ${declId}`);
        continue;
      }
      const d = cur.declaration;
      if (!isStepAllowed(b.lifecycle, d.lifecycle))
        push("invalid-lifecycle-transition", cur.file, `${declId}: ${b.lifecycle} -> ${d.lifecycle}`);
      if (d.lifecycle === "retired" && !hasValidRetirement(root, m.family, m.major))
        push("missing-retirement-record", `retired/${m.family}/v${m.major}.json`, `${declId} retired without record`);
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

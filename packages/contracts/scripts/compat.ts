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
  publishedPaths,
  readObject,
  withOpenProvider,
} from "./baseline.ts";
import type { Finding } from "./checks.ts";
import { compareShapes, httpShapes, type ShapeRule, type ShapeSide } from "./compat-shapes.ts";
import { closure, EVENTS_FILE } from "./events.ts";
import type { ValidFixture } from "./fixtures.ts";
import { validatorAjv } from "./generate.ts";
import { HTTP_DOCUMENTS } from "./http.ts";
import { type Authored, isObject, type Json, type JsonObject, parseId } from "./schemas.ts";
import { outputsOf } from "./temporal.ts";
import { CATALOGUE_FILE } from "./tools.ts";

const SEVERITY = join(import.meta.dirname, "oasdiff-severity-levels.txt");
const DOC_KEYS = new Set(["description", "$comment", "examples"]);
const DATA_KEYS = new Set(["const", "enum", "examples"]);
const NAME_KEYS = new Set(["properties", "patternProperties"]);
const DIGEST_KEYS = ["x-factory-digest", "x-factory-set"] as const;
const FIX: Readonly<Record<string, string>> = {
  unavailable: "Install oasdiff 1.46.0 (or pass --oasdiff) and provide a readable git --base ref",
  blocked: "Fix upstream check findings first",
  "baseline-invalid": "Repair the corrupted baseline on the base branch",
  "baseline-modified":
    "Restore the base files and run pnpm --dir packages/contracts run baseline to append new publications",
  "missing-document": "Run pnpm --dir packages/contracts run generate to rebuild documents/",
  breaking: "Revert the breaking change or publish a new major version",
  "oasdiff-error": "Ensure both OpenAPI 3.1 documents are valid",
  "schema-removed": "Restore the published schema",
  "closed-object-field-added":
    "Revert the added field (old closed validators reject unknown fields), publish a new major version, or expose a new schema on a new contract or route",
  "closed-object-opened":
    "Keep the answer closed or publish a new major version (old validators reject unknown fields)",
  "open-object-closed": "Keep the input open or publish a new major version (old senders may supply extra fields)",
  "open-object-field-required":
    "Keep the field optional or publish a new major version (an earlier factory answers without it)",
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

const SHAPE_VERB: Readonly<Record<ShapeRule, string>> = {
  "closed-object-field-added": "adds",
  "closed-object-opened": "opens",
  "open-object-closed": "closes",
  "open-object-field-required": "requires",
};

export interface CompatOptions {
  readonly oasdiffBin?: string;
  readonly allowMissingOasdiff?: boolean;
  readonly baseRef?: string;
}

const fail = (rule: string, file: string, what: string): Finding => ({
  check: "compat",
  rule,
  file,
  what,
  fix: FIX[rule] ?? "Fix the compatibility finding",
});
type Command = (
  bin: string,
  args: readonly string[],
  options: { encoding: "utf8"; maxBuffer?: number },
) => { status: number | null; stdout: string; stderr: string; error?: NodeJS.ErrnoException };
const git = (run: Command, root: string, args: readonly string[]) => {
  const r = run("git", ["-C", root, ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return { ok: r.status === 0 && r.error === undefined, out: r.stdout ?? "", err: r.stderr ?? r.error?.message ?? "" };
};

function loadBaseFromGit(run: Command, root: string, baseRef: string | undefined) {
  const unavail = (what: string) => ({ status: "unavailable" as const, finding: fail("unavailable", PUB, what) });
  const rev =
    baseRef !== undefined
      ? git(run, root, ["rev-parse", "--verify", `${baseRef}^{commit}`])
      : git(run, root, ["merge-base", "HEAD", "origin/main"]);
  const commit = rev.out.trim();
  if (!rev.ok || !commit) return unavail(`cannot resolve base ref ${baseRef ?? "origin/main"} (${rev.err.trim()})`);
  const pref = git(run, root, ["rev-parse", "--show-prefix"]);
  if (!pref.ok || !pref.out.endsWith("\n")) return unavail(`cannot inspect git prefix (${pref.err.trim()})`);
  // Address the package tree directly. Only a positive listing of its contents can prove absence.
  const pkg = `${commit}:${pref.out.slice(0, -1)}`;
  const entries = git(run, root, ["ls-tree", "--full-tree", "-z", "--name-only", pkg]);
  const names = entries.out.split("\0").filter(Boolean);
  if (!entries.ok || !entries.out.endsWith("\0") || !names.length) return unavail(`cannot list package at ${pkg}`);
  const first = { status: "first-baseline" as const };
  if (!names.includes(PUB)) return first;
  const tree = git(run, root, ["ls-tree", "--full-tree", "-rz", "--name-only", pkg + PUB]);
  if (!tree.ok || !tree.out.endsWith("\0")) return unavail(`cannot list ${PUB} at ${pkg}`);
  const allRels = tree.out.split("\0").filter(Boolean);
  if (!allRels.length) return unavail(`empty ${PUB} tree at ${pkg}`);
  const nonBoot = allRels.filter((r) => !r.startsWith("bootstrap/"));
  if (nonBoot.length === 0) return first;
  const show = (rel: string) => {
    const r = git(run, root, ["show", `${pkg}${rel}`]);
    return r.ok ? parseObject(r.out) : undefined;
  };
  const doc = show(`${PUB}/${BASELINE}`);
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
    const data = show(`${PUB}/${rel}`);
    if (!isDocument(data) || (rel === COMPAT_REL && Object.keys(data.paths).length === 0))
      bad(rel, "missing or invalid document on base");
    else if (digest(data) !== doc.files[rel]) bad(rel, "digest does not match baseline");
    else documents.set(rel, data);
  }
  const authored: Authored[] = [];
  for (const rel of allRels.filter((r) => r.startsWith("bootstrap/v1/") && r.endsWith(".schema.json"))) {
    const data = show(`${PUB}/${rel}`);
    if (!data || typeof data.$id !== "string") bad(rel, "missing or invalid bootstrap schema");
    else authored.push({ file: `${PUB}/${rel}`, family: "bootstrap", name: rel.slice(13, -12), schema: data });
  }
  const schemas = new Map<string, JsonObject>();
  const fixtures = new Map<string, readonly ValidFixture[]>();
  for (const [key, fam] of Object.entries(doc.families)) {
    for (const [id, e] of Object.entries(fam.schemas))
      if (digest(e.schema) !== e.digest) bad(BASELINE, `digest mismatch for ${id} in ${key}`);
  }
  // The bump of an activity's version is still due for the opened list, so the published schemas stay at hand.
  const published = new Map(Object.values(doc.families).flatMap((fam) => Object.entries(fam.schemas)));
  const base = findings.length > 0 ? { doc, documents } : withOpenProvider({ doc, documents });
  for (const fam of Object.values(base.doc.families)) {
    for (const [id, e] of Object.entries(fam.schemas)) {
      schemas.set(id, e.schema);
      authored.push({ file: `${PUB}/${BASELINE}`, family: fam.family, name: e.name, schema: e.schema });
    }
    for (const [id, list] of Object.entries(fam.fixtures)) fixtures.set(id, list);
  }
  if (!schemas.size) bad(BASELINE, "empty schema inventory");
  return findings.length > 0
    ? { status: "invalid" as const, findings }
    : {
        status: "loaded" as const,
        ...base,
        published,
        schemas,
        authored,
        fixtures,
        tools: show(CATALOGUE_FILE)?.tools,
      };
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
const runOasdiff = (run: Command, bin: string, basePath: string, revPath: string, label: string): Finding[] => {
  const r = run(bin, ["breaking", "--fail-on", "WARN", "--severity-levels", SEVERITY, basePath, revPath], {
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
  run: Command = spawnSync,
): readonly Finding[] {
  const bin = options.oasdiffBin ?? process.env.OASDIFF_BIN ?? "oasdiff";
  const probe = run(bin, ["--version"], { encoding: "utf8" });
  const skipOasdiff = options.allowMissingOasdiff && probe.error?.code === "ENOENT";
  if (skipOasdiff) {
    report?.(
      "Skipped oasdiff compatibility comparisons because oasdiff is missing. Install oasdiff 1.46.0 and rerun pnpm run check:changed.",
    );
  } else if (probe.error || probe.status !== 0 || probe.stdout.trim() !== "oasdiff version 1.46.0")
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
  const base = loadBaseFromGit(run, root, options.baseRef);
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

  const curById = new Map(col.expanded.map((s) => [String(s.schema.$id), s]));
  const oldSide = { ids: new Map(base.authored.map(({ schema }) => [String(schema.$id), schema])) };
  const newSide = { ids: new Map(col.expanded.map(({ schema }) => [String(schema.$id), schema])) };
  const componentIds = new Map<string, string>();
  for (const id of new Set([...oldSide.ids.keys(), ...newSide.ids.keys()])) {
    const p = parseId(id);
    if (p) componentIds.set(`#/components/schemas/${p.name}_v${p.major}`, id);
  }
  const inputs = new Set<string>();
  const outputs = new Set<string>();
  const publishedDocuments = new Map(
    [...base.documents].map(([rel, doc]) => [rel, { ...doc, paths: publishedPaths(doc) }] as const),
  );
  const uses = (schema: JsonObject, side: ShapeSide, ids: Set<string>) =>
    compareShapes(
      schema,
      schema,
      {
        ...side,
        onRef: (ref) => {
          const id = ref.startsWith("#") ? componentIds.get(ref.split("/").slice(0, 4).join("/")) : ref.split("#")[0];
          if (id) ids.add(id);
        },
      },
      side,
      { input: false, output: false },
      () => {},
    );
  for (const [rel, doc] of publishedDocuments) {
    if (rel === COMPAT_REL) continue;
    for (const { schema, input } of httpShapes(doc).values())
      uses(schema, { ...oldSide, document: doc }, input ? inputs : outputs);
  }
  const tools: readonly Json[] = Array.isArray(base.tools) ? base.tools : [];
  for (const tool of tools) {
    if (!isObject(tool)) continue;
    if (typeof tool.inputSchemaId === "string") uses({ $ref: tool.inputSchemaId }, oldSide, inputs);
    if (typeof tool.outputSchemaId === "string") uses({ $ref: tool.outputSchemaId }, oldSide, outputs);
  }
  for (const family of Object.values(base.doc.families))
    for (const d of Object.values(family.declarations)) for (const id of d.output) uses({ $ref: id }, oldSide, outputs);
  for (const event of Object.values(base.doc.events))
    for (const id of [event.envelope, event.data]) uses({ $ref: id }, oldSide, outputs);

  const breaking = new Set<string>();
  const reported = new Set<string>();
  const shapeFinding = (label: string, file: string, rule: ShapeRule, path: string, ref?: string) => {
    const id = ref ? (componentIds.get(ref) ?? ref) : label;
    const source = curById.get(id)?.file;
    const subject = source || !ref ? id : `${label} ${ref}`;
    const what = `${subject} ${SHAPE_VERB[rule]} ${path || "/"}`;
    const key = JSON.stringify([rule, source ?? file, what]);
    if (reported.has(key)) return;
    reported.add(key);
    push(rule, source ?? file, what);
  };
  const inputOnly = (id: string) => inputs.has(id) && !outputs.has(id);
  const outputOnly = (id: string) => outputs.has(id) && !inputs.has(id);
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
    compareShapes(
      oldS,
      cur.schema,
      oldSide,
      newSide,
      { input: !outputOnly(id), output: !inputOnly(id) },
      (rule, path, ref) => {
        breaking.add(id);
        shapeFinding(id, cur.file, rule, path, ref);
      },
    );
  }

  // The synthetic routes model both directions unless a published binding supplies the direction.
  const directionalDocument = (doc: OpenApiDocument): OpenApiDocument => {
    const paths = { ...doc.paths };
    for (const [path, methods] of Object.entries(paths)) {
      if (!path.startsWith("/schemas/") || !isObject(methods) || !isObject(methods.post)) continue;
      const id = componentIds.get(`#/components/schemas/${methods.post.operationId}`);
      if (!id) continue;
      const post = { ...methods.post };
      if (outputOnly(id)) delete post.requestBody;
      if (inputOnly(id)) post.responses = { "200": { description: "OK" } };
      paths[path] = { ...methods, post };
    }
    return { ...doc, paths };
  };

  const tmp = skipOasdiff ? undefined : mkdtempSync(join(tmpdir(), "contracts-compat-"));
  try {
    for (const [rel, before] of publishedDocuments) {
      const after = current.get(rel);
      if (after === undefined) {
        push("missing-document", `${PUB}/${rel}`, `missing ${rel}`);
        continue;
      }
      if (tmp !== undefined) {
        const b = join(tmp, "base.json");
        const r = join(tmp, "current.json");
        writeFileSync(b, JSON.stringify(rel === COMPAT_REL ? directionalDocument(before) : before));
        writeFileSync(r, JSON.stringify(rel === COMPAT_REL ? directionalDocument(after) : after));
        out.push(...runOasdiff(run, bin, b, r, `${PUB}/${rel}`));
      }
      if (rel === COMPAT_REL) continue;
      const next = httpShapes(after);
      for (const [label, { schema, input }] of httpShapes(before)) {
        const cur = next.get(label);
        if (!cur) continue;
        compareShapes(
          schema,
          cur.schema,
          { ...oldSide, document: before },
          { ...newSide, document: after },
          { input, output: !input },
          (rule, path, ref) => shapeFinding(label, HTTP_DOCUMENTS.source, rule, path, ref),
        );
      }
    }
  } finally {
    if (tmp !== undefined) rmSync(tmp, { recursive: true, force: true });
  }

  const runFixtures = (
    ajv: ReturnType<typeof validatorAjv>,
    sets: ReadonlyMap<string, readonly ValidFixture[]>,
    rule: string,
    fileOf: (id: string, name: string) => string,
  ) => {
    for (const [id, list] of sets) {
      if (!base.schemas.has(id) || (rule === "directional-new-to-old" ? inputOnly(id) : outputOnly(id))) continue;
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
      const oldS = base.published.get(id)?.schema;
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

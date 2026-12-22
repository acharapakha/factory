// Temporal declarations, `./temporal` references, activity validator map and the combined catalogue.
// Loads temporal/{activities,children,signals,updates}/<id>.yaml, validates each against the
// declaration meta-schema and semantic rules, and builds:
// - documents/temporal.ts (types and string constants only, safe in workflow bundles)
// - documents/activity-validators.ts (validator map used by implementActivity in `.`)
// - documents/catalogue.json (declarations, schema digests, events, tools, operations and rules)
// Dev-only.

import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import type { ValidateFunction } from "ajv";
import { Ajv2020 } from "ajv/dist/2020.js";
import { parseDocument } from "yaml";
import { digest } from "../src/digest.ts";
import { HTTP_STATUS } from "../src/problems.ts";
import { RULES } from "../src/rules.ts";
import { closureGaps, type Published } from "./authority.ts";
import type { Finding } from "./checks.ts";
import { DOCUMENTS, type DocumentSource, formatJson, formatText } from "./documents.ts";
import { EVENTS_FILE } from "./events.ts";
import { bundle, expand, lintedSchemas } from "./generate.ts";
import { catalogueOperations } from "./http.ts";
import { isTemplate } from "./profile.ts";
import { type Authored, isJson, isObject, type JsonObject, parseId } from "./schemas.ts";
import { TOOLS_FILE } from "./tools.ts";

export const TEMPORAL_DIR = "temporal";
export const TEMPORAL_MODULE_FILE = `${DOCUMENTS}/temporal.ts`;
export const ACTIVITY_VALIDATORS_FILE = `${DOCUMENTS}/activity-validators.ts`;
export const SIGNAL_VALIDATORS_FILE = `${DOCUMENTS}/signal-validators.ts`;
export const CATALOGUE_FILE = `${DOCUMENTS}/catalogue.json`;

const CHECK = "temporal";
const CO_WRITES_OWNER = "session.commitTurn.v1";

const PENDING = [
  "lease.granted",
  "pipeline.projectStatus",
  "recovery.rebuildProjection",
  "releases.selfTest",
  "session.probe",
  "usage.recordSpend",
];

type DeclarationKind = "activity" | "child" | "signal" | "update";

const FOLDERS: Readonly<Record<string, DeclarationKind>> = {
  activities: "activity",
  children: "child",
  signals: "signal",
  updates: "update",
};

const KNOWN_FAILURES: ReadonlySet<string> = new Set(Object.keys(HTTP_STATUS));

// Mirrors scripts/temporal-declaration.schema.json: change them together.
export interface TemporalDeclaration {
  readonly id: string;
  readonly kind: DeclarationKind;
  readonly execution?: "control" | "host" | "workflow";
  readonly owner: string;
  readonly callers: readonly string[];
  readonly receivers?: readonly string[];
  readonly input: string;
  readonly output?: string | readonly string[];
  readonly identity:
    | "logicalTurn"
    | "commandId"
    | "operationKey"
    | "stepKey"
    | "stepNoticeSeq"
    | "stepObservationSeq"
    | "workflowEffectSeq"
    | "requestIdentity"
    | "none";
  readonly authority: "activeAttempt" | "workflowControl" | "policyDecision" | "authenticatedDispatcher" | "none";
  readonly evidence: readonly string[];
  readonly failures: readonly string[];
  readonly lifecycle: "draft" | "published" | "deprecated" | "internal_only" | "historical_only" | "retired";
  readonly version: string;
  readonly co_writes?: { readonly tables: readonly string[] };
}

interface LoadedDeclaration {
  readonly file: string;
  readonly folderKind: DeclarationKind;
  readonly declaration: TemporalDeclaration;
}

function finding(rule: string, file: string, what: string, fix: string): Finding {
  return { check: CHECK, rule, file, what, fix };
}

let compiledMeta: ValidateFunction<TemporalDeclaration> | undefined;
function meta(): ValidateFunction<TemporalDeclaration> {
  compiledMeta ??= new Ajv2020({ allErrors: true, strict: true }).compile<TemporalDeclaration>(
    JSON.parse(readFileSync(join(import.meta.dirname, "temporal-declaration.schema.json"), "utf8")),
  );
  return compiledMeta;
}

function isLink(path: string): boolean {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
}

/** Walks `dir` under `root`, refusing symlinks and collecting relative paths. */
function collectFiles(root: string, dir: string, out: string[], findings: Finding[]): void {
  const full = join(root, dir);
  if (isLink(full)) {
    findings.push(
      finding(
        "unexpected-file",
        dir,
        "is a symlink; declarations are read only from real files",
        "Replace with a real folder or file",
      ),
    );
    return;
  }
  if (!lstatSync(full).isDirectory()) {
    findings.push(
      finding(
        "unexpected-file",
        dir,
        "is not a directory",
        "Keep declarations in temporal/{activities,children,signals,updates}/",
      ),
    );
    return;
  }
  for (const entry of readdirSync(full).sort()) {
    if (entry.startsWith(".")) continue;
    const rel = `${dir}/${entry}`;
    const child = join(root, rel);
    if (isLink(child)) {
      findings.push(
        finding(
          "unexpected-file",
          rel,
          "is a symlink; declarations are read only from real files",
          "Remove the symlink",
        ),
      );
      continue;
    }
    if (lstatSync(child).isDirectory()) {
      collectFiles(root, rel, out, findings);
    } else {
      out.push(rel);
    }
  }
}

function idMajor(id: string): number {
  return Number(id.slice(id.lastIndexOf(".v") + 2));
}

function versionMajor(version: string): number {
  return Number(version.split(".")[0]);
}

function outputsOf(d: TemporalDeclaration): readonly string[] {
  if (d.output === undefined) return [];
  return typeof d.output === "string" ? [d.output] : d.output;
}

/** Loads and meta-validates every declaration file under temporal/. */
function loadDeclarations(root: string): {
  readonly loaded: readonly LoadedDeclaration[];
  readonly findings: readonly Finding[];
} {
  const findings: Finding[] = [];
  const files: string[] = [];
  collectFiles(root, TEMPORAL_DIR, files, findings);
  if (findings.length > 0) return { loaded: [], findings };
  if (files.length === 0) {
    return {
      loaded: [],
      findings: [
        finding(
          "missing",
          TEMPORAL_DIR,
          "temporal/ holds no declarations",
          "Add declaration files under temporal/{activities,children,signals,updates}/<id>.yaml",
        ),
      ],
    };
  }
  const validate = meta();
  const loaded: LoadedDeclaration[] = [];
  for (const file of files) {
    const rest = file.slice(TEMPORAL_DIR.length + 1).split("/");
    const folder = rest[0];
    const folderKind = folder === undefined ? undefined : FOLDERS[folder];
    if (folderKind === undefined || rest.length !== 2 || extname(file) !== ".yaml") {
      findings.push(
        finding(
          "unexpected-file",
          file,
          "is not temporal/{activities,children,signals,updates}/<id>.yaml",
          "Move the declaration into the folder for its kind, named <id>.yaml",
        ),
      );
      continue;
    }
    const doc = parseDocument(readFileSync(join(root, file), "utf8"), { uniqueKeys: true, prettyErrors: false });
    const parseErr = doc.errors[0];
    if (parseErr !== undefined) {
      findings.push(
        finding("parse", file, `the YAML does not parse: ${parseErr.message.split("\n")[0] ?? ""}`, "Fix the YAML"),
      );
      continue;
    }
    const parsed: unknown = doc.toJS();
    if (!isJson(parsed) || !validate(parsed)) {
      const e = validate.errors?.[0];
      findings.push(
        finding(
          "malformed",
          file,
          `the declaration does not match its meta-schema${e === undefined ? "" : ` (${e.instancePath || "/"} ${e.message ?? ""})`}`,
          "Fix the declaration to match scripts/temporal-declaration.schema.json",
        ),
      );
      continue;
    }
    loaded.push({ file, folderKind, declaration: parsed });
  }
  return { loaded, findings };
}

/** Semantic lint over all loaded declarations against the authored and published schemas. */
function lintDeclarations(
  loaded: readonly LoadedDeclaration[],
  authored: readonly Authored[],
  published: Published,
): Finding[] {
  const findings: Finding[] = [];
  const authoredIds = new Set(authored.filter((s) => !isTemplate(s.schema)).map((s) => String(s.schema.$id)));
  const seenIds = new Map<string, string>();

  for (const { file, folderKind, declaration: d } of loaded) {
    const base = file.split("/").at(-1);
    if (d.kind !== folderKind) {
      findings.push(
        finding(
          "kind-folder",
          file,
          `declares kind "${d.kind}" in the ${folderKind} folder`,
          "Move the file to the folder matching its kind, or fix kind",
        ),
      );
    }
    if (base !== `${d.id}.yaml`) {
      findings.push(
        finding(
          "path-mismatch",
          file,
          `declares id "${d.id}" but is named "${base ?? ""}"`,
          `Rename the file to ${d.id}.yaml`,
        ),
      );
    }
    const name = d.id.slice(0, d.id.lastIndexOf(".v"));
    if (PENDING.includes(name))
      findings.push(
        finding(
          "pending-resolved",
          file,
          `${d.id} declares the pending name ${name}`,
          "Remove it from PENDING in scripts/temporal.ts",
        ),
      );
    const prior = seenIds.get(d.id);
    if (prior !== undefined) {
      findings.push(
        finding("duplicate-id", file, `declares "${d.id}" again (also in ${prior})`, "Declare each contract id once"),
      );
    } else {
      seenIds.set(d.id, file);
    }

    // Execution rules per kind.
    if (d.kind === "activity") {
      if (d.execution !== "control" && d.execution !== "host") {
        findings.push(
          finding(
            "execution-kind",
            file,
            `activity "${d.id}" has execution ${JSON.stringify(d.execution)}; activities take "control" or "host"`,
            'Set execution to "control" or "host"',
          ),
        );
      }
    } else if (d.kind === "child") {
      if (d.execution !== "workflow") {
        findings.push(
          finding(
            "execution-kind",
            file,
            `child "${d.id}" has execution ${JSON.stringify(d.execution)}; children take "workflow"`,
            'Set execution to "workflow"',
          ),
        );
      }
    } else if (d.execution !== undefined) {
      findings.push(
        finding(
          "execution-kind",
          file,
          `${d.kind} "${d.id}" sets execution "${d.execution}"; signals and updates take no execution`,
          "Remove execution from the declaration",
        ),
      );
    }

    // Output rules per kind.
    const outs = outputsOf(d);
    if (d.kind === "signal") {
      if (outs.length > 0) {
        findings.push(
          finding(
            "output-kind",
            file,
            `signal "${d.id}" declares an output; signals return void`,
            "Remove output from the signal",
          ),
        );
      }
    } else if (outs.length === 0) {
      findings.push(
        finding(
          "output-kind",
          file,
          `${d.kind} "${d.id}" declares no output schema`,
          "Set output to the result schema $id",
        ),
      );
    }

    // Receivers rules per kind.
    const receivers = d.receivers ?? [];
    if (d.kind === "signal" || d.kind === "update") {
      if (receivers.length === 0) {
        findings.push(
          finding(
            "receivers-kind",
            file,
            `${d.kind} "${d.id}" lists no receivers`,
            "Add at least one <family>.<WorkflowType> receiver",
          ),
        );
      }
    } else if (receivers.length > 0) {
      findings.push(
        finding(
          "receivers-kind",
          file,
          `${d.kind} "${d.id}" lists receivers; only signals and updates have receivers`,
          "Remove receivers from the declaration",
        ),
      );
    }

    // Version major matches id major.
    if (idMajor(d.id) !== versionMajor(d.version)) {
      findings.push(
        finding(
          "version-major",
          file,
          `id "${d.id}" is major ${idMajor(d.id)} but version is "${d.version}"`,
          "Align the declaration's version major with the .v<major> suffix on id",
        ),
      );
    }

    // co_writes is only allowed on session.commitTurn.v1.
    if (d.co_writes !== undefined && d.id !== CO_WRITES_OWNER) {
      findings.push(
        finding(
          "co-writes-forbidden",
          file,
          `only ${CO_WRITES_OWNER} may declare co_writes`,
          "Remove co_writes; single-writer ownership applies to every other declaration",
        ),
      );
    }

    // Every failure code is a known problem code.
    for (const code of d.failures) {
      if (!KNOWN_FAILURES.has(code)) {
        findings.push(
          finding(
            "unknown-failure",
            file,
            `failure "${code}" is not a known ProblemCode`,
            "Use a code from the common ProblemCode or bootstrap vocabulary",
          ),
        );
      }
    }

    // Input and output schemas exist and are closed.
    for (const [role, schemaId] of [["input", d.input] as const, ...outs.map((id) => ["output", id] as const)]) {
      if (!authoredIds.has(schemaId)) {
        findings.push(
          finding(
            "unknown-schema",
            file,
            `${role} "${schemaId}" is not an authored non-template schema`,
            "Author the schema under schemas/ or fix the $id",
          ),
        );
        continue;
      }
      const gaps = closureGaps(published, schemaId);
      if (gaps.length > 0) {
        findings.push(
          finding(
            "open-shape",
            file,
            `${role} "${schemaId}" is not closed: ${gaps.join("; ")}`,
            "Close every object and specify every array item schema",
          ),
        );
      }
    }
  }
  return findings;
}

interface SchemaInfo {
  readonly id: string;
  readonly family: string;
  readonly name: string;
  readonly major: number;
  readonly digest: string;
}

/** Ordinal UTF-16 code-unit comparator; independent of system locale. */
function compareOrdinal(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Builds a lookup of authored non-template schemas with their canonical bundled RFC 8785 digest. */
function indexSchemas(
  authored: readonly Authored[],
  bundled: Readonly<Record<string, JsonObject>>,
): Map<string, SchemaInfo> {
  const index = new Map<string, SchemaInfo>();
  for (const s of authored) {
    if (isTemplate(s.schema)) continue;
    const id = String(s.schema.$id);
    const parsed = parseId(id);
    if (parsed === undefined) continue;
    const component = bundled[`${parsed.name}_v${parsed.major}`];
    if (component === undefined) continue;
    index.set(id, {
      id,
      family: s.family,
      name: s.name,
      major: parsed.major,
      digest: digest(component),
    });
  }
  return index;
}

/** Emits documents/temporal.ts: types and string constants ONLY, zero runtime imports. */
function renderTemporalModule(
  declarations: readonly TemporalDeclaration[],
  schemas: ReadonlyMap<string, SchemaInfo>,
): string {
  const sorted = [...declarations].sort((a, b) => compareOrdinal(a.id, b.id));
  const activities = sorted.filter((d) => d.kind === "activity");
  const children = sorted.filter((d) => d.kind === "child");
  const signals = sorted.filter((d) => d.kind === "signal");
  const updates = sorted.filter((d) => d.kind === "update");

  // Collect all referenced schemas for `import type` statements (deduplicated, sorted by path).
  const typeImports = new Map<string, SchemaInfo>();
  for (const d of sorted) {
    for (const id of [d.input, ...outputsOf(d)]) {
      const info = schemas.get(id);
      if (info !== undefined) typeImports.set(id, info);
    }
  }
  const importLines = [...typeImports.values()]
    .sort((a, b) => compareOrdinal(`${a.family}/${a.name}`, `${b.family}/${b.name}`))
    .map((s) => `import type { ${s.name} } from "../generated/types/${s.family}/${s.name}.ts";`);

  const typeName = (id: string): string => {
    const info = schemas.get(id);
    if (info === undefined) throw new Error(`missing schema info for ${id}`);
    return info.name;
  };
  const outputType = (d: TemporalDeclaration): string => outputsOf(d).map(typeName).join(" | ");

  const lines: string[] = [
    "// Generated by contracts generate from temporal/**/*.yaml. Do not edit by hand.",
    "// Workflow-safe: types and string constants only; imports no validators or runtime dependencies.",
    "",
    ...importLines,
    "",
    "/** Every declared Temporal activity name. */",
    `export const activityNames = [${activities.map((d) => JSON.stringify(d.id)).join(", ")}] as const;`,
    "export type ActivityName = (typeof activityNames)[number];",
    "",
    "/** A typed reference to one declared activity. */",
    'export interface ActivityRef<Name extends ActivityName = ActivityName, Exec extends "control" | "host" = "control" | "host"> {',
    '  readonly kind: "activity";',
    "  readonly name: Name;",
    "  readonly execution: Exec;",
    "}",
    "",
    "/** Typed activity references keyed by declared name. */",
    "export const activities = {",
    ...activities.map(
      (d) =>
        `  ${JSON.stringify(d.id)}: { kind: "activity", name: ${JSON.stringify(d.id)}, execution: ${JSON.stringify(d.execution)} } as const,`,
    ),
    "} as const;",
    "",
    "/** Async function signatures of every declared Temporal activity. */",
    "export interface AllActivities {",
    ...activities.map(
      (d) => `  readonly ${JSON.stringify(d.id)}: (input: ${typeName(d.input)}) => Promise<${outputType(d)}>;`,
    ),
    "}",
    "",
    "/** Every declared Temporal child workflow name. */",
    `export const childNames = [${children.map((d) => JSON.stringify(d.id)).join(", ")}] as const;`,
    "export type ChildName = (typeof childNames)[number];",
    "",
    "/** A typed reference to one declared child workflow. */",
    "export interface ChildRef<Name extends ChildName = ChildName> {",
    '  readonly kind: "child";',
    "  readonly name: Name;",
    '  readonly execution: "workflow";',
    "}",
    "",
    "/** Typed child workflow references keyed by declared name. */",
    "export const children = {",
    ...children.map(
      (d) =>
        `  ${JSON.stringify(d.id)}: { kind: "child", name: ${JSON.stringify(d.id)}, execution: "workflow" } as const,`,
    ),
    "} as const;",
    "",
    "/** Async function signatures of every declared child workflow. */",
    "export interface AllChildren {",
    ...children.map(
      (d) => `  readonly ${JSON.stringify(d.id)}: (input: ${typeName(d.input)}) => Promise<${outputType(d)}>;`,
    ),
    "}",
    "",
    "/** Every declared Temporal signal name. */",
    `export const signalNames = [${signals.map((d) => JSON.stringify(d.id)).join(", ")}] as const;`,
    "export type SignalName = (typeof signalNames)[number];",
    "",
    "/** A typed signal definition (name and input type only, no Temporal SDK import). */",
    "export interface SignalDefinition<Name extends SignalName, Input> {",
    '  readonly kind: "signal";',
    "  readonly name: Name;",
    "  readonly _input?: (input: Input) => void;",
    "}",
    "",
    "/** Input payload type of every declared signal. */",
    "export interface AllSignals {",
    ...signals.map((d) => `  readonly ${JSON.stringify(d.id)}: ${typeName(d.input)};`),
    "}",
    "",
    "/** Typed signal definitions keyed by declared name. */",
    "export const signals = {",
    ...signals.map(
      (d) =>
        `  ${JSON.stringify(d.id)}: { kind: "signal", name: ${JSON.stringify(d.id)} } as SignalDefinition<${JSON.stringify(d.id)}, ${typeName(d.input)}>,`,
    ),
    "} as const;",
    "",
    "/** Every declared Temporal Update name. */",
    `export const updateNames = [${updates.map((d) => JSON.stringify(d.id)).join(", ")}] as const;`,
    "export type UpdateName = (typeof updateNames)[number];",
    "",
    "/** A typed Update definition (name, input type and output type only, no Temporal SDK import). */",
    "export interface UpdateDefinition<Name extends UpdateName, Input, Output> {",
    '  readonly kind: "update";',
    "  readonly name: Name;",
    "  readonly _input?: (input: Input) => void;",
    "  readonly _output?: () => Output;",
    "}",
    "",
    "/** Input and output payload types of every declared Update. */",
    "export interface AllUpdates {",
    ...updates.map(
      (d) =>
        `  readonly ${JSON.stringify(d.id)}: { readonly input: ${typeName(d.input)}; readonly output: ${outputType(d)} };`,
    ),
    "}",
    "",
    "/** Typed Update definitions keyed by declared name. */",
    "export const updates = {",
    ...updates.map(
      (d) =>
        `  ${JSON.stringify(d.id)}: { kind: "update", name: ${JSON.stringify(d.id)} } as UpdateDefinition<${JSON.stringify(d.id)}, ${typeName(d.input)}, ${outputType(d)}>,`,
    ),
    "} as const;",
    "",
  ];
  return formatText(lines.join("\n"), TEMPORAL_MODULE_FILE);
}

/** Emits documents/activity-validators.ts: runtime validator map for implementActivity (never imported by ./temporal). */
function renderActivityValidators(
  declarations: readonly TemporalDeclaration[],
  schemas: ReadonlyMap<string, SchemaInfo>,
): string {
  const activities = [...declarations]
    .filter((d) => d.kind === "activity")
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const byFamily = new Map<string, Set<string>>();
  const addValidator = (id: string): string => {
    const info = schemas.get(id);
    if (info === undefined) throw new Error(`missing schema info for ${id}`);
    const fn = `validate${info.name}`;
    const set = byFamily.get(info.family) ?? new Set<string>();
    set.add(fn);
    byFamily.set(info.family, set);
    return fn;
  };

  const entries = activities.map((d) => ({
    id: d.id,
    input: { fn: addValidator(d.input), schemaId: d.input },
    outputs: outputsOf(d).map((schemaId) => ({ fn: addValidator(schemaId), schemaId })),
  }));

  const validatorImports = [...byFamily.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([family, fns]) => `import { ${[...fns].sort().join(", ")} } from "../generated/validators/${family}.js";`);

  const lines: string[] = [
    "// Generated by contracts generate from temporal/activities/*.yaml. Do not edit by hand.",
    "// Imported by src/activity.ts (entry `.`) only; never imported by `./temporal`.",
    "",
    'import type { ErrorObject } from "ajv";',
    ...validatorImports,
    'import { checkRules } from "../src/rules.ts";',
    'import type { ActivityName } from "./temporal.ts";',
    "",
    "type SchemaValidator = ((value: unknown) => boolean) & { readonly errors?: readonly ErrorObject[] | null };",
    "",
    "export interface ActivityValidator {",
    "  readonly validateInput: (value: unknown) => readonly string[];",
    "  readonly validateOutput: (value: unknown) => readonly string[];",
    "}",
    "",
    "function formatErrors(errors: readonly ErrorObject[] | null | undefined): readonly string[] {",
    '  if (errors === undefined || errors === null || errors.length === 0) return ["schema validation failed"];',
    '  return errors.map((e) => [e.instancePath || "/", e.message ?? "is invalid"].join(" "));',
    "}",
    "",
    "function checkOne(validator: SchemaValidator, schemaId: string, value: unknown): readonly string[] {",
    "  if (!validator(value)) return formatErrors(validator.errors);",
    '  return checkRules(value, { schemaId }).map((v) => [v.rule, v.what].join(": "));',
    "}",
    "",
    "function checkAny(validators: readonly (readonly [SchemaValidator, string])[], value: unknown): readonly string[] {",
    "  for (const [validator, schemaId] of validators) {",
    '    if (validator(value)) return checkRules(value, { schemaId }).map((v) => [v.rule, v.what].join(": "));',
    "  }",
    "  return validators.flatMap(([v]) => formatErrors(v.errors));",
    "}",
    "",
    "export const ACTIVITY_VALIDATORS: Readonly<Record<ActivityName, ActivityValidator>> = {",
    ...entries.map((e) => {
      const outCheck =
        e.outputs.length === 1
          ? `checkOne(${e.outputs[0]?.fn}, ${JSON.stringify(e.outputs[0]?.schemaId)}, v)`
          : `checkAny([${e.outputs.map((o) => `[${o.fn}, ${JSON.stringify(o.schemaId)}]`).join(", ")}], v)`;
      return `  ${JSON.stringify(e.id)}: { validateInput: (v) => checkOne(${e.input.fn}, ${JSON.stringify(e.input.schemaId)}, v), validateOutput: (v) => ${outCheck} },`;
    }),
    "};",
    "",
  ];
  return formatText(lines.join("\n"), ACTIVITY_VALIDATORS_FILE);
}

/** Emits documents/signal-validators.ts: runtime validator map for checkSignal (never imported by ./temporal). */
function renderSignalValidators(
  declarations: readonly TemporalDeclaration[],
  schemas: ReadonlyMap<string, SchemaInfo>,
): string {
  const signals = [...declarations].filter((d) => d.kind === "signal").sort((a, b) => compareOrdinal(a.id, b.id));

  const byFamily = new Map<string, Set<string>>();
  const addValidator = (id: string): string => {
    const info = schemas.get(id);
    if (info === undefined) throw new Error(`missing schema info for ${id}`);
    const fn = `validate${info.name}`;
    const set = byFamily.get(info.family) ?? new Set<string>();
    set.add(fn);
    byFamily.set(info.family, set);
    return fn;
  };

  const entries = signals.map((d) => ({
    id: d.id,
    fn: addValidator(d.input),
    schemaId: d.input,
  }));

  const validatorImports = [...byFamily.entries()]
    .sort(([a], [b]) => compareOrdinal(a, b))
    .map(
      ([family, fns]) =>
        `import { ${[...fns].sort(compareOrdinal).join(", ")} } from "../generated/validators/${family}.js";`,
    );

  const lines: string[] = [
    "// Generated by contracts generate from temporal/signals/*.yaml. Do not edit by hand.",
    "// Imported by src/signal.ts (entry `.`) only; never imported by `./temporal`.",
    "",
    'import type { ErrorObject } from "ajv";',
    ...validatorImports,
    'import { checkRules, type RuleContext } from "../src/rules.ts";',
    'import type { SignalName } from "./temporal.ts";',
    "",
    "type SchemaValidator = ((value: unknown) => boolean) & { readonly errors?: readonly ErrorObject[] | null };",
    "",
    'export type SignalValidator = (value: unknown, context?: Omit<RuleContext, "schemaId">) => readonly string[];',
    "",
    "function formatErrors(errors: readonly ErrorObject[] | null | undefined): readonly string[] {",
    '  if (errors === undefined || errors === null || errors.length === 0) return ["schema validation failed"];',
    '  return errors.map((e) => [e.instancePath || "/", e.message ?? "is invalid"].join(" "));',
    "}",
    "",
    "function checkOne(",
    "  validator: SchemaValidator,",
    "  schemaId: string,",
    "  value: unknown,",
    '  context?: Omit<RuleContext, "schemaId">,',
    "): readonly string[] {",
    "  if (!validator(value)) return formatErrors(validator.errors);",
    '  return checkRules(value, { ...context, schemaId }).map((v) => [v.rule, v.what].join(": "));',
    "}",
    "",
    "export const SIGNAL_VALIDATORS: Readonly<Record<SignalName, SignalValidator>> = {",
    ...entries.map(
      (e) => `  ${JSON.stringify(e.id)}: (v, ctx) => checkOne(${e.fn}, ${JSON.stringify(e.schemaId)}, v, ctx),`,
    ),
    "};",
    "",
  ];
  return formatText(lines.join("\n"), SIGNAL_VALIDATORS_FILE);
}

/** Reads events/events.yaml entries for catalogue.json (empty when absent or unreadable). */
function catalogueEvents(root: string, schemas: ReadonlyMap<string, SchemaInfo>): readonly JsonObject[] {
  const path = join(root, EVENTS_FILE);
  if (!existsSync(path)) return [];
  const doc = parseDocument(readFileSync(path, "utf8"), { uniqueKeys: true, prettyErrors: false });
  if (doc.errors.length > 0) return [];
  const parsed: unknown = doc.toJS();
  if (!isJson(parsed) || !isObject(parsed) || !Array.isArray(parsed.events)) return [];
  const out: JsonObject[] = [];
  for (const item of parsed.events) {
    if (!isObject(item) || typeof item.type !== "string" || typeof item.data !== "string") continue;
    const dataInfo = schemas.get(item.data);
    if (dataInfo === undefined) continue;
    out.push({
      type: item.type,
      version: typeof item.version === "string" ? item.version : "1.0.0",
      data: item.data,
      dataDigest: dataInfo.digest,
      aggregate: typeof item.aggregate === "string" ? item.aggregate : "",
      producer: typeof item.producer === "string" ? item.producer : "",
      consumers: Array.isArray(item.consumers) ? item.consumers.filter((c): c is string => typeof c === "string") : [],
    });
  }
  return out.sort((a, b) => (String(a.type) < String(b.type) ? -1 : 1));
}

/** Reads served mcp/tools.yaml entries for catalogue.json (empty when absent or unreadable). */
function catalogueTools(root: string, schemas: ReadonlyMap<string, SchemaInfo>): readonly JsonObject[] {
  const path = join(root, TOOLS_FILE);
  if (!existsSync(path)) return [];
  const doc = parseDocument(readFileSync(path, "utf8"), { uniqueKeys: true, prettyErrors: false });
  if (doc.errors.length > 0) return [];
  const parsed: unknown = doc.toJS();
  if (!isJson(parsed) || !isObject(parsed) || !Array.isArray(parsed.tools)) return [];
  const out: JsonObject[] = [];
  for (const item of parsed.tools) {
    if (!isObject(item) || item.pending === true) continue;
    if (
      typeof item.name !== "string" ||
      typeof item.inputSchemaId !== "string" ||
      typeof item.outputSchemaId !== "string"
    ) {
      continue;
    }
    const inInfo = schemas.get(item.inputSchemaId);
    const outInfo = schemas.get(item.outputSchemaId);
    if (inInfo === undefined || outInfo === undefined) continue;
    out.push({
      name: item.name,
      version: typeof item.version === "string" ? item.version : "1.0.0",
      owner: typeof item.owner === "string" ? item.owner : "",
      inputSchemaId: item.inputSchemaId,
      inputDigest: inInfo.digest,
      outputSchemaId: item.outputSchemaId,
      outputDigest: outInfo.digest,
      outageSafe: item.outageSafe === true,
    });
  }
  return out.sort((a, b) => (String(a.name) < String(b.name) ? -1 : 1));
}

/** Builds documents/catalogue.json joining declarations, schema digests, events, tools, operations and rules. */
function renderCatalogue(
  root: string,
  declarations: readonly TemporalDeclaration[],
  schemas: ReadonlyMap<string, SchemaInfo>,
): string {
  const schemaMap: Record<string, JsonObject> = {};
  for (const info of [...schemas.values()].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    schemaMap[info.id] = {
      family: info.family,
      name: info.name,
      major: info.major,
      digest: info.digest,
    };
  }
  const sortedDecls = [...declarations].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const declEntries = sortedDecls.map((d) => {
    const inputInfo = schemas.get(d.input);
    if (inputInfo === undefined) throw new Error(`missing input schema ${d.input}`);
    const outs = outputsOf(d);
    const outputDigests: Record<string, string> = {};
    for (const outId of outs) {
      const info = schemas.get(outId);
      if (info === undefined) throw new Error(`missing output schema ${outId}`);
      outputDigests[outId] = info.digest;
    }
    return {
      id: d.id,
      kind: d.kind,
      ...(d.execution !== undefined ? { execution: d.execution } : {}),
      owner: d.owner,
      callers: d.callers,
      receivers: d.receivers ?? [],
      input: d.input,
      inputDigest: inputInfo.digest,
      output: outs,
      outputDigests,
      identity: d.identity,
      authority: d.authority,
      evidence: d.evidence,
      failures: d.failures,
      lifecycle: d.lifecycle,
      version: d.version,
      ...(d.co_writes !== undefined ? { co_writes: d.co_writes } : {}),
    };
  });

  const catalogue = {
    version: 1,
    schemas: schemaMap,
    declarations: declEntries,
    pending: PENDING,
    events: catalogueEvents(root, schemas),
    tools: catalogueTools(root, schemas),
    operations: catalogueOperations(root, schemas),
    rules: [...RULES].sort(),
  };
  return formatJson(catalogue, CATALOGUE_FILE);
}

/** Validates temporal/ and, with no findings, builds temporal.ts, activity-validators.ts and catalogue.json. */
export function buildTemporal(root: string): {
  readonly findings: readonly Finding[];
  readonly documents: ReadonlyMap<string, string>;
} {
  const none = { findings: [], documents: new Map<string, string>() };
  const { loaded, findings: loadFindings } = loadDeclarations(root);
  if (loadFindings.length > 0) return { ...none, findings: loadFindings };
  const { schemas } = lintedSchemas(root);
  if (schemas === undefined) {
    return {
      ...none,
      findings: [
        finding(
          "blocked",
          "schemas",
          "the temporal check cannot run while the profile or settings check has findings",
          "Fix those first",
        ),
      ],
    };
  }
  const expanded = expand(schemas);
  const published: Published = new Map(expanded.map((s) => [String(s.schema.$id), s.schema]));
  const lintFindings = lintDeclarations(loaded, schemas, published);
  if (lintFindings.length > 0) return { ...none, findings: lintFindings };

  const bundled = bundle(expanded);
  const schemaIndex = indexSchemas(schemas, bundled);
  const declarations = loaded.map((l) => l.declaration);
  const documents = new Map<string, string>([
    [TEMPORAL_MODULE_FILE, renderTemporalModule(declarations, schemaIndex)],
    [ACTIVITY_VALIDATORS_FILE, renderActivityValidators(declarations, schemaIndex)],
    [SIGNAL_VALIDATORS_FILE, renderSignalValidators(declarations, schemaIndex)],
    [CATALOGUE_FILE, renderCatalogue(root, declarations, schemaIndex)],
  ]);
  return { findings: [], documents };
}

/** The source entry for documents/ generation and freshness checks. */
export const TEMPORAL_DOCUMENTS: DocumentSource = { source: TEMPORAL_DIR, build: buildTemporal };

/** The `temporal` check: validates temporal/ declarations; a package with schemas must have temporal/. */
export function temporalCheck(root: string): readonly Finding[] {
  if (!existsSync(join(root, TEMPORAL_DIR))) {
    if (!existsSync(join(root, "schemas"))) return [];
    return [
      finding(
        "missing",
        TEMPORAL_DIR,
        "the package has schemas but no Temporal declarations",
        `Restore ${TEMPORAL_DIR}/; ./temporal and catalogue.json are built from it`,
      ),
    ];
  }
  return buildTemporal(root).findings;
}

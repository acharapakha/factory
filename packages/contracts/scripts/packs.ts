// Dev-only pack gate. Load only regular files found under the pack root, then check the
// generated schemas, the existing work graph rules and finally the bundle's cross-references.
import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { LineCounter, parseDocument, visit } from "yaml";
import type { ToolCatalogueEntry } from "../generated/index.ts";
import { validatePackManifest } from "../generated/validators/packs.js";
import { validateToolCatalogueEntry } from "../generated/validators/tools.js";
import { plainJson } from "../src/canonical.ts";
import { canonicalJson, packContentDigest } from "../src/digest.ts";
import formats from "../src/formats.ts";
import { checkRules } from "../src/rules.ts";
import {
  checkPackNumber,
  checkPackPath,
  checkPackRules,
  declaredFiles,
  type Pack,
  type PackCheckMode,
  type PackFile,
} from "../src/rules-pack.ts";
import type { Finding } from "./checks.ts";
import { type DocumentSource, formatText } from "./documents.ts";
import { expand, validatorAjv } from "./generate.ts";
import { isJson, isObject, type Json, type JsonObject, loadSchemas, subschemas } from "./schemas.ts";
import { packSettings } from "./settings.ts";
import { CATALOGUE_FILE, loadTools, TOOLS_FILE } from "./tools.ts";

// Both pack digests sort set fields by name, including those in the embedded work definition.
export const PACK_DOCUMENTS: DocumentSource = {
  source: "schemas/packs",
  build(root) {
    const { schemas, findings } = loadSchemas(root);
    const fields = new Set<string>();
    function collect(node: JsonObject) {
      if (isObject(node.properties))
        for (const [name, field] of Object.entries(node.properties))
          if (isObject(field) && field["x-factory-set"] === true) fields.add(name);
      for (const [, child] of subschemas(node, "")) collect(child);
    }
    for (const { family, name, schema } of schemas)
      if (family === "packs" || (family === "work" && name === "WorkDefinition")) collect(schema);
    const file = "documents/pack-sets.ts";
    const source = `// Generated from x-factory-set annotations. Do not edit.
export const PACK_SETS: ReadonlySet<string> = new Set(${JSON.stringify([...fields].sort())});`;
    return { findings, documents: new Map([[file, formatText(source, file)]]) };
  },
};

function reporter(out: Finding[], file: string) {
  return (rule: string, path: string, what: string, fix: string) => {
    out.push({
      check: "packs",
      rule,
      file: `${file}:${path || "/"}`.replaceAll(/[\r\n]/g, "?"),
      what: what.replaceAll(/[\r\n]/g, " "),
      fix,
    });
  };
}

function readPack(dir: string, out: Finding[]): Pack | undefined {
  const folder = basename(dir);
  const at = (path: string) => reporter(out, join(folder, path));
  const header = at("pack.yaml");
  if (!lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) {
    header("pack-data-only", "/", "pack root is not a directory", "Supply a regular pack directory");
    return;
  }
  const regular = new Set<string>();
  const scan = (prefix: string) => {
    for (const entry of readdirSync(join(dir, prefix), { withFileTypes: true })) {
      const path = join(prefix, entry.name);
      if (entry.isDirectory()) scan(path);
      else if (entry.isFile() && (lstatSync(join(dir, path)).mode & 0o111) === 0) regular.add(path);
      else checkPackPath(path, false, new Set(), at(path));
    }
  };
  scan("");
  function read(path: string): Json | undefined {
    const report = at(path);
    if (!regular.has(path)) {
      report("pack-data-only", "/", "declared file is missing or unsafe", "Supply a regular file inside the pack");
      return;
    }
    const lines = new LineCounter();
    const invalid = (offset = 0) => {
      report(
        "parse",
        "/",
        `invalid YAML at line ${lines.linePos(offset).line || 1}`,
        "Write one UTF-8 YAML document with unique keys and no aliases",
      );
      return undefined;
    };
    try {
      const text = new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(join(dir, path)));
      const doc = parseDocument(text, { uniqueKeys: true, prettyErrors: false, stringKeys: true, lineCounter: lines });
      const issue = doc.errors[0] ?? doc.warnings[0];
      if (issue) return invalid(issue.pos[0]);
      const before = out.length;
      visit(doc, {
        Alias(_, alias) {
          invalid(alias.range?.[0]);
          return visit.BREAK;
        },
        Scalar(_, scalar) {
          const offset = scalar.range?.[0] ?? 0;
          if (typeof scalar.value === "number")
            checkPackNumber(scalar.value, scalar.source, lines.linePos(offset).line, report);
          if (typeof scalar.value === "string" && !scalar.value.isWellFormed()) {
            invalid(offset);
            return visit.BREAK;
          }
        },
      });
      return out.length === before ? plainJson(doc.toJS({ maxAliasCount: 0 })) : undefined;
    } catch {
      return invalid();
    }
  }
  const manifest = read("pack.yaml");
  if (manifest === undefined) return;
  if (!validatePackManifest(manifest)) {
    const issue = validatePackManifest.errors?.[0];
    header("schema", issue?.instancePath ?? "", issue?.message ?? "invalid manifest", "Match PackManifest");
    return;
  }
  const declared = declaredFiles(manifest);
  const paths = new Set(declared.map((d) => d.path));
  if (paths.size !== declared.length || paths.has("pack.yaml"))
    header("pack-data-only", "/contents", "path is listed twice", "Declare each file once");
  for (const path of regular) checkPackPath(path, true, paths, at(path));
  const files: PackFile[] = [];
  for (const { path, validate } of declared) {
    const value = read(path);
    if (value === undefined) continue;
    if (!validate(value)) {
      const issue = validate.errors?.[0];
      at(path)(
        "schema",
        issue?.instancePath ?? "",
        issue?.message ?? "invalid pack file",
        "Match the schema for this manifest entry",
      );
      continue;
    }
    files.push({ path, value });
  }
  return { folder, manifest, files };
}

function toolCatalogue(root: string, mode: PackCheckMode) {
  const tools = loadTools(root);
  if (!Array.isArray(tools)) throw new Error(tools.what);
  const served = new Map<string, string>();
  if (mode === "activate") {
    const doc: unknown = JSON.parse(readFileSync(join(root, CATALOGUE_FILE), "utf8"));
    if (!isJson(doc) || !isObject(doc) || doc.major !== 1 || !Array.isArray(doc.tools))
      throw new Error(`invalid ${CATALOGUE_FILE}`);
    for (const entry of doc.tools) {
      if (!validateToolCatalogueEntry(entry) || served.has(entry.name))
        throw new Error(`invalid tool in ${CATALOGUE_FILE}`);
      served.set(entry.name, canonicalJson(plainJson(entry)));
    }
  }
  const catalogue = new Map<string, { entry: ToolCatalogueEntry; pending: boolean }>();
  for (const { entry, pending } of tools) {
    if (!validateToolCatalogueEntry(entry) || checkRules(entry).length || catalogue.has(entry.name))
      throw new Error(`invalid tool in ${TOOLS_FILE}`);
    catalogue.set(entry.name, {
      entry,
      pending: pending || (mode === "activate" && served.get(entry.name) !== canonicalJson(entry)),
    });
  }
  return catalogue;
}

function packDirs(parent: string) {
  return readdirSync(parent)
    .filter((name) => name.startsWith("pack-"))
    .sort()
    .map((name) => join(parent, name));
}

function validate(root: string, dirs: readonly string[], mode: PackCheckMode) {
  const findings: Finding[] = [];
  const { schemas, findings: errors } = loadSchemas(root);
  const schemaIssues = errors.filter((f) => f.file.startsWith("schemas/packs/"));
  for (const { family, file, schema } of schemas) {
    if (family !== "packs") continue;
    const visitSchema = (node: JsonObject, path: string) => {
      if (node.type === "number" || (Array.isArray(node.type) && node.type.includes("number")))
        reporter(schemaIssues, file)(
          "pack-no-floats",
          `${path}/type`,
          "pack schemas admit only integer numbers",
          "Use type integer",
        );
      for (const [p, child] of subschemas(node, path)) visitSchema(child, p);
    };
    visitSchema(schema, "");
  }
  const packs: Pack[] = [];
  for (const dir of dirs) {
    const pack = readPack(dir, findings);
    if (pack) packs.push(pack);
  }
  const at = (folder: string, path: string) => reporter(findings, join(folder, path));
  if (!findings.length) {
    for (const pack of packs) {
      for (const { path, value } of [{ path: "pack.yaml", value: pack.manifest }, ...pack.files]) {
        for (const issue of checkRules(value))
          at(pack.folder, path)(issue.rule, issue.path, issue.what, `Fix the declaration to satisfy ${issue.rule}`);
      }
    }
  }
  let pending: string[] = [];
  if (packs.length && !findings.length) {
    const tools = toolCatalogue(root, mode);
    const settings = packSettings(root, validatorAjv(expand(schemas), { formats }));
    pending = checkPackRules(packs, { tools, ...settings }, mode, at);
  }
  return { findings: [...schemaIssues, ...findings], packs, pending };
}

export function packsCheck(root: string): Finding[] {
  const packs = join(dirname(resolve(root)), "packs");
  const dirs = existsSync(join(root, "schemas/packs")) && existsSync(packs) ? packDirs(packs) : [];
  return validate(root, dirs, "authoring").findings;
}

export function checkPack(root: string, path: string, mode: PackCheckMode) {
  const dir = resolve(path);
  const parent = dirname(dir);
  const core = join(parent, "pack-core");
  const dirs = new Set([dir]);
  if (dir !== core && existsSync(core)) dirs.add(core);
  if (mode === "activate") for (const sibling of packDirs(parent)) dirs.add(sibling);
  const { findings, packs, pending } = validate(root, [...dirs], mode);
  const pack = packs[0];
  if (findings.length || !pack) return { findings };
  const digest = packContentDigest(pack.manifest, pack.files);
  const summary = `packs ok (${mode}, ${pack.files.length + 1} files, content-digest ${digest}, pending-tools: ${pending.length})`;
  return { findings, summary: pending.length ? `${summary}\npending tools: ${pending.join(", ")}` : summary };
}

// The `frozen` check: the bootstrap family is frozen at major 1, so a client of any age decodes it.
// - The baseline in published/bootstrap/v1 is immutable: exactly the files of MANIFEST, each with its
//   digest, so it cannot be edited or deleted along with a schema.
// - Each authored schema, in its published form, must equal its baseline, except for documentation
//   keywords on schema nodes and new members of an open enum (which must still match its pattern).
// - The code that builds the validators (format predicates, generator, format and annotation lists, Ajv
//   version) is pinned by digest, and the frozen sample corpus must get the same verdicts from validators
//   compiled now: the schema text shows neither.
// Dev-only.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { digest, digestBytes } from "../src/digest.ts";
import packageFormats from "../src/formats.ts";
import type { Finding } from "./checks.ts";
import { expand, validatorAjv } from "./generate.ts";
import { type Authored, isJson, isObject, type Json, type JsonObject, loadSchemas } from "./schemas.ts";

const FAMILY = "bootstrap";
const BASELINE = `published/${FAMILY}/v1`;
const CORPUS = "corpus.json";

/**
 * Every file of the v1 baseline with the digest of its canonical JSON. Fixed here, not read from the
 * baseline folder, so removing or rewriting a baseline file is a finding whatever else changes with it.
 */
const MANIFEST: ReadonlyMap<string, string> = new Map([
  ["BootstrapProblem.schema.json", "sha256:d26c35e897d30ecc5644fb425524991b7e341de4de25006bb6fd8e932916d9df"],
  ["VersionsResponse.schema.json", "sha256:5af7aa14e591791cb5a7827843d24ccd011af10bfad572bd12deb4ca81bf8f1e"],
  [CORPUS, "sha256:273974d6e4b9ee290df144747bc6358bbb31d6d7d8874e1d804198a19e756fe9"],
]);

/**
 * The code that turns the frozen text into a validator, with the digest of its bytes: the format
 * predicates the validators call, the generator that expands, compiles and emits them, and the format
 * and annotation lists it builds them with (apart from the rest of the profile lint, which may change).
 * A change to any of them may change what major 1 accepts in ways no sample shows, so it fails until it is checked
 * against the corpus and its digest is bumped here, deliberately.
 */
const CODE: ReadonlyMap<string, string> = new Map([
  ["src/formats.ts", "sha256:253eaeda4faaa26acb6ee477cab64676f2ff94e8aa45b1f21747850a4af4cce5"],
  ["scripts/generate.ts", "sha256:0cc2742a0f8f62fa97186a9cac46376d23bec67bf5f7931487a938a914f56afe"],
  ["scripts/schemas.ts", "sha256:b6ae4adfb731b14973dbbbac20fce2fc63c118e5b28732bb946b24d43a568efb"],
  ["scripts/vocabulary.ts", "sha256:d31b0e87c5e87de1949036e6a40b00e45c015bab0a6e74479fac3180ee92ed55"],
]);

/** The validator library the frozen verdicts were taken with (package.json dependencies). */
const AJV_VERSION = "8.20.0";

/** Keys a schema node may change freely: they document, and no validator or type reads them. */
const DOC_KEYS: ReadonlySet<string> = new Set(["description", "$comment", "examples"]);

/** Keys whose values are literal data, compared exactly however they are spelled. */
const DATA_KEYS: ReadonlySet<string> = new Set(["const", "enum", "examples"]);

/** Keys whose values map member names (not keywords) to schema nodes. */
const NAME_KEYS: ReadonlySet<string> = new Set(["properties", "patternProperties"]);

/** The published form of an open enum's known members (see expand in generate.ts). */
const OPEN_ENUM = "x-extensible-enum";

/**
 * What a JSON value is inside a schema: a schema node (whose documentation keys may change), a map of
 * member names to nodes (where "description" is a member like any other), or literal data.
 */
type Position = "node" | "names" | "data";

function childPosition(position: Position, key: string): Position {
  if (position === "data") return "data";
  if (position === "names") return "node";
  if (DATA_KEYS.has(key)) return "data";
  return NAME_KEYS.has(key) ? "names" : "node";
}

function at(path: string): string {
  return path === "" ? "the root" : path;
}

/** An open enum may gain members, each spelled as its node's pattern allows, and lose none. */
function openEnumDifferences(base: JsonObject, current: JsonObject, path: string): string[] {
  const was = base[OPEN_ENUM];
  const now = current[OPEN_ENUM];
  if (!Array.isArray(was) || !Array.isArray(now)) return [];
  const out: string[] = [];
  const members = new Set(now);
  for (const member of was) {
    if (!members.has(member)) out.push(`${at(path)} drops the code ${JSON.stringify(member)}`);
  }
  if (members.size !== now.length) out.push(`${at(path)} lists a code twice`);
  const pattern = typeof current.pattern === "string" ? new RegExp(current.pattern, "u") : undefined;
  for (const member of now) {
    if (typeof member !== "string" || (pattern !== undefined && !pattern.test(member))) {
      out.push(`${at(path)} gains ${JSON.stringify(member)}, which its pattern does not allow`);
    }
  }
  return out;
}

/**
 * The differences between a baseline schema and the current one that an old client would notice:
 * everything that is not documentation on a schema node must be equal, at every depth.
 */
function differences(base: Json | undefined, current: Json | undefined, path: string, position: Position): string[] {
  if (Array.isArray(base) && Array.isArray(current)) {
    if (base.length !== current.length) return [`${at(path)} has ${current.length} items, not ${base.length}`];
    return base.flatMap((b, i) => differences(b, current[i], `${path}/${i}`, position));
  }
  if (isObject(base) && isObject(current)) {
    const node = position === "node";
    const out = node ? openEnumDifferences(base, current, path) : [];
    const skip: ReadonlySet<string> = node ? new Set([...DOC_KEYS, OPEN_ENUM]) : new Set();
    for (const key of [...new Set([...Object.keys(base), ...Object.keys(current)])].sort()) {
      if (skip.has(key)) continue;
      const child = `${path}/${key}`;
      if (!Object.hasOwn(current, key)) out.push(`${at(child)} is removed`);
      else if (!Object.hasOwn(base, key)) out.push(`${at(child)} is added`);
      else out.push(...differences(base[key], current[key], child, childPosition(position, key)));
    }
    return out;
  }
  return base === current ? [] : [`${at(path)} is ${JSON.stringify(current)}, not ${JSON.stringify(base)}`];
}

function finding(file: string, what: string, fix: string): Finding {
  return { check: "frozen", rule: "bootstrap-frozen", file, what, fix };
}

/** The format predicates validators run under `root`: its own src/formats.ts, else this package's. */
async function formatsAt(root: string): Promise<typeof packageFormats> {
  const path = join(root, "src", "formats.ts");
  if (!existsSync(path)) return packageFormats;
  const module: { readonly default: typeof packageFormats } = await import(pathToFileURL(path).href);
  return module.default;
}

/** The intact baseline files, by name; every missing, extra or changed file is a finding. */
function readBaseline(root: string, out: Finding[]): Map<string, Json> {
  const dir = join(root, BASELINE);
  const intact = new Map<string, Json>();
  for (const name of existsSync(dir) ? readdirSync(dir).sort() : []) {
    if (!MANIFEST.has(name)) {
      out.push(
        finding(
          `${BASELINE}/${name}`,
          "the file is not in the frozen v1 manifest",
          "Remove it; the v1 baseline never changes",
        ),
      );
    }
  }
  for (const [name, expected] of MANIFEST) {
    const file = `${BASELINE}/${name}`;
    const restore = `Restore ${file} from the commit that froze it; the v1 baseline never changes`;
    if (!existsSync(join(dir, name))) {
      out.push(finding(file, "the frozen baseline file is missing", restore));
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(join(dir, name), "utf8"));
    } catch {
      parsed = undefined;
    }
    if (!isJson(parsed) || digest(parsed) !== expected) {
      out.push(finding(file, "the frozen baseline file differs from its digest in the manifest", restore));
      continue;
    }
    intact.set(name, parsed);
  }
  return intact;
}

/** The validator code and library under `root` are the ones the frozen verdicts were taken with. */
function checkCode(root: string, out: Finding[]): void {
  const bump =
    "Run the frozen corpus against the change; if major 1 still gets every frozen verdict, bump the digest in scripts/frozen.ts deliberately, otherwise revert";
  for (const [file, expected] of CODE) {
    const path = join(root, file);
    if (!existsSync(path)) {
      out.push(finding(file, "the code the frozen validators depend on is missing", "Restore it"));
    } else if (digestBytes(readFileSync(path)) !== expected) {
      out.push(finding(file, "the code the frozen validators depend on changed", bump));
    }
  }
  const manifestPath = join(root, "package.json");
  const manifest: { readonly dependencies?: Readonly<Record<string, string>> } = existsSync(manifestPath)
    ? JSON.parse(readFileSync(manifestPath, "utf8"))
    : {};
  const ajv = manifest.dependencies?.ajv;
  if (ajv !== AJV_VERSION) {
    out.push(
      finding(
        "package.json",
        `ajv is ${ajv ?? "absent"}, not ${AJV_VERSION}, the version the frozen verdicts were taken with`,
        bump.replace("the digest", "AJV_VERSION"),
      ),
    );
  }
}

/** The samples of each shape: `{ <Name>: { accept: [...], reject: [...] } }`. */
function corpusOf(value: Json | undefined): Map<string, { accept: readonly Json[]; reject: readonly Json[] }> {
  const out = new Map<string, { accept: readonly Json[]; reject: readonly Json[] }>();
  if (!isObject(value)) return out;
  for (const [name, sets] of Object.entries(value)) {
    if (isObject(sets) && Array.isArray(sets.accept) && Array.isArray(sets.reject)) {
      out.set(name, { accept: sets.accept, reject: sets.reject });
    }
  }
  return out;
}

export async function frozen(root: string): Promise<readonly Finding[]> {
  // A tree with no schemas at all (a package skeleton) has no contracts to freeze; any tree with schemas
  // must hold the whole frozen family, so deleting it with its baseline is a finding.
  if (!existsSync(join(root, "schemas"))) return [];
  const out: Finding[] = [];
  const baseline = readBaseline(root, out);
  checkCode(root, out);
  const authored = loadSchemas(root).schemas.filter((s) => s.family === FAMILY);
  const published = new Map(expand(authored).map((s) => [s.name, s]));
  const frozenNames = [...MANIFEST.keys()].filter((n) => n.endsWith(".schema.json")).map((n) => n.slice(0, -12));
  const unchanged: Authored[] = [];
  for (const name of [...new Set([...frozenNames, ...published.keys()])].sort()) {
    const file = `schemas/${FAMILY}/${name}.schema.yaml`;
    const current = published.get(name);
    if (!frozenNames.includes(name)) {
      out.push(
        finding(
          file,
          `the frozen ${FAMILY} family gains the shape ${name}, which a client of major 1 does not know`,
          "Leave the bootstrap family as it is; put a new shape in a versioned family",
        ),
      );
      continue;
    }
    if (current === undefined) {
      out.push(
        finding(
          file,
          `the frozen shape ${name} is missing or does not load`,
          `Restore it to match ${BASELINE}/${name}.schema.json`,
        ),
      );
      continue;
    }
    const base = baseline.get(`${name}.schema.json`);
    if (base === undefined) continue;
    const diff = differences(base, current.schema, "", "node");
    if (diff.length > 0) {
      out.push(
        finding(
          file,
          `the frozen shape changes: ${diff.join("; ")}`,
          "Revert the change; the bootstrap family takes only new code values and documentation",
        ),
      );
    } else {
      unchanged.push(current);
    }
  }

  // A shape whose text is unchanged must still give every frozen sample its frozen verdict.
  const corpus = corpusOf(baseline.get(CORPUS));
  if (unchanged.length === 0 || corpus.size === 0) return out;
  const ajv = validatorAjv(unchanged, { formats: await formatsAt(root) });
  const wrong: string[] = [];
  for (const shape of unchanged) {
    const samples = corpus.get(shape.name);
    if (samples === undefined) continue;
    const validate = ajv.getSchema(String(shape.schema.$id));
    if (validate === undefined) throw new Error(`Ajv lost ${String(shape.schema.$id)}`);
    for (const [verdict, list] of [
      [true, samples.accept],
      [false, samples.reject],
    ] as const) {
      list.forEach((sample, i) => {
        if (validate(sample) !== verdict) {
          wrong.push(
            `${shape.name} ${verdict ? "accept" : "reject"}[${i}] is now ${verdict ? "rejected" : "accepted"}`,
          );
        }
      });
    }
  }
  if (wrong.length > 0) {
    out.push(
      finding(
        `${BASELINE}/${CORPUS}`,
        `the validators give frozen samples another verdict: ${wrong.join("; ")}`,
        "Revert the change to the generator or to src/formats.ts that alters what major 1 accepts",
      ),
    );
  }
  return out;
}

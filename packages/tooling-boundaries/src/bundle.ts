import { createHash } from "node:crypto";
import {
  existsSync,
  globSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join, posix, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import { field, identifierName, PARSED, parse, patternNames, stringValue, typeOf, unwrap } from "./ast.ts";
import type { BundleRequest, BundleResult } from "./bundle-worker.ts";
import { type CharterFrontMatter, validCharters } from "./charter.ts";
import type { Finding } from "./checks.ts";
import { request as askWorker } from "./worker.ts";
import { packagesOf, type Unit, unitAt } from "./workspace.ts";

/**
 * C7: the real workflow bundle. Each feature's workflow zone is bundled with Temporal's own
 * bundler, and every module webpack put in the bundle must be on the feature's allowlist:
 * its own workflow files, the units its charter's `workflow.imports` names, and the
 * `@temporalio/workflow` closure. The bundler's own guard only names the Node built-ins a
 * package pulls in, misses a pure-JavaScript client, and `ignoreModules` turns it off; so C7
 * also fails on any file that names `ignoreModules`.
 */

/** The packages a workflow bundle may hold besides workspace units: `@temporalio/workflow` and its dependencies. */
export const SDK_CLOSURE: readonly string[] = ["@temporalio/workflow", "@temporalio/common", "nexus-rpc", "ms", "long"];

/** Where the allowlists are generated, from the workspace root. */
export const ALLOWLISTS_DIR = "packages/tooling-boundaries/generated/allowlists";

/** What one feature's workflow bundle may contain. */
export interface Allowlist {
  /** Path prefixes from the workspace root: the zone itself, then each imported unit. */
  readonly workspace: readonly string[];
  readonly packages: readonly string[];
}

const zoneDir = (unit: Unit): string => `${unit.dir}/src/workflows/`;

/** The kinds a workflow zone may import: pure code only. */
const WORKFLOW_IMPORTABLE: ReadonlySet<string> = new Set(["kernel", "contracts", "domain"]);

/** The units a feature's charter names in `workflow.imports` (`unit` or `unit/entry`, by folder), each with whether it may be. */
function declaredImports(
  feature: Unit,
  charter: CharterFrontMatter | undefined,
  units: readonly Unit[],
): { readonly name: string; readonly unit: Unit | undefined; readonly allowed: boolean }[] {
  const zone = charter?.workflow;
  const imports = zone === undefined || zone === "none" ? [] : (zone.imports ?? []);
  return imports.map((name) => {
    const folder = name.split("/")[0];
    const unit = units.find((u) => u.folder === folder);
    const allowed =
      unit !== undefined && unit !== feature && unit.placement.ok && WORKFLOW_IMPORTABLE.has(unit.placement.kind);
    return { name, unit, allowed };
  });
}

/** The allowlist of a feature: its zone, the kernel, contracts and domains its charter's `workflow.imports` names, and the SDK closure. */
export function allowlistFor(
  feature: Unit,
  charter: CharterFrontMatter | undefined,
  units: readonly Unit[],
): Allowlist {
  const dirs = declaredImports(feature, charter, units).flatMap(({ unit, allowed }) =>
    allowed && unit !== undefined ? [`${unit.dir}/`] : [],
  );
  return { workspace: [zoneDir(feature), ...new Set(dirs)].sort(), packages: [...SDK_CLOSURE].sort() };
}

const isFeature = (unit: Unit): boolean => unit.placement.ok && unit.placement.kind === "feature";

/** One generated allowlist per feature whose charter declares a workflow zone. */
export function renderAllowlists(
  units: readonly Unit[],
  charters: ReadonlyMap<string, CharterFrontMatter>,
): ReadonlyMap<string, string> {
  const files = new Map<string, string>();
  for (const unit of units) {
    const charter = charters.get(unit.dir);
    if (!isFeature(unit) || charter === undefined || charter.workflow === undefined || charter.workflow === "none")
      continue;
    const document = {
      generatedBy:
        "boundaries generate, from the feature's CHARTER.md (check C7). Do not edit: run boundaries generate",
      feature: unit.dir,
      ...allowlistFor(unit, charter, units),
    };
    files.set(`${ALLOWLISTS_DIR}/${charter.name}.json`, `${JSON.stringify(document, null, 2)}\n`);
  }
  return files;
}

/** The name the scan looks for. */
const OPTION = "ignoreModules";
/**
 * Skipped by the scan, matched exactly: the fixtures set the option on purpose (a fixture
 * tree's scan runs on its own root), and this checker and its tests name it. Nothing here is
 * bundler configuration.
 */
const NOT_SCANNED_DIRS = ["packages/tooling-boundaries/fixtures/", "packages/tooling-boundaries/tests/"];
const NOT_SCANNED_FILES = ["packages/tooling-boundaries/src/bundle.ts"];

/** Every file of the tree but third-party installs and git's own, by path from the root; symlinks are followed once. */
function treeFiles(root: string): { readonly rel: string; readonly path: string }[] {
  const files: { rel: string; path: string }[] = [];
  const seen = new Set<string>();
  const walk = (path: string, rel: string): void => {
    if (NOT_SCANNED_DIRS.some((dir) => `${rel}/` === dir || rel.startsWith(dir))) return;
    let real: string;
    try {
      real = realpathSync(path);
    } catch {
      return; // A dangling link holds no code.
    }
    if (seen.has(real)) return;
    seen.add(real);
    if (statSync(real).isDirectory()) {
      for (const entry of readdirSync(real).sort())
        if (entry !== "node_modules" && entry !== ".git")
          walk(join(path, entry), rel === "" ? entry : `${rel}/${entry}`);
    } else if (!NOT_SCANNED_FILES.includes(rel)) files.push({ rel, path: real });
  };
  walk(root, "");
  return files;
}

/**
 * At most this many candidate strings per expression and this long each. The fold steps per file
 * grow with its length, so a large generated file is read to its end and work stays linear.
 */
const MAX_VALUES = 64;
const MAX_LENGTH = 4096;
const MIN_STEPS = 200_000;

interface Folded {
  readonly values: readonly string[];
  readonly complete: boolean;
}

const UNKNOWN: Folded = { values: [], complete: false };

/** Folds a file's expressions to the strings they may evaluate to; see `folder`. */
interface Folder {
  readonly fold: (node: unknown) => Folded;
  /** True once a fold ran past the budget: the file is then unanalysable. */
  readonly exceeded: () => boolean;
}

/**
 * A folder for one file. Literals, templates, `+`, `concat`, `join` and simple variable
 * initializers and assignments provide candidates. Every binding of a name contributes,
 * and only fully folded `const` bindings can prove the list is complete. Results are
 * memoized and cycles leave their branches unknown. Value and length limits discard
 * incomplete lists. Complete lists past those limits and any fold past the step limit
 * make the file unanalysable.
 */
function folder(body: readonly unknown[], length: number): Folder {
  const maxSteps = Math.max(MIN_STEPS, length);
  const candidates = new Map<string, unknown[]>();
  const other = new Set<string>();
  const bindAll = (names: readonly string[]): void => {
    for (const name of names) other.add(name);
  };
  const addCandidate = (name: string, expression: unknown): void => {
    const expressions = candidates.get(name);
    if (expressions === undefined) candidates.set(name, [expression]);
    else expressions.push(expression);
  };
  const collect = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const item of node) collect(item);
      return;
    }
    if (typeof node !== "object" || node === null) return;
    const type = typeOf(node);
    if (type === "VariableDeclaration") {
      const kind = field(node, "kind");
      const declarations = field(node, "declarations");
      for (const declarator of Array.isArray(declarations) ? declarations : []) {
        const id = field(declarator, "id");
        const name = identifierName(id);
        const init = field(declarator, "init");
        if (name !== undefined && init !== undefined && init !== null) {
          addCandidate(name, init);
          if (kind !== "const") other.add(name);
        } else bindAll(patternNames(id));
      }
    }
    if (type === "AssignmentExpression" && field(node, "operator") === "=") {
      const name = identifierName(field(node, "left"));
      if (name !== undefined) {
        addCandidate(name, field(node, "right"));
        other.add(name);
      }
    }
    if (type === "CatchClause") bindAll(patternNames(field(node, "param")));
    const params = field(field(node, "function") ?? node, "params");
    if (Array.isArray(params)) bindAll(params.flatMap((p) => patternNames(field(p, "param") ?? p)));
    if (
      type === "FunctionDeclaration" ||
      type === "FunctionExpression" ||
      type === "ClassDeclaration" ||
      type === "ClassExpression"
    )
      bindAll(patternNames(field(node, "identifier")));
    if (type === "ImportSpecifier" || type === "ImportDefaultSpecifier" || type === "ImportNamespaceSpecifier")
      bindAll(patternNames(field(node, "local")));
    for (const value of Object.values(node)) collect(value);
  };
  collect(body);

  const memo = new Map<object, Folded>();
  const names = new Map<string, Folded>();
  const active = new Set<string>();
  let cycles = 0;
  let steps = 0;
  let over = false;
  const exceed = (): Folded => {
    over = true;
    return UNKNOWN;
  };
  const tooLarge = (values: readonly string[]): boolean =>
    values.length > MAX_VALUES || values.some((v) => v.length > MAX_LENGTH);
  const product = (parts: readonly Folded[], separator = "", separatorComplete = true): Folded => {
    if (parts.some((part) => part.values.length === 0)) return UNKNOWN;
    const complete = separatorComplete && parts.every((part) => part.complete);
    let out: readonly string[] = [""];
    for (const [index, part] of parts.entries()) {
      out = out.flatMap((head) => part.values.map((tail) => (index === 0 ? tail : head + separator + tail)));
      if (tooLarge(out)) return complete ? exceed() : UNKNOWN;
    }
    return { values: out, complete };
  };
  function foldName(name: string): Folded {
    const cached = names.get(name);
    if (cached !== undefined) return cached;
    const expressions = candidates.get(name);
    if (expressions === undefined) return UNKNOWN;
    if (active.has(name)) {
      cycles++;
      return UNKNOWN;
    }
    active.add(name);
    const before = cycles;
    const values = new Set<string>();
    let complete = !other.has(name);
    for (const expression of expressions) {
      if (++steps > maxSteps) {
        active.delete(name);
        return exceed();
      }
      const result = fold(expression);
      if (over) break;
      complete &&= result.complete;
      // Once oversized, keep checking completeness without accumulating more candidates.
      if (values.size <= MAX_VALUES) for (const value of result.values) values.add(value);
      if (!complete && values.size > MAX_VALUES) break;
    }
    active.delete(name);
    if (over) return UNKNOWN;
    if (complete && values.size > MAX_VALUES) return exceed();
    const result = values.size > MAX_VALUES ? UNKNOWN : { values: [...values], complete };
    // A recursive branch may contribute candidates when folded outside the cycle.
    if (before === cycles) names.set(name, result);
    return result;
  }
  function fold(node: unknown): Folded {
    if (over) return UNKNOWN;
    const expression = unwrap(node);
    if (typeof expression !== "object" || expression === null) return UNKNOWN;
    if (typeOf(expression) === "Identifier") {
      const name = identifierName(expression);
      return name === undefined ? UNKNOWN : foldName(name);
    }
    const cached = memo.get(expression);
    if (cached !== undefined) return cached;
    if (++steps > maxSteps) return exceed();
    const before = cycles;
    const value = compute(expression);
    if (before === cycles) memo.set(expression, value);
    return value;
  }
  function compute(expression: object): Folded {
    const literal = stringValue(expression);
    if (literal !== undefined) return literal.length > MAX_LENGTH ? exceed() : { values: [literal], complete: true };
    switch (typeOf(expression)) {
      case "NumericLiteral":
        return { values: [String(field(expression, "value"))], complete: true };
      case "TemplateLiteral": {
        const quasis = field(expression, "quasis");
        const parts = field(expression, "expressions");
        if (!Array.isArray(quasis) || !Array.isArray(parts)) return UNKNOWN;
        const pieces: Folded[] = [];
        for (const [index, quasi] of quasis.entries()) {
          const cooked = field(quasi, "cooked");
          if (typeof cooked !== "string") return UNKNOWN;
          pieces.push({ values: [cooked], complete: true });
          if (index < parts.length) {
            const part = fold(parts[index]);
            if (part.values.length === 0) return UNKNOWN;
            pieces.push(part);
          }
        }
        return product(pieces);
      }
      case "BinaryExpression": {
        if (field(expression, "operator") !== "+") return UNKNOWN;
        return product([fold(field(expression, "left")), fold(field(expression, "right"))]);
      }
      case "CallExpression": {
        const callee = unwrap(field(expression, "callee"));
        const method = typeOf(callee) === "MemberExpression" ? identifierName(field(callee, "property")) : undefined;
        if (method !== "concat" && method !== "join") return UNKNOWN;
        const args = field(expression, "arguments");
        const parts = Array.isArray(args) ? args.map((a) => fold(field(a, "expression"))) : [];
        if (method === "concat") {
          const base = fold(field(callee, "object"));
          return product([base, ...parts]);
        }
        const array = unwrap(field(callee, "object"));
        const elements = typeOf(array) === "ArrayExpression" ? field(array, "elements") : undefined;
        if (!Array.isArray(elements) || parts.length > 1) return UNKNOWN;
        const items = elements.map((e) => fold(field(e, "expression")));
        const separators = parts[0] ?? { values: [","], complete: true };
        const joined: string[] = [];
        let complete = separators.complete;
        for (const separator of separators.values) {
          const out = product(items, separator, separators.complete);
          if (out.values.length === 0) return UNKNOWN;
          joined.push(...out.values);
          complete &&= out.complete;
          if (joined.length > MAX_VALUES) return complete ? exceed() : UNKNOWN;
        }
        return { values: joined, complete };
      }
      default:
        return UNKNOWN;
    }
  }
  return { fold, exceeded: () => over };
}

/** Keys that mark an object literal as options for Temporal's bundler. */
const BUNDLER_KEYS = [
  "workflowsPath",
  "webpackConfigHook",
  "payloadConverterPath",
  "failureConverterPath",
  "workflowInterceptorModules",
];

/** The global objects a code builder may be reached through. */
const GLOBAL_OBJECTS = ["globalThis", "global", "self", "window"];

/**
 * `eval` or `Function` when a callee reaches one: bare, through a global object
 * (`globalThis.eval`, `self["Function"]`), or as the last of a sequence (`(0, eval)`).
 */
function codeBuilder(callee: unknown): "eval" | "Function" | undefined {
  let node = unwrap(callee);
  if (typeOf(node) === "SequenceExpression") {
    const expressions = field(node, "expressions");
    node = unwrap(Array.isArray(expressions) ? expressions.at(-1) : undefined);
  }
  let name = identifierName(node);
  if (typeOf(node) === "MemberExpression") {
    let object = unwrap(field(node, "object"));
    while (
      typeOf(object) === "MemberExpression" &&
      GLOBAL_OBJECTS.includes(identifierName(field(object, "property")) ?? "")
    )
      object = unwrap(field(object, "object"));
    const property = field(node, "property");
    const key = typeOf(property) === "Computed" ? stringValue(field(property, "expression")) : identifierName(property);
    name = GLOBAL_OBJECTS.includes(identifierName(object) ?? "") ? key : undefined;
  }
  return name === "eval" || name === "Function" ? name : undefined;
}

/** What a scanned file does that C7 forbids. */
type Problem = "names" | "unanalysable";

/**
 * What the AST does that C7 forbids. It names the option when it holds it as an identifier (a
 * key, member, shorthand, class field or binding; escapes decoded) or in any string an
 * expression may evaluate to (a computed key, `Reflect.set`, `Object.defineProperty`, code for
 * `eval` or `Function`). It is unanalysable when bundler options have a computed key C7 cannot
 * read, or `eval` or `Function` gets code that is not a constant.
 */
function scan(body: readonly unknown[], length: number): { problem: Problem; detail: string }[] {
  const { fold, exceeded } = folder(body, length);
  const problems: { problem: Problem; detail: string }[] = [];
  const add = (problem: Problem, detail: string): void => {
    if (!problems.some((p) => p.detail === detail)) problems.push({ problem, detail });
  };
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const item of node) visit(item);
      return;
    }
    if (typeof node !== "object" || node === null) return;
    const type = typeOf(node);
    if (identifierName(node) === OPTION) add("names", "names the bundler's ignoreModules");
    else if (
      (type === "StringLiteral" ||
        type === "TemplateLiteral" ||
        type === "BinaryExpression" ||
        type === "CallExpression" ||
        type === "Identifier") &&
      fold(node).values.some((value) => value.includes(OPTION))
    )
      add("names", "names the bundler's ignoreModules");
    if (type === "ObjectExpression") {
      const properties = field(node, "properties");
      const list = Array.isArray(properties) ? properties : [];
      const keyOf = (p: unknown): unknown => field(p, "key");
      const bundler = list.some((p) => {
        const key = keyOf(p);
        const names =
          typeOf(key) === "Computed"
            ? fold(field(key, "expression")).values
            : [identifierName(key) ?? stringValue(key) ?? ""];
        return names.some((n) => BUNDLER_KEYS.includes(n)) || BUNDLER_KEYS.includes(identifierName(p) ?? "");
      });
      if (bundler && list.some((p) => typeOf(keyOf(p)) === "Computed" && !fold(field(keyOf(p), "expression")).complete))
        add("unanalysable", "builds bundler options with a computed key C7 cannot read");
    }
    if (type === "CallExpression" || type === "NewExpression") {
      const callee = codeBuilder(field(node, "callee"));
      const args = field(node, "arguments");
      if (
        (callee === "Function" || callee === "eval") &&
        Array.isArray(args) &&
        args.some((a) => !fold(field(a, "expression")).complete)
      )
        add("unanalysable", `passes ${callee} code that is not a constant`);
    }
    for (const value of Object.values(node)) visit(value);
  };
  visit(body);
  if (exceeded()) add("unanalysable", "has constant strings too many or too long to fold");
  return problems;
}

/** True when a JSON value names the option, as a key or in a string, at any depth. */
function jsonNamesOption(value: unknown): boolean {
  if (typeof value === "string") return value.includes(OPTION);
  if (Array.isArray(value)) return value.some(jsonNamesOption);
  if (typeof value !== "object" || value === null) return false;
  return Object.entries(value).some(([key, item]) => key.includes(OPTION) || jsonNamesOption(item));
}

const NAMES = { problem: "names", detail: "names the bundler's ignoreModules" } as const;
const UNPARSABLE = { problem: "unanalysable", detail: "does not parse" } as const;

/**
 * What a file does that C7 forbids. JavaScript and TypeScript, and an extensionless script whose
 * shebang runs node, are parsed; JSON is read as data, or as a JavaScript expression when it
 * has comments. Any of them that does not parse is unanalysable. Another extensionless file is
 * checked as raw text; other file types are not code a bundler loads.
 */
function fileProblems(rel: string, text: string): { problem: Problem; detail: string }[] {
  const extension = extname(rel);
  if (extension === ".json") {
    try {
      return jsonNamesOption(JSON.parse(text)) ? [NAMES] : [];
    } catch {
      try {
        return scan(parse(`${rel}.js`, `(${text}\n)`), text.length);
      } catch {
        return [UNPARSABLE];
      }
    }
  }
  const node = extension === "" && /^#!.*\bnode\b/.test(text);
  if (extension === "" && !node) return text.includes(OPTION) ? [NAMES] : [];
  if (extension !== "" && !PARSED.some((e) => e === extension)) return [];
  try {
    return scan(parse(node ? `${rel}.js` : rel, text), text.length);
  } catch {
    return [UNPARSABLE];
  }
}

/**
 * Every file outside the fixtures that names the bundler's `ignoreModules`, which would switch
 * its own guard off, or that C7 cannot read for it. No text prefilter: an escaped name is only
 * found once parsed. C7 guards against ordinary code drifting, not deliberate obfuscation.
 */
function ignoreModulesFindings(root: string): Finding[] {
  return treeFiles(root).flatMap(({ rel, path }): Finding[] =>
    fileProblems(rel, readFileSync(path, "utf8")).map(({ problem, detail }) =>
      problem === "names"
        ? {
            check: "C7",
            rule: "ignore-modules",
            file: rel,
            detail: `${detail}, which lets disallowed modules into a workflow bundle. Remove it; move the code that needs the module into an activity`,
          }
        : {
            check: "C7",
            rule: "scan-unanalysable",
            file: rel,
            detail: `${detail}, so C7 cannot tell whether it sets the bundler's ignoreModules. Use constant keys and code, or fix the syntax`,
          },
    ),
  );
}

/** The package a resolved file belongs to, from its last `node_modules/` segment. */
function packageOf(path: string): string | undefined {
  const at = path.lastIndexOf("/node_modules/");
  if (at < 0) return undefined;
  const [first, second] = path.slice(at + "/node_modules/".length).split("/");
  return first?.startsWith("@") === true && second !== undefined ? `${first}/${second}` : first;
}

const WORKER = fileURLToPath(new URL("./bundle-worker.ts", import.meta.url));
/** Packages this tool resolves for a tree without its own install (a fixture copy): the SDK closure. */
const OWN_MODULES = fileURLToPath(new URL("../node_modules", import.meta.url));

function parseResults(data: unknown): BundleResult[] {
  if (!Array.isArray(data)) throw new Error("the bundle worker printed no result list");
  const strings = (value: unknown): value is string[] =>
    Array.isArray(value) && value.every((m) => typeof m === "string");
  return data.map((entry: unknown): BundleResult => {
    const zone = field(entry, "zone");
    const file = field(entry, "entry");
    const modules = field(entry, "modules");
    const others = field(entry, "others");
    const error = field(entry, "error");
    if (typeof zone !== "string" || typeof file !== "string" || !strings(modules) || !strings(others))
      throw new Error("the bundle worker printed a malformed result");
    return typeof error === "string"
      ? { zone, entry: file, modules, others, error }
      : { zone, entry: file, modules, others };
  });
}

/**
 * The worker's results, checked to be exactly one per requested entry, in order: a missing,
 * extra or reordered result would leave a zone unchecked, so it throws.
 */
export function matchResults(
  requested: readonly { readonly zone: string; readonly entry: string }[],
  results: readonly BundleResult[],
): readonly BundleResult[] {
  if (
    results.length !== requested.length ||
    results.some((r, i) => r.zone !== requested[i]?.zone || r.entry !== requested[i]?.entry)
  )
    throw new Error("the bundle worker did not report exactly one result per zone entry");
  return results;
}

/** An npm package name: `name` or `@scope/name`, lower case, no traversal. */
const PACKAGE_NAME = /^(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/;

/** One zone entry to bundle: the feature and the file its `./workflows` export points to. */
interface Entry {
  readonly feature: Unit;
  /** From the workspace root. */
  readonly file: string;
}

// A nested thread is terminated with its fixture worker, even if the latter
// cannot run a finally block. Keep webpack warm between requests.
let activeWorker: Worker | undefined;
let workerQueue: Promise<void> = Promise.resolve();

export async function closeBundleWorker(): Promise<void> {
  const worker = activeWorker;
  activeWorker = undefined;
  await worker?.terminate();
}

// Allow for a cold Temporal/webpack start, then each entry bundled in sequence.
export function bundleTimeoutMs(zones: number): number {
  return 30_000 + 15_000 * zones;
}

function startBundleWorker(): Worker {
  const worker = new Worker(WORKER);
  worker.once("exit", () => {
    if (activeWorker === worker) activeWorker = undefined;
  });
  return worker;
}

function sendBundleRequest(request: BundleRequest): Promise<BundleResult[]> {
  const run = async (): Promise<BundleResult[]> => {
    activeWorker ??= startBundleWorker();
    const worker = activeWorker;
    worker.ref();
    try {
      const reply = await askWorker(worker, request, "bundle worker", bundleTimeoutMs(request.zones.length));
      const workerError = field(reply, "error");
      if (typeof workerError === "string") throw new Error(workerError);
      return parseResults(field(reply, "results"));
    } catch (error) {
      await closeBundleWorker();
      throw error;
    } finally {
      worker.unref();
    }
  };
  const next = workerQueue.then(run, run);
  workerQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

/** Bundles each entry in a persistent worker thread. Workspace units resolve by package name through a temporary folder of links. */
async function bundleEntries(
  root: string,
  units: readonly Unit[],
  entries: readonly Entry[],
): Promise<readonly BundleResult[]> {
  // Real paths throughout: the bundler writes its entry point to an in-memory file system at
  // the path it is given, and webpack looks for it at the resolved one (macOS's /var is a link).
  const top = realpathSync(root);
  const links = mkdtempSync(join(tmpdir(), "boundaries-c7-"));
  try {
    const modules = join(links, "node_modules");
    for (const { dir, manifest } of packagesOf(units)) {
      const { name } = manifest;
      // Names were validated before; a link never leaves the folder or goes through another link.
      if (name === undefined || !PACKAGE_NAME.test(name)) continue;
      const link = join(modules, name);
      const parent = dirname(link);
      mkdirSync(parent, { recursive: true });
      if (parent !== modules && lstatSync(parent).isSymbolicLink())
        throw new Error(`the link for ${name} would go through another link`);
      if (existsSync(link)) throw new Error(`two packages are named ${name}`);
      symlinkSync(join(top, dir), link, "dir");
    }
    const request: BundleRequest = {
      zones: entries.map(({ feature, file }) => ({ zone: feature.dir, entry: join(top, file) })),
      modules: [modules, OWN_MODULES],
    };
    return matchResults(request.zones, await sendBundleRequest(request));
  } finally {
    rmSync(links, { recursive: true, force: true });
  }
}

/** Every string target of an `exports` value, but `types` conditions (no code). */
function targetsOf(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(targetsOf);
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([condition, target]) => (condition === "types" ? [] : targetsOf(target)));
}

/** Every file a package.json exports as a workflows entry, by subpath: `./workflows`, or `./<unit>/workflows` in a shared package. */
function workflowTargets(path: string): ReadonlyMap<string, readonly string[]> {
  const manifest: unknown = JSON.parse(readFileSync(path, "utf8"));
  const exports = field(manifest, "exports");
  if (typeof exports !== "object" || exports === null) return new Map();
  return new Map(
    Object.entries(exports)
      .filter(([key]) => /^\.\/(?:[^/]+\/)?workflows$/.test(key))
      .map(([key, value]) => [key, [...new Set(targetsOf(value))]]),
  );
}

/** Upper bound before a fixture is materialized. Replaced or removed targets only add slack. */
export function countWorkflowTargets(root: string): number {
  if (!existsSync(root)) return 0;
  return globSync(["*/feature-*/package.json", "*/features/package.json"], { cwd: root }).reduce(
    (count, path) => count + [...workflowTargets(join(root, path)).values()].flat().length,
    0,
  );
}

/** The files a feature's `./workflows` export points to, from the root; or why there are none. */
function workflowEntries(root: string, unit: Unit): { files: string[] } | { problem: string } {
  const inner = unit.dir.slice(unit.pkg.dir.length);
  const targets = workflowTargets(join(root, unit.pkg.dir, "package.json")).get(`.${inner}/workflows`) ?? [];
  if (targets.length === 0) return { problem: `package.json exports no .${inner}/workflows target` };
  const files: string[] = [];
  for (const target of targets) {
    const file = posix.normalize(posix.join(unit.pkg.dir, target));
    if (!target.startsWith("./") || !file.startsWith(`${unit.dir}/`))
      return { problem: `the ./workflows export target ${target} is outside the unit` };
    if (!existsSync(join(root, file)) || !statSync(join(root, file)).isFile())
      return { problem: `the ./workflows export target ${target} does not exist` };
    files.push(file);
  }
  return { files };
}

/** Modules with no file the workflow SDK itself leaves out of every bundle. */
const SDK_IGNORED = ["__temporal_custom_failure_converter", "__temporal_custom_payload_converter"];

/** C7 outcomes by the content of the tree they read: the fixture runs check one tree more than once. */
const outcomes = new Map<string, Finding[]>();

/** A digest of every file under the root but installs and git's own, links by their target. */
function treeDigest(root: string): string {
  const hash = createHash("sha256");
  const walk = (path: string, rel: string): void => {
    const stat = lstatSync(path);
    if (stat.isSymbolicLink()) hash.update(`L ${rel} ${readlinkSync(path)}\0`);
    else if (stat.isDirectory()) {
      for (const entry of readdirSync(path).sort())
        if (entry !== "node_modules" && entry !== ".git") walk(join(path, entry), `${rel}/${entry}`);
    } else {
      hash.update(`F ${rel}\0`);
      hash.update(readFileSync(path));
      hash.update("\0");
    }
  };
  walk(root, "");
  return hash.digest("hex");
}

/** C7: no source names `ignoreModules`, and every workflow bundle holds only allowlisted modules. */
export async function checkBundles(root: string, units: readonly Unit[]): Promise<Finding[]> {
  const digest = treeDigest(root);
  const cached = outcomes.get(digest);
  if (cached !== undefined) return cached;
  const findings = await bundleFindings(root, units);
  outcomes.set(digest, findings);
  return findings;
}

async function bundleFindings(root: string, units: readonly Unit[]): Promise<Finding[]> {
  const findings = ignoreModulesFindings(root);
  const charters = validCharters(root, units);
  for (const { dir, manifest } of packagesOf(units)) {
    const { name } = manifest;
    if (name !== undefined && !PACKAGE_NAME.test(name))
      findings.push({
        check: "C7",
        rule: "unit-name-invalid",
        file: `${dir}/package.json`,
        detail: `the package name ${JSON.stringify(name)} is not an npm package name, so C7 cannot resolve the unit by it. Use a lower-case name or @scope/name`,
      });
  }
  // A zone is a feature whose charter declares one, that has a workflows folder, or that exports one.
  const declared = units.filter((unit) => {
    if (!isFeature(unit)) return false;
    const zone = charters.get(unit.dir)?.workflow;
    return (
      (zone !== undefined && zone !== "none") ||
      existsSync(join(root, unit.dir, "src/workflows")) ||
      (unit.manifest.exports ?? []).includes("./workflows")
    );
  });
  const entries: Entry[] = [];
  for (const unit of declared) {
    const charter = charters.get(unit.dir);
    for (const { name, allowed } of declaredImports(unit, charter, units)) {
      if (allowed) continue;
      findings.push({
        check: "C7",
        rule: "workflow-import-not-allowed",
        file: `${unit.dir}/CHARTER.md`,
        detail: `workflow.imports names ${name}, which is not the kernel, contracts or a domain, so its code may do I/O. Reach it through an activity and remove it from workflow.imports`,
      });
    }
    const found = workflowEntries(root, unit);
    if ("problem" in found) {
      findings.push({
        check: "C7",
        rule: "zone-without-entry",
        file: `${unit.pkg.dir}/package.json`,
        detail: `${found.problem}, so the zone's real bundle cannot be checked. Export the workflows as ./workflows, pointing into src/workflows/`,
      });
      continue;
    }
    for (const file of found.files) entries.push({ feature: unit, file });
  }
  if (entries.length === 0) return findings;

  const top = realpathSync(root);
  const results = await bundleEntries(root, units, entries);
  for (const [index, result] of results.entries()) {
    const entry = entries[index];
    if (entry === undefined) throw new Error("the bundle worker reported more results than entries");
    const { feature, file } = entry;
    const allow = allowlistFor(feature, charters.get(feature.dir), units);
    const outside = new Set<string>();
    for (const module of result.modules) {
      const rel = relative(top, module).split(sep).join("/");
      // A package is a file in the root's install or outside the tree (this tool's own install,
      // for a fixture copy). A node_modules folder inside a unit is judged as workspace code.
      const name =
        rel.startsWith("node_modules/") || rel.startsWith("../") ? packageOf(module.split(sep).join("/")) : undefined;
      if (name !== undefined) {
        if (!allow.packages.includes(name)) outside.add(`package ${name}`);
        continue;
      }
      // The bundler writes its entry point next to the workflows file.
      if (rel.startsWith(`${posix.dirname(file)}/`) && rel.endsWith("-autogenerated-entrypoint.cjs")) continue;
      // By the unit that owns the file too: the kernel's folder is inside contracts'.
      const owner = unitAt(units, rel);
      if (
        rel.startsWith("../") ||
        rel.includes("/node_modules/") ||
        !allow.workspace.some((prefix) => rel.startsWith(prefix)) ||
        (owner !== undefined && owner !== feature && !allow.workspace.includes(`${owner.dir}/`))
      )
        outside.add(rel);
    }
    // A module with no file is allowed only when the SDK itself leaves it out, or when it is a
    // dynamic-import context inside the allowlist (the files it may load are judged above).
    for (const other of result.others) {
      const [kind = "", ...rest] = other.split(" ");
      const identifier = rest.join(" ");
      if (kind === "RawModule" && identifier.startsWith("ignored|")) {
        const [, context = "", request = ""] = identifier.split("|");
        const sdk = packageOf(context.split(sep).join("/"));
        if (sdk !== undefined && allow.packages.includes(sdk) && SDK_IGNORED.includes(request)) continue;
        outside.add(`the ignored module ${request}`);
        continue;
      }
      if (kind === "ContextModule") {
        const context = relative(top, identifier.split("|")[0] ?? "")
          .split(sep)
          .join("/");
        if (allow.workspace.some((prefix) => `${context}/`.startsWith(prefix))) continue;
        outside.add(`a dynamic import context ${context}`);
        continue;
      }
      outside.add(`a ${kind} module ${identifier}`);
    }
    for (const module of [...outside].sort()) {
      findings.push({
        check: "C7",
        rule: "module-not-allowed",
        file,
        detail: `the workflow bundle holds ${module}, which the feature's allowlist (its charter's workflow imports and the @temporalio/workflow closure) does not hold. Reach it through an activity, or declare the unit in the charter's workflow imports`,
      });
    }
    // A failed bundle with nothing outside the allowlist cannot be checked: never a pass.
    if (result.error !== undefined && outside.size === 0)
      throw new Error(`${file} does not bundle: ${result.error.split("\n")[0]}`);
    // A bundle that does not hold its own entry did not bundle what production loads.
    if (result.error === undefined && !result.modules.includes(join(top, file)))
      throw new Error(`the bundle of ${file} does not hold its entry`);
  }
  return findings;
}

import { spawnSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseSync } from "@swc/core";
import type { BundleRequest, BundleResult } from "./bundle-worker.ts";
import { type CharterFrontMatter, validCharters } from "./charter.ts";
import type { Finding } from "./checks.ts";
import type { Unit } from "./workspace.ts";

/**
 * C7: the real workflow bundle. Each feature's workflow zone is bundled with Temporal's own
 * bundler, and every module webpack put in the bundle must be on the feature's allowlist:
 * its own workflow files, the units its charter's `workflow.imports` names, and the
 * `@temporalio/workflow` closure. The bundler's own guard only names the Node built-ins a
 * package pulls in, misses a pure-JavaScript client, and `ignoreModules` turns it off; so C7
 * also fails on any source that sets `ignoreModules`.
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

/** The allowlist of a feature, from its charter's `workflow.imports` (`unit` or `unit/entry`, by folder). */
export function allowlistFor(
  feature: Unit,
  charter: CharterFrontMatter | undefined,
  units: readonly Unit[],
): Allowlist {
  const zone = charter?.workflow;
  const imports = zone === undefined || zone === "none" ? [] : (zone.imports ?? []);
  const dirs = imports.flatMap((name) => {
    const folder = name.split("/")[0];
    const unit = units.find((u) => u.folder === folder);
    return unit === undefined ? [] : [`${unit.dir}/`];
  });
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

const SOURCE = new Set([".ts", ".mts", ".cts", ".tsx", ".js", ".mjs", ".cjs", ".jsx"]);
/** The fixtures set `ignoreModules` on purpose; the scan of a fixture tree runs on its own root. */
const NOT_SCANNED = "packages/tooling-boundaries/fixtures/";

/** Source files of every unit, by path from the root; no node_modules, dist or symlinks. */
function sources(root: string, units: readonly Unit[]): string[] {
  const files: string[] = [];
  const walk = (path: string): void => {
    const rel = relative(root, path).split(sep).join("/");
    if (`${rel}/`.startsWith(NOT_SCANNED)) return;
    const stat = lstatSync(path);
    if (stat.isSymbolicLink()) return;
    if (stat.isDirectory()) {
      for (const entry of readdirSync(path)) if (entry !== "node_modules" && entry !== "dist") walk(join(path, entry));
    } else if (SOURCE.has(extname(path))) files.push(rel);
  };
  for (const unit of units) walk(join(root, unit.dir));
  return files.sort();
}

const field = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;

/** The name a property key or member property spells, when it is a plain name or a string. */
function keyName(key: unknown): string | undefined {
  const type = field(key, "type");
  if (type === "Identifier" || type === "StringLiteral") {
    const value = field(key, "value");
    return typeof value === "string" ? value : undefined;
  }
  if (type === "Computed") return keyName(field(key, "expression"));
  return undefined;
}

/** True when the AST sets or reads `ignoreModules`: an object key, a shorthand property or a member access. */
function touchesIgnoreModules(node: unknown): boolean {
  if (Array.isArray(node)) return node.some(touchesIgnoreModules);
  if (typeof node !== "object" || node === null) return false;
  const type = field(node, "type");
  if (type === "ObjectExpression") {
    const properties = field(node, "properties");
    if (
      Array.isArray(properties) &&
      properties.some((p) =>
        field(p, "type") === "Identifier"
          ? field(p, "value") === "ignoreModules"
          : keyName(field(p, "key")) === "ignoreModules",
      )
    )
      return true;
  }
  if (type === "MemberExpression" && keyName(field(node, "property")) === "ignoreModules") return true;
  return Object.values(node).some(touchesIgnoreModules);
}

/** Every source outside the fixtures that uses `ignoreModules`, which would switch the bundler's own guard off. */
function ignoreModulesFindings(root: string, units: readonly Unit[]): Finding[] {
  return sources(root, units).flatMap((file): Finding[] => {
    const text = readFileSync(join(root, file), "utf8");
    if (!text.includes("ignoreModules")) return [];
    const typescript = /\.[mc]?tsx?$/.test(file);
    const ast = parseSync(
      text,
      typescript
        ? { syntax: "typescript", tsx: file.endsWith("x") }
        : { syntax: "ecmascript", jsx: file.endsWith("x") },
    );
    if (!touchesIgnoreModules(ast.body)) return [];
    return [
      {
        check: "C7",
        rule: "ignore-modules",
        file,
        detail:
          "uses the bundler's ignoreModules, which lets disallowed modules into a workflow bundle. Remove it; move the code that needs the module into an activity",
      },
    ];
  });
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

function readResults(stdout: string): BundleResult[] {
  const data: unknown = JSON.parse(stdout);
  if (!Array.isArray(data)) throw new Error("the bundle worker printed no result list");
  return data.map((entry: unknown): BundleResult => {
    const zone = field(entry, "zone");
    const modules = field(entry, "modules");
    const error = field(entry, "error");
    if (typeof zone !== "string" || !Array.isArray(modules) || !modules.every((m) => typeof m === "string"))
      throw new Error("the bundle worker printed a malformed result");
    return typeof error === "string" ? { zone, modules, error } : { zone, modules };
  });
}

/** Bundles each zone in a child process. Workspace units resolve by package name through a temporary folder of links. */
function bundleZones(root: string, units: readonly Unit[], zones: readonly Unit[]): BundleResult[] {
  // Real paths throughout: the bundler writes its entry point to an in-memory file system at
  // the path it is given, and webpack looks for it at the resolved one (macOS's /var is a link).
  const top = realpathSync(root);
  const links = mkdtempSync(join(tmpdir(), "boundaries-c7-"));
  try {
    const modules = join(links, "node_modules");
    for (const unit of units) {
      if (unit.manifest.name === undefined) continue;
      const link = join(modules, unit.manifest.name);
      mkdirSync(dirname(link), { recursive: true });
      symlinkSync(join(top, unit.dir), link, "dir");
    }
    const request: BundleRequest = {
      zones: zones.map((unit) => ({ zone: unit.dir, entry: join(top, unit.dir, "src/workflows/index.ts") })),
      modules: [modules, OWN_MODULES],
    };
    const run = spawnSync(process.execPath, [WORKER, JSON.stringify(request)], {
      cwd: top,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    });
    if (run.error !== undefined) throw run.error;
    if (run.status !== 0) throw new Error(`the bundle worker exited with ${String(run.status)}: ${run.stderr.trim()}`);
    return readResults(run.stdout);
  } finally {
    rmSync(links, { recursive: true, force: true });
  }
}

/** C7: no source sets `ignoreModules`, and every workflow bundle holds only allowlisted modules. */
export function checkBundles(root: string, units: readonly Unit[]): Finding[] {
  const findings = ignoreModulesFindings(root, units);
  const zones = units.filter((unit) => isFeature(unit) && existsSync(join(root, unit.dir, "src/workflows/index.ts")));
  if (zones.length === 0) return findings;

  const charters = validCharters(root, units);
  const top = realpathSync(root);
  for (const result of bundleZones(root, units, zones)) {
    const feature = zones.find((unit) => unit.dir === result.zone);
    if (feature === undefined) throw new Error(`the bundle worker reported an unknown zone ${result.zone}`);
    const allow = allowlistFor(feature, charters.get(feature.dir), units);
    const file = `${feature.dir}/src/workflows/index.ts`;
    const outside = new Set<string>();
    for (const module of result.modules) {
      const name = packageOf(module.split(sep).join("/"));
      if (name !== undefined) {
        if (!allow.packages.includes(name)) outside.add(`package ${name}`);
        continue;
      }
      const rel = relative(top, module).split(sep).join("/");
      // The bundler writes its entry point next to the workflows file.
      if (rel.startsWith(zoneDir(feature)) && rel.endsWith("-autogenerated-entrypoint.cjs")) continue;
      if (rel.startsWith("../") || !allow.workspace.some((prefix) => rel.startsWith(prefix))) outside.add(rel);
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
  }
  return findings;
}

import type { ICruiseResult } from "dependency-cruiser";
import { type CharterFrontMatter, declaredUnits } from "./charter.ts";
import { dependencySource, type Finding, type Rule } from "./checks.ts";
import { DEPENDENCY_FIELDS, DEV_ONLY_KINDS, packagesOf, type Unit, unitAt } from "./workspace.ts";

/**
 * The part of C3 that walks the import graph dependency-cruiser built, for what its
 * per-edge rules cannot say: the import matrix per kind and per feature zone, carried
 * through a feature's own files to every file a zone reaches; cross-unit imports that do
 * not go through the target's package name and entry files; and cycles of runtime imports.
 */

/** One import, as dependency-cruiser resolved it. */
export interface Edge {
  readonly from: string;
  /** The resolved path, or the specifier when it could not be resolved. */
  readonly to: string;
  readonly specifier: string;
  readonly types: readonly string[];
  readonly unresolved: boolean;
  readonly core: boolean;
}

export function edgesOf(result: ICruiseResult): Edge[] {
  return result.modules.flatMap((module) =>
    module.dependencies.map((d) => ({
      from: module.source,
      to: d.resolved,
      specifier: d.module,
      types: d.dependencyTypes,
      unresolved: d.couldNotResolve,
      core: d.coreModule,
    })),
  );
}

/** Erased at compile time: `import type`, and `import("x").T` in a type. */
const ERASED: ReadonlySet<string> = new Set(["type-only", "type-import"]);
const erased = (edge: Edge): boolean => edge.types.some((type) => ERASED.has(type));

type Zone = "workflows" | "activities" | "host" | "api";
const ZONES: readonly Zone[] = ["workflows", "activities", "host", "api"];
/** Zone folders, most specific first. */
const ZONE_DIRS: readonly (readonly [Zone, string])[] = [
  ["host", "src/activities/host/"],
  ["activities", "src/activities/"],
  ["workflows", "src/workflows/"],
  ["api", "src/api/"],
];
const ZONE_FIELD = { workflows: "workflow", activities: "activities", host: "host_activities", api: "api" } as const;

/** What a host or api zone may never reach, by unit folder or third-party package. */
const REACH: readonly (readonly [Zone, Rule, (target: string) => boolean])[] = [
  ["host", "host-zone-no-db", (target) => ["platform-db", "pg", "kysely"].includes(target)],
  ["api", "api-zone-no-temporal", (target) => target === "platform-temporal" || target.startsWith("@temporalio/")],
];

/**
 * Whether an import of another unit goes through its `exports`: the specifier is the unit's
 * package name plus a subpath it exports, and the import lands on a file that subpath
 * names (under any condition). A link under the importer's own `node_modules` with the same
 * name but another destination fails here.
 */
function throughExports(unit: Unit, edge: Edge): boolean {
  const name = unit.manifest.name;
  if (name === undefined) return false;
  if (edge.specifier !== name && !edge.specifier.startsWith(`${name}/`)) return false;
  const subpath = `.${edge.specifier.slice(name.length)}`;
  const file = (target: string): string => `${unit.dir}/${target.replace(/^\.\//, "")}`;
  return Object.entries(unit.manifest.exportTargets ?? {}).some(([key, targets]) => {
    const star = key.indexOf("*");
    if (star < 0) return key === subpath && targets.some((target) => file(target) === edge.to);
    const [before, after] = [key.slice(0, star), key.slice(star + 1)];
    if (!subpath.startsWith(before) || !subpath.endsWith(after) || subpath.length < key.length - 1) return false;
    const match = subpath.slice(before.length, subpath.length - after.length);
    return targets.some((target) => file(target.replace("*", match)) === edge.to);
  });
}

/** Whether a connector's import of the ports unit names the port it implements, or an entry under it. */
function ownPort(connector: CharterFrontMatter, ports: Unit, edge: Edge): boolean {
  const own = `${ports.manifest.name}/${(connector.implements_port ?? "").replace(/^ports\//, "")}`;
  return edge.specifier === own || edge.specifier.startsWith(`${own}/`);
}

/** Test code anywhere in a unit: a tests folder or a test file. */
export const TEST = /(^|\/)(tests?|__tests__)\/|\.(test|spec)\.[cm]?[jt]sx?$/;

/** The package a third-party edge reaches, from its resolved path; undefined for anything else. */
function thirdParty(edge: Edge): string | undefined {
  if (edge.core || edge.unresolved) return undefined;
  return /^node_modules\/(?:\.pnpm\/[^/]+\/node_modules\/)?((?:@[^/]+\/)?[^/]+)/.exec(edge.to)?.[1];
}

interface Charted {
  readonly unit: Unit;
  readonly charter: CharterFrontMatter;
}

/** Where an importing file stands in the matrix. */
interface Position {
  readonly from: Charted;
  /** The zones that reach this file (a feature's); every zone when none does. */
  readonly zones: readonly Zone[];
  readonly test: boolean;
}

/** The rule a forbidden edge breaks, or undefined when the matrix allows it. */
function verdict(position: Position, to: Charted | undefined, pkg: string | undefined): Rule | undefined {
  const { from, zones, test } = position;
  if (to?.unit === from.unit) return undefined;
  const kind = from.charter.kind;
  if (kind === "tooling" || kind === "testkit") return to?.charter.kind === "app" ? "import-matrix" : undefined;
  if (to === undefined) {
    // Third-party: C2 holds them to what the charter declares; here only Temporal is placed.
    if (pkg === undefined || !pkg.startsWith("@temporalio/") || test) return undefined;
    if (kind === "app" && from.charter.bin === undefined) return undefined;
    if (kind === "platform" && from.unit.folder === "platform-temporal") return undefined;
    if (kind !== "feature") return "import-matrix";
    const rules = zones.map((zone): Rule | undefined => {
      if (zone === "workflows") return pkg === "@temporalio/workflow" ? undefined : "workflow-zone-pure";
      if (zone === "api") return "api-zone-no-temporal";
      return pkg === "@temporalio/activity" ? undefined : "import-matrix";
    });
    return pick(rules, zones === ZONES);
  }
  const target = to.charter.kind;
  if (target === "testkit" && kind === "app" && from.charter.bin !== undefined) {
    return test ? undefined : "client-contracts-only";
  }
  if (target === "testkit" || target === "tooling") return test ? undefined : "import-matrix";
  const folder = to.unit.folder;
  switch (kind) {
    case "kernel":
    case "pack":
      return "import-matrix";
    case "contracts":
      return target === "kernel" ? undefined : "import-matrix";
    case "domain":
      return target === "kernel" || target === "contracts" ? undefined : "import-matrix";
    case "ports":
      return target === "kernel" || target === "contracts" ? undefined : "import-matrix";
    case "connector":
      // One list joins the providers. No other connector may come to depend on one.
      if (target === "connector" && from.unit.folder === "connector-providers") return undefined;
      return ["kernel", "contracts", "ports"].includes(target) ||
        (target === "platform" && folder !== "platform-temporal")
        ? undefined
        : "import-matrix";
    case "platform":
      return ["kernel", "contracts", "platform"].includes(target) ? undefined : "import-matrix";
    case "app":
      // A client's allowlist is client-contracts-only; a server app's domain and port
      // imports have rules of their own.
      if (from.charter.bin !== undefined) return undefined;
      return target === "app" ? "import-matrix" : undefined;
    case "feature": {
      const rules = zones.map((zone) => zoneVerdict(zone, from.charter, to));
      return pick(rules, position.zones === ZONES);
    }
  }
  return "import-matrix";
}

/** Reached by one zone, a file breaks the first rule a zone gives; reached by none, only what every zone forbids. */
function pick(rules: readonly (Rule | undefined)[], unreached: boolean): Rule | undefined {
  if (unreached) return rules.every((rule) => rule !== undefined) ? "import-matrix" : undefined;
  return rules.find((rule) => rule !== undefined);
}

function zoneVerdict(zone: Zone, charter: CharterFrontMatter, to: Charted): Rule | undefined {
  const field = charter[ZONE_FIELD[zone]];
  const declared = field === undefined || field === "none" ? [] : (field.imports ?? []);
  const target = to.charter.kind;
  const folder = to.unit.folder;
  if (target === "kernel" || target === "contracts") return undefined;
  if (target === "domain") {
    if (declared.includes(folder)) return undefined;
    return zone === "workflows" ? "workflow-zone-pure" : "import-matrix";
  }
  switch (zone) {
    case "workflows":
      return "workflow-zone-pure";
    case "activities":
      return target === "ports" || target === "platform" ? undefined : "import-matrix";
    case "host":
      if (target === "ports" || folder === "platform-otel" || folder === "platform-scan") return undefined;
      return folder === "platform-db" ? "host-zone-no-db" : "import-matrix";
    case "api":
      if (target === "ports" || (target === "platform" && folder !== "platform-temporal")) return undefined;
      return folder === "platform-temporal" ? "api-zone-no-temporal" : "import-matrix";
  }
}

const FIX: Partial<Record<Rule, string>> = {
  "import-matrix":
    "Each kind and feature zone imports only what the import matrix allows (see tooling-boundaries' charter). Move the code, or compose the units in a feature or app",
  "workflow-zone-pure":
    "A workflow zone, and every file of its feature it reaches, imports only kernel, contracts, its declared domains and @temporalio/workflow",
  "host-zone-no-db": "Host activities, and every file of their feature they reach, never reach the database",
  "api-zone-no-temporal": "An api zone, and every file of its feature it reaches, never drives Temporal",
  "entry-points-only":
    "Import another unit only by its package name and an exported entry, after declaring it in the charter and package.json",
  "ports-no-runtime":
    "Ports code, and every file its entries reach, imports at run time only kernel and ports. Use import type, or move the code out of ports",
  "connector-own-port-only": "A connector imports only the port it implements (implements_port)",
  "undeclared-import": "Declare it in the charter of the unit that imports it",
  "no-circular": "Break the cycle: move the shared part into one of the files, or make one import type-only",
};

/** Whether the importing package lists the other one. If not, the import resolves only through what the root lists. */
function declares(from: Unit["pkg"], to: Unit["pkg"]): boolean {
  const name = to.manifest.name ?? "";
  return [...DEPENDENCY_FIELDS, "devDependencies" as const].some((field) =>
    Object.hasOwn(from.manifest[field] ?? {}, name),
  );
}

/** Build-time code: a unit's `scripts/` folder. */
const inScripts = (unit: Unit, path: string): boolean => path.startsWith(`${unit.dir}/scripts/`);

/**
 * What an import reaches that its unit's charter does not declare: another unit (dev-only ones serve
 * every test), or a third-party package missing from `external`, or listed there only for tests.
 */
function undeclared(from: Charted, to: Charted | undefined, pkg: string | undefined, dev: boolean): string | undefined {
  if (to !== undefined) {
    if (dev && DEV_ONLY_KINDS.has(to.charter.kind)) return undefined;
    return declaredUnits(from.charter).includes(to.unit.folder)
      ? undefined
      : `${to.unit.folder}, which the charter of ${from.unit.folder} does not list in imports`;
  }
  const external = (from.charter.external ?? []).filter((e) => e.name === pkg || `@types/${e.name}` === pkg);
  if (external.some((e) => dev || e.dev !== true)) return undefined;
  return external.length > 0
    ? `${pkg}, which the charter of ${from.unit.folder} lists for tests only (dev: true)`
    : `${pkg}, which the charter of ${from.unit.folder} does not list in external`;
}

const PRIVILEGED = ["admin", "migrate", "bindings"] as const;

export function compositionFile(file: string): boolean {
  return /^src\/(main|bindings\/[^/]+)\.ts$/.test(file);
}

export function privilegedImport(name: string, specifier: string): boolean {
  return PRIVILEGED.some((entry) => specifier === `${name}/${entry}` || specifier.startsWith(`${name}/${entry}/`));
}

/** Recover the exported subpath from the file, even for a relative import or a public alias. */
function exposes(key: string, target: string, file: string, entry: string): boolean {
  const star = target.indexOf("*");
  if (star >= 0) {
    // All stars in the target substitute the same part of the subpath.
    const count = target.split("*").length - 1;
    const length = 1 + (file.length - target.length) / count;
    if (length <= 0 || !Number.isInteger(length)) return false;
    const match = file.slice(star, star + length);
    if (target.replaceAll("*", () => match) !== file) return false;
    key = key.replace("*", () => match);
  } else if (target !== file) return false;
  // A wildcard with a fixed target shares that file across every matching subpath.
  const prefix = key.split("*")[0] ?? "";
  return key === entry || key.startsWith(`${entry}/`) || (key.includes("*") && entry.startsWith(prefix));
}

/** Check both the subpath and the file. Another export may alias a privileged target. */
function databaseEntry(from: Charted, db: Unit, edge: Edge): string | undefined {
  const file = `./${edge.to.slice(db.dir.length + 1)}`;
  for (const entry of PRIVILEGED) {
    const name = `${db.manifest.name}/${entry}`;
    const named = edge.specifier === name;
    if (
      !named &&
      !edge.specifier.startsWith(`${name}/`) &&
      !Object.entries(db.manifest.exportTargets ?? {}).some(([key, targets]) =>
        targets.some((target) => exposes(key, target, file, `./${entry}`)),
      )
    )
      continue;
    const composition =
      from.charter.kind === "app" &&
      from.charter.bin === undefined &&
      compositionFile(edge.from.slice(from.unit.dir.length + 1));
    const app = entry === "admin" ? "worker" : entry === "migrate" ? "migrate" : undefined;
    if (!composition || !named || (app !== undefined && from.unit.folder !== app))
      return `imports ${edge.to}. Use platform-db/${entry} only from ${app ?? "server"} composition`;
  }
  return undefined;
}

/** The fixture installer, like an unhoisted install, can leave an npm alias in the path. */
function driver(unit: Unit, edge: Edge): string | undefined {
  const pkg = thirdParty(edge);
  if (!pkg) return undefined;
  if (pkg === "pg" || pkg === "kysely") return pkg;
  for (const field of [...DEPENDENCY_FIELDS, "devDependencies"] as const) {
    const dependencies = unit.manifest[field];
    const spec = dependencies && Object.hasOwn(dependencies, pkg) ? dependencies[pkg] : undefined;
    if (spec === undefined) continue;
    const source = dependencySource(pkg, spec);
    if (source.from === "registry" && (source.name === "pg" || source.name === "kysely")) return source.name;
  }
  return undefined;
}

interface GraphContext {
  readonly units: readonly Unit[];
  readonly charters: ReadonlyMap<string, CharterFrontMatter>;
  readonly edges: readonly Edge[];
  readonly typeEdges: readonly Edge[];
  /** `from\0to` of every edge the dependency-cruiser rules already reported: never reported twice. */
  readonly reported: ReadonlySet<string>;
}

export function checkGraph({ units, charters, edges, typeEdges, reported }: GraphContext): Finding[] {
  const findings: Finding[] = [];
  const charted = units.flatMap((unit): Charted[] => {
    const charter = charters.get(unit.dir);
    return charter === undefined ? [] : [{ unit, charter }];
  });
  const byDir = new Map(charted.map((c) => [c.unit.dir, c]));
  const unitOf = (path: string): Charted | undefined => byDir.get(unitAt(units, path)?.dir ?? "");
  const key = (edge: Edge): string => `${edge.from}\0${edge.to}`;
  const fresh = edges.filter((edge) => !reported.has(key(edge)));

  // Zones: from each zone folder, through the feature's own files.
  const zonesOf = new Map<string, Set<Zone>>();
  for (const { unit, charter } of charted) {
    if (charter.kind !== "feature") continue;
    const queue: [string, Zone][] = [];
    const files = new Set(edges.filter((e) => e.from.startsWith(`${unit.dir}/`)).map((e) => e.from));
    for (const file of files) {
      const rest = file.slice(unit.dir.length + 1);
      const zone = ZONE_DIRS.find(([, dir]) => rest.startsWith(dir))?.[0];
      if (zone !== undefined) queue.push([file, zone]);
    }
    while (queue.length > 0) {
      const [file, zone] = queue.pop() ?? ["", "api"];
      const zones = zonesOf.get(file) ?? new Set<Zone>();
      if (zones.has(zone)) continue;
      zones.add(zone);
      zonesOf.set(file, zones);
      for (const edge of fresh)
        if (edge.from === file && !edge.unresolved && edge.to.startsWith(`${unit.dir}/`)) queue.push([edge.to, zone]);
    }
  }

  const production = runtimeImported(edges, units);
  const isTest = (from: Charted, edge: Edge): boolean =>
    TEST.test(edge.from.slice(from.unit.dir.length + 1)) && !production.has(edge.from);
  // The cruised files a target names; a `*` target names every file it matches.
  const files = new Set(edges.flatMap((edge) => [edge.from, edge.to]));
  const matching = (path: string): string[] => {
    if (!path.includes("*")) return [path];
    const pattern = new RegExp(
      `^${path
        .split("*")
        .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
        .join(".+")}$`,
    );
    return [...files].filter((file) => pattern.test(file));
  };
  const flagged = new Set<string>();
  const flag = (rule: Rule, edge: Edge, detail: string): void => {
    if (flagged.has(key(edge))) return;
    flagged.add(key(edge));
    findings.push({ check: "C3", rule, file: edge.from, detail });
  };
  const shared = new Set(packagesOf(units).flatMap((pkg) => (pkg.units.length > 1 ? [pkg.dir] : [])));
  for (const edge of fresh) {
    const from = unitOf(edge.from);
    if (from === undefined || edge.unresolved || edge.core) continue;
    const to = unitOf(edge.to);
    const pkg = to === undefined ? thirdParty(edge) : undefined;
    if (to === undefined && pkg === undefined) continue; // outside every unit: the entry-point rules report it
    // Inside one package neither Node nor TypeScript refuses a path into another unit.
    if (to !== undefined && to.unit !== from.unit && /^[./]/.test(edge.specifier)) {
      flag("entry-points-only", edge, `imports ${edge.to}. ${FIX["entry-points-only"]}`);
      continue;
    }
    const reached = [...(zonesOf.get(edge.from) ?? [])];
    const position: Position = {
      from,
      zones: reached.length === 0 ? ZONES : ZONES.filter((zone) => reached.includes(zone)),
      // A test file keeps its allowance only while no production code imports it.
      test: isTest(from, edge),
    };
    const rule = verdict(position, to, pkg);
    if (rule !== undefined) {
      flag(rule, edge, `imports ${edge.to}. ${FIX[rule] ?? ""}`);
      continue;
    }
    // By the subpath it names, not the file: one file may be the target of two ports' entries.
    if (from.charter.kind === "connector" && to?.charter.kind === "ports" && !ownPort(from.charter, to.unit, edge)) {
      flag("connector-own-port-only", edge, `imports "${edge.specifier}". ${FIX["connector-own-port-only"]}`);
      continue;
    }
    // A package that units share installs every unit's dependencies for all of them.
    if (shared.has(from.unit.pkg.dir) && to?.unit !== from.unit) {
      const missing = undeclared(from, to, pkg, position.test || inScripts(from.unit, edge.from));
      if (missing !== undefined) {
        flag("undeclared-import", edge, `imports ${missing}. ${FIX["undeclared-import"]}`);
        continue;
      }
    }
    if (to !== undefined && to.unit.pkg.dir !== from.unit.pkg.dir && !declares(from.unit.pkg, to.unit.pkg)) {
      flag(
        "undeclared-import",
        edge,
        `imports ${to.unit.pkg.manifest.name}, which ${from.unit.pkg.dir}/package.json does not list. Add it there, or move the code`,
      );
      continue;
    }
    // Into another unit: by its package name and an exported subpath, landing on the file
    // that subpath names. A relative path is already reported by the dependency-cruiser rules.
    if (to !== undefined && to.unit !== from.unit && !/^[./]/.test(edge.specifier)) {
      if (!throughExports(to.unit, edge))
        flag("entry-points-only", edge, `imports ${edge.to} as "${edge.specifier}". ${FIX["entry-points-only"]}`);
    }
  }

  // Host and api zones never reach their forbidden targets at run time, by any path: through
  // their feature's files, other units, or a file an `exports` condition picks for Node.
  for (const [zone, rule, forbidden] of REACH) {
    const runtime = fresh.filter((edge) => !edge.unresolved && !edge.core && !erased(edge));
    for (const { unit, charter } of charted) {
      if (charter.kind !== "feature") continue;
      const folder = ZONE_DIRS.find(([z]) => z === zone)?.[1] ?? "";
      const seen = new Set<string>();
      const queue = runtime.filter((e) => e.from.startsWith(`${unit.dir}/${folder}`)).map((e) => e.from);
      while (queue.length > 0) {
        const file = queue.pop() ?? "";
        if (seen.has(file)) continue;
        seen.add(file);
        for (const edge of runtime) {
          if (edge.from !== file) continue;
          const target = unitOf(edge.to)?.unit.folder ?? thirdParty(edge);
          if (target !== undefined && forbidden(target)) {
            if (!reported.has(key(edge)))
              flag(
                rule,
                edge,
                `imports ${edge.to}, which ${unit.dir}/${folder} reaches at run time. ${FIX[rule] ?? ""}`,
              );
          } else queue.push(edge.to);
        }
      }
    }
  }

  // Ports: every file the unit's runtime entries reach, wherever it sits in the unit, imports
  // at run time only kernel and the unit's own files. Conformance suites are dev-only.
  const conformance = /(^|\/)conformance(\/|\.ts$|$)/;
  for (const { unit, charter } of charted) {
    if (charter.kind !== "ports") continue;
    const own = (path: string): boolean => path.startsWith(`${unit.dir}/`);
    const queue = Object.entries(unit.manifest.exportTargets ?? {})
      .filter(([key]) => !conformance.test(key))
      .flatMap(([, targets]) => targets.flatMap((target) => matching(`${unit.dir}/${target.replace(/^\.\//, "")}`)));
    const seen = new Set<string>();
    while (queue.length > 0) {
      const file = queue.pop() ?? "";
      if (seen.has(file)) continue;
      seen.add(file);
      for (const edge of fresh) {
        if (edge.from !== file || edge.unresolved || erased(edge)) continue;
        if (own(edge.to) && !conformance.test(edge.to.slice(unit.dir.length))) queue.push(edge.to);
        else if (unitOf(edge.to)?.charter.kind !== "kernel" && !reported.has(key(edge)))
          flag("ports-no-runtime", edge, `imports ${edge.to} at run time. ${FIX["ports-no-runtime"]}`);
      }
    }
  }

  // Check privileged targets under both export conditions, including type-only re-exports.
  const db = charted.find(({ unit }) => unit.folder === "platform-db");
  if (db) {
    for (const edge of [...fresh, ...typeEdges]) {
      if (!edge.to.startsWith(`${db.unit.dir}/`) || reported.has(key(edge))) continue;
      const from = unitOf(edge.from);
      if (!from || (from === db && isTest(from, edge))) continue;
      const problem = databaseEntry(from, db.unit, edge);
      if (problem) flag("import-matrix", edge, problem);
    }
  }

  // A driver is a runtime dependency. Prefer a more specific zone finding on the same edge.
  for (const edge of fresh) {
    if (erased(edge) || !edge.to.startsWith("node_modules/")) continue;
    const from = unitOf(edge.from);
    if (!from || from === db || DEV_ONLY_KINDS.has(from.charter.kind) || isTest(from, edge)) continue;
    const pkg = driver(from.unit, edge);
    if (pkg) flag("import-matrix", edge, `imports ${pkg} at runtime. Use platform-db instead of a database driver`);
  }

  findings.push(...runtimeCycles(edges, (path) => unitOf(path) !== undefined));
  return findings;
}

/**
 * The files production code imports: everything reachable over non-erased edges from the
 * files that are neither scripts nor tests. A script only tests import stays a build-time tool.
 */
export function runtimeImported(edges: readonly Edge[], units: readonly Unit[]): Set<string> {
  const reached = new Set<string>();
  // Production code only: tests and scripts are dev-time callers.
  const queue = [...new Set(edges.map((edge) => edge.from))].filter((path) => {
    const unit = unitAt(units, path);
    return unit === undefined || !(inScripts(unit, path) || TEST.test(path.slice(unit.dir.length + 1)));
  });
  const seen = new Set<string>();
  while (queue.length > 0) {
    const file = queue.pop() ?? "";
    if (seen.has(file)) continue;
    seen.add(file);
    for (const edge of edges) {
      if (edge.from !== file || edge.unresolved || edge.core || erased(edge)) continue;
      reached.add(edge.to);
      queue.push(edge.to);
    }
  }
  return reached;
}

/** Cycles of runtime imports only: an erased step breaks a cycle, a mixed cycle hides no runtime one. */
function runtimeCycles(edges: readonly Edge[], inUnit: (path: string) => boolean): Finding[] {
  const next = new Map<string, string[]>();
  for (const edge of edges) {
    if (edge.unresolved || edge.core || erased(edge) || !inUnit(edge.from) || !inUnit(edge.to)) continue;
    next.set(edge.from, [...(next.get(edge.from) ?? []), edge.to]);
  }
  // Tarjan's strongly connected components, iterative.
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const components: string[][] = [];
  let counter = 0;
  for (const start of [...next.keys()].sort()) {
    if (index.has(start)) continue;
    const work: [string, number][] = [[start, 0]];
    while (work.length > 0) {
      const top = work[work.length - 1];
      if (top === undefined) break;
      const [node, i] = top;
      if (i === 0) {
        index.set(node, counter);
        low.set(node, counter);
        counter++;
        stack.push(node);
        onStack.add(node);
      }
      const targets = next.get(node) ?? [];
      if (i < targets.length) {
        top[1] = i + 1;
        const target = targets[i] ?? "";
        if (!index.has(target)) work.push([target, 0]);
        else if (onStack.has(target)) low.set(node, Math.min(low.get(node) ?? 0, index.get(target) ?? 0));
        continue;
      }
      work.pop();
      const parent = work[work.length - 1];
      if (parent !== undefined) low.set(parent[0], Math.min(low.get(parent[0]) ?? 0, low.get(node) ?? 0));
      if (low.get(node) === index.get(node)) {
        const component: string[] = [];
        let member: string | undefined;
        do {
          member = stack.pop();
          if (member === undefined) break;
          onStack.delete(member);
          component.push(member);
        } while (member !== node);
        const selfLoop = component.length === 1 && (next.get(node) ?? []).includes(node);
        if (component.length > 1 || selfLoop) components.push(component.sort());
      }
    }
  }
  return components.map((component) => {
    const first = component[0] ?? "";
    const members = new Set(component);
    // The shortest way back to the first file, inside the component.
    const previous = new Map<string, string>();
    const queue = [first];
    let found = false;
    while (queue.length > 0 && !found) {
      const node = queue.shift() ?? "";
      for (const target of next.get(node) ?? []) {
        if (!members.has(target)) continue;
        if (target === first) {
          previous.set(first, node);
          found = true;
          break;
        }
        if (!previous.has(target)) {
          previous.set(target, node);
          queue.push(target);
        }
      }
    }
    const path: string[] = [first];
    let at = previous.get(first);
    while (at !== undefined && at !== first) {
      path.unshift(at);
      at = previous.get(at);
    }
    path.unshift(first);
    return {
      check: "C3",
      rule: "no-circular",
      file: first,
      detail: `is in a cycle of runtime imports: ${path.join(" → ")}. ${FIX["no-circular"]}`,
    };
  });
}
